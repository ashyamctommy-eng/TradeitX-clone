import { prisma } from './db.js';
import { D, n, lockFunds, adjustBalance, getBalances } from './money.js';
import { market } from './market.js';
import { emitUser, getAiSubscribers } from './realtime.js';
import { getAppSettings } from './services/appSettings.js';
import { suspensionActive } from './services/accountStatus.js';

const lastAuto = new Map<string, number>();

/* ---------------- AI telemetry ---------------- */

export type TelemetryLog = { ts: number; level: 'info' | 'trade' | 'win' | 'loss' | 'warn'; msg: string };
const telemetryLogs = new Map<string, TelemetryLog[]>();

export function pushTelemetryLog(userId: string, level: TelemetryLog['level'], msg: string) {
  const list = telemetryLogs.get(userId) ?? [];
  list.push({ ts: Date.now(), level, msg });
  if (list.length > 60) list.splice(0, list.length - 60);
  telemetryLogs.set(userId, list);
}

async function resolveStrategy(cfg: { activeStrategies: string }) {
  const ids: string[] = (() => {
    try { const p = JSON.parse(cfg.activeStrategies); return Array.isArray(p) ? p : []; } catch { return []; }
  })();
  if (ids.length) {
    const chosen = await prisma.aiStrategy.findFirst({ where: { id: ids[0] } });
    if (chosen) return chosen;
    const byName = await prisma.aiStrategy.findFirst({ where: { name: ids[0] } });
    if (byName) return byName;
  }
  return prisma.aiStrategy.findFirst({ where: { isActive: true }, orderBy: { name: 'asc' } });
}

async function buildTelemetry(userId: string) {
  const cfg = await prisma.autoTradeConfig.findUnique({ where: { userId } });
  if (!cfg) return null;
  const strategy = await resolveStrategy(cfg);
  let config: Record<string, unknown> = {};
  try { config = JSON.parse(strategy?.configJson || '{}'); } catch { config = {}; }
  const symbol = typeof config.symbol === 'string' ? config.symbol : 'EUR/USD';

  const [settled, wins, agg, botTrades] = await Promise.all([
    prisma.trade.count({ where: { userId, triggeredBy: 'AUTO_BOT', status: { in: ['WON', 'LOST'] } } }),
    prisma.trade.count({ where: { userId, triggeredBy: 'AUTO_BOT', status: 'WON' } }),
    prisma.trade.aggregate({ where: { userId, triggeredBy: 'AUTO_BOT', status: { in: ['WON', 'LOST'] } }, _sum: { pnl: true } }),
    prisma.trade.count({ where: { userId, triggeredBy: 'AUTO_BOT' } }),
  ]);

  return {
    ts: Date.now(),
    running: cfg.isRunning,
    strategy: strategy
      ? { id: strategy.id, name: strategy.name, winRate: strategy.winRate, targetYield: strategy.targetYield, riskLevel: strategy.riskLevel }
      : null,
    symbol,
    signal: signalSnapshot(symbol),
    stats: {
      winRate: settled ? Number(((wins / settled) * 100).toFixed(1)) : 0,
      pnl: Number(n(agg._sum.pnl ?? 0).toFixed(2)),
      settled,
      botTrades,
      frequency: cfg.frequencySeconds,
      stake: n(cfg.fixedAmount),
    },
    logs: (telemetryLogs.get(userId) ?? []).slice(-14),
  };
}

export async function emitTelemetry(userId: string) {
  const payload = await buildTelemetry(userId);
  if (payload) emitUser(userId, 'ai:telemetry', payload);
}
const lastCopy = new Map<string, number>();

export type OpenTradeInput = {
  userId: string;
  accountType: 'real' | 'demo';
  symbol: string;
  direction: 'BUY' | 'SELL';
  stake: number;
  durationSeconds: number;
  triggeredBy?: 'MANUAL' | 'AUTO_BOT' | 'COPY_TRADE' | 'AI_TRADER';
  strategy?: string;
};

