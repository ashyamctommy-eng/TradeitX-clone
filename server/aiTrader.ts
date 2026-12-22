import crypto from 'node:crypto';
import { prisma } from './db.js';
import { n, D, getBalances } from './money.js';
import { market } from './market.js';
import { openTrade, serializeTrade } from './engine.js';
import { emitUser } from './realtime.js';
import { getAppSettings } from './services/appSettings.js';
import { suspensionActive } from './services/accountStatus.js';
import * as ta from '../src/lib/indicators.js';

export const AI_TRADER_DURATION = 15;
const MAX_ACTIVITY = 60;

export type AiTraderActivityLevel = 'info' | 'signal' | 'trade' | 'win' | 'loss' | 'warn';
export type AiTraderActivity = { id: string; ts: number; level: AiTraderActivityLevel; message: string };
export type AiTraderStats = { trades: number; wins: number; losses: number; pnl: number };

export type AiTraderPayload = {
  active: boolean;
  amount: number;
  indicator: string | null;
  accountType: 'real' | 'demo';
  symbol: string;
  activity: AiTraderActivity[];
  stats: AiTraderStats;
  openTrade: ReturnType<typeof serializeTrade> | null;
  updatedAt: string;
};

export type StartAiTraderInput = {
  amount?: number;
  symbol?: string;
  accountType?: 'real' | 'demo';
};

type StateRow = {
  userId: string;
  active: boolean;
  amount: unknown;
  indicator: string | null;
  accountType: string;
  symbol: string;
  activityJson: string;
  updatedAt: Date;
};

type Candidate = {
  indicator: string;
  direction: 'BUY' | 'SELL';
  confidence: number;
  reason: string;
};

export type AiAnalysis = Candidate & {
  strength: 'STRONG' | 'MODERATE' | 'WEAK';
  confidencePct: number;
};

function parseActivity(json: string): AiTraderActivity[] {
  try {
    const parsed = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((a): a is AiTraderActivity =>
      Boolean(a) && typeof a === 'object' && typeof a.message === 'string' && typeof a.ts === 'number');
  } catch {
    return [];
  }
}

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

function lastNonNull(series: ta.Series): number | null {
  for (let i = series.length - 1; i >= 0; i--) {
    const v = series[i];
    if (v !== null && Number.isFinite(v)) return v;
  }
  return null;
}

function previousNonNull(series: ta.Series): number | null {
  let seen = 0;
  for (let i = series.length - 1; i >= 0; i--) {
    const v = series[i];
    if (v !== null && Number.isFinite(v)) {
      seen++;
      if (seen === 2) return v;
    }
  }
  return null;
}

