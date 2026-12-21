'use client';
import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { api } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { cn } from '@/lib/cn';
import { displaySymbol } from '@/lib/instruments';
import {
  formatSignedUsd, formatStakeUsd, formatTradeDuration,
  projectedPnl, tradeElapsedFraction, tradeRemainingMs,
  type SerializedTrade,
} from '@/lib/trade-math';

export function ActiveTradeCard({
  trade, digits, onDismiss,
}: {
  trade: SerializedTrade;
  digits: number;
  onDismiss: () => void;
}) {
  const [price, setPrice] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    api<Record<string, number>>('/prices')
      .then((prices) => { if (alive && prices?.[trade.symbol]) setPrice(prices[trade.symbol]); })
      .catch(() => {});
    const s = getSocket();
    const onTick = (tick: { symbol: string; price: number }) => {
      if (tick.symbol === trade.symbol) setPrice(tick.price);
    };
    s.on('market:tick', onTick);
    const iv = setInterval(() => setNow(Date.now()), 100);
    return () => {
      alive = false;
      clearInterval(iv);
      s.off('market:tick', onTick);
    };
  }, [trade.symbol]);

  const current = price ?? trade.entryPrice;
  const pnl = projectedPnl(trade, current, digits);
  const ahead = pnl >= 0;
  const remaining = tradeRemainingMs(trade, now) / 1000;
  const elapsed = tradeElapsedFraction(trade, now) * 100;
  const isBuy = trade.direction === 'BUY';

  return (
    <div
      data-testid="active-trade-card"
      data-ahead={ahead ? 'true' : 'false'}
      className={cn(
        'absolute right-2 top-2 z-30 w-[min(86vw,296px)] overflow-hidden rounded-xl border text-white shadow-2xl backdrop-blur',
        ahead ? 'border-emerald-300/40 bg-emerald-600' : 'border-red-300/40 bg-red-600',
      )}
    >
      <div className="flex items-center justify-between px-3 py-2">
        <div className="flex min-w-0 items-center gap-2 text-sm font-semibold">
          {isBuy ? <ArrowUp size={16} strokeWidth={2.6} /> : <ArrowDown size={16} strokeWidth={2.6} />}
          <span className="truncate" data-testid="active-trade-symbol">{displaySymbol(trade.symbol)}</span>
          <span className="grid h-5 w-5 place-items-center rounded-md bg-white/15 text-[10px]">⚡</span>
        </div>
        <button
          aria-label="Dismiss trade card"
          onClick={onDismiss}
          className="rounded-md p-1 text-white/80 transition hover:bg-white/15 hover:text-white"
        >
          <X size={15} />
        </button>
      </div>
      <div className="border-t border-white/15 px-3 pb-2 pt-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[26px] font-bold leading-tight tabular-nums" data-testid="active-trade-pnl">
              {formatSignedUsd(pnl)}
            </div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-white/75">PROJECTED P/L</div>
          </div>
          <div className="text-right">
            <div className="text-base font-semibold tabular-nums" data-testid="active-trade-remaining">{remaining.toFixed(1)} s</div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-white/75" data-testid="active-trade-status">
              {ahead ? 'AHEAD' : 'BEHIND'}
            </div>
          </div>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/25" data-testid="active-trade-progress">
          <div className="h-full rounded-full bg-white transition-[width] duration-150" style={{ width: `${elapsed}%` }} />
        </div>
      </div>
      <div className="flex items-center justify-between border-t border-white/15 px-3 py-2 text-xs font-medium">
        <span>{formatStakeUsd(trade.stake)} stake</span>
        <span>{trade.direction} · {formatTradeDuration(trade.durationSeconds)}</span>
      </div>
    </div>
  );
}

export function SettledTradeCard({ trade }: { trade: SerializedTrade }) {
  const won = trade.status === 'WON';
  const pnl = Number(trade.pnl ?? 0);
  return (
    <div
      data-testid="settled-trade-card"
      className={cn(
        'absolute right-2 top-2 z-30 w-[min(86vw,296px)] overflow-hidden rounded-xl border text-white shadow-2xl',
        won ? 'border-emerald-300/40 bg-emerald-600' : 'border-red-300/40 bg-red-600',
      )}
    >
      <div className="flex items-center justify-between px-3 py-2 text-sm font-semibold">
        <span>{displaySymbol(trade.symbol)} · {trade.direction}</span>
        <span className="rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide">SETTLED</span>
      </div>
      <div className="border-t border-white/15 px-3 py-2">
        <div className="text-2xl font-bold tabular-nums">{won ? 'WON' : 'LOST'} {formatSignedUsd(pnl)}</div>
        <div className="text-[10px] uppercase tracking-[0.12em] text-white/75">Trade settled</div>
      </div>
    </div>
  );
}
