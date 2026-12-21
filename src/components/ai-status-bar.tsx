'use client';
import { ArrowDown, ArrowUp, Bot, ChevronUp } from 'lucide-react';
import { cn } from '@/lib/cn';
import { displaySymbol } from '@/lib/instruments';
import type { AiTraderState } from '@/components/ai-trader-modal';

export function AiStatusBar({ state, onOpen }: { state: AiTraderState; onOpen: () => void }) {
  const open = state.openTrade;
  const latest = state.activity[state.activity.length - 1]?.message ?? '';
  const isBuy = open?.direction === 'BUY';
  return (
    <div
      data-testid="ai-status-bar"
      className="mx-2 mb-2 shrink-0 rounded-xl border border-[var(--border)] bg-[#18181b] px-3 py-2 text-white shadow-xl"
    >
      <div className="flex items-center gap-2">
        <Bot size={16} className="text-[var(--primary-text)]" />
        <span className="text-sm font-semibold">AI Trader</span>
        <span data-testid="ai-status-live" className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-400">
          LIVE
        </span>
        <span
          data-testid="ai-status-state"
          className={cn(
            'rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide',
            open ? 'bg-amber-500/20 text-amber-300' : 'bg-white/10 text-white/60',
          )}
        >
          {open ? 'TRADE OPEN' : 'IDLE'}
        </span>
        <button
          onClick={onOpen}
          aria-label="Open AI Trader"
          className="ml-auto rounded-md p-1 text-white/55 transition hover:bg-white/10 hover:text-white"
        >
          <ChevronUp size={15} />
        </button>
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-2">
        {open ? (
          <span
            data-testid="ai-status-position"
            className={cn(
              'inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-bold',
              isBuy ? 'bg-emerald-500/20 text-emerald-300' : 'bg-red-500/20 text-red-300',
            )}
          >
            {isBuy ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
            {open.direction}
          </span>
        ) : (
          <span className="text-[11px] text-white/50">{state.indicator ? 'Waiting for next signal' : 'Scanning market'}</span>
        )}
        {open && (
          <span className="text-xs font-medium text-white/75" data-testid="ai-status-detail">
            ${open.stake.toFixed(2)} · {state.indicator ?? '—'}
          </span>
        )}
      </div>
      <p data-testid="ai-status-message" className="mt-1.5 truncate text-xs text-white/85">
        {latest || (open ? `Placing ${open.direction} $${open.stake.toFixed(2)} for 00:15` : `${state.symbol} · ${displaySymbol(state.symbol)}`)}
      </p>
    </div>
  );
}
