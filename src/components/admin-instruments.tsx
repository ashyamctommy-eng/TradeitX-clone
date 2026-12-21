'use client';
import { useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, Search, Power } from 'lucide-react';
import { del, post, put } from '@/lib/api';
import { Badge, Button, Card, Field, Modal } from '@/components/ui';

export type AdminInstrument = {
  symbol: string;
  label: string;
  category: string;
  mode: string;
  basePrice: number;
  payoutRate: number;
  minStake: number;
  maxStake: number;
  isActive: boolean;
  digits: number;
  sortOrder: number;
  feed?: string;
  feedSymbol?: string | null;
  price?: number;
  changePct?: number;
};

export type AdminSettings = {
  announcement: string;
  demoStartingBalance: number;
  defaultPayoutRate: number;
  defaultMinStake: number;
  defaultMaxStake: number;
  socialTradeMarkers: boolean;
  minDeposit: number;
  siteName: string;
  supportEmail: string;
  tagline: string;
  accentColor: string;
};

const CATEGORIES = ['OTC', 'Forex', 'Crypto', 'Commodities', 'Stocks', 'Indices'];
const FEEDS = [
  { id: 'sim', label: 'Sim (platform engine)' },
  { id: 'binance', label: 'Binance (crypto)' },
  { id: 'swissquote', label: 'Swissquote (FX & metals)' },
] as const;

type FeedKind = 'sim' | 'binance' | 'swissquote';

type FormState = {
  symbol: string;
  label: string;
  category: string;
  mode: 'OTC' | 'LIVE';
  basePrice: string;
  payoutRate: string;
  minStake: string;
  maxStake: string;
  digits: string;
  sortOrder: string;
  isActive: boolean;
  feed: FeedKind;
  feedSymbol: string;
};

function initialForm(settings: AdminSettings, nextOrder: number): FormState {
  return {
    symbol: '',
    label: '',
    category: 'Forex',
    mode: 'OTC',
    basePrice: '1.0000',
    payoutRate: String(settings.defaultPayoutRate),
    minStake: String(settings.defaultMinStake),
    maxStake: String(settings.defaultMaxStake),
    digits: '5',
    sortOrder: String(nextOrder),
    isActive: true,
    feed: 'sim',
    feedSymbol: '',
  };
}

function formFromInstrument(i: AdminInstrument): FormState {
  return {
    symbol: i.symbol,
    label: i.label,
    category: i.category,
    mode: i.mode === 'LIVE' ? 'LIVE' : 'OTC',
    basePrice: String(i.basePrice),
    payoutRate: String(i.payoutRate),
    minStake: String(i.minStake),
    maxStake: String(i.maxStake),
    digits: String(i.digits),
    sortOrder: String(i.sortOrder),
    isActive: i.isActive,
    feed: (i.feed === 'binance' || i.feed === 'swissquote' ? i.feed : 'sim'),
    feedSymbol: i.feedSymbol ?? '',
  };
}

