'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Search, RefreshCw, Eye, Ban, RotateCcw, ShieldAlert, Wallet, ArrowDownLeft, ArrowUpRight,
} from 'lucide-react';
import { api, post } from '@/lib/api';
import { Badge, Button, Card, Field, Modal, Spinner } from '@/components/ui';
import { dt, timeAgo, usd } from '@/lib/format';
import { cn } from '@/lib/cn';

type UserRow = {
  id: string; email: string; username: string; userType: string;
  frozen: boolean; suspended: boolean;
  suspendedAt: string | null; suspendedUntil: string | null; suspensionReason: string | null;
  kycRequired: boolean; country: string; phoneNumber: string | null;
  preferredAccountType: string; createdAt: string; lastActiveAt: string | null; lastActivity: string;
  balances: Record<string, { amount: number; locked: number }>;
  totalDeposits: number; totalWithdrawals: number;
  depositCount: number; withdrawalCount: number;
  openTrades: number; pendingWithdrawals: number;
};

type TradeRow = {
  id: string; symbol: string; direction: string; accountType: string; stake: number;
  pnl: number | null; status: string; triggeredBy: string; strategy: string | null;
  createdAt: string;
};

type TxRow = {
  id: string; type: string; accountType: string; amount: number; provider: string;
  providerRef: string | null; destination: string | null; status: string; stage: string | null;
  reason: string | null; details: string; createdAt: string;
};

type Detail = UserRow & {
  countryCode: string;
  totals: { deposits: number; withdrawals: number; openTrades: number; botTrades: number; botWinRate: number; botPnl: number };
  autoTrade: null | {
    isRunning: boolean; activeStrategies: string[]; strategyNames: string[];
    frequencySeconds: number; fixedAmount: number; riskLevel: number;
    reinvestProfits: boolean; useMarketAnalysis: boolean; updatedAt: string;
  };
  aiTrader: null | {
    active: boolean; amount: number; symbol: string; accountType: string; indicator: string | null;
    lastAnalyzedAt: string | null; trades: number; wins: number; losses: number; pnl: number;
  };
  copySubscriptions: { id: string; traderId: string; traderName: string; active: boolean; pairs: string; risk: string }[];
  trades: TradeRow[];
  transactions: TxRow[];
  withdrawals: { id: string; amount: number; method: string; destination: string | null; status: string; stage: string | null; reason: string | null; reference: string | null; details: string; createdAt: string }[];
  tickets: { id: string; subject: string; status: string; updatedAt: string; lastMessage: string }[];
};

const FILTERS: { id: string; label: string }[] = [
  { id: 'all', label: 'All accounts' },
  { id: 'active', label: 'Active' },
  { id: 'suspended', label: 'Suspended / frozen' },
  { id: 'kyc', label: 'KYC required' },
  { id: 'pending_withdrawal', label: 'Pending withdrawal' },
];

const STAGE_LABEL: Record<string, string> = {
  PENDING_REVIEW: 'Pending audit approval',
  ON_HOLD: 'On hold',
  PROCESSING: 'Processing',
  COMPLETED: 'Completed',
  DECLINED: 'Declined',
  CANCELLED: 'Cancelled',
};

function statusTone(stage: string | null, status: string) {
  if (stage === 'COMPLETED' || status === 'completed') return 'positive' as const;
  if (stage === 'DECLINED' || status === 'failed') return 'negative' as const;
  return 'warning' as const;
}

