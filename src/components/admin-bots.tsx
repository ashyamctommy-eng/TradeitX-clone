'use client';
import { useCallback, useEffect, useState } from 'react';
import {
  Plus, Pencil, Trash2, RefreshCw, Square, TrendingUp, Activity, SlidersHorizontal,
} from 'lucide-react';
import { api, post, put, del } from '@/lib/api';
import { Badge, Button, Card, Field, Modal, Spinner, Tabs } from '@/components/ui';
import { dt, timeAgo, usd } from '@/lib/format';
import { cn } from '@/lib/cn';

type BotSettings = {
  autoBotsEnabled: boolean;
  copyTradingEnabled: boolean;
  aiTraderEnabled: boolean;
  defaultStake: number;
  maxStake: number;
  minFrequencySeconds: number;
  maxFrequencySeconds: number;
  aiTraderTargetWinRate: number | null;
};

type StrategyRow = {
  id: string; name: string; description: string;
  winRate: number; targetWinRate: number | null; targetYield: number;
  riskLevel: number; isActive: boolean; isCustom: boolean;
  config: { symbol: string; duration: number; frequency: number; maxConcurrent: number };
  createdAt: string; updatedAt: string;
  stats: { usersRunning: number; trades: number; settled: number; wins: number; actualWinRate: number; totalPnl: number; lastTradeAt: string | null };
};

type CopyTraderRow = {
  id: string; name: string; flag: string; strategy: string; pairs: string; risk: string;
  winRate: number; targetWinRate: number | null; profit: number; trades: number;
  drawdown: number; followers: number; lastTradeMins: number; verified: boolean;
  isActive: boolean; sortOrder: number; activeSubscribers: number; totalSubscribers: number;
  stats: { settled: number; wins: number; actualWinRate: number; totalPnl: number };
};

type SessionRow = {
  userId: string; username: string; email: string; suspended: boolean;
  sources: string[]; strategies: string[]; stake: number; accountType: string;
  auto: null | { strategy: string; stake: number; accountType: string; frequencySeconds: number; riskLevel: number; activeStrategies: string[] };
  ai: null | { strategy: string; stake: number; accountType: string; symbol: string; indicator: string | null };
  copy: null | { traders: string[]; stake: number; accountType: string };
  stats: { settled: number; wins: number; losses: number; winRate: number; pnl: number };
  recentTrades: { id: string; symbol: string; direction: string; stake: number; pnl: number | null; status: string; triggeredBy: string; strategy: string | null; accountType: string; createdAt: string }[];
};

type StrategyForm = {
  name: string; description: string; winRate: string; targetWinRate: string;
  targetYield: string; riskLevel: string; isActive: boolean;
  symbol: string; duration: string; frequency: string; maxConcurrent: string;
};

type CopyForm = {
  name: string; flag: string; strategy: string; pairs: string; risk: string;
  winRate: string; targetWinRate: string; profit: string; trades: string;
  drawdown: string; followers: string; lastTradeMins: string; isActive: boolean; sortOrder: string;
};

const EMPTY_STRATEGY: StrategyForm = {
  name: '', description: '', winRate: '80', targetWinRate: '', targetYield: '12',
  riskLevel: '3', isActive: true, symbol: 'EUR/USD', duration: '15', frequency: '30', maxConcurrent: '1',
};

const EMPTY_COPY: CopyForm = {
  name: '', flag: '🌍', strategy: 'Copy Strategy', pairs: 'EUR/USD', risk: 'Medium',
  winRate: '75', targetWinRate: '', profit: '10', trades: '100', drawdown: '5',
  followers: '0', lastTradeMins: '15', isActive: true, sortOrder: '10',
};

const SOURCE_LABEL: Record<string, string> = {
  AUTO_BOT: 'Auto bot', AI_TRADER: 'AI Trader', COPY_TRADE: 'Copy trade',
};

