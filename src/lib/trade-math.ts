export type SerializedTrade = {
  id: string;
  symbol: string;
  mode?: string;
  direction: 'BUY' | 'SELL' | string;
  stake: number;
  durationSeconds: number;
  payoutRate: number;
  entryPrice: number;
  exitPrice?: number | null;
  pnl?: number | null;
  status: string;
  triggeredBy?: string;
  strategy?: string | null;
  accountType?: string;
  createdAt?: string;
  expiresAt?: string;
};

export type TradeMathInput = {
  direction: string;
  stake: number;
  payoutRate: number;
  entryPrice: number;
  durationSeconds: number;
  createdAt?: string;
  expiresAt?: string;
};

/** Price distance representing a full projected win/loss for chart + card P/L. */
export function targetMove(entryPrice: number, digits: number): number {
  const safeDigits = Math.max(0, Math.min(8, digits));
  const tick = 10 ** -safeDigits;
  return Math.max(Math.abs(entryPrice) * 0.0008, tick * 10);
}

/** Move in the trade's favour (positive when ahead, negative when behind). */
export function signedMove(trade: Pick<TradeMathInput, 'direction' | 'entryPrice'>, currentPrice: number): number {
  const dir = trade.direction === 'SELL' ? -1 : 1;
  return (currentPrice - trade.entryPrice) * dir;
}

/** Signed progress toward the full payout target in [-1, 1]. */
export function tradeProgress(
  trade: Pick<TradeMathInput, 'direction' | 'entryPrice'>,
  currentPrice: number,
  digits: number,
): number {
  const target = targetMove(trade.entryPrice, digits);
  if (!Number.isFinite(currentPrice) || currentPrice <= 0 || target <= 0) return 0;
  return Math.max(-1, Math.min(1, signedMove(trade, currentPrice) / target));
}

/** Dollar projected P/L: capped at +stake*payoutRate when ahead, -stake when behind. */
export function projectedPnl(
  trade: Pick<TradeMathInput, 'direction' | 'entryPrice' | 'stake' | 'payoutRate'>,
  currentPrice: number,
  digits: number,
): number {
  const progress = tradeProgress(trade, currentPrice, digits);
  const maxProfit = trade.stake * trade.payoutRate;
  const pnl = progress >= 0 ? progress * maxProfit : progress * trade.stake;
  return Math.round(pnl * 100) / 100;
}

export function payoutPrice(trade: Pick<TradeMathInput, 'direction' | 'entryPrice'>, digits: number): number {
  const dir = trade.direction === 'SELL' ? -1 : 1;
  return trade.entryPrice + dir * targetMove(trade.entryPrice, digits);
}

export function lossPrice(trade: Pick<TradeMathInput, 'direction' | 'entryPrice'>, digits: number): number {
  const dir = trade.direction === 'SELL' ? -1 : 1;
  return trade.entryPrice - dir * targetMove(trade.entryPrice, digits);
}

export function tradeRemainingMs(trade: Pick<TradeMathInput, 'durationSeconds' | 'createdAt' | 'expiresAt'>, nowMs = Date.now()): number {
  if (trade.expiresAt) {
    const expires = new Date(trade.expiresAt).getTime();
    if (Number.isFinite(expires)) return Math.max(0, expires - nowMs);
  }
  const start = trade.createdAt ? new Date(trade.createdAt).getTime() : nowMs;
  return Math.max(0, start + trade.durationSeconds * 1000 - nowMs);
}

export function tradeElapsedFraction(
  trade: Pick<TradeMathInput, 'durationSeconds' | 'createdAt' | 'expiresAt'>,
  nowMs = Date.now(),
): number {
  const total = Math.max(1, trade.durationSeconds * 1000);
  const remaining = tradeRemainingMs(trade, nowMs);
  return Math.max(0, Math.min(1, 1 - remaining / total));
}

export function formatSignedUsd(value: number): string {
  const rounded = Math.abs(value) < 0.005 ? 0 : value;
  return `${rounded >= 0 ? '+' : '-'}$${Math.abs(rounded).toFixed(2)}`;
}

export function formatStakeUsd(value: number): string {
  return `$${value.toFixed(2)}`;
}

export function formatTradeDuration(seconds: number): string {
  if (seconds >= 60 && seconds % 60 === 0) return `${seconds / 60}m`;
  return `${seconds}s`;
}

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