export async function openTrade(input: OpenTradeInput) {
  const cfg = market.config(input.symbol);
  if (!cfg || !cfg.isActive) throw new Error('INSTRUMENT_INACTIVE');
  if (input.stake < cfg.minStake) throw new Error(`MIN_STAKE_${cfg.minStake}`);
  if (input.stake > cfg.maxStake) throw new Error(`MAX_STAKE_${cfg.maxStake}`);

  await lockFunds(input.userId, input.accountType, input.stake);

  const entry = market.price(input.symbol);
  const trade = await prisma.trade.create({
    data: {
      userId: input.userId,
      accountType: input.accountType,
      symbol: input.symbol,
      mode: cfg.mode,
      direction: input.direction,
      stake: D(input.stake),
      durationSeconds: input.durationSeconds,
      payoutRate: cfg.payoutRate,
      entryPrice: entry,
      triggeredBy: input.triggeredBy ?? 'MANUAL',
      strategy: input.strategy,
      status: 'OPEN',
      expiresAt: new Date(Date.now() + input.durationSeconds * 1000),
    },
  });

  emitUser(input.userId, 'balance:update', await getBalances(input.userId));
  emitUser(input.userId, 'trade:open', serializeTrade(trade));

  if (input.triggeredBy === 'AUTO_BOT') {
    pushTelemetryLog(input.userId, 'trade',
      `${input.direction} ${input.symbol} · $${input.stake.toFixed(2)} · ${input.strategy ?? 'bot'} · ${input.durationSeconds}s`);
    emitTelemetry(input.userId).catch(() => null);
  }
  return trade;
}

export function serializeTrade(t: {
  id: string; symbol: string; mode: string; direction: string; stake: unknown; durationSeconds: number;
  payoutRate: number; entryPrice: number; exitPrice: number | null; pnl: unknown; status: string;
  triggeredBy: string; strategy: string | null; createdAt: Date; expiresAt: Date; accountType: string;
}) {
  return {
    id: t.id, symbol: t.symbol, mode: t.mode, direction: t.direction, stake: n(t.stake as never),
    durationSeconds: t.durationSeconds, payoutRate: t.payoutRate, entryPrice: t.entryPrice,
    exitPrice: t.exitPrice, pnl: t.pnl === null || t.pnl === undefined ? null : n(t.pnl as never),
    status: t.status, triggeredBy: t.triggeredBy, strategy: t.strategy,
    accountType: t.accountType,
    createdAt: t.createdAt.toISOString(), expiresAt: t.expiresAt.toISOString(),
  };
}

async function simulatedWinRateFor(trade: {
  triggeredBy: string;
  strategy: string | null;
}): Promise<number | null> {
  if (trade.triggeredBy === 'AUTO_BOT') {
    if (!trade.strategy) return null;
    const row = await prisma.aiStrategy.findFirst({ where: { name: trade.strategy }, select: { simulatedWinRate: true } });
    return row?.simulatedWinRate ?? null;
  }
  if (trade.triggeredBy === 'COPY_TRADE') {
    if (!trade.strategy) return null;
    const row = await prisma.copyTrader.findFirst({ where: { name: trade.strategy }, select: { simulatedWinRate: true } });
    return row?.simulatedWinRate ?? null;
  }
  if (trade.triggeredBy === 'AI_TRADER') {
    const settings = await getAppSettings();
    return settings.botAiTraderWinRate;
  }
  return null;
}

let settling = false;

async function settleDueTrades() {
  // Never let two settlement passes overlap: a second pass could read trades
  // that the first is still settling and double-credit the balance.
  if (settling) return;
  settling = true;
  try {
    await settleDueTradesInner();
  } finally {
    settling = false;
  }
}