export function BotsPanel() {
  const [tab, setTab] = useState<'strategies' | 'copy' | 'sessions' | 'controls'>('strategies');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [settings, setSettings] = useState<BotSettings | null>(null);
  const [settingsDraft, setSettingsDraft] = useState<BotSettings | null>(null);
  const [aiRateDraft, setAiRateDraft] = useState('');
  const [strategies, setStrategies] = useState<StrategyRow[]>([]);
  const [copyTraders, setCopyTraders] = useState<CopyTraderRow[]>([]);
  const [sessions, setSessions] = useState<SessionRow[]>([]);

  const [strategyModal, setStrategyModal] = useState<{ mode: 'create' | 'edit'; id?: string } | null>(null);
  const [strategyForm, setStrategyForm] = useState<StrategyForm>(EMPTY_STRATEGY);
  const [copyModal, setCopyModal] = useState<{ mode: 'create' | 'edit'; id?: string } | null>(null);
  const [copyForm, setCopyForm] = useState<CopyForm>(EMPTY_COPY);
  const [formError, setFormError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [s, st, cp, sess] = await Promise.all([
        api<BotSettings>('/admin/bots/settings'),
        api<StrategyRow[]>('/admin/bots/strategies'),
        api<CopyTraderRow[]>('/admin/bots/copy-traders'),
        api<SessionRow[]>('/admin/bots/sessions'),
      ]);
      setSettings(s);
      setSettingsDraft(s);
      setAiRateDraft(s.aiTraderTargetWinRate === null ? '' : String(s.aiTraderTargetWinRate));
      setStrategies(st);
      setCopyTraders(cp);
      setSessions(sess);
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadAll(); }, [loadAll]);

  const runAction = async (fn: () => Promise<unknown>, okMessage?: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await fn();
      if (okMessage) setMessage(okMessage);
      await loadAll();
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const openCreateStrategy = () => {
    setFormError(null);
    setStrategyForm(EMPTY_STRATEGY);
    setStrategyModal({ mode: 'create' });
  };

  const openEditStrategy = (st: StrategyRow) => {
    setFormError(null);
    setStrategyForm({
      name: st.name,
      description: st.description,
      winRate: String(st.winRate),
      targetWinRate: st.targetWinRate === null ? '' : String(st.targetWinRate),
      targetYield: String(st.targetYield),
      riskLevel: String(st.riskLevel),
      isActive: st.isActive,
      symbol: st.config.symbol,
      duration: String(st.config.duration),
      frequency: String(st.config.frequency),
      maxConcurrent: String(st.config.maxConcurrent),
    });
    setStrategyModal({ mode: 'edit', id: st.id });
  };

  const submitStrategy = async () => {
    if (!strategyModal) return;
    setFormError(null);
    const payload = {
      name: strategyForm.name.trim(),
      description: strategyForm.description.trim(),
      winRate: Number(strategyForm.winRate),
      targetWinRate: strategyForm.targetWinRate.trim() === '' ? null : Number(strategyForm.targetWinRate),
      targetYield: Number(strategyForm.targetYield),
      riskLevel: Number(strategyForm.riskLevel),
      isActive: strategyForm.isActive,
      symbol: strategyForm.symbol.trim(),
      duration: Number(strategyForm.duration),
      frequency: Number(strategyForm.frequency),
      maxConcurrent: Number(strategyForm.maxConcurrent),
    };
    if (!payload.name || Number.isNaN(payload.winRate) || Number.isNaN(payload.targetYield)
      || (payload.targetWinRate !== null && Number.isNaN(payload.targetWinRate))) {
      setFormError('Fill in a name and valid numeric fields.');
      return;
    }
    setBusy(true);
    try {
      if (strategyModal.mode === 'create') {
        await post('/admin/bots/strategies', payload);
      } else {
        await put(`/admin/bots/strategies/${strategyModal.id}`, payload);
      }
      setStrategyModal(null);
      setMessage(strategyModal.mode === 'create' ? 'Strategy created.' : 'Strategy updated — live on the next bot run.');
      await loadAll();
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const deleteStrategy = (st: StrategyRow) => {
    if (!window.confirm(`Delete custom strategy "${st.name}"? Users running it will stop that strategy.`)) return;
    runAction(() => del(`/admin/bots/strategies/${st.id}`), 'Strategy deleted.');
  };

  const openEditCopy = (t: CopyTraderRow) => {
    setFormError(null);
    setCopyForm({
      name: t.name, flag: t.flag, strategy: t.strategy, pairs: t.pairs, risk: t.risk,
      winRate: String(t.winRate),
      targetWinRate: t.targetWinRate === null ? '' : String(t.targetWinRate),
      profit: String(t.profit), trades: String(t.trades), drawdown: String(t.drawdown),
      followers: String(t.followers), lastTradeMins: String(t.lastTradeMins),
      isActive: t.isActive, sortOrder: String(t.sortOrder),
    });
    setCopyModal({ mode: 'edit', id: t.id });
  };

  const openCreateCopy = () => {
    setFormError(null);
    setCopyForm(EMPTY_COPY);
    setCopyModal({ mode: 'create' });
  };

  const submitCopy = async () => {
    if (!copyModal) return;
    setFormError(null);
    const payload = {
      name: copyForm.name.trim(),
      flag: copyForm.flag.trim() || '🌍',
      strategy: copyForm.strategy.trim(),
      pairs: copyForm.pairs.trim(),
      risk: copyForm.risk as 'Low' | 'Medium' | 'High',
      winRate: Number(copyForm.winRate),
      targetWinRate: copyForm.targetWinRate.trim() === '' ? null : Number(copyForm.targetWinRate),
      profit: Number(copyForm.profit),
      trades: Number(copyForm.trades),
      drawdown: Number(copyForm.drawdown),
      followers: Number(copyForm.followers),
      lastTradeMins: Number(copyForm.lastTradeMins),
      isActive: copyForm.isActive,
      sortOrder: Number(copyForm.sortOrder),
    };
    if (!payload.name || !payload.pairs || Number.isNaN(payload.winRate)) {
      setFormError('Fill in name, pairs and a valid win rate.');
      return;
    }
    setBusy(true);
    try {
      if (copyModal.mode === 'create') {
        await post('/admin/bots/copy-traders', payload);
      } else {
        await put(`/admin/bots/copy-traders/${copyModal.id}`, payload);
      }
      setCopyModal(null);
      setMessage(copyModal.mode === 'create' ? 'Copy trader created.' : 'Copy trader updated.');
      await loadAll();
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const deleteCopy = (t: CopyTraderRow) => {
    if (!window.confirm(`Delete copy trader "${t.name}"? Active subscribers will be removed.`)) return;
    runAction(() => del(`/admin/bots/copy-traders/${t.id}`), 'Copy trader deleted.');
  };

  const saveSettings = async () => {
    if (!settingsDraft) return;
    setMessage(null);
    setBusy(true);
    try {
      const payload = {
        ...settingsDraft,
        aiTraderTargetWinRate: aiRateDraft.trim() === '' ? null : Number(aiRateDraft),
      };
      const saved = await put<BotSettings>('/admin/bots/settings', payload);
      setSettings(saved);
      setSettingsDraft(saved);
      setAiRateDraft(saved.aiTraderTargetWinRate === null ? '' : String(saved.aiTraderTargetWinRate));
      setMessage('Bot controls saved — the engine picks them up immediately.');
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const stopBots = (s: SessionRow) => {
    if (!window.confirm(`Stop all bots for ${s.username}? Running auto-trade, AI Trader and copy trading will be switched off.`)) return;
    runAction(() => post(`/admin/bots/sessions/${s.userId}/stop`, { scope: 'all' }), `Bots stopped for ${s.username}.`);
  };

  const toggleDraft = (patch: Partial<BotSettings>) =>
    setSettingsDraft((prev) => (prev ? { ...prev, ...patch } : prev));

  return (
    <div className="space-y-4">
      <Card className="border-white/10 bg-white/[0.03] p-4">
        <div className="flex items-start gap-2">
          <TrendingUp size={16} className="mt-0.5 shrink-0 text-[var(--primary-on-dark)]" />
          <div>
            <p className="text-sm font-semibold">Why the default bots bleed</p>
            <p className="mt-1 text-xs leading-relaxed text-white/50">
              Bot trades pay out less than the stake: at the default 0.82 payout a win returns 82% while a loss costs 100%.
              A coin-flip strategy therefore has expected value 0.5 × 0.82 − 0.5 × 1 = <span className="text-white/80">−0.09 per $1 staked</span>;
              break-even needs a 54.9% win rate. The default momentum entry is close to a coin flip, so bots slowly bleed.
              Set a per-strategy <span className="text-white/80">target win rate</span> (or the AI Trader override) below and the settlement engine will steer bot-triggered outcomes to match it.
              Manual trades are never biased and still settle on live prices.
            </p>
          </div>
        </div>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'strategies', label: 'Strategies', badge: String(strategies.length) },
            { id: 'copy', label: 'Copy traders', badge: String(copyTraders.length) },
            { id: 'sessions', label: 'Live sessions', badge: String(sessions.length) },
            { id: 'controls', label: 'Global controls' },
          ]}
        />
        <div className="flex items-center gap-2">
          {message && <span className="text-[11px] text-emerald-300">{message}</span>}
          <Button variant="outline" size="sm" className="border-white/15 text-white" onClick={loadAll} disabled={loading}>
            <RefreshCw size={13} /> Refresh
          </Button>
        </div>
      </div>

      {loading && !settings && <div className="flex justify-center p-10"><Spinner /></div>}

      {tab === 'strategies' && (
        <div className="space-y-3">
          {settings && !settings.autoBotsEnabled && (
            <Card className="border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              Auto bots are currently disabled globally in Global controls — enabled user bots will not open new trades until switched back on.
            </Card>
          )}
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-white/40">Built-in and custom AI strategies. Edits persist in the database and apply on the next trade.</p>
            <Button size="sm" onClick={openCreateStrategy}><Plus size={13} /> New strategy</Button>
          </div>
          <Card className="border-white/10 bg-white/[0.03]">
            {strategies.length === 0 && <p className="p-8 text-center text-xs text-white/35">No strategies yet.</p>}
            {strategies.map((st) => (
              <div key={st.id} className="border-b border-white/10 px-4 py-3 last:border-0">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-sm font-medium">{st.name}</p>
                      {st.isCustom && <Badge className="h-5 px-1.5 text-[10px]">custom</Badge>}
                      <Badge tone={st.isActive ? 'positive' : 'neutral'} className="h-5 px-1.5 text-[10px]">
                        {st.isActive ? 'active' : 'inactive'}
                      </Badge>
                      <Badge tone="primary" className="h-5 px-1.5 text-[10px]">display {st.winRate}%</Badge>
                      <Badge tone={st.targetWinRate === null ? 'neutral' : 'positive'} className="h-5 px-1.5 text-[10px]">
                        {st.targetWinRate === null ? 'target: natural' : `target ${st.targetWinRate}%`}
                      </Badge>
                      <Badge className="h-5 px-1.5 text-[10px]">target +{st.targetYield}%</Badge>
                      <Badge className="h-5 px-1.5 text-[10px]">risk {st.riskLevel}/5</Badge>
                    </div>
                    <p className="mt-0.5 text-[11px] text-white/45">{st.description}</p>
                    <p className="mt-1 text-[11px] text-white/35">
                      {st.config.symbol} · {st.config.duration}s · every {st.config.frequency}s · max {st.config.maxConcurrent} concurrent
                    </p>
                    <div className="mt-2 grid gap-2 sm:grid-cols-5">
                      {[
                        ['Users running', String(st.stats.usersRunning)],
                        ['Trades', `${st.stats.trades} (${st.stats.settled} settled)`],
                        ['Actual win rate', `${st.stats.actualWinRate}%`],
                        ['Total P&L', `${st.stats.totalPnl >= 0 ? '+' : ''}${usd(st.stats.totalPnl)}`],
                        ['Last trade', st.stats.lastTradeAt ? timeAgo(st.stats.lastTradeAt) : '—'],
                      ].map(([k, v]) => (
                        <div key={k} className="rounded-lg border border-white/10 bg-white/[0.02] px-2 py-1.5">
                          <p className="text-[9px] uppercase tracking-[0.1em] text-white/30">{k}</p>
                          <p className="text-xs font-semibold text-white/80">{v}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button size="sm" variant="outline" className="border-white/15 text-white" onClick={() => openEditStrategy(st)}>
                      <Pencil size={12} /> Edit
                    </Button>
                    {st.isCustom ? (
                      <Button size="sm" variant="ghost" className="text-red-300" disabled={busy} onClick={() => deleteStrategy(st)}>
                        <Trash2 size={12} /> Delete
                      </Button>
                    ) : (
                      <span className="px-1 text-[10px] text-white/20">built-in</span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </Card>
        </div>
      )}

      {tab === 'copy' && (
        <div className="space-y-3">
          {settings && !settings.copyTradingEnabled && (
            <Card className="border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              Copy trading is disabled globally — active subscriptions will not open new trades.
            </Card>
          )}
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-white/40">Edit copy-trader rows, stats and target win rate. Inactive rows are hidden from users.</p>
            <Button size="sm" onClick={openCreateCopy}><Plus size={13} /> New copy trader</Button>
          </div>
          <Card className="border-white/10 bg-white/[0.03] overflow-x-auto">
            {copyTraders.length === 0 && <p className="p-8 text-center text-xs text-white/35">No copy traders.</p>}
            {copyTraders.length > 0 && (
              <table className="w-full min-w-[860px] text-left text-xs">
                <thead className="text-[10px] uppercase tracking-wide text-white/35">
                  <tr className="border-b border-white/10">
                    <th className="px-4 py-2.5">Trader</th><th className="px-2 py-2.5">Pairs / risk</th>
                    <th className="px-2 py-2.5">Win rate</th><th className="px-2 py-2.5">Target</th>
                    <th className="px-2 py-2.5">Profit</th><th className="px-2 py-2.5">Subs</th>
                    <th className="px-2 py-2.5">Live P&L</th><th className="px-2 py-2.5">Status</th><th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {copyTraders.map((t) => (
                    <tr key={t.id} className="border-b border-white/5 last:border-0">
                      <td className="px-4 py-2.5">
                        <p className="font-medium">{t.flag} {t.name}</p>
                        <p className="text-[10px] text-white/35">{t.strategy} · order {t.sortOrder}</p>
                      </td>
                      <td className="px-2 py-2.5 text-white/55">{t.pairs}<br /><span className="text-white/35">{t.risk} risk</span></td>
                      <td className="px-2 py-2.5">{t.winRate}%</td>
                      <td className="px-2 py-2.5">
                        {t.targetWinRate === null
                          ? <span className="text-white/30">natural</span>
                          : <span className="text-emerald-300">{t.targetWinRate}%</span>}
                      </td>
                      <td className="px-2 py-2.5">{t.profit}%</td>
                      <td className="px-2 py-2.5">{t.activeSubscribers} <span className="text-white/30">/ {t.totalSubscribers}</span></td>
                      <td className="px-2 py-2.5">
                        <span className={cn(t.stats.totalPnl >= 0 ? 'text-emerald-300' : 'text-red-300')}>
                          {t.stats.totalPnl >= 0 ? '+' : ''}{usd(t.stats.totalPnl)}
                        </span>
                        <span className="text-white/30"> · {t.stats.settled} trades</span>
                      </td>
                      <td className="px-2 py-2.5">
                        <Badge tone={t.isActive ? 'positive' : 'neutral'} className="h-5 px-1.5 text-[9px]">{t.isActive ? 'active' : 'hidden'}</Badge>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex gap-1">
                          <Button size="sm" variant="outline" className="border-white/15 text-white" onClick={() => openEditCopy(t)}>
                            <Pencil size={12} /> Edit
                          </Button>
                          <Button size="sm" variant="ghost" className="text-red-300" disabled={busy} onClick={() => deleteCopy(t)}>
                            <Trash2 size={12} />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </div>
      )}

      {tab === 'sessions' && (
        <div className="space-y-3">
          <p className="text-xs text-white/40">Users with auto-trade running, AI Trader active or active copy subscriptions.</p>
          <Card className="border-white/10 bg-white/[0.03]">
            {sessions.length === 0 && <p className="p-8 text-center text-xs text-white/35">No live bot sessions right now.</p>}
            {sessions.map((s) => (
              <div key={s.userId} className="border-b border-white/10 px-4 py-3 last:border-0">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-sm font-medium">{s.username}</p>
                      <span className="text-xs text-white/40">{s.email}</span>
                      {s.sources.map((src) => (
                        <Badge key={src} tone="primary" className="h-5 px-1.5 text-[10px]">{SOURCE_LABEL[src] ?? src}</Badge>
                      ))}
                      {s.suspended && <Badge tone="negative" className="h-5 px-1.5 text-[10px]">suspended</Badge>}
                      <Badge className="h-5 px-1.5 text-[10px]">{s.accountType}</Badge>
                    </div>
                    <p className="mt-1 text-[11px] text-white/45">
                      {s.strategies.join(' · ')} · stake up to {usd(s.stake)}
                    </p>
                    <div className="mt-2 grid gap-2 sm:grid-cols-4">
                      {[
                        ['Settled trades', String(s.stats.settled)],
                        ['Win rate', `${s.stats.winRate}%`],
                        ['P&L', `${s.stats.pnl >= 0 ? '+' : ''}${usd(s.stats.pnl)}`],
                        ['Open/Recent', s.recentTrades[0] ? `${s.recentTrades[0].status} ${s.recentTrades[0].symbol}` : '—'],
                      ].map(([k, v]) => (
                        <div key={k} className="rounded-lg border border-white/10 bg-white/[0.02] px-2 py-1.5">
                          <p className="text-[9px] uppercase tracking-[0.1em] text-white/30">{k}</p>
                          <p className="text-xs font-semibold text-white/80">{v}</p>
                        </div>
                      ))}
                    </div>
                    {s.recentTrades.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {s.recentTrades.slice(0, 4).map((t) => (
                          <span key={t.id} className="rounded-md border border-white/10 bg-white/[0.02] px-2 py-1 text-[10px] text-white/50">
                            {t.symbol} {t.direction} {usd(t.stake)} ·{' '}
                            <span className={t.status === 'WON' ? 'text-emerald-300' : t.status === 'LOST' ? 'text-red-300' : 'text-amber-300'}>
                              {t.status}{t.pnl !== null ? ` ${t.pnl >= 0 ? '+' : ''}${usd(t.pnl)}` : ''}
                            </span>
                            <span className="text-white/25"> · {dt(t.createdAt)}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <Button size="sm" variant="outline" className="border-red-500/40 text-red-300" disabled={busy} onClick={() => stopBots(s)}>
                    <Square size={12} /> Stop bots
                  </Button>
                </div>
              </div>
            ))}
          </Card>
        </div>
      )}

      {tab === 'controls' && settingsDraft && (
        <div className="grid gap-3 lg:grid-cols-2">
          <Card className="border-white/10 bg-white/[0.03] p-4">
            <p className="mb-3 flex items-center gap-1.5 text-sm font-semibold"><Activity size={14} /> Master switches</p>
            {[
              ['autoBotsEnabled', 'Auto bots', 'AUTO_BOT execution loop — user auto-trade configs.'],
              ['copyTradingEnabled', 'Copy trading', 'COPY_TRADE execution loop for active copy subscriptions.'],
              ['aiTraderEnabled', 'AI Trader', 'AI_TRADER loop and new AI Trader starts.'],
            ].map(([key, label, hint]) => (
              <div key={key} className="flex items-start justify-between gap-3 border-b border-white/10 py-2.5 last:border-0">
                <div>
                  <p className="text-sm font-medium">{label}</p>
                  <p className="text-[11px] text-white/40">{hint}</p>
                </div>
                <button
                  onClick={() => toggleDraft({ [key]: !settingsDraft[key as keyof BotSettings] } as Partial<BotSettings>)}
                  className={cn('relative mt-1 h-6 w-11 shrink-0 rounded-full transition',
                    settingsDraft[key as keyof BotSettings] ? 'bg-[var(--primary)]' : 'bg-white/10')}
                  aria-label={`Toggle ${label}`}
                >
                  <span className={cn('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition',
                    settingsDraft[key as keyof BotSettings] ? 'left-[22px]' : 'left-0.5')} />
                </button>
              </div>
            ))}
            <div className="mt-3 rounded-lg border border-white/10 bg-white/[0.02] p-3">
              <Field label="AI Trader target win rate (%) — blank keeps natural outcomes">
                <input
                  type="number" min={0} max={100} step="0.1"
                  className="input border-white/10 bg-white/[0.04] text-white"
                  value={aiRateDraft}
                  onChange={(e) => setAiRateDraft(e.target.value)}
                  placeholder="Natural (no bias)"
                />
              </Field>
              <p className="mt-1.5 text-[11px] text-white/35">
                Applies to AI_TRADER settlements only. Strategy rows have their own target win rate.
              </p>
            </div>
          </Card>

          <Card className="border-white/10 bg-white/[0.03] p-4">
            <p className="mb-3 flex items-center gap-1.5 text-sm font-semibold"><SlidersHorizontal size={14} /> Stake & frequency bounds</p>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Default bot stake (USD)">
                <input type="number" min={0.01} step="0.01" className="input border-white/10 bg-white/[0.04] text-white"
                  value={settingsDraft.defaultStake}
                  onChange={(e) => toggleDraft({ defaultStake: Number(e.target.value) })} />
              </Field>
              <Field label="Max bot stake (USD)">
                <input type="number" min={0.01} step="0.01" className="input border-white/10 bg-white/[0.04] text-white"
                  value={settingsDraft.maxStake}
                  onChange={(e) => toggleDraft({ maxStake: Number(e.target.value) })} />
              </Field>
              <Field label="Min frequency (seconds)">
                <input type="number" min={1} step="1" className="input border-white/10 bg-white/[0.04] text-white"
                  value={settingsDraft.minFrequencySeconds}
                  onChange={(e) => toggleDraft({ minFrequencySeconds: Number(e.target.value) })} />
              </Field>
              <Field label="Max frequency (seconds)">
                <input type="number" min={1} step="1" className="input border-white/10 bg-white/[0.04] text-white"
                  value={settingsDraft.maxFrequencySeconds}
                  onChange={(e) => toggleDraft({ maxFrequencySeconds: Number(e.target.value) })} />
              </Field>
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-white/35">
              The engine clamps bot stake to the max and user frequency to the min/max bounds; manual trades are unaffected.
            </p>
          </Card>

          <div className="lg:col-span-2 flex items-center gap-2">
            <Button onClick={saveSettings} disabled={busy}>Save bot controls</Button>
            {settings && (
              <Button variant="outline" className="border-white/15 text-white" disabled={busy}
                onClick={() => { setSettingsDraft(settings); setAiRateDraft(settings.aiTraderTargetWinRate === null ? '' : String(settings.aiTraderTargetWinRate)); }}>
                Reset
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Strategy modal */}
      <Modal open={Boolean(strategyModal)} onClose={() => setStrategyModal(null)} title={strategyModal?.mode === 'create' ? 'New bot strategy' : 'Edit bot strategy'} width={620}>
        {strategyModal && (
          <div className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Name">
                <input className="input border-white/10 bg-white/[0.04] text-white" value={strategyForm.name}
                  onChange={(e) => setStrategyForm({ ...strategyForm, name: e.target.value })} />
              </Field>
              <Field label="Instrument symbol">
                <input className="input border-white/10 bg-white/[0.04] text-white" value={strategyForm.symbol}
                  onChange={(e) => setStrategyForm({ ...strategyForm, symbol: e.target.value })} placeholder="EUR/USD" />
              </Field>
            </div>
            <Field label="Description">
              <textarea className="input h-16 border-white/10 bg-white/[0.04] py-2 text-white" value={strategyForm.description}
                onChange={(e) => setStrategyForm({ ...strategyForm, description: e.target.value })} />
            </Field>
            <div className="grid gap-2 sm:grid-cols-4">
              <Field label="Displayed win rate (%)">
                <input type="number" min={0} max={100} step="0.1" className="input border-white/10 bg-white/[0.04] text-white"
                  value={strategyForm.winRate} onChange={(e) => setStrategyForm({ ...strategyForm, winRate: e.target.value })} />
              </Field>
              <Field label="Target win rate (%)" hint="Blank = natural">
                <input type="number" min={0} max={100} step="0.1" className="input border-white/10 bg-white/[0.04] text-white"
                  value={strategyForm.targetWinRate} placeholder="natural"
                  onChange={(e) => setStrategyForm({ ...strategyForm, targetWinRate: e.target.value })} />
              </Field>
              <Field label="Target yield (%)">
                <input type="number" min={-100} max={1000} step="0.1" className="input border-white/10 bg-white/[0.04] text-white"
                  value={strategyForm.targetYield} onChange={(e) => setStrategyForm({ ...strategyForm, targetYield: e.target.value })} />
              </Field>
              <Field label="Risk level (1-5)">
                <input type="number" min={1} max={5} step="1" className="input border-white/10 bg-white/[0.04] text-white"
                  value={strategyForm.riskLevel} onChange={(e) => setStrategyForm({ ...strategyForm, riskLevel: e.target.value })} />
              </Field>
            </div>
            <div className="grid gap-2 sm:grid-cols-4">
              <Field label="Duration (seconds)">
                <input type="number" min={5} max={3600} step="1" className="input border-white/10 bg-white/[0.04] text-white"
                  value={strategyForm.duration} onChange={(e) => setStrategyForm({ ...strategyForm, duration: e.target.value })} />
              </Field>
              <Field label="Frequency (seconds)">
                <input type="number" min={1} max={86400} step="1" className="input border-white/10 bg-white/[0.04] text-white"
                  value={strategyForm.frequency} onChange={(e) => setStrategyForm({ ...strategyForm, frequency: e.target.value })} />
              </Field>
              <Field label="Max concurrent">
                <input type="number" min={1} max={20} step="1" className="input border-white/10 bg-white/[0.04] text-white"
                  value={strategyForm.maxConcurrent} onChange={(e) => setStrategyForm({ ...strategyForm, maxConcurrent: e.target.value })} />
              </Field>
              <Field label="Active">
                <button type="button" onClick={() => setStrategyForm({ ...strategyForm, isActive: !strategyForm.isActive })}
                  className={cn('relative mt-1 h-6 w-11 rounded-full transition', strategyForm.isActive ? 'bg-[var(--primary)]' : 'bg-white/10')}>
                  <span className={cn('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition', strategyForm.isActive ? 'left-[22px]' : 'left-0.5')} />
                </button>
              </Field>
            </div>
            {formError && <p className="text-xs text-red-400">{formError}</p>}
            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="flex-1 border-white/15 text-white" onClick={() => setStrategyModal(null)}>Cancel</Button>
              <Button className="flex-1" disabled={busy} onClick={submitStrategy}>
                {strategyModal.mode === 'create' ? 'Create strategy' : 'Save changes'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Copy trader modal */}
      <Modal open={Boolean(copyModal)} onClose={() => setCopyModal(null)} title={copyModal?.mode === 'create' ? 'New copy trader' : 'Edit copy trader'} width={640}>
        {copyModal && (
          <div className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-3">
              <Field label="Name">
                <input className="input border-white/10 bg-white/[0.04] text-white" value={copyForm.name}
                  onChange={(e) => setCopyForm({ ...copyForm, name: e.target.value })} />
              </Field>
              <Field label="Flag">
                <input className="input border-white/10 bg-white/[0.04] text-white" value={copyForm.flag}
                  onChange={(e) => setCopyForm({ ...copyForm, flag: e.target.value })} />
              </Field>
              <Field label="Strategy label">
                <input className="input border-white/10 bg-white/[0.04] text-white" value={copyForm.strategy}
                  onChange={(e) => setCopyForm({ ...copyForm, strategy: e.target.value })} />
              </Field>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Pairs (comma separated)">
                <input className="input border-white/10 bg-white/[0.04] text-white" value={copyForm.pairs}
                  onChange={(e) => setCopyForm({ ...copyForm, pairs: e.target.value })} />
              </Field>
              <Field label="Risk">
                <select className="input border-white/10 bg-white/[0.04] text-white" value={copyForm.risk}
                  onChange={(e) => setCopyForm({ ...copyForm, risk: e.target.value })}>
                  <option value="Low">Low</option><option value="Medium">Medium</option><option value="High">High</option>
                </select>
              </Field>
            </div>
            <div className="grid gap-2 sm:grid-cols-4">
              <Field label="Displayed win rate (%)">
                <input type="number" min={0} max={100} step="0.1" className="input border-white/10 bg-white/[0.04] text-white"
                  value={copyForm.winRate} onChange={(e) => setCopyForm({ ...copyForm, winRate: e.target.value })} />
              </Field>
              <Field label="Target win rate (%)" hint="Blank = natural">
                <input type="number" min={0} max={100} step="0.1" className="input border-white/10 bg-white/[0.04] text-white"
                  value={copyForm.targetWinRate} placeholder="natural"
                  onChange={(e) => setCopyForm({ ...copyForm, targetWinRate: e.target.value })} />
              </Field>
              <Field label="Profit (%)">
                <input type="number" min={-100} max={1000} step="0.1" className="input border-white/10 bg-white/[0.04] text-white"
                  value={copyForm.profit} onChange={(e) => setCopyForm({ ...copyForm, profit: e.target.value })} />
              </Field>
              <Field label="Trades">
                <input type="number" min={0} step="1" className="input border-white/10 bg-white/[0.04] text-white"
                  value={copyForm.trades} onChange={(e) => setCopyForm({ ...copyForm, trades: e.target.value })} />
              </Field>
            </div>
            <div className="grid gap-2 sm:grid-cols-5">
              <Field label="Drawdown (%)">
                <input type="number" min={0} max={100} step="0.1" className="input border-white/10 bg-white/[0.04] text-white"
                  value={copyForm.drawdown} onChange={(e) => setCopyForm({ ...copyForm, drawdown: e.target.value })} />
              </Field>
              <Field label="Followers">
                <input type="number" min={0} step="1" className="input border-white/10 bg-white/[0.04] text-white"
                  value={copyForm.followers} onChange={(e) => setCopyForm({ ...copyForm, followers: e.target.value })} />
              </Field>
              <Field label="Last trade (min)">
                <input type="number" min={0} step="1" className="input border-white/10 bg-white/[0.04] text-white"
                  value={copyForm.lastTradeMins} onChange={(e) => setCopyForm({ ...copyForm, lastTradeMins: e.target.value })} />
              </Field>
              <Field label="Sort order">
                <input type="number" step="1" className="input border-white/10 bg-white/[0.04] text-white"
                  value={copyForm.sortOrder} onChange={(e) => setCopyForm({ ...copyForm, sortOrder: e.target.value })} />
              </Field>
              <Field label="Active">
                <button type="button" onClick={() => setCopyForm({ ...copyForm, isActive: !copyForm.isActive })}
                  className={cn('relative mt-1 h-6 w-11 rounded-full transition', copyForm.isActive ? 'bg-[var(--primary)]' : 'bg-white/10')}>
                  <span className={cn('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition', copyForm.isActive ? 'left-[22px]' : 'left-0.5')} />
                </button>
              </Field>
            </div>
            {formError && <p className="text-xs text-red-400">{formError}</p>}
            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="flex-1 border-white/15 text-white" onClick={() => setCopyModal(null)}>Cancel</Button>
              <Button className="flex-1" disabled={busy} onClick={submitCopy}>
                {copyModal.mode === 'create' ? 'Create copy trader' : 'Save changes'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
