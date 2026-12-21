'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Minus, Plus, ChevronDown, CandlestickChart, AreaChart,
  PenLine, Minus as LineIcon, MoveUpRight, GitBranch, SlidersHorizontal, Trash2, Sparkles, Bot, Users, Search,
} from 'lucide-react';
import { TradingChart, type Tool } from '@/components/chart';
import { CopyTradeSheet } from '@/components/copy-trade-sheet';
import { ActiveTradeCard, SettledTradeCard } from '@/components/active-trade-card';
import { AiStatusBar } from '@/components/ai-status-bar';
import { AiTraderModal, type AiTraderState } from '@/components/ai-trader-modal';
import { Button, Modal } from '@/components/ui';
import { useUser } from '@/components/user-context';
import { api, post } from '@/lib/api';
import { usd } from '@/lib/format';
import { cn } from '@/lib/cn';
import { getSocket } from '@/lib/socket';
import type { SerializedTrade } from '@/lib/trade-math';
import {
  categoryRank, displaySymbol, formatPrice, isOtc, symbolIcon,
} from '@/lib/instruments';

type Instrument = {
  symbol: string; label: string; category: string; mode: string;
  payoutRate: number; minStake: number; maxStake: number; digits: number;
  basePrice: number; isActive: boolean; sortOrder: number;
  price: number; changePct: number;
};

const DURATIONS = [5, 15, 30, 60, 300];
const DUR_LABEL: Record<number, string> = { 5: '5s', 15: '15s', 30: '30s', 60: '1m', 300: '5m' };

const INDICATORS = {
  TREND: ['EMA 20', 'SMA 50', 'SMA 200', 'Bollinger Bands', 'Ichimoku Cloud', 'Parabolic SAR', 'VWAP', 'SuperTrend', 'Donchian Channels'],
  OSCILLATORS: ['RSI 14', 'MACD', 'Stochastic', 'CCI', 'Williams %R', 'Momentum', 'ROC', 'Ultimate Oscillator', 'ATR', 'ADX', 'OBV', 'MFI', 'Aroon'],
};
const TOTAL_INDICATORS = Object.values(INDICATORS).flat().length;