async function settleDueTradesInner() {
  const due = await prisma.trade.findMany({
    where: { status: 'OPEN', expiresAt: { lte: new Date() } },
    take: 100,
  });

  for (const trade of due) {
    // If an admin deleted the instrument while a trade was open, settle at entry.
    let exit = market.price(trade.symbol) || trade.entryPrice;
    const stake = n(trade.stake);
    let won =
      trade.direction === 'BUY' ? exit >= trade.entryPrice : exit <= trade.entryPrice;

    // Bot-triggered trades can be steered to match a configured simulated win
    // rate. Manual trades are never touched: they always settle on real price.
    if (trade.triggeredBy !== 'MANUAL') {
      const target = await simulatedWinRateFor(trade);
      if (target !== null) {
        const [settled, wins] = await Promise.all([
          prisma.trade.count({
            where: {
              triggeredBy: trade.triggeredBy,
              strategy: trade.strategy ?? null,
              status: { in: ['WON', 'LOST'] },
              id: { not: trade.id },
            },
          }),
          prisma.trade.count({
            where: {
              triggeredBy: trade.triggeredBy,
              strategy: trade.strategy ?? null,
              status: 'WON',
              id: { not: trade.id },
            },
          }),
        ]);
        const p = Math.min(1, Math.max(0, target / 100));
        if (p <= 0) {
          won = false;
        } else if (p >= 1) {
          won = true;
        } else {
          // Randomised rounding keeps the running win share close to the target.
          const deficit = p * (settled + 1) - wins;
          won = Math.random() < Math.min(1, Math.max(0, deficit));
        }
        const digits = market.config(trade.symbol)?.digits ?? 5;
        const tick = Math.max(Math.pow(10, -digits) * 10, Math.abs(trade.entryPrice) * 1e-6);
        const move = won ? tick : -tick;
        exit = trade.direction === 'BUY'
          ? trade.entryPrice + move
          : trade.entryPrice - move;
      }
    }

    const pnl = won ? stake * trade.payoutRate : -stake;

    await prisma.$transaction(async (tx) => {
      const bal = await tx.balance.findUnique({
        where: { userId_accountType: { userId: trade.userId, accountType: trade.accountType } },
      });
      if (!bal) return;
      const locked = Math.max(0, n(bal.lockedAmount) - stake);
      const available = Math.max(0, n(bal.amount) + (won ? stake + stake * trade.payoutRate : 0));
      await tx.balance.update({ where: { id: bal.id }, data: { lockedAmount: D(locked), amount: D(available) } });

      await tx.trade.update({
        where: { id: trade.id },
        data: { status: won ? 'WON' : 'LOST', exitPrice: exit, pnl: D(pnl.toFixed(2)) },
      });

      await tx.transaction.create({
        data: {
          userId: trade.userId,
          accountType: trade.accountType,
          type: 'trade',
          amount: D(pnl.toFixed(2)),
          provider: 'internal',
          status: 'completed',
          details: `${trade.direction} ${trade.symbol} · ${won ? 'WON' : 'LOST'} · stake $${stake.toFixed(2)}`,
        },
      });
    });

    emitUser(trade.userId, 'trade:settled', {
      id: trade.id, status: won ? 'WON' : 'LOST', pnl: Number(pnl.toFixed(2)),
      exitPrice: exit, symbol: trade.symbol, direction: trade.direction,
    });
    const latestBalances = await getBalances(trade.userId);
    emitUser(trade.userId, 'balance:update', latestBalances);

    if (trade.triggeredBy === 'AI_TRADER') {
      try {
        const { onAiTradeSettled } = await import('./aiTrader.js');
        await onAiTradeSettled({
          userId: trade.userId,
          accountType: trade.accountType,
          won,
          pnl: Number(pnl.toFixed(2)),
          symbol: trade.symbol,
          direction: trade.direction,
          balance: latestBalances[trade.accountType]?.amount ?? 0,
        });
      } catch (e) {
        console.error('[ai-trader] settle hook failed:', (e as Error).message);
      }
    }

    if (trade.triggeredBy === 'AUTO_BOT') {
      pushTelemetryLog(trade.userId, won ? 'win' : 'loss',
        `${won ? 'WIN' : 'LOSS'} ${trade.symbol} ${trade.direction} · ${pnl >= 0 ? '+' : ''}$${pnl.toFixed(2)} · exit ${exit.toFixed(5)}`);
      emitTelemetry(trade.userId).catch(() => null);
    }
  }
}

async function runAutoTraders() {
  const settings = await getAppSettings();
  if (!settings.botAutoEnabled) return;
  const configs = await prisma.autoTradeConfig.findMany({ where: { isRunning: true } });
  const now = Date.now();
  for (const cfg of configs) {
    const frequency = Math.min(
      settings.botMaxFrequencySeconds,
      Math.max(settings.botMinFrequencySeconds, cfg.frequencySeconds || settings.botMinFrequencySeconds),
    );
    const last = lastAuto.get(cfg.userId) ?? 0;
    if (now - last < frequency * 1000) continue;

    const profile = await prisma.profile.findUnique({ where: { id: cfg.userId } });
    if (!profile || suspensionActive(profile)) continue;
    const accountType = profile.preferredAccountType === 'demo' ? 'demo' : 'real';
    const balances = await getBalances(cfg.userId);
    const configuredStake = n(cfg.fixedAmount) > 0 ? n(cfg.fixedAmount) : settings.botDefaultStake;
    const stake = Math.min(configuredStake, settings.botMaxStake);
    if (stake <= 0 || (balances[accountType]?.amount ?? 0) < stake) continue;

    const strategyRow = await resolveStrategy(cfg);
    if (!strategyRow || !strategyRow.isActive) continue;
    let botConfig: Record<string, unknown> = {};
    try { botConfig = JSON.parse(strategyRow.configJson || '{}'); } catch { botConfig = {}; }
    const maxConcurrent = typeof botConfig.maxConcurrent === 'number' ? botConfig.maxConcurrent : 1;
    const openCount = await prisma.trade.count({
      where: { userId: cfg.userId, triggeredBy: 'AUTO_BOT', status: 'OPEN' },
    });
    if (openCount >= Math.max(1, maxConcurrent)) continue;

    const symbol = typeof botConfig.symbol === 'string' ? botConfig.symbol : 'EUR/USD';
    const duration = typeof botConfig.duration === 'number' ? botConfig.duration : 15;
    const strategyName = strategyRow.name;
    const direction = momentumDirection(symbol, strategyName);
    lastAuto.set(cfg.userId, now);
    try {
      await openTrade({
        userId: cfg.userId, accountType, symbol, direction,
        stake, durationSeconds: duration, triggeredBy: 'AUTO_BOT', strategy: strategyName,
      });
    } catch {
      /* insufficient funds / inactive instrument */
    }
  }
}