export function UsersPanel() {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [suspendFor, setSuspendFor] = useState<{ id: string; username: string; suspended: boolean } | null>(null);
  const [suspendReason, setSuspendReason] = useState('');
  const [suspendUntil, setSuspendUntil] = useState('');
  const [adjustFor, setAdjustFor] = useState<{ id: string; username: string } | null>(null);

  const loadUsers = useCallback(async (query = q, nextFilter = filter) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      if (nextFilter && nextFilter !== 'all') params.set('filter', nextFilter);
      const rows = await api<UserRow[]>(`/admin/users?${params.toString()}`);
      setUsers(rows);
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [q, filter]);

  const loadDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    try {
      setDetail(await api<Detail>(`/admin/users/${id}`));
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => { loadUsers(q, filter); }, 250);
    return () => clearTimeout(timer);
  }, [q, filter, loadUsers]);

  useEffect(() => {
    if (detailId) loadDetail(detailId);
    else setDetail(null);
  }, [detailId, loadDetail]);

  const refreshAll = useCallback(async () => {
    await loadUsers();
    if (detailId) await loadDetail(detailId);
  }, [loadUsers, detailId, loadDetail]);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      await refreshAll();
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const openSuspend = (id: string, username: string) => {
    setSuspendReason('');
    setSuspendUntil('');
    setSuspendFor({ id, username, suspended: false });
  };

  const submitSuspend = async () => {
    if (!suspendFor || suspendReason.trim().length < 2) return;
    setBusy(true);
    try {
      await post(`/admin/users/${suspendFor.id}/suspend`, {
        reason: suspendReason.trim(),
        until: suspendUntil ? new Date(suspendUntil).toISOString() : null,
      });
      setSuspendFor(null);
      await refreshAll();
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const restore = (id: string, username: string) => {
    if (!window.confirm(`Restore ${username}? They will be able to sign in and trade again.`)) return;
    act(() => post(`/admin/users/${id}/restore`));
  };

  const toggleKyc = (id: string, required: boolean) =>
    act(() => post(`/admin/users/${id}/flags`, { kycRequired: !required }));

  const counts = useMemo(() => ({
    total: users.length,
    suspended: users.filter((u) => u.suspended).length,
  }), [users]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1 max-w-sm">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30" />
          <input
            className="input border-white/10 bg-white/[0.04] pl-8 text-white placeholder:text-white/25"
            placeholder="Search email, username or phone"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadUsers(q, filter)}
          />
        </div>
        <Button variant="outline" size="sm" className="border-white/15 text-white" onClick={() => loadUsers(q, filter)}>
          <RefreshCw size={13} /> Refresh
        </Button>
        <span className="text-[11px] text-white/35">{counts.total} shown · {counts.suspended} suspended</span>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            onClick={() => setFilter(f.id)}
            className={cn(
              'rounded-full border px-3 py-1 text-[11px] transition',
              filter === f.id
                ? 'border-[var(--primary-border)] bg-[var(--primary-soft)] text-[var(--primary-text)]'
                : 'border-white/10 bg-white/[0.03] text-white/50 hover:text-white',
            )}
          >
            {f.label}
          </button>
        ))}
      </div>

      <Card className="border-white/10 bg-white/[0.03]">
        {loading && users.length === 0 && <div className="flex justify-center p-8"><Spinner /></div>}
        {!loading && users.length === 0 && (
          <p className="p-8 text-center text-xs text-white/35">No accounts match this view.</p>
        )}
        {users.map((u) => (
          <div key={u.id} className="border-b border-white/10 px-4 py-3 last:border-0">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button onClick={() => setDetailId(u.id)} className="text-sm font-medium hover:underline">
                    {u.username}
                  </button>
                  <span className="text-xs text-white/40">{u.email}</span>
                  <Badge tone={u.suspended ? 'negative' : 'positive'} className="h-5 px-2 text-[10px]">
                    {u.suspended ? 'Suspended' : 'Active'}
                  </Badge>
                  {u.kycRequired && <Badge tone="warning" className="h-5 px-2 text-[10px]">KYC required</Badge>}
                  {u.pendingWithdrawals > 0 && (
                    <Badge tone="warning" className="h-5 px-2 text-[10px]">
                      {u.pendingWithdrawals} withdrawal{u.pendingWithdrawals > 1 ? 's' : ''} pending
                    </Badge>
                  )}
                  <Badge className="h-5 px-2 text-[10px]">{u.userType}</Badge>
                </div>
                {u.suspended && u.suspensionReason && (
                  <p className="mt-1 text-[11px] text-red-300/80">
                    Reason: {u.suspensionReason}
                    {u.suspendedUntil ? ` · until ${dt(u.suspendedUntil)}` : ''}
                  </p>
                )}
                <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-white/40">
                  <span>Real <span className="text-white/70">{usd(u.balances.real?.amount ?? 0)}</span>{u.balances.real?.locked ? ` (locked ${usd(u.balances.real.locked)})` : ''}</span>
                  <span>Demo <span className="text-white/70">{usd(u.balances.demo?.amount ?? 0)}</span></span>
                  <span>Deposits {usd(u.totalDeposits)}</span>
                  <span>Withdrawals {usd(u.totalWithdrawals)}</span>
                  <span>Open trades {u.openTrades}</span>
                  <span>Joined {dt(u.createdAt)}</span>
                  <span>Last activity {timeAgo(u.lastActivity)}</span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button size="sm" variant="outline" className="border-white/15 text-white" onClick={() => setDetailId(u.id)}>
                  <Eye size={12} /> View
                </Button>
                <Button size="sm" variant="outline" className="border-white/15 text-white" onClick={() => setAdjustFor({ id: u.id, username: u.username })}>
                  <Wallet size={12} /> Adjust
                </Button>
                {u.suspended ? (
                  <Button size="sm" variant="ghost" className="text-emerald-300" disabled={busy} onClick={() => restore(u.id, u.username)}>
                    <RotateCcw size={12} /> Restore
                  </Button>
                ) : (
                  <Button size="sm" variant="ghost" className="text-red-300" disabled={busy} onClick={() => openSuspend(u.id, u.username)}>
                    <Ban size={12} /> Suspend
                  </Button>
                )}
                <Button size="sm" variant="ghost" className="text-white/60" disabled={busy} onClick={() => toggleKyc(u.id, u.kycRequired)}>
                  {u.kycRequired ? 'Clear KYC' : 'Require KYC'}
                </Button>
              </div>
            </div>
          </div>
        ))}
      </Card>

      {/* Account detail drawer/modal */}
      <Modal open={Boolean(detailId)} onClose={() => setDetailId(null)} title={detail ? `Account · ${detail.username}` : 'Account detail'} width={940}>
        {detailLoading && !detail && <div className="flex justify-center p-10"><Spinner /></div>}
        {detail && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="text-base font-semibold">{detail.username}</p>
                  <Badge tone={detail.suspended ? 'negative' : 'positive'}>{detail.suspended ? 'Suspended' : 'Active'}</Badge>
                  {detail.kycRequired && <Badge tone="warning">KYC required</Badge>}
                  <Badge>{detail.userType}</Badge>
                </div>
                <p className="text-xs text-white/50">{detail.email} · {detail.phoneNumber ? `${detail.countryCode} ${detail.phoneNumber}` : 'no phone'} · {detail.country || '—'}</p>
                <p className="mt-1 text-[11px] text-white/35">
                  Joined {dt(detail.createdAt)} · Last activity {detail.lastActiveAt ? timeAgo(detail.lastActiveAt) : dt(detail.createdAt)}
                </p>
                {detail.suspended && (
                  <p className="mt-1.5 rounded-lg border border-red-500/20 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-200">
                    Suspended {detail.suspendedAt ? dt(detail.suspendedAt) : ''}
                    {detail.suspensionReason ? ` — ${detail.suspensionReason}` : ''}
                    {detail.suspendedUntil ? ` · until ${dt(detail.suspendedUntil)}` : ''}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {detail.suspended ? (
                  <Button size="sm" variant="outline" className="border-emerald-500/40 text-emerald-300" disabled={busy}
                    onClick={() => restore(detail.id, detail.username)}>
                    <RotateCcw size={12} /> Restore account
                  </Button>
                ) : (
                  <Button size="sm" variant="outline" className="border-red-500/40 text-red-300" disabled={busy}
                    onClick={() => openSuspend(detail.id, detail.username)}>
                    <Ban size={12} /> Suspend
                  </Button>
                )}
                <Button size="sm" variant="outline" className="border-white/15 text-white" disabled={busy}
                  onClick={() => toggleKyc(detail.id, detail.kycRequired)}>
                  {detail.kycRequired ? 'Clear KYC' : 'Require KYC'}
                </Button>
                <Button size="sm" variant="outline" className="border-white/15 text-white"
                  onClick={() => setAdjustFor({ id: detail.id, username: detail.username })}>
                  <Wallet size={12} /> Adjust balance
                </Button>
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-4">
              {[
                ['Real balance', usd(detail.balances.real?.amount ?? 0)],
                ['Demo balance', usd(detail.balances.demo?.amount ?? 0)],
                ['Total deposits', usd(detail.totals.deposits)],
                ['Total withdrawals', usd(detail.totals.withdrawals)],
                ['Open trades', String(detail.totals.openTrades)],
                ['Bot trades', String(detail.totals.botTrades)],
                ['Bot win rate', `${detail.totals.botWinRate}%`],
                ['Bot P&L', `${detail.totals.botPnl >= 0 ? '+' : ''}${usd(detail.totals.botPnl)}`],
              ].map(([k, v]) => (
                <div key={k} className="rounded-lg border border-white/10 bg-white/[0.03] p-2.5">
                  <p className="text-[9px] uppercase tracking-[0.12em] text-white/35">{k}</p>
                  <p className="mt-0.5 text-sm font-semibold">{v}</p>
                </div>
              ))}
            </div>

            <div className="grid gap-3 lg:grid-cols-2">
              <Card className="border-white/10 bg-white/[0.03] p-3">
                <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-white/45">
                  <ShieldAlert size={13} /> Auto-trade & AI Trader
                </p>
                <div className="space-y-2 text-[11px] text-white/55">
                  <div className="rounded-lg border border-white/10 bg-white/[0.02] p-2.5">
                    <p className="text-xs font-medium text-white/80">
                      Auto bot · {detail.autoTrade?.isRunning ? <span className="text-emerald-400">RUNNING</span> : 'stopped'}
                    </p>
                    <p className="mt-0.5">
                      Strategies: {detail.autoTrade?.strategyNames.length ? detail.autoTrade.strategyNames.join(', ') : (detail.autoTrade?.activeStrategies.join(', ') || 'none')}
                    </p>
                    <p>Stake {usd(detail.autoTrade?.fixedAmount ?? 0)} · every {detail.autoTrade?.frequencySeconds ?? '—'}s · risk {detail.autoTrade?.riskLevel ?? '—'}/5</p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-white/[0.02] p-2.5">
                    <p className="text-xs font-medium text-white/80">
                      AI Trader · {detail.aiTrader?.active ? <span className="text-emerald-400">ACTIVE</span> : 'idle'}
                    </p>
                    <p className="mt-0.5">
                      {detail.aiTrader ? `${detail.aiTrader.symbol} · ${usd(detail.aiTrader.amount)} · ${detail.aiTrader.accountType}` : 'No AI Trader state'}
                    </p>
                    {detail.aiTrader && (
                      <p>Indicator {detail.aiTrader.indicator ?? '—'} · {detail.aiTrader.trades} trades · {detail.aiTrader.wins}W/{detail.aiTrader.losses}L · P&L {usd(detail.aiTrader.pnl)}</p>
                    )}
                  </div>
                  <div className="rounded-lg border border-white/10 bg-white/[0.02] p-2.5">
                    <p className="text-xs font-medium text-white/80">Copy trading</p>
                    {detail.copySubscriptions.length === 0 ? (
                      <p className="mt-0.5">No copy subscriptions.</p>
                    ) : detail.copySubscriptions.map((sub) => (
                      <p key={sub.id} className="mt-0.5">
                        {sub.traderName} · {sub.pairs} · {sub.risk} · {sub.active ? 'active' : 'inactive'}
                      </p>
                    ))}
                  </div>
                </div>
              </Card>

              <Card className="border-white/10 bg-white/[0.03] p-3">
                <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-white/45">
                  <ArrowDownLeft size={13} /> Withdrawal history
                </p>
                <div className="max-h-[210px] space-y-2 overflow-y-auto pr-1">
                  {detail.withdrawals.length === 0 && <p className="text-[11px] text-white/30">No withdrawals.</p>}
                  {detail.withdrawals.map((w) => (
                    <div key={w.id} className="rounded-lg border border-white/10 bg-white/[0.02] p-2 text-[11px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-white/80">{usd(w.amount)} · {w.method}</span>
                        <Badge tone={statusTone(w.stage, w.status)} className="h-5 px-2 text-[9px]">
                          {STAGE_LABEL[w.stage ?? ''] ?? w.stage ?? w.status}
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-white/40">{w.destination || '—'} · {dt(w.createdAt)}</p>
                      {w.reason && <p className="mt-0.5 text-white/45">{w.reason}</p>}
                      {w.reference && <p className="mt-0.5 font-mono text-white/40">Ref {w.reference}</p>}
                    </div>
                  ))}
                </div>
              </Card>
            </div>

            <Card className="border-white/10 bg-white/[0.03]">
              <div className="flex items-center justify-between border-b border-white/10 px-3 py-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-white/45">Recent trades</p>
                <span className="text-[10px] text-white/30">{detail.trades.length}</span>
              </div>
              <div className="max-h-[230px] overflow-auto">
                {detail.trades.length === 0 ? <p className="p-5 text-center text-[11px] text-white/30">No trades.</p> : (
                  <table className="w-full text-left text-[11px]">
                    <thead className="sticky top-0 bg-[#151517] text-[9px] uppercase tracking-wide text-white/35">
                      <tr>
                        <th className="px-3 py-2">Time</th><th className="px-2 py-2">Symbol</th><th className="px-2 py-2">Dir</th>
                        <th className="px-2 py-2">Stake</th><th className="px-2 py-2">Source</th><th className="px-2 py-2">Status</th><th className="px-3 py-2 text-right">P/L</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.trades.map((t) => (
                        <tr key={t.id} className="border-t border-white/5">
                          <td className="px-3 py-1.5 text-white/40">{dt(t.createdAt)}</td>
                          <td className="px-2 py-1.5">{t.symbol}</td>
                          <td className={cn('px-2 py-1.5 font-semibold', t.direction === 'BUY' ? 'text-emerald-400' : 'text-red-400')}>{t.direction}</td>
                          <td className="px-2 py-1.5">{usd(t.stake)}</td>
                          <td className="px-2 py-1.5 text-white/45">{t.triggeredBy}{t.strategy ? ` · ${t.strategy}` : ''}</td>
                          <td className="px-2 py-1.5">
                            <Badge tone={t.status === 'WON' ? 'positive' : t.status === 'LOST' ? 'negative' : 'warning'} className="h-5 px-1.5 text-[9px]">{t.status}</Badge>
                          </td>
                          <td className={cn('px-3 py-1.5 text-right font-medium', (t.pnl ?? 0) > 0 ? 'text-emerald-400' : (t.pnl ?? 0) < 0 ? 'text-red-400' : 'text-white/40')}>
                            {t.pnl === null ? '—' : `${t.pnl >= 0 ? '+' : ''}${usd(t.pnl)}`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </Card>

            <div className="grid gap-3 lg:grid-cols-2">
              <Card className="border-white/10 bg-white/[0.03] p-3">
                <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-white/45">
                  <ArrowUpRight size={13} /> Transactions
                </p>
                <div className="max-h-[220px] space-y-1.5 overflow-y-auto pr-1">
                  {detail.transactions.length === 0 && <p className="text-[11px] text-white/30">No transactions.</p>}
                  {detail.transactions.map((t) => (
                    <div key={t.id} className="flex items-start justify-between gap-2 rounded-lg border border-white/10 bg-white/[0.02] px-2 py-1.5 text-[11px]">
                      <div className="min-w-0">
                        <p className="text-white/75">{usd(t.amount)} · {t.type} · {t.provider} <span className="text-white/35">({t.accountType})</span></p>
                        <p className="truncate text-white/35">{dt(t.createdAt)} · {t.details || t.reason || '—'}</p>
                      </div>
                      <Badge tone={statusTone(t.stage, t.status)} className="h-5 shrink-0 px-1.5 text-[9px]">
                        {STAGE_LABEL[t.stage ?? ''] ?? t.stage ?? t.status}
                      </Badge>
                    </div>
                  ))}
                </div>
              </Card>

              <Card className="border-white/10 bg-white/[0.03] p-3">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-white/45">Support tickets</p>
                <div className="max-h-[220px] space-y-1.5 overflow-y-auto pr-1">
                  {detail.tickets.length === 0 && <p className="text-[11px] text-white/30">No tickets.</p>}
                  {detail.tickets.map((t) => (
                    <div key={t.id} className="rounded-lg border border-white/10 bg-white/[0.02] px-2 py-1.5 text-[11px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-white/75">{t.subject}</span>
                        <Badge tone={t.status === 'OPEN' ? 'positive' : 'warning'} className="h-5 px-1.5 text-[9px]">{t.status}</Badge>
                      </div>
                      <p className="truncate text-white/35">{dt(t.updatedAt)} · {t.lastMessage || '—'}</p>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          </div>
        )}
      </Modal>

      {/* Suspend modal */}
      <Modal open={Boolean(suspendFor)} onClose={() => setSuspendFor(null)} title={`Suspend account · ${suspendFor?.username ?? ''}`} width={460}>
        {suspendFor && (
          <div className="space-y-3">
            <p className="text-xs leading-relaxed text-white/50">
              Suspending blocks sign-in, trading, deposits and withdrawals immediately and stops any running bots. The user sees your reason when they next sign in.
            </p>
            <Field label="Reason (shown to the user)">
              <textarea
                className="input h-20 border-white/10 bg-white/[0.04] py-2 text-white placeholder:text-white/25"
                placeholder="e.g. Suspicious withdrawal activity — pending review"
                value={suspendReason}
                onChange={(e) => setSuspendReason(e.target.value)}
              />
            </Field>
            <Field label="Automatically restore after (optional)">
              <input
                type="datetime-local"
                className="input border-white/10 bg-white/[0.04] text-white"
                value={suspendUntil}
                onChange={(e) => setSuspendUntil(e.target.value)}
              />
            </Field>
            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="flex-1 border-white/15 text-white" onClick={() => setSuspendFor(null)}>Cancel</Button>
              <Button className="flex-1" disabled={busy || suspendReason.trim().length < 2} onClick={submitSuspend}>Suspend account</Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Adjust balance modal */}
      <Modal open={Boolean(adjustFor)} onClose={() => setAdjustFor(null)} title={`Adjust balance · ${adjustFor?.username ?? ''}`}>
        {adjustFor && (
          <form onSubmit={async (e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget as HTMLFormElement);
            setBusy(true);
            try {
              await post(`/admin/users/${adjustFor.id}/balance`, {
                accountType: fd.get('accountType'), direction: fd.get('direction'),
                amount: Number(fd.get('amount')), reason: String(fd.get('reason') || 'Admin adjustment'),
              });
              setAdjustFor(null);
              await refreshAll();
            } catch (err) {
              alert((err as Error).message);
            } finally {
              setBusy(false);
            }
          }} className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <Field label="Account">
                <select name="accountType" className="input"><option value="real">Real</option><option value="demo">Demo</option></select>
              </Field>
              <Field label="Direction">
                <select name="direction" className="input"><option value="credit">Credit</option><option value="debit">Debit</option></select>
              </Field>
            </div>
            <Field label="Amount (USD)"><input name="amount" type="number" min={0.01} step="0.01" className="input" required /></Field>
            <Field label="Reason"><input name="reason" className="input" placeholder="Goodwill credit / correction" /></Field>
            <Button type="submit" className="w-full" disabled={busy}>Apply adjustment</Button>
          </form>
        )}
      </Modal>
    </div>
  );
}
