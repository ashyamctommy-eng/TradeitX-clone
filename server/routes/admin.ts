import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireAdmin } from '../auth.js';
import { n, D, adjustBalance, getBalances } from '../money.js';
import {
  approveWithdrawal, completeWithdrawal, declineWithdrawal,
  holdWithdrawal, releaseWithdrawalHold,
} from '../services/treasury.js';
import { creditDeposit, settleCryptoInvoice } from '../services/deposits.js';
import { emitUser, emitTicket, emitAdmin, emitAll } from '../realtime.js';
import { pushTelegramEvent } from '../telegram.js';
import { market, normalizeFeed, defaultFeedSymbol } from '../market.js';
import { getAppSettings, saveAppSettings, getPublicSettings } from '../services/appSettings.js';
import { suspensionActive } from '../services/accountStatus.js';
import { normalizeHex } from '../../src/lib/site-settings.js';
import {
  getGatewaySettings, savePalPluss, saveNowPayments, maskKey, palplussEnabled,
} from '../services/gatewaySettings.js';
import {
  testConnection, getServiceBalance, topUpServiceWallet, listChannels,
  createChannel, updateChannel, deleteChannel, PalPlussError,
} from '../../src/services/palplussService.js';
import { getApiStatus, NowPaymentsError } from '../../src/services/nowpaymentsService.js';