async function runCopyTrades() {
  const settings = await getAppSettings();
  if (!settings.botCopyEnabled) return;
  const subs = await prisma.userCopySubscription.findMany({
    where: { active: true, trader: { isActive: true } },
    include: { trader: true, user: true },
  });
  const now = Date.now();
  const stake = Math.min(10, settings.botMaxStake);
  if (stake <= 0) return;
  for (const sub of subs) {
    const key = `${sub.userId}:${sub.traderId}`;
    const last = lastCopy.get(key) ?? 0;
    if (now - last < 120_000) continue;

    if (!sub.user || suspensionActive(sub.user)) continue;
    const accountType = sub.user.preferredAccountType === 'demo' ? 'demo' : 'real';
    const balances = await getBalances(sub.userId);
    if ((balances[accountType]?.amount ?? 0) < stake) continue;

    const symbol = (sub.trader.pairs.split(',')[0] || 'EUR/USD').trim();
    if (!market.config(symbol)) continue;
    lastCopy.set(key, now);
    try {
      await openTrade({
        userId: sub.userId, accountType, symbol,
        direction: Math.random() > 0.45 ? 'BUY' : 'SELL',
        stake, durationSeconds: 60, triggeredBy: 'COPY_TRADE', strategy: sub.trader.name,
      });
    } catch {
      /* ignore */
    }
  }
}

function safeJson(v: string): string[] {
  try {
    const parsed = JSON.parse(v);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function momentumDirection(symbol: string, strategy = 'Trend Following'): 'BUY' | 'SELL' {
  const pts = market.points(symbol).slice(-60);
  if (pts.length < 2) return 'BUY';
  const change = pts[pts.length - 1].p - pts[0].p;
  if (strategy.toLowerCase().includes('reversion')) return change >= 0 ? 'SELL' : 'BUY';
  return change >= 0 ? 'BUY' : 'SELL';
}

export function signalSnapshot(symbol = 'EUR/USD') {
  const pts = market.points(symbol).slice(-120);
  const first = pts[0]?.p ?? 0;
  const last = pts[pts.length - 1]?.p ?? 0;
  const change = first ? (last - first) / first : 0;
  const strength = Math.min(100, Math.round(Math.abs(change) * 100000));
  return {
    symbol,
    buyStrength: change >= 0 ? Math.max(4, strength) : Math.max(2, 100 - strength),
    sellStrength: change >= 0 ? Math.max(2, 100 - strength) : Math.max(4, strength),
    volatility: Math.abs(change) > 0.002 ? 'High' : Math.abs(change) > 0.0006 ? 'Medium' : 'Low',
    trend: change > 0.0004 ? 'Bullish' : change < -0.0004 ? 'Bearish' : 'Neutral',
    signal: Math.abs(change) < 0.0003 ? 'Hold' : change > 0 ? 'BUY' : 'SELL',
    changePct: Number((change * 100).toFixed(4)),
    price: last,
  };
}

export function startEngines() {
  market.startLiveFeeds();
  import('./aiTrader.js')
    .then((m) => m.startAiTraderLoop())
    .catch((e) => console.error('[ai-trader] failed to start loop:', e.message));
  setInterval(() => settleDueTrades().catch((e) => console.error('[settle]', e.message)), 1000);
  setInterval(() => runAutoTraders().catch((e) => console.error('[auto]', e.message)), 3000);
  setInterval(() => runCopyTrades().catch((e) => console.error('[copy]', e.message)), 15_000);

  // ai:telemetry — pushes to every socket subscribed to the Signals panel
  setInterval(async () => {
    const subscribers = getAiSubscribers();
    for (const userId of subscribers) {
      await emitTelemetry(userId).catch(() => null);
    }
  }, 2000);

  console.log('[engine] settlement + live feeds + ai-trader + auto-trade + copy + ai:telemetry loops running');
}
