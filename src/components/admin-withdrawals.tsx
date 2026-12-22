'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Clock, PauseCircle, CheckCircle2, XCircle } from 'lucide-react';
import { api, post } from '@/lib/api';
import { Badge, Button, Card, Field, Modal, Spinner } from '@/components/ui';
import { dt, usd } from '@/lib/format';

type Wd = {
  id: string; userId: string; user: string; email: string; amount: number;
  provider: string; ref: string | null; status: string; stage: string | null;
  reason: string | null; destination: string | null; details: string;
  ageHours: number; createdAt: string;
};

const STAGE_LABEL: Record<string, string> = {
  PENDING_REVIEW: 'Pending audit approval',
  ON_HOLD: 'On hold',
  PROCESSING: 'Approved · processing',
  COMPLETED: 'Completed',
  DECLINED: 'Declined · refunded',
  CANCELLED: 'Cancelled · refunded',
};

function ageLabel(hours: number) {
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`;
  if (hours < 24) {
    const h = Math.floor(hours);
    const m = Math.round((hours - h) * 60);
    return `${h}h ${m}m`;
  }
  const d = Math.floor(hours / 24);
  const h = Math.round(hours - d * 24);
  return `${d}d ${h}h`;
}

type ActionState =
  | { type: 'approve' | 'release'; item: Wd }
  | { type: 'hold' | 'decline' | 'complete'; item: Wd };

export function WithdrawalsPanel() {
  const [items, setItems] = useState<Wd[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [action, setAction] = useState<ActionState | null>(null);
  const [reason, setReason] = useState('');
  const [code, setCode] = useState('MRG-108');
  const [reference, setReference] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [pending, held, processing, all] = await Promise.all([
        api<Wd[]>('/admin/transactions?type=withdrawal&stage=PENDING_REVIEW'),
        api<Wd[]>('/admin/transactions?type=withdrawal&stage=ON_HOLD'),
        api<Wd[]>('/admin/transactions?type=withdrawal&stage=PROCESSING'),
        api<Wd[]>('/admin/transactions?type=withdrawal'),
      ]);
      const merged = new Map<string, Wd>();
      for (const row of [...pending, ...held, ...processing, ...all]) merged.set(row.id, row);
      setItems([...merged.values()]);
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const pendingAudit = useMemo(
    () => items.filter((w) => w.stage === 'PENDING_REVIEW').sort((a, b) => b.ageHours - a.ageHours),
    [items],
  );
  const onHold = useMemo(() => items.filter((w) => w.stage === 'ON_HOLD'), [items]);
  const processing = useMemo(() => items.filter((w) => w.stage === 'PROCESSING'), [items]);
  const history = useMemo(
    () => items.filter((w) => !['PENDING_REVIEW', 'ON_HOLD', 'PROCESSING'].includes(w.stage ?? '')),
    [items],
  );

  const openAction = (next: ActionState) => {
    setError(null);
    setReason('');
    setCode('MRG-108');
    setReference('');
    setAction(next);
  };

  const submitAction = async () => {
    if (!action) return;
    setError(null);
    const { type, item } = action;
    if ((type === 'hold' || type === 'decline') && reason.trim().length < 2) {
      setError('Please enter a reason.');
      return;
    }
    setBusy(true);
    try {
      if (type === 'approve') await post(`/admin/withdrawals/${item.id}/approve`);
      if (type === 'release') await post(`/admin/withdrawals/${item.id}/release`);
      if (type === 'hold') await post(`/admin/withdrawals/${item.id}/hold`, { reason: reason.trim() });
      if (type === 'decline') await post(`/admin/withdrawals/${item.id}/decline`, { reason: reason.trim(), code: code.trim() || 'MRG-108' });
      if (type === 'complete') await post(`/admin/withdrawals/${item.id}/complete`, { reference: reference.trim() || undefined });
      setAction(null);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const renderRow = (w: Wd, actions: React.ReactNode) => (
    <div key={w.id} className="border-b border-white/10 px-4 py-3 last:border-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="text-sm font-semibold">{usd(w.amount)} · {w.provider}</p>
            <Badge className="h-5 px-2 text-[10px]">
              <Clock size={10} /> {ageLabel(w.ageHours)} old
            </Badge>
          </div>
          <p className="mt-0.5 text-xs text-white/55">
            {w.user} <span className="text-white/35">{w.email}</span> · destination <span className="text-white/70">{w.destination || '—'}</span>
          </p>
          <p className="mt-0.5 text-[11px] text-white/35">{dt(w.createdAt)} · {w.details}</p>
          {w.reason && <p className="mt-1 text-[11px] text-amber-200/75">{w.reason}</p>}
          {w.ref && <p className="mt-0.5 font-mono text-[11px] text-white/40">Ref {w.ref}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">{actions}</div>
      </div>
    </div>
  );

  const approveButtons = (w: Wd) => (
    <>
      <Button size="sm" disabled={busy} onClick={() => openAction({ type: 'approve', item: w })}>Approve → processing</Button>
      <Button size="sm" variant="outline" className="border-amber-500/40 text-amber-200" disabled={busy}
        onClick={() => openAction({ type: 'hold', item: w })}>
        <PauseCircle size={12} /> Hold
      </Button>
      <Button size="sm" variant="outline" className="border-red-500/40 text-red-300" disabled={busy}
        onClick={() => openAction({ type: 'decline', item: w })}>
        <XCircle size={12} /> Decline & refund
      </Button>
    </>
  );

  const processingButtons = (w: Wd) => (
    <>
      <Button size="sm" disabled={busy} onClick={() => openAction({ type: 'complete', item: w })}>
        <CheckCircle2 size={12} /> Complete with reference
      </Button>
      <Button size="sm" variant="outline" className="border-red-500/40 text-red-300" disabled={busy}
        onClick={() => openAction({ type: 'decline', item: w })}>
        <XCircle size={12} /> Decline & refund
      </Button>
    </>
  );

  const stageBadge = (w: Wd) => (
    <Badge
      tone={w.stage === 'COMPLETED' ? 'positive' : w.stage === 'DECLINED' || w.stage === 'CANCELLED' ? 'negative' : 'warning'}
      className="h-5 px-2 text-[10px]"
    >
      {STAGE_LABEL[w.stage ?? ''] ?? w.stage ?? w.status}
    </Badge>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-white/40">
          Every withdrawal request lands here as <span className="text-amber-300">Pending audit approval</span> and is never auto-processed.
        </p>
        <Button variant="outline" size="sm" className="border-white/15 text-white" onClick={load} disabled={loading}>
          <RefreshCw size={13} /> Refresh
        </Button>
      </div>

      {loading && items.length === 0 && <div className="flex justify-center p-10"><Spinner /></div>}

      <div>
        <div className="mb-2 flex items-center gap-2">
          <h2 className="text-sm font-semibold">Pending audit approval</h2>
          <span className="rounded-full bg-[var(--primary)] px-2 py-0.5 text-[10px] font-bold text-[var(--primary-ink)]">
            {pendingAudit.length}
          </span>
          <span className="text-[11px] text-white/35">oldest first</span>
        </div>
        <Card className="border-amber-500/20 bg-amber-500/[0.03]">
          {pendingAudit.length === 0 && (
            <p className="p-6 text-center text-xs text-white/35">No withdrawals waiting for audit approval.</p>
          )}
          {pendingAudit.map((w) => renderRow(w, approveButtons(w)))}
        </Card>
      </div>

      {onHold.length > 0 && (
        <div>
          <div className="mb-2 flex items-center gap-2">
            <h2 className="text-sm font-semibold">On hold</h2>
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold">{onHold.length}</span>
          </div>
          <Card className="border-white/10 bg-white/[0.03]">
            {onHold.map((w) => renderRow(w, (
              <>
                <Button size="sm" variant="outline" className="border-white/15 text-white" disabled={busy}
                  onClick={() => openAction({ type: 'release', item: w })}>
                  Release hold
                </Button>
                <Button size="sm" disabled={busy} onClick={() => openAction({ type: 'approve', item: w })}>Approve → processing</Button>
                <Button size="sm" variant="outline" className="border-red-500/40 text-red-300" disabled={busy}
                  onClick={() => openAction({ type: 'decline', item: w })}>
                  <XCircle size={12} /> Decline & refund
                </Button>
              </>
            )))}
          </Card>
        </div>
      )}

      {processing.length > 0 && (
        <div>
          <div className="mb-2 flex items-center gap-2">
            <h2 className="text-sm font-semibold">Approved · payout in progress</h2>
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold">{processing.length}</span>
          </div>
          <Card className="border-white/10 bg-white/[0.03]">
            {processing.map((w) => renderRow(w, processingButtons(w)))}
          </Card>
        </div>
      )}

      <div>
        <h2 className="mb-2 text-sm font-semibold">Withdrawal history</h2>
        <Card className="border-white/10 bg-white/[0.03]">
          {history.length === 0 && <p className="p-6 text-center text-xs text-white/35">No settled or declined withdrawals yet.</p>}
          {history.slice(0, 80).map((w) => renderRow(w, stageBadge(w)))}
        </Card>
      </div>

      <Modal
        open={Boolean(action)}
        onClose={() => setAction(null)}
        title={
          action?.type === 'approve' ? 'Approve withdrawal?'
            : action?.type === 'release' ? 'Release hold?'
              : action?.type === 'hold' ? 'Put withdrawal on hold'
                : action?.type === 'decline' ? 'Decline and refund withdrawal'
                  : 'Complete withdrawal'
        }
        width={460}
      >
        {action && (
          <div className="space-y-3">
            <p className="text-xs leading-relaxed text-white/55">
              {usd(action.item.amount)} · {action.item.provider} · {action.item.user} → {action.item.destination || '—'}
            </p>
            {action.type === 'approve' && (
              <p className="text-xs text-white/50">
                Moves the request from pending audit approval to PROCESSING. The payout can then be settled with a reference.
              </p>
            )}
            {action.type === 'release' && (
              <p className="text-xs text-white/50">Returns this request to the pending audit queue.</p>
            )}
            {action.type === 'hold' && (
              <Field label="Hold reason">
                <input className="input border-white/10 bg-white/[0.04] text-white" placeholder="Awaiting address verification"
                  value={reason} onChange={(e) => setReason(e.target.value)} />
              </Field>
            )}
            {action.type === 'decline' && (
              <>
                <Field label="Decline reason">
                  <input className="input border-white/10 bg-white/[0.04] text-white" placeholder="Declined by compliance"
                    value={reason} onChange={(e) => setReason(e.target.value)} />
                </Field>
                <Field label="Reference code">
                  <input className="input border-white/10 bg-white/[0.04] text-white"
                    value={code} onChange={(e) => setCode(e.target.value)} />
                </Field>
                <p className="text-[11px] text-amber-200/70">The locked amount will be refunded to the user&apos;s real balance.</p>
              </>
            )}
            {action.type === 'complete' && (
              <Field label="Payment reference (optional — generated if blank)">
                <input className="input border-white/10 bg-white/[0.04] text-white" placeholder="M-Pesa receipt / bank ref"
                  value={reference} onChange={(e) => setReference(e.target.value)} />
              </Field>
            )}
            {error && <p className="text-xs text-red-400">{error}</p>}
            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="flex-1 border-white/15 text-white" onClick={() => setAction(null)}>Cancel</Button>
              <Button className="flex-1" disabled={busy} onClick={submitAction}>Confirm</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
