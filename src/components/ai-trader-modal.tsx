'use client';
import { useEffect, useState } from 'react';
import { Bot, ListTree, Loader2 } from 'lucide-react';
import { Modal } from '@/components/ui';
import { post } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatSignedUsd, type SerializedTrade } from '@/lib/trade-math';

export type AiTraderActivity = {
  id: string;
  ts: number;
  level: 'info' | 'signal' | 'trade' | 'win' | 'loss' | 'warn' | string;
  message: string;
};

export type AiTraderState = {
  active: boolean;
  amount: number;
  indicator: string | null;
  accountType: 'real' | 'demo';
  symbol: string;
  activity: AiTraderActivity[];
  stats: { trades: number; wins: number; losses: number; pnl: number };
  openTrade: SerializedTrade | null;
  updatedAt: string;
};

function timeLabel(ts: number) {
  return new Date(ts).toLocaleTimeString('en-GB', { hour12: false });
}

function statsPnl(v: number) {
  return `${v < 0 ? '-' : ''}$${Math.abs(v).toFixed(2)}`;
}

function levelClass(level: string) {
  switch (level) {
    case 'win': return 'text-emerald-500';
    case 'loss': return 'text-red-500';
    case 'trade': return 'text-amber-500';
    case 'signal': return 'text-[var(--text)]';
    case 'warn': return 'text-amber-500';
    default: return 'text-[var(--text)]/80';
  }
}

export function AiTraderModal({
  open, onClose, state, symbol, account, onUpdate,
}: {
  open: boolean;
  onClose: () => void;
  state: AiTraderState | null;
  symbol: string;
  account: 'real' | 'demo';
  onUpdate: (next: AiTraderState) => void;
}) {
  const [amount, setAmount] = useState('10');
  const [busy, setBusy] = useState<'start' | 'stop' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setAmount(String(state?.amount ?? 10));
    setError(null);
  }, [open, state?.amount]);

  const active = Boolean(state?.active);
  const numericAmount = Number(amount);
  const amountValid = Number.isFinite(numericAmount) && numericAmount > 0;

  const start = async () => {
    if (!amountValid || busy) return;
    setBusy('start');
    setError(null);
    try {
      const next = await post<AiTraderState>('/ai-trader/start', {
        amount: numericAmount, symbol, accountType: account,
      });
      onUpdate(next);
    } catch (e) {
      const code = (e as Error).message;
      setError(
        code === 'INSUFFICIENT_FUNDS' ? 'Insufficient balance for this trade amount.'
          : code.startsWith('MIN_STAKE_') ? `Minimum trade amount is $${code.split('_').pop()}.`
          : code.startsWith('MAX_STAKE_') ? `Maximum trade amount is $${code.split('_').pop()}.`
          : code === 'INSTRUMENT_INACTIVE' ? 'Select an active market first.'
          : code === 'AI_TRADER_DISABLED' ? 'AI Trader is temporarily disabled by the administrator.'
          : code === 'ACCOUNT_SUSPENDED' ? 'Your account is suspended. Contact support for help.'
          : code,
      );
    } finally {
      setBusy(null);
    }
  };

  const stop = async () => {
    if (busy) return;
    setBusy('stop');
    setError(null);
    try {
      const next = await post<AiTraderState>('/ai-trader/stop');
      onUpdate(next);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const stats = state?.stats ?? { trades: 0, wins: 0, losses: 0, pnl: 0 };
  const activity = state?.activity ? [...state.activity].reverse() : [];

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={460}
      title={(
        <span className="flex items-center gap-2 text-base font-semibold">
          <Bot size={18} className="text-[var(--primary-text)]" />
          AI Trader
          {active && (
            <span data-testid="ai-live-badge" className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
              LIVE
            </span>
          )}
        </span>
      )}
    >
      <div className="space-y-4">
        <p className="text-sm leading-relaxed text-[var(--muted)]">
          AI analyzes live price action, picks the best indicator, sets investment &amp; duration, then executes trades automatically.
        </p>

        <label className="flex h-12 items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3">
          <span className="text-sm text-[var(--muted)]">Trade amount</span>
          <span className="flex items-center gap-1 text-sm font-semibold text-[var(--text)]">
            $
            <input
              data-testid="ai-amount-input"
              aria-label="Trade amount"
              type="number"
              min="1"
              step="1"
              inputMode="decimal"
              disabled={active}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-24 bg-transparent text-right outline-none disabled:opacity-70"
            />
          </span>
        </label>

        {error && (
          <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-300">
            {error}
          </p>
        )}

        {active ? (
          <button
            data-testid="ai-stop-btn"
            onClick={stop}
            disabled={busy !== null}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-red-500 text-sm font-semibold text-white transition hover:brightness-95 disabled:opacity-60"
          >
            {busy === 'stop' && <Loader2 size={15} className="animate-spin" />}
            Stop AI Trader
          </button>
        ) : (
          <button
            data-testid="ai-activate-btn"
            onClick={start}
            disabled={busy !== null || !amountValid}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--primary)] text-sm font-semibold text-[var(--primary-ink)] transition hover:brightness-95 disabled:opacity-60"
          >
            {busy === 'start' && <Loader2 size={15} className="animate-spin" />}
            Activate AI Trader
          </button>
        )}

        <div className="border-t border-[var(--border)] pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-sm font-semibold">
              <ListTree size={15} /> Activity
            </span>
            <span
              data-testid="ai-stats"
              className={cn(
                'text-xs font-medium tabular-nums',
                stats.pnl > 0 ? 'text-emerald-500' : stats.pnl < 0 ? 'text-red-500' : 'text-[var(--muted)]',
              )}
            >
              {stats.trades} {stats.trades === 1 ? 'trade' : 'trades'} · {stats.wins}W/{stats.losses}L · {statsPnl(stats.pnl)}
            </span>
          </div>
          <div data-testid="ai-activity-log" className="mt-2 max-h-[280px] space-y-2 overflow-y-auto pr-1">
            {activity.length === 0 && (
              <p className="text-xs text-[var(--muted)]">No activity yet. Activate AI Trader to start.</p>
            )}
            {activity.map((item) => (
              <div key={item.id} className="text-xs leading-relaxed" data-level={item.level}>
                <span className="mr-2 tabular-nums text-[var(--muted)]">{timeLabel(item.ts)}</span>
                <span className={levelClass(item.level)}>{item.message}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}

export { formatSignedUsd };