export function InstrumentsPanel({
  instruments, settings, onReload,
}: {
  instruments: AdminInstrument[];
  settings: AdminSettings;
  onReload: () => Promise<void> | void;
}) {
  const [query, setQuery] = useState('');
  const [editor, setEditor] = useState<{ instrument: AdminInstrument | null } | null>(null);
  const [form, setForm] = useState<FormState>(() => initialForm(settings, 1));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<AdminInstrument | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return instruments;
    return instruments.filter((i) =>
      i.symbol.toLowerCase().includes(q)
      || i.label.toLowerCase().includes(q)
      || i.category.toLowerCase().includes(q));
  }, [instruments, query]);

  const nextOrder = useMemo(
    () => Math.max(0, ...instruments.map((i) => i.sortOrder)) + 1,
    [instruments],
  );

  const openCreate = () => {
    setForm(initialForm(settings, nextOrder));
    setError(null);
    setEditor({ instrument: null });
  };

  const openEdit = (i: AdminInstrument) => {
    setForm(formFromInstrument(i));
    setError(null);
    setEditor({ instrument: i });
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editor) return;
    setError(null);

    const payload = {
      symbol: form.symbol.trim(),
      label: form.label.trim(),
      category: form.category.trim() || 'Forex',
      mode: form.mode,
      basePrice: Number(form.basePrice),
      payoutRate: Number(form.payoutRate),
      minStake: Number(form.minStake),
      maxStake: Number(form.maxStake),
      digits: Number(form.digits),
      sortOrder: Number(form.sortOrder),
      isActive: form.isActive,
      feed: form.feed,
      feedSymbol: form.feed === 'sim' ? null : (form.feedSymbol.trim() || null),
    };

    if (!payload.symbol || !payload.label) { setError('Symbol and label are required.'); return; }
    if (!Number.isFinite(payload.basePrice) || payload.basePrice <= 0) { setError('Base price must be greater than zero.'); return; }
    if (!Number.isFinite(payload.payoutRate) || payload.payoutRate < 0.1 || payload.payoutRate > 0.95) { setError('Payout must be between 0.10 and 0.95.'); return; }
    if (!Number.isFinite(payload.minStake) || payload.minStake <= 0) { setError('Min stake must be greater than zero.'); return; }
    if (!Number.isFinite(payload.maxStake) || payload.maxStake < payload.minStake) { setError('Max stake must be at least the min stake.'); return; }
    if (!Number.isInteger(payload.digits) || payload.digits < 0 || payload.digits > 6) { setError('Digits must be a whole number between 0 and 6.'); return; }
    if (!Number.isInteger(payload.sortOrder)) { setError('Sort order must be a whole number.'); return; }

    setBusy(true);
    try {
      if (editor.instrument) {
        await put(`/admin/instruments/${encodeURIComponent(editor.instrument.symbol)}`, payload);
      } else {
        await post('/admin/instruments', payload);
      }
      await onReload();
      setEditor(null);
    } catch (err) {
      const code = (err as Error).message;
      setError(
        code === 'SYMBOL_EXISTS' ? 'An instrument with that symbol already exists.'
          : code === 'MAX_STAKE_LT_MIN' ? 'Max stake must be at least the min stake.'
          : code,
      );
    } finally {
      setBusy(false);
    }
  };

  const toggleActive = async (i: AdminInstrument) => {
    setError(null);
    try {
      await put(`/admin/instruments/${encodeURIComponent(i.symbol)}`, { isActive: !i.isActive });
      await onReload();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await del(`/admin/instruments/${encodeURIComponent(deleting.symbol)}`);
      await onReload();
      setDeleting(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-white/40">
          {instruments.length} instruments · {instruments.filter((i) => i.isActive).length} active · changes apply live
        </p>
        <div className="flex flex-1 items-center justify-end gap-2 sm:flex-none">
          <div className="relative w-full max-w-[220px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30" />
            <input
              className="input h-9 border-white/10 bg-white/[0.04] pl-8 text-white placeholder:text-white/25"
              placeholder="Filter instruments"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <Button size="sm" onClick={openCreate}><Plus size={13} /> Add instrument</Button>
        </div>
      </div>

      {error && !editor && !deleting && (
        <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</p>
      )}

      <div className="grid gap-2 lg:grid-cols-2">
        {filtered.map((i) => (
          <Card key={i.symbol} className="border-white/10 bg-white/[0.03] p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-semibold">{i.symbol}</span>
                  <Badge tone="primary" className="h-5 px-2 text-[9px]">{i.category}</Badge>
                  <Badge className="h-5 px-2 text-[9px]">{i.mode}</Badge>
                  <Badge tone={i.feed && i.feed !== 'sim' ? 'primary' : 'neutral'} className="h-5 px-2 text-[9px]">
                    {i.feed ?? 'sim'}
                  </Badge>
                  <Badge tone={i.isActive ? 'positive' : 'negative'} className="h-5 px-2 text-[9px]">
                    {i.isActive ? 'Active' : 'Inactive'}
                  </Badge>
                </div>
                <p className="mt-0.5 truncate text-[11px] text-white/40">{i.label}</p>
              </div>
              <div className="flex shrink-0 gap-1">
                <Button size="sm" variant="outline" className="border-white/15 px-2 text-white" onClick={() => openEdit(i)} title="Edit instrument">
                  <Pencil size={12} />
                </Button>
                <Button
                  size="sm"
                  variant={i.isActive ? 'outline' : 'primary'}
                  className={i.isActive ? 'border-white/15 px-2 text-white' : 'px-2'}
                  onClick={() => toggleActive(i)}
                  title={i.isActive ? 'Disable instrument' : 'Enable instrument'}
                >
                  <Power size={12} />
                </Button>
                <Button size="sm" variant="ghost" className="px-2 text-red-300" onClick={() => setDeleting(i)} title="Delete instrument">
                  <Trash2 size={12} />
                </Button>
              </div>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] text-white/45 sm:grid-cols-4">
              <span>Price <b className="font-medium text-white/80">{i.price ? i.price.toFixed(i.digits) : '—'}</b></span>
              <span>Payout <b className="font-medium text-white/80">{(i.payoutRate * 100).toFixed(0)}%</b></span>
              <span>Stake <b className="font-medium text-white/80">{i.minStake} – {i.maxStake}</b></span>
              <span>Digits <b className="font-medium text-white/80">{i.digits}</b></span>
              <span>Base <b className="font-medium text-white/80">{i.basePrice}</b></span>
              <span>Sort <b className="font-medium text-white/80">{i.sortOrder}</b></span>
              <span className="col-span-2 sm:col-span-4">Feed <b className="font-medium text-white/80">{i.feed ?? 'sim'}{i.feedSymbol ? ` · ${i.feedSymbol}` : ''}</b></span>
            </div>
          </Card>
        ))}
        {filtered.length === 0 && (
          <Card className="border-white/10 bg-white/[0.03] p-8 text-center text-xs text-white/35 lg:col-span-2">
            No instruments match this filter.
          </Card>
        )}
      </div>

      <Modal
        open={Boolean(editor)}
        onClose={() => !busy && setEditor(null)}
        title={editor?.instrument ? `Edit ${editor.instrument.symbol}` : 'Add instrument'}
        width={560}
      >
        {editor && (
          <form onSubmit={save} className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <Field label="Symbol">
                <input
                  className="input border-white/10 bg-white/[0.05] text-white"
                  placeholder="EUR/USD OTC"
                  value={form.symbol}
                  onChange={(e) => setForm({ ...form, symbol: e.target.value })}
                  required
                />
              </Field>
              <Field label="Category">
                <select
                  className="input border-white/10 bg-white/[0.05] text-white"
                  value={CATEGORIES.includes(form.category) ? form.category : '__custom'}
                  onChange={(e) => setForm({ ...form, category: e.target.value === '__custom' ? '' : e.target.value })}
                >
                  {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  <option value="__custom">Custom…</option>
                </select>
              </Field>
            </div>
            {!CATEGORIES.includes(form.category) && (
              <Field label="Custom category">
                <input
                  className="input border-white/10 bg-white/[0.05] text-white"
                  placeholder="e.g. ETFs"
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                />
              </Field>
            )}
            <Field label="Label">
              <input
                className="input border-white/10 bg-white/[0.05] text-white"
                placeholder="Euro / US Dollar OTC"
                value={form.label}
                onChange={(e) => setForm({ ...form, label: e.target.value })}
                required
              />
            </Field>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <Field label="Mode">
                <select
                  className="input border-white/10 bg-white/[0.05] text-white"
                  value={form.mode}
                  onChange={(e) => setForm({ ...form, mode: e.target.value as 'OTC' | 'LIVE' })}
                >
                  <option value="OTC">OTC</option>
                  <option value="LIVE">LIVE</option>
                </select>
              </Field>
              <Field label="Price feed">
                <select
                  data-testid="instrument-feed-select"
                  className="input border-white/10 bg-white/[0.05] text-white"
                  value={form.feed}
                  onChange={(e) => setForm({ ...form, feed: e.target.value as FeedKind })}
                >
                  {FEEDS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
                </select>
              </Field>
              <Field label="Base price">
                <input
                  type="number" step="any" min="0.00001"
                  className="input border-white/10 bg-white/[0.05] text-white"
                  value={form.basePrice}
                  onChange={(e) => setForm({ ...form, basePrice: e.target.value })}
                  required
                />
              </Field>
              <Field label="Payout (0.10–0.95)">
                <input
                  type="number" step="0.01" min="0.1" max="0.95"
                  className="input border-white/10 bg-white/[0.05] text-white"
                  value={form.payoutRate}
                  onChange={(e) => setForm({ ...form, payoutRate: e.target.value })}
                  required
                />
              </Field>
              <Field label="Min stake">
                <input
                  type="number" step="any" min="0.01"
                  className="input border-white/10 bg-white/[0.05] text-white"
                  value={form.minStake}
                  onChange={(e) => setForm({ ...form, minStake: e.target.value })}
                  required
                />
              </Field>
              <Field label="Max stake">
                <input
                  type="number" step="any" min="0.01"
                  className="input border-white/10 bg-white/[0.05] text-white"
                  value={form.maxStake}
                  onChange={(e) => setForm({ ...form, maxStake: e.target.value })}
                  required
                />
              </Field>
              <Field label="Digits">
                <input
                  type="number" step="1" min="0" max="6"
                  className="input border-white/10 bg-white/[0.05] text-white"
                  value={form.digits}
                  onChange={(e) => setForm({ ...form, digits: e.target.value })}
                  required
                />
              </Field>
              <Field label="Sort order">
                <input
                  type="number" step="1"
                  className="input border-white/10 bg-white/[0.05] text-white"
                  value={form.sortOrder}
                  onChange={(e) => setForm({ ...form, sortOrder: e.target.value })}
                  required
                />
              </Field>
              <label className="flex items-end gap-2 pb-2 text-xs text-white/70">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                  className="h-4 w-4 accent-[var(--primary)]"
                />
                Active (streams &amp; tradable)
              </label>
            </div>
            {form.feed !== 'sim' && (
              <Field label="Feed symbol (optional)">
                <input
                  data-testid="instrument-feed-symbol"
                  className="input border-white/10 bg-white/[0.05] text-white"
                  placeholder={form.feed === 'binance' ? 'e.g. BTCUSDT' : 'e.g. EUR/USD'}
                  value={form.feedSymbol}
                  onChange={(e) => setForm({ ...form, feedSymbol: e.target.value })}
                />
              </Field>
            )}
            {error && (
              <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</p>
            )}
            <div className="flex gap-2 pt-1">
              <Button type="button" variant="outline" className="flex-1 border-white/15 text-white" onClick={() => setEditor(null)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" className="flex-1" disabled={busy}>
                {busy ? 'Saving…' : editor.instrument ? 'Save changes' : 'Add instrument'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={Boolean(deleting)}
        onClose={() => !busy && setDeleting(null)}
        title="Delete instrument?"
        width={420}
      >
        <p className="text-sm text-white/60">
          Delete <span className="font-semibold text-white">{deleting?.symbol}</span> from the market catalogue? It will
          stop streaming and trading immediately. Existing trade history is kept.
        </p>
        {error && <p className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</p>}
        <div className="mt-4 flex gap-2">
          <Button variant="outline" className="flex-1 border-white/15 text-white" onClick={() => setDeleting(null)} disabled={busy}>
            Cancel
          </Button>
          <Button variant="danger" className="flex-1" onClick={confirmDelete} disabled={busy}>
            {busy ? 'Deleting…' : 'Delete'}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