export default function DashboardPage() {
  const { account, balance, refresh } = useUser();
  const [instruments, setInstruments] = useState<Instrument[]>([]);
  const [symbol, setSymbol] = useState('EUR/USD OTC');
  const [kind, setKind] = useState<'area' | 'candles'>('candles');
  const [tf, setTf] = useState('1m');
  const [tool, setTool] = useState<Tool>('none');
  const [indicators, setIndicators] = useState<string[]>([]);
  const [clearSignal, setClearSignal] = useState(0);
  const [price, setPrice] = useState<number | null>(null);
  const [copyOpen, setCopyOpen] = useState(false);
  const [indOpen, setIndOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [symOpen, setSymOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [socialMarkers, setSocialMarkers] = useState(true);
  const [stake, setStake] = useState(10);
  const [duration, setDuration] = useState(5);
  const [busy, setBusy] = useState<'BUY' | 'SELL' | null>(null);
  const [toast, setToast] = useState<{ ok: boolean; msg: string } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const changeRef = useRef<Record<string, number>>({});
  const liveTicks = useRef<Record<string, number>>({});
  const [openTrade, setOpenTrade] = useState<SerializedTrade | null>(null);
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());
  const [settledResult, setSettledResult] = useState<SerializedTrade | null>(null);
  const [aiState, setAiState] = useState<AiTraderState | null>(null);
  const openTradeRef = useRef<SerializedTrade | null>(null);
  const settledTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  openTradeRef.current = openTrade;

  const loadInstruments = useCallback(async () => {
    try {
      const list = await api<Instrument[]>('/instruments');
      setInstruments(list);
      for (const i of list) {
        const ref = i.price > 0 && Number.isFinite(i.changePct)
          ? i.price / (1 + i.changePct / 100)
          : i.price;
        if (ref > 0) changeRef.current[i.symbol] = ref;
      }
      setSymbol((cur) => (list.some((i) => i.symbol === cur) ? cur : (list[0]?.symbol ?? cur)));
    } catch { /* ignore */ }
  }, []);

  const loadTrades = useCallback(async () => {
    try {
      const rows = await api<SerializedTrade[]>('/trades');
      const latestOpen = rows
        .filter((t) => t.status === 'OPEN')
        .sort((a, b) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime())[0] ?? null;
      setOpenTrade(latestOpen);
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    loadTrades();
    api<AiTraderState>('/ai-trader/state').then(setAiState).catch(() => {});
    const s = getSocket();
    const onTradeOpen = (trade: SerializedTrade) => {
      if (trade.status !== 'OPEN') return;
      setSettledResult(null);
      setOpenTrade((prev) => {
        if (!prev) return trade;
        const nextAt = new Date(trade.createdAt ?? 0).getTime();
        const prevAt = new Date(prev.createdAt ?? 0).getTime();
        return nextAt >= prevAt ? trade : prev;
      });
    };
    const onTradeSettled = (payload: { id: string; status: string; pnl: number; exitPrice: number; symbol: string; direction: string }) => {
      const current = openTradeRef.current;
      if (current?.id === payload.id) {
        setSettledResult({ ...current, status: payload.status, pnl: payload.pnl, exitPrice: payload.exitPrice });
        setOpenTrade(null);
        if (settledTimer.current) clearTimeout(settledTimer.current);
        settledTimer.current = setTimeout(() => setSettledResult(null), 4500);
      }
      setTimeout(() => { loadTrades().catch(() => {}); }, 350);
    };
    const onAi = (next: AiTraderState) => setAiState(next);
    s.on('trade:open', onTradeOpen);
    s.on('trade:settled', onTradeSettled);
    s.on('ai-trader:update', onAi);
    return () => {
      s.off('trade:open', onTradeOpen);
      s.off('trade:settled', onTradeSettled);
      s.off('ai-trader:update', onAi);
      if (settledTimer.current) clearTimeout(settledTimer.current);
    };
  }, [loadTrades]);

  useEffect(() => {
    loadInstruments();
    api<{ socialTradeMarkers: boolean }>('/site-settings')
      .then((s) => setSocialMarkers(s.socialTradeMarkers !== false))
      .catch(() => {});
    try {
      const saved = window.localStorage.getItem('tx-chart-kind');
      if (saved === 'area' || saved === 'candles') setKind(saved);
    } catch { /* ignore */ }
  }, [loadInstruments]);

  useEffect(() => {
    const s = getSocket();
    s.emit('market:subscribeAll');
    const onTick = (tick: { symbol: string; price: number }) => {
      liveTicks.current[tick.symbol] = tick.price;
    };
    const onInstruments = () => { loadInstruments(); };
    const onSettings = (p: { socialTradeMarkers?: boolean }) => {
      if (typeof p?.socialTradeMarkers === 'boolean') setSocialMarkers(p.socialTradeMarkers);
    };
    s.on('market:tick', onTick);
    s.on('instruments:updated', onInstruments);
    s.on('site-settings:update', onSettings);
    const iv = setInterval(() => {
      const ticks = liveTicks.current;
      if (!Object.keys(ticks).length) return;
      liveTicks.current = {};
      setInstruments((prev) => prev.map((i) => {
        const nextPrice = ticks[i.symbol];
        if (nextPrice === undefined) return i;
        const ref = changeRef.current[i.symbol] || i.price / (1 + (i.changePct || 0) / 100) || i.price;
        if (ref > 0) changeRef.current[i.symbol] = ref;
        const changePct = ref > 0 ? ((nextPrice - ref) / ref) * 100 : 0;
        return { ...i, price: nextPrice, changePct };
      }));
    }, 800);
    return () => {
      clearInterval(iv);
      s.off('market:tick', onTick);
      s.off('instruments:updated', onInstruments);
      s.off('site-settings:update', onSettings);
      s.emit('market:unsubscribeAll');
    };
  }, [loadInstruments]);

  const active = instruments.find((i) => i.symbol === symbol);
  const payout = active?.payoutRate ?? 0.82;
  const digits = active?.digits ?? 5;

  const changeKind = (next: 'area' | 'candles') => {
    setKind(next);
    try { window.localStorage.setItem('tx-chart-kind', next); } catch { /* ignore */ }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return instruments.filter((i) =>
      !q || i.symbol.toLowerCase().includes(q) || i.label.toLowerCase().includes(q) || i.category.toLowerCase().includes(q));
  }, [instruments, search]);

  const groups = useMemo(() => {
    const map = new Map<string, Instrument[]>();
    for (const i of filtered) {
      const key = i.category || 'Other';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(i);
    }
    return [...map.entries()].sort(
      (a, b) => categoryRank(a[0]) - categoryRank(b[0]) || a[0].localeCompare(b[0]),
    );
  }, [filtered]);

  const notify = useCallback((ok: boolean, msg: string) => {
    setToast({ ok, msg });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4000);
  }, []);

  const place = async (direction: 'BUY' | 'SELL') => {
    setBusy(direction);
    try {
      const created = await post<SerializedTrade>('/trades', { symbol, direction, stake, durationSeconds: duration, accountType: account });
      if (created?.id) {
        setSettledResult(null);
        setOpenTrade((prev) => {
          if (!prev) return created;
          return new Date(created.createdAt ?? 0).getTime() >= new Date(prev.createdAt ?? 0).getTime() ? created : prev;
        });
      }
      notify(true, `${direction} ${displaySymbol(symbol)} · ${usd(stake)} · ${DUR_LABEL[duration]}`);
      await refresh();
    } catch (e) {
      const code = (e as Error).message;
      notify(false, code === 'INSUFFICIENT_FUNDS' ? 'Insufficient balance for this stake.' : code);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex h-[calc(100vh-105px)] flex-col">
      {/* instrument bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-3 py-2">
        <div className="flex items-center gap-2">
          <div className="relative">
            <button
              aria-label="Select market"
              onClick={() => setSymOpen((v) => !v)}
              className="flex h-9 items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-2.5 text-sm font-semibold"
            >
              <span className="text-base leading-none">{symbolIcon(symbol)}</span>
              <span>{displaySymbol(symbol)}</span>
              {isOtc(symbol, active?.mode) && (
                <span className="rounded bg-[var(--surface-3)] px-1 text-[9px] font-semibold uppercase text-[var(--muted)]">OTC</span>
              )}
              <span className="hidden text-[10px] font-medium text-[var(--muted)] sm:inline">· {active?.mode ?? 'OTC'} · LIVE</span>
              <ChevronDown size={14} className="text-[var(--muted)]" />
            </button>
            {symOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => { setSymOpen(false); setSearch(''); }}
                />
                <div className="absolute left-0 top-11 z-50 w-[min(88vw,360px)] rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2 shadow-xl">
                  <div className="relative mb-1.5">
                    <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
                    <input
                      autoFocus
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search pair..."
                      className="h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface-2)] pl-8 pr-2 text-xs outline-none focus:border-[var(--primary)]"
                    />
                  </div>
                  <div className="max-h-[55vh] overflow-y-auto pr-0.5">
                    {groups.length === 0 && (
                      <p className="px-2 py-6 text-center text-xs text-[var(--muted)]">No markets match “{search}”.</p>
                    )}
                    {groups.map(([category, list]) => (
                      <div key={category} className="mb-1">
                        <p className="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">
                          {category}
                        </p>
                        {list.map((i) => (
                          <button
                            key={i.symbol}
                            onClick={() => { setSymbol(i.symbol); setSymOpen(false); setSearch(''); setPrice(null); }}
                            className={cn(
                              'flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-[var(--surface-2)]',
                              i.symbol === symbol && 'bg-[var(--surface-2)]',
                            )}
                          >
                            <span className="w-8 shrink-0 text-center text-base leading-none">{symbolIcon(i.symbol)}</span>
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center gap-1.5">
                                <span className="truncate text-sm font-semibold">{displaySymbol(i.symbol)}</span>
                                {isOtc(i.symbol, i.mode) && (
                                  <span className="rounded bg-[var(--surface-3)] px-1 text-[9px] font-semibold uppercase text-[var(--muted)]">OTC</span>
                                )}
                              </span>
                              <span className="block truncate text-[10px] text-[var(--muted)]">{i.label}</span>
                            </span>
                            <span className="shrink-0 text-right">
                              <span className="block text-[11px] font-semibold tabular-nums">{formatPrice(i.price, i.digits)}</span>
                              <span className={cn(
                                'block text-[10px] tabular-nums',
                                (i.changePct ?? 0) >= 0 ? 'text-emerald-500' : 'text-red-500',
                              )}>
                                {(i.changePct ?? 0) >= 0 ? '+' : ''}{(i.changePct ?? 0).toFixed(2)}%
                              </span>
                            </span>
                            <span className="shrink-0 rounded-md bg-[var(--primary-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--primary-text)]">
                              {(i.payoutRate * 100).toFixed(0)}%
                            </span>
                          </button>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
          <button
            data-testid="ai-chip"
            onClick={() => setAiOpen(true)}
            className={cn(
              'chip border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-ink)] transition hover:brightness-95',
              aiState?.active && 'shadow-[0_0_0_2px_rgba(34,197,94,0.28)]',
            )}
          >
            <Sparkles size={12} /> AI
            {aiState?.active && <span data-testid="ai-chip-live" className="live-dot ml-0.5 h-1.5 w-1.5 rounded-full bg-emerald-700" />}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button onClick={() => setCopyOpen(true)} className="btn btn-outline h-8 gap-1.5 px-3 text-xs">
            <Users size={13} /> Copy Trade <span className="text-[var(--muted)]">+</span>
          </button>
          <Link href="/auto-trade" className="btn btn-outline h-8 gap-1.5 px-3 text-xs">
            <Bot size={13} /> Auto Trade <span className="text-[var(--muted)]">+</span>
          </Link>
        </div>
      </div>

      {/* chart + toolbar */}
      <div className="relative flex min-h-[280px] flex-1 flex-col overflow-hidden border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[var(--border)] px-2 py-1.5">
          <div
            role="group"
            aria-label="Chart type"
            className="flex h-8 shrink-0 items-center rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-0.5"
          >
            <button
              aria-pressed={kind === 'area'}
              onClick={() => changeKind('area')}
              className={cn(
                'flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-semibold transition',
                kind === 'area' ? 'bg-[var(--primary)] text-[var(--primary-ink)]' : 'text-[var(--muted)] hover:text-[var(--text)]',
              )}
            >
              <AreaChart size={13} /> Line/Area
            </button>
            <button
              aria-pressed={kind === 'candles'}
              onClick={() => changeKind('candles')}
              className={cn(
                'flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-semibold transition',
                kind === 'candles' ? 'bg-[var(--primary)] text-[var(--primary-ink)]' : 'text-[var(--muted)] hover:text-[var(--text)]',
              )}
            >
              <CandlestickChart size={13} /> Candles
            </button>
          </div>

          <select
            aria-label="Timeframe"
            value={tf}
            onChange={(e) => setTf(e.target.value)}
            className="h-8 shrink-0 rounded-lg border border-[var(--border)] bg-transparent px-2 text-[11px] text-[var(--muted)] outline-none"
          >
            {['5s', '1m', '5m'].map((t) => <option key={t} value={t}>{t}</option>)}
          </select>

          <span className="mx-0.5 h-4 w-px shrink-0 bg-[var(--border)]" />
          <ToolBtn active={tool === 'trend'} onClick={() => setTool(tool === 'trend' ? 'none' : 'trend')} title="Trendline"><PenLine size={15} /></ToolBtn>
          <ToolBtn active={tool === 'horizontal'} onClick={() => setTool(tool === 'horizontal' ? 'none' : 'horizontal')} title="Horizontal line"><LineIcon size={15} /></ToolBtn>
          <ToolBtn active={tool === 'ray'} onClick={() => setTool(tool === 'ray' ? 'none' : 'ray')} title="Ray"><MoveUpRight size={15} /></ToolBtn>
          <ToolBtn active={tool === 'fib'} onClick={() => setTool(tool === 'fib' ? 'none' : 'fib')} title="Fib retracement"><GitBranch size={15} /></ToolBtn>
          <ToolBtn onClick={() => setClearSignal((v) => v + 1)} title="Clear drawings"><Trash2 size={15} /></ToolBtn>
          <span className="mx-0.5 h-4 w-px shrink-0 bg-[var(--border)]" />
          <button
            onClick={() => setIndOpen(true)}
            className="flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
          >
            <SlidersHorizontal size={14} /> Indicators
          </button>
        </div>

        <div className="relative min-h-0 flex-1">
          <TradingChart
            symbol={symbol} digits={digits} kind={kind} tf={tf} tool={tool}
            indicators={indicators} clearSignal={clearSignal} onPrice={setPrice}
            payout={payout} socialMarkers={socialMarkers}
            activeIndicator={aiState?.active ? aiState.indicator : null}
            aiIndicator={aiState?.active ? aiState.indicator : null}
            openTrade={openTrade && openTrade.symbol === symbol ? openTrade : null}
          />
          {openTrade && !dismissed.has(openTrade.id) && (
            <ActiveTradeCard
              trade={openTrade}
              digits={instruments.find((i) => i.symbol === openTrade.symbol)?.digits ?? digits}
              onDismiss={() => setDismissed((prev) => new Set(prev).add(openTrade.id))}
            />
          )}
          {!openTrade && settledResult && <SettledTradeCard trade={settledResult} />}
        </div>

        {toast && (
          <div className={cn(
            'absolute left-1/2 top-12 z-30 -translate-x-1/2 rounded-lg border px-3 py-2 text-xs font-medium shadow-lg',
            toast.ok ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300',
          )}>
            {toast.msg}
          </div>
        )}
      </div>

      {aiState?.active && <AiStatusBar state={aiState} onOpen={() => setAiOpen(true)} />}

      {/* order ticket */}
      <div className="grid grid-cols-1 gap-3 border-t border-[var(--border)] bg-[var(--surface)] p-3 md:grid-cols-2">
        <Stepper
          label="investment" value={`${stake}`} prefix="$"
          onDec={() => setStake((s) => Math.max(active?.minStake ?? 1, s - 1))}
          onInc={() => setStake((s) => Math.min(active?.maxStake ?? 1000, s + 1))}
          editable
          onValue={(v) => setStake(Math.max(active?.minStake ?? 1, Math.min(active?.maxStake ?? 1000, Number(v) || 0)))}
        />
        <Stepper
          label="duration" value={DUR_LABEL[duration]}
          onDec={() => setDuration((d) => DURATIONS[Math.max(0, DURATIONS.indexOf(d) - 1)])}
          onInc={() => setDuration((d) => DURATIONS[Math.min(DURATIONS.length - 1, DURATIONS.indexOf(d) + 1)])}
        />
        <button
          onClick={() => place('SELL')}
          disabled={busy !== null}
          className="flex h-[58.5px] items-center justify-center gap-2 rounded-2xl bg-gradient-to-b from-red-500 to-red-600 text-base font-semibold text-white shadow-lg shadow-red-500/20 transition hover:brightness-105 disabled:opacity-60"
        >
          <span className="text-xs">▼</span> SELL <span className="text-sm opacity-90">{(payout * 100).toFixed(0)}%</span>
        </button>
        <button
          onClick={() => place('BUY')}
          disabled={busy !== null}
          className="flex h-[58.5px] items-center justify-center gap-2 rounded-2xl bg-gradient-to-b from-emerald-500 to-emerald-600 text-base font-semibold text-white shadow-lg shadow-emerald-500/20 transition hover:brightness-105 disabled:opacity-60"
        >
          <span className="text-xs">▲</span> BUY <span className="text-sm opacity-90">{(payout * 100).toFixed(0)}%</span>
        </button>
      </div>

      {/* footer clocks */}
      <div className="flex items-center justify-between border-t border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-[10px] text-[var(--muted)]">
        <ClientClock />
        <span className="hidden sm:inline">Live market data · {account} account · {usd(balance)} available</span>
        <UtcClock />
      </div>

      <CopyTradeSheet open={copyOpen} onClose={() => setCopyOpen(false)} />
      <IndicatorsModal
        open={indOpen} onClose={() => setIndOpen(false)}
        selected={indicators} onChange={setIndicators}
      />
      <AiTraderModal
        open={aiOpen}
        onClose={() => setAiOpen(false)}
        state={aiState}
        symbol={symbol}
        account={account}
        onUpdate={setAiState}
      />
    </div>
  );
}

function ToolBtn({ active, onClick, title, children }: { active?: boolean; onClick: () => void; title: string; children: React.ReactNode }) {
  return (
    <button
      title={title}
      onClick={onClick}
      className={cn(
        'grid h-8 w-8 shrink-0 place-items-center rounded-lg transition',
        active ? 'bg-[var(--primary)] text-[var(--primary-ink)]' : 'text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]',
      )}
    >
      {children}
    </button>
  );
}

function Stepper({
  label, value, prefix, onDec, onInc, editable, onValue,
}: {
  label: string; value: string; prefix?: string;
  onDec: () => void; onInc: () => void;
  editable?: boolean; onValue?: (v: string) => void;
}) {
  return (
    <div className="flex h-[58.5px] flex-col justify-center rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/60 px-3">
      <div className="flex items-center justify-between">
        <button onClick={onDec} className="grid h-6 w-6 place-items-center rounded-md text-[var(--muted)] hover:bg-[var(--surface-3)]">
          <Minus size={13} />
        </button>
        <div className="text-center">
          <div className="text-base font-bold leading-tight">
            {prefix}{editable ? (
              <input
                value={value}
                onChange={(e) => onValue?.(e.target.value)}
                className="w-14 bg-transparent text-center outline-none"
                inputMode="decimal"
              />
            ) : value}
          </div>
          <div className="text-[10px] uppercase tracking-wide text-[var(--muted)]">{label}</div>
        </div>
        <button onClick={onInc} className="grid h-6 w-6 place-items-center rounded-md text-[var(--muted)] hover:bg-[var(--surface-3)]">
          <Plus size={13} />
        </button>
      </div>
    </div>
  );
}

function IndicatorsModal({
  open, onClose, selected, onChange,
}: { open: boolean; onClose: () => void; selected: string[]; onChange: (v: string[]) => void }) {
  const toggle = (name: string) => {
    onChange(selected.includes(name) ? selected.filter((s) => s !== name) : [...selected, name]);
  };
  return (
    <Modal open={open} onClose={onClose} title={`Indicators · ${TOTAL_INDICATORS} available`} width={560}>
      <div className="space-y-4">
        {Object.entries(INDICATORS).map(([group, items]) => (
          <div key={group}>
            <p className="label mb-2">{group}</p>
            <div className="grid grid-cols-2 gap-1.5">
              {items.map((name) => {
                const active = selected.includes(name);
                return (
                  <button
                    key={name}
                    onClick={() => toggle(name)}
                    className={cn(
                      'flex items-center justify-between rounded-lg border px-2.5 py-2 text-left text-xs transition',
                      active ? 'border-[var(--primary-border)] bg-[var(--primary-soft)] font-semibold' : 'border-[var(--border)] hover:bg-[var(--surface-2)]',
                    )}
                  >
                    <span>{name}</span>
                    {active ? <span className="text-[var(--primary-text)]">●</span> : <span className="text-[10px] text-[var(--muted-2)]">add</span>}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        <p className="text-[11px] text-[var(--muted)]">
          {selected.length} selected · trend overlays draw on the main chart, oscillators open as stacked
          sub-panes below it. All 22 are computed from the live candle series.
        </p>
      </div>
    </Modal>
  );
}

function ClientClock() {
  const [t, setT] = useState('');
  useEffect(() => {
    const iv = setInterval(() => setT(new Date().toLocaleTimeString('en-GB')), 1000);
    setT(new Date().toLocaleTimeString('en-GB'));
    return () => clearInterval(iv);
  }, []);
  return <span>{t} local</span>;
}

function UtcClock() {
  const [t, setT] = useState('');
  useEffect(() => {
    const iv = setInterval(() => setT(new Date().toISOString().slice(11, 19)), 1000);
    setT(new Date().toISOString().slice(11, 19));
    return () => clearInterval(iv);
  }, []);
  return <span>{t} UTC</span>;
}