function clockDuration(seconds: number) {
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

async function ensureRow(userId: string): Promise<StateRow> {
  const existing = await prisma.aiTraderState.findUnique({ where: { userId } });
  if (existing) return existing;
  const profile = await prisma.profile.findUnique({ where: { id: userId }, select: { preferredAccountType: true } });
  const accountType = profile?.preferredAccountType === 'demo' ? 'demo' : 'real';
  try {
    return await prisma.aiTraderState.create({ data: { userId, accountType } });
  } catch {
    return prisma.aiTraderState.findUniqueOrThrow({ where: { userId } });
  }
}

async function buildPayload(row: StateRow): Promise<AiTraderPayload> {
  const [settled, open] = await Promise.all([
    prisma.trade.findMany({
      where: { userId: row.userId, triggeredBy: 'AI_TRADER', status: { in: ['WON', 'LOST'] } },
      select: { status: true, pnl: true },
    }),
    prisma.trade.findFirst({
      where: { userId: row.userId, triggeredBy: 'AI_TRADER', status: 'OPEN' },
      orderBy: { createdAt: 'desc' },
    }),
  ]);
  const wins = settled.filter((t) => t.status === 'WON').length;
  const losses = settled.filter((t) => t.status === 'LOST').length;
  const pnl = settled.reduce((sum, t) => sum + n(t.pnl), 0);
  return {
    active: row.active,
    amount: n(row.amount as never),
    indicator: row.indicator,
    accountType: row.accountType === 'demo' ? 'demo' : 'real',
    symbol: row.symbol,
    activity: parseActivity(row.activityJson),
    stats: { trades: settled.length, wins, losses, pnl: Number(pnl.toFixed(2)) },
    openTrade: open ? serializeTrade(open) : null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function appendActivities(
  userId: string,
  entries: { level: AiTraderActivityLevel; message: string }[],
  extra: Record<string, unknown> = {},
): Promise<{ row: StateRow; payload: AiTraderPayload }> {
  const row = await ensureRow(userId);
  const list = parseActivity(row.activityJson);
  const now = Date.now();
  for (const entry of entries) {
    list.push({ id: crypto.randomUUID(), ts: now, level: entry.level, message: entry.message });
  }
  const trimmed = list.slice(-MAX_ACTIVITY);
  const updated = await prisma.aiTraderState.update({
    where: { userId },
    data: { activityJson: JSON.stringify(trimmed), ...extra },
  });
  return { row: updated, payload: await buildPayload(updated) };
}

async function emitState(userId: string, payload?: AiTraderPayload) {
  const body = payload ?? await buildPayload(await ensureRow(userId));
  emitUser(userId, 'ai-trader:update', body);
  return body;
}

/* ------------------------------------------------------------------ */
/* Indicator selection                                                 */
/* ------------------------------------------------------------------ */

/**
 * Analyse recent price action and pick the strongest of the platform's
 * existing indicators (EMA, RSI, Momentum, MACD, Bollinger).
 */
export function analyzePriceAction(symbol: string): AiAnalysis {
  const cfg = market.config(symbol);
  const digits = cfg?.digits ?? 5;
  const points = market.points(symbol).slice(-60);
  const values = points.map((p) => p.p).filter((v) => Number.isFinite(v) && v > 0);
  const last = values[values.length - 1] ?? market.price(symbol) ?? cfg?.basePrice ?? 1;
  const first = values[0] ?? last;
  const windowChange = last - first;
  const candidates: Candidate[] = [];

  if (values.length >= 20) {
    const emaSeries = ta.ema(values, 20);
    const emaLast = lastNonNull(emaSeries);
    const emaPrev = previousNonNull(emaSeries);
    if (emaLast !== null) {
      const direction: 'BUY' | 'SELL' = last >= emaLast ? 'BUY' : 'SELL';
      const slope = emaPrev !== null ? emaLast - emaPrev : 0;
      const aligned = (direction === 'BUY' && slope >= 0) || (direction === 'SELL' && slope <= 0);
      const distancePct = (Math.abs(last - emaLast) / last) * 100;
      const slopePct = (Math.abs(slope) / last) * 100;
      const confidence = clamp(0.46 + distancePct * 18 + (aligned ? 0.18 : 0) + slopePct * 22, 0.1, 0.98);
      candidates.push({
        indicator: 'EMA',
        direction,
        confidence,
        reason: `${symbol} is trading ${direction === 'BUY' ? 'above' : 'below'} its 20-period EMA after moving from ${first.toFixed(digits)} to ${last.toFixed(digits)} across the last ${values.length}-tick window, favouring a ${direction} continuation.`,
      });
    }
  }

  if (values.length >= 15) {
    const rsiSeries = ta.rsi(values, 14);
    const rsiLast = lastNonNull(rsiSeries);
    const rsiPrev = previousNonNull(rsiSeries);
    if (rsiLast !== null) {
      let direction: 'BUY' | 'SELL';
      if (rsiLast <= 30) direction = 'BUY';
      else if (rsiLast >= 70) direction = 'SELL';
      else direction = rsiLast >= 50 ? 'BUY' : 'SELL';
      const momentumAligned = rsiPrev !== null && ((direction === 'BUY' && rsiLast > rsiPrev) || (direction === 'SELL' && rsiLast < rsiPrev));
      const extreme = Math.max(0, Math.abs(rsiLast - 50) - 10);
      const confidence = clamp(0.34 + extreme / 40 * 0.5 + (momentumAligned ? 0.12 : 0), 0.1, 0.96);
      const state = rsiLast <= 30 ? 'oversold' : rsiLast >= 70 ? 'overbought' : direction === 'BUY' ? 'bullish momentum' : 'bearish momentum';
      candidates.push({
        indicator: 'RSI',
        direction,
        confidence,
        reason: `${symbol} RSI(14) is ${rsiLast.toFixed(1)} (${state}) with price at ${last.toFixed(digits)}, favouring a ${direction} setup.`,
      });
    }
  }

  if (values.length >= 12) {
    const momSeries = ta.momentum(values, 10);
    const momLast = lastNonNull(momSeries);
    if (momLast !== null) {
      const direction: 'BUY' | 'SELL' = momLast >= 0 ? 'BUY' : 'SELL';
      const pctMove = Math.abs(momLast) / last * 100;
      const aligned = Math.sign(momLast) === Math.sign(windowChange);
      const confidence = clamp(0.4 + pctMove * 12 + (aligned ? 0.12 : 0), 0.1, 0.97);
      candidates.push({
        indicator: 'MOMENTUM',
        direction,
        confidence,
        reason: `${symbol} momentum over 10 ticks is ${momLast >= 0 ? '+' : ''}${momLast.toFixed(digits)} across a ${windowChange >= 0 ? '+' : ''}${(windowChange / first * 100).toFixed(3)}% window, favouring a ${direction} continuation.`,
      });
    }
  }

  if (values.length >= 30) {
    const macd = ta.macd(values, 12, 26, 9);
    const histLast = lastNonNull(macd.hist);
    if (histLast !== null) {
      const direction: 'BUY' | 'SELL' = histLast >= 0 ? 'BUY' : 'SELL';
      const confidence = clamp(0.36 + (Math.abs(histLast) / last) * 100 * 14, 0.1, 0.95);
      candidates.push({
        indicator: 'MACD',
        direction,
        confidence,
        reason: `${symbol} MACD histogram is ${histLast >= 0 ? 'positive' : 'negative'} at ${histLast.toFixed(digits)}, confirming ${direction === 'BUY' ? 'upward' : 'downward'} momentum.`,
      });
    }
  }

  if (values.length >= 21) {
    const bb = ta.bollinger(values, 20, 2);
    const mid = lastNonNull(bb.mid);
    const upper = lastNonNull(bb.upper);
    const lower = lastNonNull(bb.lower);
    if (mid !== null && upper !== null && lower !== null) {
      const direction: 'BUY' | 'SELL' = last >= mid ? 'BUY' : 'SELL';
      const bandPosition = upper > lower ? (last - lower) / (upper - lower) : 0.5;
      const confidence = clamp(0.32 + Math.abs(bandPosition - 0.5) * 0.55, 0.1, 0.9);
      candidates.push({
        indicator: 'BOLLINGER',
        direction,
        confidence,
        reason: `${symbol} is trading ${direction === 'BUY' ? 'above' : 'below'} its 20-period Bollinger midpoint at ${mid.toFixed(digits)}, with price in the ${bandPosition >= 0.5 ? 'upper' : 'lower'} half of the band.`,
      });
    }
  }

  let best: Candidate;
  if (candidates.length) {
    best = [...candidates].sort((a, b) => b.confidence - a.confidence)[0];
  } else {
    const direction: 'BUY' | 'SELL' = last >= first ? 'BUY' : 'SELL';
    best = {
      indicator: 'MOMENTUM',
      direction,
      confidence: 0.5,
      reason: `${symbol} moved from ${first.toFixed(digits)} to ${last.toFixed(digits)} across recent ticks, favouring a ${direction} setup.`,
    };
  }

  const confidencePct = Math.round(clamp(best.confidence, 0, 1) * 100);
  const strength = confidencePct >= 70 ? 'STRONG' : confidencePct >= 50 ? 'MODERATE' : 'WEAK';
  return { ...best, strength, confidencePct };
}

/* ------------------------------------------------------------------ */
/* State + lifecycle                                                   */
/* ------------------------------------------------------------------ */

export async function getAiTraderState(userId: string): Promise<AiTraderPayload> {
  const row = await ensureRow(userId);
  return buildPayload(row);
}

export async function startAiTrader(userId: string, input: StartAiTraderInput = {}): Promise<AiTraderPayload> {
  const profile = await prisma.profile.findUnique({ where: { id: userId } });
  if (!profile) throw new Error('USER_NOT_FOUND');
  if (suspensionActive(profile)) throw new Error('ACCOUNT_SUSPENDED');
  const settings = await getAppSettings();
  if (!settings.botAiTraderEnabled) throw new Error('AI_TRADER_DISABLED');

  const row = await ensureRow(userId);
  const symbol = (input.symbol?.trim() || row.symbol || 'EUR/USD');
  const cfg = market.config(symbol);
  if (!cfg || !cfg.isActive) throw new Error('INSTRUMENT_INACTIVE');

  const amount = input.amount !== undefined ? input.amount : n(row.amount as never);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('INVALID_AMOUNT');
  if (amount < cfg.minStake) throw new Error(`MIN_STAKE_${cfg.minStake}`);
  if (amount > cfg.maxStake) throw new Error(`MAX_STAKE_${cfg.maxStake}`);
  if (amount > settings.botMaxStake) throw new Error(`MAX_STAKE_${settings.botMaxStake}`);

  const accountType = input.accountType ?? (profile.preferredAccountType === 'demo' ? 'demo' : 'real');
  const balances = await getBalances(userId);
  if ((balances[accountType]?.amount ?? 0) < amount) throw new Error('INSUFFICIENT_FUNDS');

  if (row.active) {
    const updated = await prisma.aiTraderState.update({
      where: { userId },
      data: { amount: D(amount), accountType, symbol },
    });
    return emitState(userId, await buildPayload(updated));
  }

  await prisma.aiTraderState.update({
    where: { userId },
    data: { active: true, amount: D(amount), accountType, symbol, indicator: null, lastAnalyzedAt: null },
  });
  const { payload } = await appendActivities(userId, [
    { level: 'info', message: 'AI Trader activated — running one trade.' },
  ]);
  emitUser(userId, 'ai-trader:update', payload);
  setTimeout(() => { runAiTraders().catch((e) => console.error('[ai-trader] kick', (e as Error).message)); }, 250).unref?.();
  return payload;
}

export async function stopAiTrader(userId: string): Promise<AiTraderPayload> {
  const row = await ensureRow(userId);
  if (!row.active && row.indicator === null) return buildPayload(row);
  await prisma.aiTraderState.update({
    where: { userId },
    data: { active: false, indicator: null, lastAnalyzedAt: null },
  });
  const { payload } = await appendActivities(userId, [
    { level: 'info', message: 'AI Trader stopped. Indicator cleared.' },
  ]);
  emitUser(userId, 'ai-trader:update', payload);
  return payload;
}

/** Called by the settlement engine after an AI_TRADER trade closes. */
export async function onAiTradeSettled(input: {
  userId: string;
  accountType: string;
  won: boolean;
  pnl: number;
  symbol: string;
  direction: string;
  balance: number;
}) {
  cooldownUntil.set(input.userId, Date.now() + 1500);
  const row = await prisma.aiTraderState.findUnique({ where: { userId: input.userId } });
  if (!row) return;
  const signed = `${input.pnl >= 0 ? '+' : '-'}$${Math.abs(input.pnl).toFixed(2)}`;
  const message = `${input.won ? '✓ WIN' : '✕ LOSS'} ${signed} • Balance $${input.balance.toFixed(2)}`;
  const { payload } = await appendActivities(input.userId, [
    { level: input.won ? 'win' : 'loss', message },
  ]);
  emitUser(input.userId, 'ai-trader:update', payload);
}

/* ------------------------------------------------------------------ */
/* Execution loop                                                      */
/* ------------------------------------------------------------------ */

const cooldownUntil = new Map<string, number>();
const lastBalanceWarn = new Map<string, number>();
const inFlight = new Set<string>();
let loopStarted = false;

export function startAiTraderLoop() {
  if (loopStarted) return;
  loopStarted = true;
  setInterval(() => {
    runAiTraders().catch((err) => console.error('[ai-trader] loop error', (err as Error).message));
  }, 1000);
  console.log('[ai-trader] execution loop running');
}

export async function runAiTraders() {
  const states = await prisma.aiTraderState.findMany({ where: { active: true } });
  for (const state of states) {
    if (Date.now() < (cooldownUntil.get(state.userId) ?? 0)) continue;
    if (inFlight.has(state.userId)) continue;
    inFlight.add(state.userId);
    try {
      await runOne(state);
    } catch (err) {
      console.error(`[ai-trader] ${state.userId}:`, (err as Error).message);
    } finally {
      inFlight.delete(state.userId);
    }
  }
}

async function runOne(state: Awaited<ReturnType<typeof prisma.aiTraderState.findMany>>[number]) {
  const profile = await prisma.profile.findUnique({ where: { id: state.userId } });
  if (!profile || suspensionActive(profile)) return;
  const settings = await getAppSettings();
  if (!settings.botAiTraderEnabled) return;

  // Never stack a second trade while an AI trade is still open.
  const open = await prisma.trade.findFirst({
    where: { userId: state.userId, triggeredBy: 'AI_TRADER', status: 'OPEN' },
    select: { id: true },
  });
  if (open) return;

  const cfg = market.config(state.symbol);
  if (!cfg || !cfg.isActive) return;

  const amount = Math.min(n(state.amount as never), settings.botMaxStake);
  const accountType = state.accountType === 'demo' ? 'demo' : 'real';
  if (!Number.isFinite(amount) || amount <= 0) return;

  const balances = await getBalances(state.userId);
  if ((balances[accountType]?.amount ?? 0) < amount) {
    const now = Date.now();
    if (now - (lastBalanceWarn.get(state.userId) ?? 0) > 30_000) {
      lastBalanceWarn.set(state.userId, now);
      const { payload } = await appendActivities(state.userId, [
        { level: 'warn', message: `Balance below $${amount.toFixed(2)} — waiting for funds.` },
      ]);
      emitUser(state.userId, 'ai-trader:update', payload);
    }
    return;
  }

  const analysis = analyzePriceAction(state.symbol);
  const duration = AI_TRADER_DURATION;
  const clock = clockDuration(duration);
  const messages: { level: AiTraderActivityLevel; message: string }[] = [
    { level: 'info', message: `Analyzing ${state.symbol} price action…` },
    { level: 'signal', message: `Applied ${analysis.indicator} indicator. ${analysis.reason}` },
    { level: 'signal', message: `${analysis.direction} · ${analysis.strength} signal (${analysis.confidencePct}% conf)` },
    { level: 'trade', message: `Placing ${analysis.direction} $${amount.toFixed(2)} for ${clock}` },
  ];

  const { row: withActivity, payload: pendingPayload } = await appendActivities(state.userId, messages, {
    indicator: analysis.indicator,
    lastAnalyzedAt: new Date(),
  });
  emitUser(state.userId, 'ai-trader:update', pendingPayload);

  // Re-check right before placing to avoid racing with a stop or settlement.
  const [stillOpen, freshState] = await Promise.all([
    prisma.trade.findFirst({
      where: { userId: state.userId, triggeredBy: 'AI_TRADER', status: 'OPEN' },
      select: { id: true },
    }),
    prisma.aiTraderState.findUnique({ where: { userId: state.userId }, select: { active: true } }),
  ]);
  if (stillOpen || !freshState?.active) return;

  try {
    await openTrade({
      userId: state.userId,
      accountType,
      symbol: state.symbol,
      direction: analysis.direction,
      stake: amount,
      durationSeconds: duration,
      triggeredBy: 'AI_TRADER',
      strategy: analysis.indicator,
    });
    const payload = await buildPayload(withActivity);
    emitUser(state.userId, 'ai-trader:update', payload);
  } catch (err) {
    const { payload } = await appendActivities(state.userId, [
      { level: 'warn', message: `Could not place trade: ${(err as Error).message}` },
    ]);
    emitUser(state.userId, 'ai-trader:update', payload);
  }
}