export async function adminRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAdmin);

  app.get('/admin/overview', async () => {
    const [users, deposits, withdrawals, tickets, trades, pendingDeps, pendingWds, pendingAudit, suspendedUsers] = await Promise.all([
      prisma.profile.count(),
      prisma.transaction.aggregate({ where: { type: 'deposit', status: 'completed' }, _sum: { amount: true } }),
      prisma.transaction.aggregate({ where: { type: 'withdrawal', status: 'completed' }, _sum: { amount: true } }),
      prisma.supportTicket.count({ where: { status: { in: ['OPEN', 'PENDING'] } } }),
      prisma.trade.count(),
      prisma.transaction.count({ where: { type: 'deposit', status: 'pending' } }),
      prisma.transaction.count({ where: { type: 'withdrawal', status: 'pending' } }),
      prisma.transaction.count({ where: { type: 'withdrawal', reviewStage: 'PENDING_REVIEW' } }),
      prisma.profile.count({ where: { frozen: true } }),
    ]);
    return {
      users, tickets, trades,
      depositsTotal: n(deposits._sum.amount), withdrawalsTotal: n(withdrawals._sum.amount),
      pendingDeposits: pendingDeps, pendingWithdrawals: pendingWds,
      pendingAuditWithdrawals: pendingAudit, suspendedUsers,
      livePaymentsEnabled: process.env.ENABLE_LIVE_PAYMENTS === 'true',
    };
  });

  app.get('/admin/users', async (req) => {
    const query = req.query as { q?: string; filter?: string };
    const q = query.q?.trim();
    const filter = query.filter || 'all';
    const users = await prisma.profile.findMany({
      where: q ? { OR: [
        { email: { contains: q, mode: 'insensitive' } },
        { username: { contains: q, mode: 'insensitive' } },
        { phoneNumber: { contains: q, mode: 'insensitive' } },
      ] } : {},
      orderBy: { createdAt: 'desc' }, take: 250,
      include: { balances: true },
    });
    const ids = users.map((u) => u.id);
    if (!ids.length) return [];

    const [deposits, withdrawals, openTrades, pendingWds, lastTrades, lastTxs, depositsCount, withdrawalsCount] = await Promise.all([
      prisma.transaction.groupBy({
        by: ['userId'], where: { userId: { in: ids }, type: 'deposit', status: 'completed' },
        _sum: { amount: true },
      }),
      prisma.transaction.groupBy({
        by: ['userId'], where: { userId: { in: ids }, type: 'withdrawal', status: 'completed' },
        _sum: { amount: true },
      }),
      prisma.trade.groupBy({
        by: ['userId'], where: { userId: { in: ids }, status: 'OPEN' },
        _count: { _all: true },
      }),
      prisma.transaction.groupBy({
        by: ['userId'],
        where: { userId: { in: ids }, type: 'withdrawal', reviewStage: { in: ['PENDING_REVIEW', 'ON_HOLD', 'PROCESSING'] } },
        _count: { _all: true },
      }),
      prisma.trade.groupBy({ by: ['userId'], where: { userId: { in: ids } }, _max: { createdAt: true } }),
      prisma.transaction.groupBy({ by: ['userId'], where: { userId: { in: ids } }, _max: { createdAt: true } }),
      prisma.transaction.groupBy({
        by: ['userId'], where: { userId: { in: ids }, type: 'deposit', status: 'completed' },
        _count: { _all: true },
      }),
      prisma.transaction.groupBy({
        by: ['userId'], where: { userId: { in: ids }, type: 'withdrawal', status: 'completed' },
        _count: { _all: true },
      }),
    ]);
    const sumMap = (rows: { userId: string; _sum: { amount: unknown } }[]) =>
      new Map(rows.map((r) => [r.userId, n(r._sum.amount as never)]));
    const countMap = (rows: { userId: string; _count: { _all: number } }[]) =>
      new Map(rows.map((r) => [r.userId, r._count._all]));
    const maxMap = (rows: { userId: string; _max: { createdAt: Date | null } }[]) =>
      new Map(rows.map((r) => [r.userId, r._max.createdAt]));
    const depMap = sumMap(deposits);
    const wdMap = sumMap(withdrawals);
    const openMap = countMap(openTrades);
    const pendMap = countMap(pendingWds);
    const depCountMap = countMap(depositsCount);
    const wdCountMap = countMap(withdrawalsCount);
    const lastTradeMap = maxMap(lastTrades);
    const lastTxMap = maxMap(lastTxs);

    const rows = users.map((u) => {
      const suspended = suspensionActive(u);
      const activityCandidates = [u.lastActiveAt, lastTradeMap.get(u.id), lastTxMap.get(u.id), u.createdAt]
        .filter((d): d is Date => Boolean(d));
      const lastActivity = new Date(Math.max(...activityCandidates.map((d) => d.getTime())));
      return {
        id: u.id, email: u.email, username: u.username, userType: u.userType,
        frozen: u.frozen, suspended,
        suspendedAt: u.suspendedAt?.toISOString() ?? null,
        suspendedUntil: u.suspendedUntil?.toISOString() ?? null,
        suspensionReason: u.suspensionReason,
        kycRequired: u.kycRequired, country: u.country, phoneNumber: u.phoneNumber,
        preferredAccountType: u.preferredAccountType,
        createdAt: u.createdAt.toISOString(),
        lastActiveAt: u.lastActiveAt?.toISOString() ?? null,
        lastActivity: lastActivity.toISOString(),
        balances: Object.fromEntries(u.balances.map((b) => [b.accountType, { amount: n(b.amount), locked: n(b.lockedAmount) }])),
        totalDeposits: Number((depMap.get(u.id) ?? 0).toFixed(2)),
        totalWithdrawals: Number((wdMap.get(u.id) ?? 0).toFixed(2)),
        depositCount: depCountMap.get(u.id) ?? 0,
        withdrawalCount: wdCountMap.get(u.id) ?? 0,
        openTrades: openMap.get(u.id) ?? 0,
        pendingWithdrawals: pendMap.get(u.id) ?? 0,
      };
    });

    if (filter === 'active') return rows.filter((r) => !r.suspended);
    if (filter === 'suspended' || filter === 'frozen') return rows.filter((r) => r.suspended);
    if (filter === 'kyc') return rows.filter((r) => r.kycRequired);
    if (filter === 'pending_withdrawal' || filter === 'pending') return rows.filter((r) => r.pendingWithdrawals > 0);
    return rows;
  });

  app.get('/admin/users/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const u = await prisma.profile.findUnique({
      where: { id },
      include: {
        balances: true,
        autoTrade: true,
        aiTrader: true,
        subscriptions: { include: { trader: true } },
      },
    });
    if (!u) return reply.code(404).send({ error: 'NOT_FOUND' });

    const [trades, transactions, withdrawals, tickets, depAgg, wdAgg, openTrades, botTrades, botWins, botPnl] = await Promise.all([
      prisma.trade.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' }, take: 25 }),
      prisma.transaction.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' }, take: 40 }),
      prisma.transaction.findMany({ where: { userId: id, type: 'withdrawal' }, orderBy: { createdAt: 'desc' }, take: 20 }),
      prisma.supportTicket.findMany({
        where: { userId: id }, orderBy: { updatedAt: 'desc' }, take: 10,
        include: { messages: { orderBy: { createdAt: 'desc' }, take: 1 } },
      }),
      prisma.transaction.aggregate({ where: { userId: id, type: 'deposit', status: 'completed' }, _sum: { amount: true } }),
      prisma.transaction.aggregate({ where: { userId: id, type: 'withdrawal', status: 'completed' }, _sum: { amount: true } }),
      prisma.trade.count({ where: { userId: id, status: 'OPEN' } }),
      prisma.trade.count({ where: { userId: id, triggeredBy: { in: ['AUTO_BOT', 'AI_TRADER', 'COPY_TRADE'] }, status: { in: ['WON', 'LOST'] } } }),
      prisma.trade.count({ where: { userId: id, triggeredBy: { in: ['AUTO_BOT', 'AI_TRADER', 'COPY_TRADE'] }, status: 'WON' } }),
      prisma.trade.aggregate({
        where: { userId: id, triggeredBy: { in: ['AUTO_BOT', 'AI_TRADER', 'COPY_TRADE'] }, status: { in: ['WON', 'LOST'] } },
        _sum: { pnl: true },
      }),
    ]);

    let activeStrategies: string[] = [];
    if (u.autoTrade) {
      try {
        const parsed = JSON.parse(u.autoTrade.activeStrategies);
        if (Array.isArray(parsed)) activeStrategies = parsed.map(String);
      } catch { activeStrategies = []; }
    }
    const strategyRows = activeStrategies.length
      ? await prisma.aiStrategy.findMany({
        where: { OR: [{ id: { in: activeStrategies } }, { name: { in: activeStrategies } }] },
        select: { id: true, name: true },
      })
      : [];
    const strategyIds = new Set(activeStrategies);

    const aiSettled = await prisma.trade.findMany({
      where: { userId: id, triggeredBy: 'AI_TRADER', status: { in: ['WON', 'LOST'] } },
      select: { status: true, pnl: true },
    });
    const aiWins = aiSettled.filter((t) => t.status === 'WON').length;
    const aiPnl = aiSettled.reduce((sum, t) => sum + n(t.pnl), 0);

    return {
      id: u.id, email: u.email, username: u.username, phoneNumber: u.phoneNumber,
      countryCode: u.countryCode, country: u.country, userType: u.userType,
      frozen: u.frozen, suspended: suspensionActive(u),
      suspendedAt: u.suspendedAt?.toISOString() ?? null,
      suspendedUntil: u.suspendedUntil?.toISOString() ?? null,
      suspensionReason: u.suspensionReason,
      kycRequired: u.kycRequired, preferredAccountType: u.preferredAccountType,
      createdAt: u.createdAt.toISOString(),
      lastActiveAt: u.lastActiveAt?.toISOString() ?? null,
      balances: Object.fromEntries(u.balances.map((b) => [b.accountType, { amount: n(b.amount), locked: n(b.lockedAmount) }])),
      totals: {
        deposits: n(depAgg._sum.amount),
        withdrawals: n(wdAgg._sum.amount),
        openTrades,
        botTrades,
        botWinRate: botTrades ? Number(((botWins / botTrades) * 100).toFixed(1)) : 0,
        botPnl: Number(n(botPnl._sum.pnl ?? 0).toFixed(2)),
      },
      autoTrade: u.autoTrade ? {
        isRunning: u.autoTrade.isRunning,
        activeStrategies,
        strategyNames: strategyRows.map((st) => st.name),
        frequencySeconds: u.autoTrade.frequencySeconds,
        fixedAmount: n(u.autoTrade.fixedAmount),
        riskLevel: u.autoTrade.riskLevel,
        reinvestProfits: u.autoTrade.reinvestProfits,
        useMarketAnalysis: u.autoTrade.useMarketAnalysis,
        updatedAt: u.autoTrade.updatedAt.toISOString(),
      } : null,
      aiTrader: u.aiTrader ? {
        active: u.aiTrader.active,
        amount: n(u.aiTrader.amount),
        symbol: u.aiTrader.symbol,
        accountType: u.aiTrader.accountType,
        indicator: u.aiTrader.indicator,
        lastAnalyzedAt: u.aiTrader.lastAnalyzedAt?.toISOString() ?? null,
        trades: aiSettled.length,
        wins: aiWins,
        losses: aiSettled.length - aiWins,
        pnl: Number(aiPnl.toFixed(2)),
      } : null,
      copySubscriptions: u.subscriptions.map((sub) => ({
        id: sub.id, traderId: sub.traderId, traderName: sub.trader.name,
        active: sub.active, pairs: sub.trader.pairs, risk: sub.trader.risk,
      })),
      trades: trades.map((t) => ({
        id: t.id, symbol: t.symbol, direction: t.direction, accountType: t.accountType,
        stake: n(t.stake), payoutRate: t.payoutRate, pnl: t.pnl === null ? null : n(t.pnl),
        status: t.status, triggeredBy: t.triggeredBy, strategy: t.strategy,
        entryPrice: t.entryPrice, exitPrice: t.exitPrice,
        createdAt: t.createdAt.toISOString(), expiresAt: t.expiresAt.toISOString(),
      })),
      transactions: transactions.map((t) => ({
        id: t.id, type: t.type, accountType: t.accountType, amount: n(t.amount),
        provider: t.provider, providerRef: t.providerRef, destination: t.destinationAddress,
        status: t.status, stage: t.reviewStage, reason: t.statusReason,
        details: t.details, createdAt: t.createdAt.toISOString(),
      })),
      withdrawals: withdrawals.map((t) => ({
        id: t.id, amount: n(t.amount), method: t.provider, destination: t.destinationAddress,
        status: t.status, stage: t.reviewStage, reason: t.statusReason,
        reference: t.providerRef, details: t.details, createdAt: t.createdAt.toISOString(),
      })),
      tickets: tickets.map((t) => ({
        id: t.id, subject: t.subject, status: t.status,
        updatedAt: t.updatedAt.toISOString(), lastMessage: t.messages[0]?.body ?? '',
      })),
    };
  });

  app.post('/admin/users/:id/suspend', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = z.object({
      reason: z.string().trim().min(2).max(300),
      until: z.string().trim().nullable().optional(),
    }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'INVALID_INPUT', issues: body.error.flatten().fieldErrors });
    let until: Date | null = null;
    if (body.data.until) {
      const parsed = new Date(body.data.until);
      if (Number.isNaN(parsed.getTime())) return reply.code(400).send({ error: 'INVALID_UNTIL' });
      until = parsed;
    }
    const target = await prisma.profile.findUnique({ where: { id } });
    if (!target) return reply.code(404).send({ error: 'NOT_FOUND' });

    const reason = body.data.reason;
    const updated = await prisma.profile.update({
      where: { id },
      data: {
        frozen: true,
        suspendedAt: new Date(),
        suspendedUntil: until,
        suspensionReason: reason,
      },
    });
    // Suspension blocks the user's bots and copy subscriptions from opening new trades.
    await Promise.all([
      prisma.autoTradeConfig.updateMany({ where: { userId: id }, data: { isRunning: false } }),
      prisma.aiTraderState.updateMany({ where: { userId: id }, data: { active: false, indicator: null, lastAnalyzedAt: null } }),
      prisma.userCopySubscription.updateMany({ where: { userId: id }, data: { active: false } }),
    ]);
    emitUser(id, 'account:update', {
      frozen: true, suspended: true, suspensionReason: reason,
      suspendedUntil: until?.toISOString() ?? null,
    });
    await pushTelegramEvent({
      kind: 'SYSTEM', title: `Account suspended · ${updated.username}`, status: 'SUSPENDED', refId: id,
      body: `${updated.email}
Reason: ${reason}${until ? `
Until: ${until.toISOString()}` : ''}
By ${req.user!.username}`,
    });
    return { ok: true, suspended: true, suspendedUntil: until?.toISOString() ?? null, reason };
  });

  app.post('/admin/users/:id/restore', async (req) => {
    const { id } = req.params as { id: string };
    const updated = await prisma.profile.update({
      where: { id },
      data: { frozen: false, suspendedAt: null, suspendedUntil: null, suspensionReason: null },
    });
    emitUser(id, 'account:update', { frozen: false, suspended: false, suspensionReason: null, suspendedUntil: null });
    await pushTelegramEvent({
      kind: 'SYSTEM', title: `Account restored · ${updated.username}`, status: 'ACTIVE', refId: id,
      body: `${updated.email}
Restored by ${req.user!.username}`,
    });
    return { ok: true, suspended: false };
  });

  app.post('/admin/users/:id/balance', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = z.object({
      accountType: z.enum(['real', 'demo']),
      amount: z.number().positive(),
      direction: z.enum(['credit', 'debit']),
      reason: z.string().default('Admin adjustment'),
    }).parse(req.body);
    try {
      const delta = body.direction === 'credit' ? body.amount : -body.amount;
      await adjustBalance(id, body.accountType, { available: delta });
      await prisma.transaction.create({
        data: {
          userId: id, accountType: body.accountType,
          type: body.direction === 'credit' ? 'deposit' : 'withdrawal',
          amount: D(body.amount), provider: 'admin_adjustment', status: 'completed',
          statusReason: body.reason, details: `${body.direction === 'credit' ? 'Credit' : 'Debit'} by ${req.user!.username} · ${body.reason}`,
        },
      });
      emitUser(id, 'balance:update', await getBalances(id));
      return { ok: true, balances: await getBalances(id) };
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  app.post('/admin/users/:id/flags', async (req) => {
    const { id } = req.params as { id: string };
    const body = z.object({
      frozen: z.boolean().optional(),
      kycRequired: z.boolean().optional(),
      userType: z.enum(['standard', 'vip', 'admin']).optional(),
    }).parse(req.body);
    const data: Record<string, unknown> = {
      ...(body.kycRequired !== undefined ? { kycRequired: body.kycRequired } : {}),
      ...(body.userType !== undefined ? { userType: body.userType } : {}),
    };
    if (body.frozen === true) {
      const existing = await prisma.profile.findUnique({ where: { id } });
      data.frozen = true;
      data.suspendedAt = existing?.suspendedAt ?? new Date();
      data.suspensionReason = existing?.suspensionReason || 'Suspended by admin';
    } else if (body.frozen === false) {
      data.frozen = false;
      data.suspendedAt = null;
      data.suspendedUntil = null;
      data.suspensionReason = null;
    }
    const u = await prisma.profile.update({ where: { id }, data });
    if (body.frozen === true) {
      await Promise.all([
        prisma.autoTradeConfig.updateMany({ where: { userId: id }, data: { isRunning: false } }),
        prisma.aiTraderState.updateMany({ where: { userId: id }, data: { active: false, indicator: null, lastAnalyzedAt: null } }),
        prisma.userCopySubscription.updateMany({ where: { userId: id }, data: { active: false } }),
      ]);
    }
    emitUser(id, 'account:update', {
      frozen: u.frozen, suspended: suspensionActive(u), kycRequired: u.kycRequired,
      suspensionReason: u.suspensionReason,
    });
    return {
      ok: true, frozen: u.frozen, suspended: suspensionActive(u),
      kycRequired: u.kycRequired, userType: u.userType, suspensionReason: u.suspensionReason,
    };
  });

  app.get('/admin/transactions', async (req) => {
    const q = req.query as { type?: string; status?: string; stage?: string; userId?: string };
    const stageFilter = q.stage
      ? (q.stage === 'PENDING_AUDIT' ? { in: ['PENDING_REVIEW', 'ON_HOLD'] } : q.stage)
      : undefined;
    const rows = await prisma.transaction.findMany({
      where: {
        ...(q.type ? { type: q.type } : {}),
        ...(q.status ? { status: q.status } : {}),
        ...(stageFilter ? { reviewStage: stageFilter } : {}),
        ...(q.userId ? { userId: q.userId } : {}),
      },
      orderBy: q.stage === 'PENDING_REVIEW' ? { createdAt: 'asc' } : { createdAt: 'desc' },
      take: 200,
      include: { user: { select: { username: true, email: true } } },
    });
    return rows.map((t) => ({
      id: t.id, userId: t.userId, user: t.user.username, email: t.user.email, type: t.type, amount: n(t.amount),
      provider: t.provider, ref: t.providerRef, status: t.status, stage: t.reviewStage,
      reason: t.statusReason, destination: t.destinationAddress, details: t.details,
      ageHours: Number(((Date.now() - t.createdAt.getTime()) / 3_600_000).toFixed(2)),
      createdAt: t.createdAt.toISOString(),
    }));
  });

  app.post('/admin/deposits/:id/credit', async (req) => {
    const { id } = req.params as { id: string };
    await creditDeposit(id, req.user!.username);
    return { ok: true };
  });

  app.post('/admin/withdrawals/:id/approve', async (req) => {
    const { id } = req.params as { id: string };
    await approveWithdrawal(id, req.user!.username);
    return { ok: true, stage: 'PROCESSING' };
  });

  app.post('/admin/withdrawals/:id/complete', async (req) => {
    const { id } = req.params as { id: string };
    const { reference } = z.object({ reference: z.string().optional() }).parse(req.body ?? {});
    return completeWithdrawal(id, reference);
  });

  app.post('/admin/withdrawals/:id/decline', async (req) => {
    const { id } = req.params as { id: string };
    const body = z.object({ reason: z.string().default('Declined by compliance'), code: z.string().default('MRG-108') }).parse(req.body ?? {});
    await declineWithdrawal(id, body.reason, body.code);
    return { ok: true };
  });

  app.post('/admin/withdrawals/:id/hold', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = z.object({ reason: z.string().trim().min(2).max(300).default('Held for further review') }).parse(req.body ?? {});
    try {
      await holdWithdrawal(id, body.reason, req.user!.username);
      return { ok: true, stage: 'ON_HOLD' };
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  app.post('/admin/withdrawals/:id/release', async (req, reply) => {
    const { id } = req.params as { id: string };
    try {
      await releaseWithdrawalHold(id, req.user!.username);
      return { ok: true, stage: 'PENDING_REVIEW' };
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  app.get('/admin/tickets', async () => {
    const tickets = await prisma.supportTicket.findMany({
      orderBy: { updatedAt: 'desc' }, take: 60,
      include: { user: { select: { username: true, email: true } }, messages: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });
    return tickets.map((t) => ({
      id: t.id, subject: t.subject, status: t.status, user: t.user.username, email: t.user.email,
      updatedAt: t.updatedAt.toISOString(), lastMessage: t.messages[0]?.body ?? '',
      unread: t.status === 'OPEN',
    }));
  });

  app.get('/admin/tickets/:id', async (req) => {
    const { id } = req.params as { id: string };
    const t = await prisma.supportTicket.findUniqueOrThrow({ where: { id }, include: { messages: { orderBy: { createdAt: 'asc' } }, user: true } });
    return {
      id: t.id, subject: t.subject, status: t.status, user: t.user.username, email: t.user.email,
      messages: t.messages.map((m) => ({ id: m.id, senderType: m.senderType, senderName: m.senderName, body: m.body, createdAt: m.createdAt.toISOString() })),
    };
  });

  app.post('/admin/tickets/:id/reply', async (req) => {
    const { id } = req.params as { id: string };
    const { body } = z.object({ body: z.string().min(1) }).parse(req.body);
    const msg = await prisma.supportMessage.create({
      data: { ticketId: id, senderType: 'AGENT', senderName: req.user!.username, body },
    });
    const t = await prisma.supportTicket.update({ where: { id }, data: { status: 'PENDING', assignedAgentName: req.user!.username } });
    emitTicket(id, 'support:message', { id: msg.id, senderType: 'AGENT', senderName: msg.senderName, body, createdAt: msg.createdAt.toISOString() });
    emitUser(t.userId, 'support:update', { ticketId: id });
    return { ok: true };
  });

  /* ---------------- instruments ---------------- */

  const instrumentList = () =>
    market.configs(true).map((c) => ({
      ...c,
      price: market.price(c.symbol),
      changePct: Number(market.changePct(c.symbol).toFixed(4)),
    }));

  app.get('/admin/instruments', async () => instrumentList());

  const normalizeSymbol = (symbol: string) => symbol.trim().replace(/\s+/g, ' ').toUpperCase();
  const callFeed = (feed: 'sim' | 'binance' | 'swissquote', raw: string | null | undefined, symbol: string) => {
    if (feed === 'sim') return null;
    const cleaned = raw?.trim();
    return cleaned || defaultFeedSymbol(feed, symbol);
  };

  app.post('/admin/instruments', async (req, reply) => {
    const body = z.object({
      symbol: z.string().trim().min(2).max(32),
      label: z.string().trim().min(1).max(96),
      category: z.string().trim().min(1).max(32).optional(),
      mode: z.enum(['OTC', 'LIVE']).optional(),
      basePrice: z.number().positive(),
      payoutRate: z.number().min(0.1).max(0.95).optional(),
      minStake: z.number().positive().optional(),
      maxStake: z.number().positive().optional(),
      digits: z.number().int().min(0).max(6).optional(),
      sortOrder: z.number().int().optional(),
      isActive: z.boolean().optional(),
      feed: z.enum(['sim', 'binance', 'swissquote']).optional(),
      feedSymbol: z.string().trim().max(40).nullable().optional(),
    }).parse(req.body);

    const symbol = normalizeSymbol(body.symbol);
    const existing = await prisma.instrument.findUnique({ where: { symbol } });
    if (existing) return reply.code(409).send({ error: 'SYMBOL_EXISTS' });

    const defaults = await getAppSettings();
    const minStake = body.minStake ?? defaults.defaultMinStake;
    const maxStake = body.maxStake ?? defaults.defaultMaxStake;
    if (maxStake < minStake) return reply.code(400).send({ error: 'MAX_STAKE_LT_MIN' });

    const maxOrder = await prisma.instrument.aggregate({ _max: { sortOrder: true } });
    const digits = body.digits ?? (body.basePrice >= 100 ? 2 : body.basePrice >= 10 ? 3 : 5);
    const feed = normalizeFeed(body.feed);

    const created = await prisma.instrument.create({
      data: {
        symbol,
        label: body.label,
        category: body.category || 'Forex',
        mode: body.mode ?? 'OTC',
        basePrice: body.basePrice,
        payoutRate: body.payoutRate ?? defaults.defaultPayoutRate,
        minStake,
        maxStake,
        digits,
        sortOrder: body.sortOrder ?? (maxOrder._max.sortOrder ?? 0) + 1,
        isActive: body.isActive ?? true,
        feed,
        feedSymbol: callFeed(feed, body.feedSymbol, symbol),
      },
    });
    await market.reload();
    emitAll('instruments:updated', { action: 'created', symbol: created.symbol });
    return { ok: true, instrument: market.config(created.symbol) ?? created };
  });

  app.put('/admin/instruments/:symbol', async (req, reply) => {
    const { symbol } = req.params as { symbol: string };
    const body = z.object({
      symbol: z.string().trim().min(2).max(32).optional(),
      label: z.string().trim().min(1).max(96).optional(),
      category: z.string().trim().min(1).max(32).optional(),
      mode: z.enum(['OTC', 'LIVE']).optional(),
      basePrice: z.number().positive().optional(),
      payoutRate: z.number().min(0.1).max(0.95).optional(),
      minStake: z.number().positive().optional(),
      maxStake: z.number().positive().optional(),
      digits: z.number().int().min(0).max(6).optional(),
      sortOrder: z.number().int().optional(),
      isActive: z.boolean().optional(),
      feed: z.enum(['sim', 'binance', 'swissquote']).optional(),
      feedSymbol: z.string().trim().max(40).nullable().optional(),
    }).parse(req.body);

    const existing = await prisma.instrument.findUnique({ where: { symbol } });
    if (!existing) return reply.code(404).send({ error: 'NOT_FOUND' });

    const nextSymbol = body.symbol ? normalizeSymbol(body.symbol) : symbol;
    if (nextSymbol !== symbol) {
      const clash = await prisma.instrument.findUnique({ where: { symbol: nextSymbol } });
      if (clash) return reply.code(409).send({ error: 'SYMBOL_EXISTS' });
    }

    const minStake = body.minStake ?? existing.minStake;
    const maxStake = body.maxStake ?? existing.maxStake;
    if (maxStake < minStake) return reply.code(400).send({ error: 'MAX_STAKE_LT_MIN' });

    const data: Record<string, unknown> = {};
    if (body.symbol !== undefined) data.symbol = nextSymbol;
    if (body.label !== undefined) data.label = body.label;
    if (body.category !== undefined) data.category = body.category;
    if (body.mode !== undefined) data.mode = body.mode;
    if (body.basePrice !== undefined) data.basePrice = body.basePrice;
    if (body.payoutRate !== undefined) data.payoutRate = body.payoutRate;
    if (body.minStake !== undefined) data.minStake = body.minStake;
    if (body.maxStake !== undefined) data.maxStake = body.maxStake;
    if (body.digits !== undefined) data.digits = body.digits;
    if (body.sortOrder !== undefined) data.sortOrder = body.sortOrder;
    if (body.isActive !== undefined) data.isActive = body.isActive;

    const currentFeed = normalizeFeed(existing.feed);
    if (body.feed !== undefined || body.feedSymbol !== undefined || nextSymbol !== symbol) {
      const nextFeed = normalizeFeed(body.feed ?? currentFeed);
      data.feed = nextFeed;
      if (body.feedSymbol !== undefined) {
        data.feedSymbol = callFeed(nextFeed, body.feedSymbol, nextSymbol);
      } else if (nextFeed === 'sim') {
        data.feedSymbol = null;
      } else if (currentFeed !== nextFeed) {
        data.feedSymbol = defaultFeedSymbol(nextFeed, nextSymbol);
      } else if (nextSymbol !== symbol && (!existing.feedSymbol || existing.feedSymbol === defaultFeedSymbol(currentFeed, symbol))) {
        data.feedSymbol = defaultFeedSymbol(nextFeed, nextSymbol);
      }
    }

    const updated = await prisma.instrument.update({ where: { symbol }, data });
    await market.reload();
    emitAll('instruments:updated', { action: 'updated', symbol: updated.symbol });
    return { ok: true, instrument: market.config(updated.symbol) ?? updated };
  });

  app.delete('/admin/instruments/:symbol', async (req, reply) => {
    const { symbol } = req.params as { symbol: string };
    const existing = await prisma.instrument.findUnique({ where: { symbol } });
    if (!existing) return reply.code(404).send({ error: 'NOT_FOUND' });
    await prisma.instrument.delete({ where: { symbol } });
    await market.reload();
    emitAll('instruments:updated', { action: 'deleted', symbol });
    return { ok: true };
  });

  /* ---------------- app settings ---------------- */

  app.get('/admin/settings', async () => getAppSettings());

  app.put('/admin/settings', async (req, reply) => {
    const schema = z.object({
      announcement: z.string().max(280).optional(),
      demoStartingBalance: z.number().min(0).max(1_000_000).optional(),
      defaultPayoutRate: z.number().min(0.1).max(0.95).optional(),
      defaultMinStake: z.number().positive().max(1_000_000).optional(),
      defaultMaxStake: z.number().positive().max(1_000_000).optional(),
      socialTradeMarkers: z.boolean().optional(),
      minDeposit: z.number().positive().max(1_000_000).optional(),
      siteName: z.string().trim().min(1).max(60).optional(),
      supportEmail: z.string().trim().email().max(120).optional(),
      tagline: z.string().trim().max(160).optional(),
      accentColor: z.string().trim().max(32).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'INVALID_SETTINGS', issues: parsed.error.flatten().fieldErrors });
    }
    const body = parsed.data;

    const accentColor = body.accentColor !== undefined ? normalizeHex(body.accentColor) : undefined;
    if (accentColor === null) {
      return reply.code(400).send({ error: 'INVALID_ACCENT_COLOR' });
    }

    const current = await getAppSettings();
    const nextMin = body.defaultMinStake ?? current.defaultMinStake;
    const nextMax = body.defaultMaxStake ?? current.defaultMaxStake;
    if (nextMax < nextMin) return reply.code(400).send({ error: 'MAX_STAKE_LT_MIN' });

    const saved = await saveAppSettings({
      ...(body.announcement !== undefined ? { announcement: body.announcement.trim() } : {}),
      ...(body.demoStartingBalance !== undefined ? { demoStartingBalance: body.demoStartingBalance } : {}),
      ...(body.defaultPayoutRate !== undefined ? { defaultPayoutRate: body.defaultPayoutRate } : {}),
      ...(body.defaultMinStake !== undefined ? { defaultMinStake: body.defaultMinStake } : {}),
      ...(body.defaultMaxStake !== undefined ? { defaultMaxStake: body.defaultMaxStake } : {}),
      ...(body.socialTradeMarkers !== undefined ? { socialTradeMarkers: body.socialTradeMarkers } : {}),
      ...(body.minDeposit !== undefined ? { minDeposit: body.minDeposit } : {}),
      ...(body.siteName !== undefined ? { siteName: body.siteName.trim() } : {}),
      ...(body.supportEmail !== undefined ? { supportEmail: body.supportEmail.trim().toLowerCase() } : {}),
      ...(body.tagline !== undefined ? { tagline: body.tagline.trim() } : {}),
      ...(accentColor ? { accentColor } : {}),
    });
    emitAll('site-settings:update', await getPublicSettings());
    return saved;
  });

  app.get('/admin/telegram', async () => {
    const events = await prisma.telegramEvent.findMany({ orderBy: { createdAt: 'desc' }, take: 60 });
    return {
      configured: Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_ADMIN_CHAT_ID),
      events: events.map((e) => ({
        id: e.id, direction: e.direction, kind: e.kind, title: e.title, body: e.body,
        status: e.status, refId: e.refId, createdAt: e.createdAt.toISOString(),
        buttons: e.payload ? JSON.parse(e.payload) : [],
      })),
    };
  });

  app.get('/admin/crypto/invoices', async () => {
    const rows = await prisma.cryptoDepositInvoice.findMany({
      orderBy: { createdAt: 'desc' }, take: 40,
      include: { user: { select: { username: true, email: true } } },
    });
    return rows.map((i) => ({
      id: i.id, user: i.user.username, network: i.network, usd: n(i.usdAmount),
      crypto: n(i.cryptoAmount), address: i.depositAddress, status: i.status,
      txHash: i.txHash, createdAt: i.createdAt.toISOString(),
    }));
  });

  app.post('/admin/sandbox/crypto/:id/confirm', async (req, reply) => {
    if (process.env.NODE_ENV === 'production') return reply.code(403).send({ error: 'SANDBOX_DISABLED' });
    const { id } = req.params as { id: string };
    await settleCryptoInvoice(id, `sandbox_${Date.now().toString(16)}`, 6);
    return { ok: true, note: 'Sandbox confirmation — development only' };
  });


  /* ---------------- payment gateways ---------------- */

  app.get('/admin/gateways', async () => {
    const s = await getGatewaySettings();
    return {
      palpluss: {
        configured: palplussEnabled(s.palpluss),
        keyPreview: maskKey(s.palpluss.apiKey),
        environment: s.palpluss.environment,
        depositRate: s.palpluss.depositRate,
        withdrawRate: s.palpluss.withdrawRate,
        defaultChannelId: s.palpluss.defaultChannelId,
      },
      nowpayments: {
        configured: Boolean(s.nowpayments.apiKey),
        keyPreview: maskKey(s.nowpayments.apiKey),
        ipnConfigured: Boolean(s.nowpayments.ipnSecret),
        coins: s.nowpayments.coins,
      },
      webhookBase: `${(process.env.PUBLIC_URL || 'http://localhost:4000').replace(/\/$/, '')}/api/webhooks`,
    };
  });

  app.put('/admin/gateways/palpluss', async (req, reply) => {
    const body = z.object({
      apiKey: z.string().optional(),
      environment: z.enum(['live', 'sandbox']).optional(),
      depositRate: z.number().positive().max(1000).optional(),
      withdrawRate: z.number().positive().max(1000).optional(),
      defaultChannelId: z.string().nullable().optional(),
    }).parse(req.body);

    const patch: Record<string, unknown> = {};
    if (body.apiKey !== undefined && !body.apiKey.includes('•')) {
      patch.apiKey = body.apiKey.trim(); // no prefix validation — pp_ / pk_ / anything
    }
    if (body.environment !== undefined) patch.environment = body.environment;
    if (body.depositRate !== undefined) patch.depositRate = body.depositRate;
    if (body.withdrawRate !== undefined) patch.withdrawRate = body.withdrawRate;
    if (body.defaultChannelId !== undefined) patch.defaultChannelId = body.defaultChannelId;

    const saved = await savePalPluss(patch);
    return {
      ok: true,
      configured: palplussEnabled(saved),
      keyPreview: maskKey(saved.apiKey),
      environment: saved.environment,
      depositRate: saved.depositRate,
      withdrawRate: saved.withdrawRate,
      defaultChannelId: saved.defaultChannelId,
    };
  });

  const ppCfg = async () => {
    const s = await getGatewaySettings();
    return { apiKey: s.palpluss.apiKey, environment: s.palpluss.environment };
  };

  const ppError = (e: unknown, reply: { code: (n: number) => { send: (b: unknown) => unknown } }) => {
    if (e instanceof PalPlussError) {
      return reply.code(e.status || 502).send({ error: e.code, message: e.message, requestId: e.requestId });
    }
    return reply.code(502).send({ error: 'GATEWAY_ERROR', message: (e as Error).message });
  };

  app.post('/admin/gateways/palpluss/test', async (_req, reply) => {
    try {
      const res = await testConnection(await ppCfg());
      return res;
    } catch (e) { return ppError(e, reply); }
  });

  app.get('/admin/gateways/palpluss/balance', async (_req, reply) => {
    try {
      return { ok: true, ...(await getServiceBalance(await ppCfg())) };
    } catch (e) { return ppError(e, reply); }
  });

  app.post('/admin/gateways/palpluss/topup', async (req, reply) => {
    const body = z.object({ amountKes: z.number().min(1), phone: z.string().min(7) }).parse(req.body);
    try {
      const tx = await topUpServiceWallet(
        await ppCfg(),
        { amountKes: body.amountKes, phone: body.phone, accountReference: 'TOPUP', transactionDesc: 'Wallet top-up' },
        `topup-${Date.now()}`,
      );
      return { ok: true, transactionId: tx.transactionId, status: tx.status, amount: tx.amount };
    } catch (e) { return ppError(e, reply); }
  });

  app.get('/admin/gateways/palpluss/channels', async (_req, reply) => {
    try {
      return { ok: true, items: await listChannels(await ppCfg()) };
    } catch (e) { return ppError(e, reply); }
  });

  app.post('/admin/gateways/palpluss/channels', async (req, reply) => {
    const body = z.object({
      name: z.string().min(1),
      type: z.enum(['PAYBILL', 'TILL_NUMBER', 'SEND_MONEY']),
      shortcode: z.string().min(1),
      accountNumber: z.string().optional(),
      isDefault: z.boolean().optional(),
    }).parse(req.body);
    try {
      const ch = await createChannel(await ppCfg(), body);
      if (ch.isDefault) await savePalPluss({ defaultChannelId: ch.id });
      return { ok: true, channel: ch };
    } catch (e) { return ppError(e, reply); }
  });

  app.patch('/admin/gateways/palpluss/channels/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = z.object({
      name: z.string().optional(),
      accountNumber: z.string().nullable().optional(),
      isDefault: z.boolean().optional(),
    }).parse(req.body);
    try {
      const ch = await updateChannel(await ppCfg(), id, body);
      if (body.isDefault) await savePalPluss({ defaultChannelId: id });
      return { ok: true, channel: ch };
    } catch (e) { return ppError(e, reply); }
  });

  app.delete('/admin/gateways/palpluss/channels/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    try {
      await deleteChannel(await ppCfg(), id);
      const s = await getGatewaySettings();
      if (s.palpluss.defaultChannelId === id) await savePalPluss({ defaultChannelId: null });
      return { ok: true };
    } catch (e) { return ppError(e, reply); }
  });

  app.put('/admin/gateways/nowpayments', async (req) => {
    const body = z.object({
      apiKey: z.string().optional(),
      ipnSecret: z.string().optional(),
      coins: z.array(z.string()).optional(),
    }).parse(req.body);

    const patch: Record<string, unknown> = {};
    if (body.apiKey !== undefined && !body.apiKey.includes('•')) patch.apiKey = body.apiKey.trim();
    if (body.ipnSecret !== undefined && !body.ipnSecret.includes('•')) patch.ipnSecret = body.ipnSecret.trim();
    if (body.coins !== undefined) patch.coins = body.coins;

    const saved = await saveNowPayments(patch);
    return {
      ok: true,
      configured: Boolean(saved.apiKey),
      keyPreview: maskKey(saved.apiKey),
      ipnConfigured: Boolean(saved.ipnSecret),
      coins: saved.coins,
    };
  });

  app.post('/admin/gateways/nowpayments/test', async (_req, reply) => {
    const s = await getGatewaySettings();
    if (!s.nowpayments.apiKey) {
      return reply.code(400).send({ error: 'NO_API_KEY', message: 'Add a NOWPayments API key first.' });
    }
    try {
      const started = Date.now();
      const res = await getApiStatus({ apiKey: s.nowpayments.apiKey, ipnSecret: s.nowpayments.ipnSecret });
      return { ok: true, latencyMs: Date.now() - started, message: res.message };
    } catch (e) {
      if (e instanceof NowPaymentsError) return reply.code(e.status || 502).send({ error: 'NOWPAYMENTS_ERROR', message: e.message });
      return reply.code(502).send({ error: 'GATEWAY_ERROR', message: (e as Error).message });
    }
  });

  app.post('/admin/broadcast', async (req) => {
    const { title, body } = z.object({ title: z.string().min(1), body: z.string().min(1) }).parse(req.body);
    // Same path as every other alert: mirror in-app, and send to Telegram when configured.
    const ev = await pushTelegramEvent({ kind: 'SYSTEM', title: `📡 ${title}`, body, status: 'BROADCAST' });
    emitAdmin('admin:notice', { title, body, at: Date.now() });
    const delivered = Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_ADMIN_CHAT_ID);
    return { ok: true, eventId: ev.id, delivered };
  });

  /* ---------------- bot management ---------------- */

  const parseStrategyIds = (raw: string): string[] => {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch { return []; }
  };

  const parseConfigJson = (raw: string): Record<string, unknown> => {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
    } catch { return {}; }
  };

  const validateSymbol = (symbol: string) => {
    const cfg = market.config(symbol);
    return Boolean(cfg);
  };

  const botSettingsPayload = (s: Awaited<ReturnType<typeof getAppSettings>>) => ({
    autoBotsEnabled: s.botAutoEnabled,
    copyTradingEnabled: s.botCopyEnabled,
    aiTraderEnabled: s.botAiTraderEnabled,
    defaultStake: s.botDefaultStake,
    maxStake: s.botMaxStake,
    minFrequencySeconds: s.botMinFrequencySeconds,
    maxFrequencySeconds: s.botMaxFrequencySeconds,
    aiTraderTargetWinRate: s.botAiTraderWinRate,
    // Backwards-compatible alias used by earlier admin clients.
    aiTraderSimulatedWinRate: s.botAiTraderWinRate,
  });

  app.get('/admin/bots/settings', async () => botSettingsPayload(await getAppSettings()));

  app.put('/admin/bots/settings', async (req, reply) => {
    const schema = z.object({
      autoBotsEnabled: z.boolean().optional(),
      copyTradingEnabled: z.boolean().optional(),
      aiTraderEnabled: z.boolean().optional(),
      defaultStake: z.number().positive().max(1_000_000).optional(),
      maxStake: z.number().positive().max(1_000_000).optional(),
      minFrequencySeconds: z.number().int().min(1).max(86_400).optional(),
      maxFrequencySeconds: z.number().int().min(1).max(86_400).optional(),
      aiTraderTargetWinRate: z.number().min(0).max(100).nullable().optional(),
      aiTraderSimulatedWinRate: z.number().min(0).max(100).nullable().optional(),
    });
    const parsedBody = schema.safeParse(req.body);
    if (!parsedBody.success) {
      return reply.code(400).send({ error: 'INVALID_SETTINGS', issues: parsedBody.error.flatten().fieldErrors });
    }
    const body = parsedBody.data;
    const current = await getAppSettings();
    const nextDefault = body.defaultStake ?? current.botDefaultStake;
    const nextMax = body.maxStake ?? current.botMaxStake;
    if (nextMax < nextDefault) return reply.code(400).send({ error: 'MAX_STAKE_LT_DEFAULT' });
    const nextMinFreq = body.minFrequencySeconds ?? current.botMinFrequencySeconds;
    const nextMaxFreq = body.maxFrequencySeconds ?? current.botMaxFrequencySeconds;
    if (nextMaxFreq < nextMinFreq) return reply.code(400).send({ error: 'MAX_FREQ_LT_MIN' });

    const saved = await saveAppSettings({
      ...(body.autoBotsEnabled !== undefined ? { botAutoEnabled: body.autoBotsEnabled } : {}),
      ...(body.copyTradingEnabled !== undefined ? { botCopyEnabled: body.copyTradingEnabled } : {}),
      ...(body.aiTraderEnabled !== undefined ? { botAiTraderEnabled: body.aiTraderEnabled } : {}),
      ...(body.defaultStake !== undefined ? { botDefaultStake: body.defaultStake } : {}),
      ...(body.maxStake !== undefined ? { botMaxStake: body.maxStake } : {}),
      ...(body.minFrequencySeconds !== undefined ? { botMinFrequencySeconds: body.minFrequencySeconds } : {}),
      ...(body.maxFrequencySeconds !== undefined ? { botMaxFrequencySeconds: body.maxFrequencySeconds } : {}),
      ...((body.aiTraderTargetWinRate !== undefined || body.aiTraderSimulatedWinRate !== undefined)
        ? { botAiTraderWinRate: body.aiTraderTargetWinRate !== undefined ? body.aiTraderTargetWinRate : body.aiTraderSimulatedWinRate ?? null }
        : {}),
    });
    return botSettingsPayload(saved);
  });

  app.get('/admin/bots/strategies', async () => {
    const strategies = await prisma.aiStrategy.findMany({
      orderBy: [{ isCustom: 'asc' }, { name: 'asc' }],
    });
    const names = strategies.map((st) => st.name);
    const [configs, tradeGroups, totalTradeGroups, lastTradeGroups] = await Promise.all([
      prisma.autoTradeConfig.findMany({ where: { isRunning: true }, select: { activeStrategies: true } }),
      prisma.trade.groupBy({
        by: ['strategy', 'status'],
        where: { triggeredBy: 'AUTO_BOT', status: { in: ['WON', 'LOST'] }, strategy: { in: names } },
        _count: { _all: true },
        _sum: { pnl: true },
      }),
      prisma.trade.groupBy({
        by: ['strategy'],
        where: { triggeredBy: 'AUTO_BOT', strategy: { in: names } },
        _count: { _all: true },
      }),
      prisma.trade.groupBy({
        by: ['strategy'],
        where: { triggeredBy: 'AUTO_BOT', strategy: { in: names } },
        _max: { createdAt: true },
      }),
    ]);
    const parsedConfigs = configs.map((c) => parseStrategyIds(c.activeStrategies));
    const winMap = new Map<string, { wins: number; settled: number; pnl: number }>();
    for (const g of tradeGroups) {
      if (!g.strategy) continue;
      const cur = winMap.get(g.strategy) ?? { wins: 0, settled: 0, pnl: 0 };
      cur.settled += g._count._all;
      if (g.status === 'WON') cur.wins += g._count._all;
      cur.pnl += n(g._sum.pnl ?? 0);
      winMap.set(g.strategy, cur);
    }
    const lastMap = new Map(lastTradeGroups.map((g) => [g.strategy, g._max.createdAt]));
    const totalTradesMap = new Map(totalTradeGroups.map((g) => [g.strategy, g._count._all]));

    return strategies.map((st) => {
      const cfg = parseConfigJson(st.configJson);
      const stats = winMap.get(st.name) ?? { wins: 0, settled: 0, pnl: 0 };
      const usersRunning = parsedConfigs.filter((ids) => ids.includes(st.id) || ids.includes(st.name)).length;
      return {
        id: st.id, name: st.name, description: st.description,
        winRate: st.winRate, targetWinRate: st.simulatedWinRate,
        simulatedWinRate: st.simulatedWinRate,
        targetYield: st.targetYield, riskLevel: st.riskLevel,
        isActive: st.isActive, isCustom: st.isCustom,
        createdByUserId: st.createdByUserId,
        configJson: st.configJson,
        config: {
          symbol: typeof cfg.symbol === 'string' ? cfg.symbol : 'EUR/USD',
          duration: typeof cfg.duration === 'number' ? cfg.duration : 15,
          frequency: typeof cfg.frequency === 'number' ? cfg.frequency : 30,
          maxConcurrent: typeof cfg.maxConcurrent === 'number' ? cfg.maxConcurrent : 1,
        },
        createdAt: st.createdAt.toISOString(),
        updatedAt: st.updatedAt.toISOString(),
        stats: {
          usersRunning,
          trades: totalTradesMap.get(st.name) ?? 0,
          settled: stats.settled,
          wins: stats.wins,
          actualWinRate: stats.settled ? Number(((stats.wins / stats.settled) * 100).toFixed(1)) : 0,
          totalPnl: Number(stats.pnl.toFixed(2)),
          lastTradeAt: lastMap.get(st.name)?.toISOString() ?? null,
        },
      };
    });
  });

  const strategySchema = z.object({
    name: z.string().trim().min(2).max(60),
    description: z.string().trim().max(400).default(''),
    winRate: z.number().min(0).max(100),
    targetWinRate: z.number().min(0).max(100).nullable().optional(),
    simulatedWinRate: z.number().min(0).max(100).nullable().optional(),
    targetYield: z.number().min(-100).max(1000),
    riskLevel: z.number().int().min(1).max(5).default(3),
    isActive: z.boolean().default(true),
    symbol: z.string().trim().min(2).max(40).default('EUR/USD'),
    duration: z.number().int().min(5).max(3600).default(15),
    frequency: z.number().int().min(1).max(86400).default(30),
    maxConcurrent: z.number().int().min(1).max(20).default(1),
  });

  app.post('/admin/bots/strategies', async (req, reply) => {
    const parsed = strategySchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_STRATEGY', issues: parsed.error.flatten().fieldErrors });
    const body = parsed.data;
    if (!validateSymbol(body.symbol)) return reply.code(400).send({ error: 'UNKNOWN_SYMBOL' });
    const exists = await prisma.aiStrategy.findUnique({ where: { name: body.name } });
    if (exists) return reply.code(409).send({ error: 'NAME_TAKEN' });
    const targetWinRate = body.targetWinRate !== undefined ? body.targetWinRate : (body.simulatedWinRate ?? null);

    const created = await prisma.aiStrategy.create({
      data: {
        id: `strat_admin_${crypto.randomUUID().slice(0, 8)}`,
        name: body.name,
        description: body.description || 'Admin-created bot strategy',
        winRate: body.winRate,
        simulatedWinRate: targetWinRate,
        targetYield: body.targetYield,
        riskLevel: body.riskLevel,
        isActive: body.isActive,
        isCustom: true,
        createdByUserId: req.user!.id,
        configJson: JSON.stringify({
          symbol: body.symbol,
          duration: body.duration,
          frequency: body.frequency,
          maxConcurrent: body.maxConcurrent,
        }),
      },
    });
    emitAll('bots:updated', { action: 'strategy-created', id: created.id });
    return { ok: true, id: created.id };
  });

  app.put('/admin/bots/strategies/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const existing = await prisma.aiStrategy.findUnique({ where: { id } });
    if (!existing) return reply.code(404).send({ error: 'NOT_FOUND' });
    const parsed = strategySchema.partial().safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_STRATEGY', issues: parsed.error.flatten().fieldErrors });
    const body = parsed.data;
    if (body.name && body.name !== existing.name) {
      const clash = await prisma.aiStrategy.findUnique({ where: { name: body.name } });
      if (clash) return reply.code(409).send({ error: 'NAME_TAKEN' });
    }
    if (body.symbol !== undefined && !validateSymbol(body.symbol)) {
      return reply.code(400).send({ error: 'UNKNOWN_SYMBOL' });
    }
    const currentCfg = parseConfigJson(existing.configJson);
    const nextCfg = {
      ...currentCfg,
      ...(body.symbol !== undefined ? { symbol: body.symbol } : {}),
      ...(body.duration !== undefined ? { duration: body.duration } : {}),
      ...(body.frequency !== undefined ? { frequency: body.frequency } : {}),
      ...(body.maxConcurrent !== undefined ? { maxConcurrent: body.maxConcurrent } : {}),
    };
    const updated = await prisma.aiStrategy.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.winRate !== undefined ? { winRate: body.winRate } : {}),
        ...((body.targetWinRate !== undefined || body.simulatedWinRate !== undefined)
          ? { simulatedWinRate: body.targetWinRate !== undefined ? body.targetWinRate : body.simulatedWinRate ?? null }
          : {}),
        ...(body.targetYield !== undefined ? { targetYield: body.targetYield } : {}),
        ...(body.riskLevel !== undefined ? { riskLevel: body.riskLevel } : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        configJson: JSON.stringify(nextCfg),
      },
    });
    // Keep strategy name references in sync when a strategy is renamed.
    if (body.name && body.name !== existing.name) {
      const configs = await prisma.autoTradeConfig.findMany();
      for (const cfg of configs) {
        const ids = parseStrategyIds(cfg.activeStrategies);
        if (ids.includes(existing.id) || ids.includes(existing.name)) {
          const nextIds = ids.map((v) => (v === existing.name ? body.name! : v));
          await prisma.autoTradeConfig.update({ where: { userId: cfg.userId }, data: { activeStrategies: JSON.stringify(nextIds) } });
        }
      }
    }
    emitAll('bots:updated', { action: 'strategy-updated', id });
    return { ok: true, id: updated.id };
  });

  app.delete('/admin/bots/strategies/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const existing = await prisma.aiStrategy.findUnique({ where: { id } });
    if (!existing) return reply.code(404).send({ error: 'NOT_FOUND' });
    if (!existing.isCustom) return reply.code(400).send({ error: 'BUILTIN_STRATEGY' });
    await prisma.aiStrategy.delete({ where: { id } });
    const configs = await prisma.autoTradeConfig.findMany();
    for (const cfg of configs) {
      const ids = parseStrategyIds(cfg.activeStrategies);
      if (ids.includes(id) || ids.includes(existing.name)) {
        const nextIds = ids.filter((v) => v !== id && v !== existing.name);
        await prisma.autoTradeConfig.update({
          where: { userId: cfg.userId },
          data: { activeStrategies: JSON.stringify(nextIds), ...(nextIds.length === 0 ? { isRunning: false } : {}) },
        });
      }
    }
    emitAll('bots:updated', { action: 'strategy-deleted', id });
    return { ok: true };
  });

  const copyTraderSchema = z.object({
    name: z.string().trim().min(2).max(60).optional(),
    flag: z.string().trim().max(8).optional(),
    strategy: z.string().trim().min(2).max(80).optional(),
    pairs: z.string().trim().min(2).max(160).optional(),
    risk: z.enum(['Low', 'Medium', 'High']).optional(),
    winRate: z.number().min(0).max(100).optional(),
    targetWinRate: z.number().min(0).max(100).nullable().optional(),
    simulatedWinRate: z.number().min(0).max(100).nullable().optional(),
    profit: z.number().min(-100).max(1000).optional(),
    trades: z.number().int().min(0).max(1_000_000).optional(),
    drawdown: z.number().min(0).max(100).optional(),
    followers: z.number().int().min(0).max(10_000_000).optional(),
    lastTradeMins: z.number().int().min(0).max(1_000_000).optional(),
    verified: z.boolean().optional(),
    isActive: z.boolean().optional(),
    sortOrder: z.number().int().optional(),
  });

  app.get('/admin/bots/copy-traders', async () => {
    const traders = await prisma.copyTrader.findMany({
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      include: { _count: { select: { subscriptions: true } } },
    });
    const names = traders.map((t) => t.name);
    const [tradeGroups, subGroups] = await Promise.all([
      prisma.trade.groupBy({
        by: ['strategy', 'status'],
        where: { triggeredBy: 'COPY_TRADE', status: { in: ['WON', 'LOST'] }, strategy: { in: names } },
        _count: { _all: true },
        _sum: { pnl: true },
      }),
      prisma.userCopySubscription.groupBy({
        by: ['traderId'], where: { active: true },
        _count: { _all: true },
      }),
    ]);
    const statsMap = new Map<string, { wins: number; settled: number; pnl: number }>();
    for (const g of tradeGroups) {
      if (!g.strategy) continue;
      const cur = statsMap.get(g.strategy) ?? { wins: 0, settled: 0, pnl: 0 };
      cur.settled += g._count._all;
      if (g.status === 'WON') cur.wins += g._count._all;
      cur.pnl += n(g._sum.pnl ?? 0);
      statsMap.set(g.strategy, cur);
    }
    const subCountMap = new Map(subGroups.map((g) => [g.traderId, g._count._all]));
    return traders.map((t) => {
      const live = statsMap.get(t.name) ?? { wins: 0, settled: 0, pnl: 0 };
      return {
        id: t.id, name: t.name, flag: t.flag, strategy: t.strategy, pairs: t.pairs,
        risk: t.risk, winRate: t.winRate, targetWinRate: t.simulatedWinRate,
        simulatedWinRate: t.simulatedWinRate,
        profit: t.profit, trades: t.trades, drawdown: t.drawdown, followers: t.followers,
        lastTradeMins: t.lastTradeMins, verified: t.verified, isActive: t.isActive,
        sortOrder: t.sortOrder, createdAt: t.createdAt.toISOString(),
        activeSubscribers: subCountMap.get(t.id) ?? 0,
        totalSubscribers: t._count.subscriptions,
        stats: {
          settled: live.settled,
          wins: live.wins,
          actualWinRate: live.settled ? Number(((live.wins / live.settled) * 100).toFixed(1)) : 0,
          totalPnl: Number(live.pnl.toFixed(2)),
        },
      };
    });
  });

  app.post('/admin/bots/copy-traders', async (req, reply) => {
    const parsed = z.object({
      name: z.string().trim().min(2).max(60),
      flag: z.string().trim().max(8).default('🌍'),
      strategy: z.string().trim().min(2).max(80).default('Copy Strategy'),
      pairs: z.string().trim().min(2).max(160).default('EUR/USD'),
      risk: z.enum(['Low', 'Medium', 'High']).default('Medium'),
      winRate: z.number().min(0).max(100).default(75),
      targetWinRate: z.number().min(0).max(100).nullable().optional(),
      simulatedWinRate: z.number().min(0).max(100).nullable().optional(),
      profit: z.number().min(-100).max(1000).default(0),
      trades: z.number().int().min(0).default(0),
      drawdown: z.number().min(0).max(100).default(0),
      followers: z.number().int().min(0).default(0),
      lastTradeMins: z.number().int().min(0).default(15),
      verified: z.boolean().default(true),
      isActive: z.boolean().default(true),
      sortOrder: z.number().int().default(0),
    }).safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_TRADER', issues: parsed.error.flatten().fieldErrors });
    const targetWinRate = parsed.data.targetWinRate !== undefined
      ? parsed.data.targetWinRate
      : (parsed.data.simulatedWinRate ?? null);
    const { targetWinRate: _ignoredTarget, simulatedWinRate: _ignoredSim, ...copyRest } = parsed.data;
    const created = await prisma.copyTrader.create({
      data: { ...copyRest, simulatedWinRate: targetWinRate },
    });
    return { ok: true, id: created.id };
  });

  app.put('/admin/bots/copy-traders/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const existing = await prisma.copyTrader.findUnique({ where: { id } });
    if (!existing) return reply.code(404).send({ error: 'NOT_FOUND' });
    const parsed = copyTraderSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_TRADER', issues: parsed.error.flatten().fieldErrors });
    const { targetWinRate, simulatedWinRate, ...copyRest } = parsed.data;
    const hasTarget = targetWinRate !== undefined || simulatedWinRate !== undefined;
    const targetValue = targetWinRate !== undefined ? targetWinRate : (simulatedWinRate ?? null);
    const updated = await prisma.copyTrader.update({
      where: { id },
      data: { ...copyRest, ...(hasTarget ? { simulatedWinRate: targetValue } : {}) },
    });
    return { ok: true, id: updated.id };
  });

  app.delete('/admin/bots/copy-traders/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const existing = await prisma.copyTrader.findUnique({ where: { id } });
    if (!existing) return reply.code(404).send({ error: 'NOT_FOUND' });
    await prisma.copyTrader.delete({ where: { id } });
    return { ok: true };
  });

  app.get('/admin/bots/sessions', async () => {
    const [autoConfigs, aiStates, copySubs, settings] = await Promise.all([
      prisma.autoTradeConfig.findMany({
        where: { isRunning: true },
        include: { user: { select: { id: true, username: true, email: true, frozen: true, preferredAccountType: true, suspendedUntil: true } } },
      }),
      prisma.aiTraderState.findMany({
        where: { active: true },
        include: { user: { select: { id: true, username: true, email: true, frozen: true, preferredAccountType: true, suspendedUntil: true } } },
      }),
      prisma.userCopySubscription.findMany({
        where: { active: true, trader: { isActive: true } },
        include: {
          trader: { select: { name: true, pairs: true, risk: true } },
          user: { select: { id: true, username: true, email: true, frozen: true, preferredAccountType: true, suspendedUntil: true } },
        },
      }),
      getAppSettings(),
    ]);

    const strategies = await prisma.aiStrategy.findMany({ select: { id: true, name: true, isActive: true, configJson: true } });
    const strategyById = new Map(strategies.map((st) => [st.id, st]));
    const strategyByName = new Map(strategies.map((st) => [st.name, st]));

    type SessionAcc = {
      userId: string; username: string; email: string;
      suspended: boolean; accountType: string;
      sources: string[]; strategies: string[]; stakes: number[];
      auto: null | { strategy: string; stake: number; accountType: string; frequencySeconds: number; riskLevel: number; activeStrategies: string[] };
      ai: null | { strategy: string; stake: number; accountType: string; symbol: string; indicator: string | null };
      copy: null | { traders: string[]; stake: number; accountType: string };
    };
    const sessions = new Map<string, SessionAcc>();
    const ensure = (u: { id: string; username: string; email: string; frozen: boolean; preferredAccountType: string; suspendedUntil: Date | null }) => {
      let acc = sessions.get(u.id);
      if (!acc) {
        acc = {
          userId: u.id, username: u.username, email: u.email,
          suspended: suspensionActive(u),
          accountType: u.preferredAccountType === 'demo' ? 'demo' : 'real',
          sources: [], strategies: [], stakes: [],
          auto: null, ai: null, copy: null,
        };
        sessions.set(u.id, acc);
      }
      return acc;
    };

    for (const cfg of autoConfigs) {
      const acc = ensure(cfg.user);
      const ids = parseStrategyIds(cfg.activeStrategies);
      const st = ids.length ? (strategyById.get(ids[0]) ?? strategyByName.get(ids[0])) : undefined;
      const cfgJson = parseConfigJson(st?.configJson ?? '{}');
      const rawStake = n(cfg.fixedAmount) > 0 ? n(cfg.fixedAmount) : settings.botDefaultStake;
      const stake = Math.min(rawStake, settings.botMaxStake);
      const name = st?.name ?? (ids[0] || 'No strategy selected');
      acc.sources.push('AUTO_BOT');
      acc.strategies.push(name);
      acc.stakes.push(stake);
      acc.auto = {
        strategy: name,
        stake,
        accountType: cfg.user.preferredAccountType === 'demo' ? 'demo' : 'real',
        frequencySeconds: Math.min(settings.botMaxFrequencySeconds, Math.max(settings.botMinFrequencySeconds, cfg.frequencySeconds)),
        riskLevel: cfg.riskLevel,
        activeStrategies: ids.map((v) => (strategyById.get(v) ?? strategyByName.get(v))?.name ?? v),
      };
      void cfgJson;
    }

    for (const state of aiStates) {
      const acc = ensure(state.user);
      const rawStake = n(state.amount);
      const stake = Math.min(rawStake, settings.botMaxStake);
      acc.sources.push('AI_TRADER');
      acc.strategies.push(`AI Trader · ${state.indicator ?? state.symbol}`);
      acc.stakes.push(stake);
      acc.ai = {
        strategy: state.indicator ? `AI Trader (${state.indicator})` : `AI Trader (${state.symbol})`,
        stake,
        accountType: state.accountType === 'demo' ? 'demo' : 'real',
        symbol: state.symbol,
        indicator: state.indicator,
      };
    }

    for (const sub of copySubs) {
      const acc = ensure(sub.user);
      if (!acc.copy) {
        acc.copy = {
          traders: [],
          stake: Math.min(10, settings.botMaxStake),
          accountType: sub.user.preferredAccountType === 'demo' ? 'demo' : 'real',
        };
        acc.sources.push('COPY_TRADE');
        acc.stakes.push(acc.copy.stake);
      }
      acc.copy.traders.push(sub.trader.name);
      acc.strategies.push(`Copy · ${sub.trader.name}`);
    }

    const ids = [...sessions.keys()];
    if (!ids.length) return [];

    const [recentTrades, settledTrades] = await Promise.all([
      prisma.trade.findMany({
        where: { userId: { in: ids }, triggeredBy: { in: ['AUTO_BOT', 'AI_TRADER', 'COPY_TRADE'] } },
        orderBy: { createdAt: 'desc' },
        take: Math.max(200, ids.length * 8),
      }),
      prisma.trade.findMany({
        where: {
          userId: { in: ids },
          triggeredBy: { in: ['AUTO_BOT', 'AI_TRADER', 'COPY_TRADE'] },
          status: { in: ['WON', 'LOST'] },
        },
        select: { userId: true, status: true, pnl: true },
      }),
    ]);
    const recentByUser = new Map<string, typeof recentTrades>();
    for (const t of recentTrades) {
      const list = recentByUser.get(t.userId) ?? [];
      if (list.length < 6) list.push(t);
      recentByUser.set(t.userId, list);
    }
    const statsByUser = new Map<string, { settled: number; wins: number; pnl: number }>();
    for (const t of settledTrades) {
      const cur = statsByUser.get(t.userId) ?? { settled: 0, wins: 0, pnl: 0 };
      cur.settled += 1;
      if (t.status === 'WON') cur.wins += 1;
      cur.pnl += n(t.pnl);
      statsByUser.set(t.userId, cur);
    }

    return [...sessions.values()].map((acc) => {
      const stats = statsByUser.get(acc.userId) ?? { settled: 0, wins: 0, pnl: 0 };
      return {
        userId: acc.userId,
        username: acc.username,
        email: acc.email,
        suspended: acc.suspended,
        sources: acc.sources,
        strategies: acc.strategies,
        stake: Math.max(...acc.stakes, 0),
        accountType: acc.auto?.accountType ?? acc.ai?.accountType ?? acc.copy?.accountType ?? acc.accountType,
        auto: acc.auto,
        ai: acc.ai,
        copy: acc.copy,
        stats: {
          settled: stats.settled,
          wins: stats.wins,
          losses: stats.settled - stats.wins,
          winRate: stats.settled ? Number(((stats.wins / stats.settled) * 100).toFixed(1)) : 0,
          pnl: Number(stats.pnl.toFixed(2)),
        },
        recentTrades: (recentByUser.get(acc.userId) ?? []).map((t) => ({
          id: t.id, symbol: t.symbol, direction: t.direction, stake: n(t.stake),
          pnl: t.pnl === null ? null : n(t.pnl), status: t.status,
          triggeredBy: t.triggeredBy, strategy: t.strategy,
          accountType: t.accountType, createdAt: t.createdAt.toISOString(),
        })),
      };
    }).sort((a, b) => b.stats.settled - a.stats.settled);
  });

  app.post('/admin/bots/sessions/:userId/stop', async (req, reply) => {
    const { userId } = req.params as { userId: string };
    const parsedBody = z.object({ scope: z.enum(['all', 'auto', 'ai', 'copy']).default('all') }).safeParse(req.body ?? {});
    if (!parsedBody.success) return reply.code(400).send({ error: 'INVALID_INPUT' });
    const scope = parsedBody.data.scope;
    const target = await prisma.profile.findUnique({ where: { id: userId }, select: { id: true, username: true } });
    if (!target) return reply.code(404).send({ error: 'NOT_FOUND' });

    const stopped: string[] = [];
    if (scope === 'all' || scope === 'auto') {
      const res = await prisma.autoTradeConfig.updateMany({ where: { userId }, data: { isRunning: false } });
      if (res.count) stopped.push('auto');
    }
    if (scope === 'all' || scope === 'ai') {
      const res = await prisma.aiTraderState.updateMany({
        where: { userId }, data: { active: false, indicator: null, lastAnalyzedAt: null },
      });
      if (res.count) stopped.push('ai');
    }
    if (scope === 'all' || scope === 'copy') {
      const res = await prisma.userCopySubscription.updateMany({ where: { userId, active: true }, data: { active: false } });
      if (res.count) stopped.push('copy');
    }
    emitUser(userId, 'bots:stopped', { scope, at: Date.now() });
    pushTelegramEvent({
      kind: 'SYSTEM', title: `Bots stopped for ${target.username}`, status: 'ADMIN', refId: userId,
      body: `Scope: ${scope} · by ${req.user!.username}`,
    }).catch(() => null);
    return { ok: true, scope, stopped };
  });
}
