'use client';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { QRCodeSVG } from 'qrcode.react';
import { RefreshCw, ArrowRight, Bitcoin, Smartphone, CreditCard, Copy, Check } from 'lucide-react';
import { PageHead } from '@/components/app-shell';
import { Badge, Button, Card, Field, Modal } from '@/components/ui';
import { PaymentIcon } from '@/components/payment-icon';
import { useSiteSettings } from '@/components/site-settings-context';
import { api, post, ApiError } from '@/lib/api';
import { usd } from '@/lib/format';
import { cn } from '@/lib/cn';

type Fx = { rates: Record<string, number>; updatedAt: string };
type GwInfo = {
  palpluss: { configured: boolean; environment: string; depositRate: number; withdrawRate: number };
  nowpayments: { configured: boolean; coins: string[] };
};
type Invoice = { id: string; network: string; address: string; cryptoAmount: number; usdAmount: number; status: string; sandbox: boolean };

const CRYPTO_META: Record<string, { label: string; ticker: string; rate: number; icon: string; note: string }> = {
  BTC: { label: 'Bitcoin', ticker: 'BTC', rate: 67420, icon: 'btc', note: 'BTC' },
  ETH_ERC20: { label: 'Ethereum (ERC-20)', ticker: 'ETH', rate: 3284.5, icon: 'eth', note: 'ERC-20' },
  USDT_TRC20: { label: 'USDT (TRC-20)', ticker: 'USDT', rate: 1, icon: 'usdt', note: 'TRC-20' },
  USDT_ERC20: { label: 'USDT (ERC-20)', ticker: 'USDT', rate: 1, icon: 'usdt', note: 'ERC-20' },
  LTC: { label: 'Litecoin', ticker: 'LTC', rate: 84.2, icon: 'ltc', note: 'LTC' },
};

const GROUPS: {
  title: string; icon: typeof CreditCard;
  items: { id: string; label: string; note?: string; iconKey?: string }[];
}[] = [
  {
    title: 'Cards & Wallets', icon: CreditCard, items: [
      { id: 'payhero', label: 'Payhero', note: 'Instant' },
      { id: 'visa', label: 'Visa', note: 'Popular' },
      { id: 'neteller', label: 'Neteller' },
      { id: 'skrill', label: 'Skrill' },
      { id: 'dusupay', label: 'Dusupay' },
      { id: 'enovpay', label: 'Enovpay' },
    ],
  },
  {
    title: 'Mobile Money', icon: Smartphone, items: [
      { id: 'mpesa', label: 'M-Pesa', note: 'Fast', iconKey: 'mpesa' },
      { id: 'airtel', label: 'Airtel Money' },
    ],
  },
  {
    title: 'Cryptocurrency', icon: Bitcoin, items: Object.entries(CRYPTO_META).map(([id, v]) => ({
      id, label: v.label, note: v.note, iconKey: v.icon,
    })),
  },
];

export default function DepositOptionsPage() {
  const router = useRouter();
  const { settings } = useSiteSettings();
  const minDeposit = Number.isFinite(settings.minDeposit) && settings.minDeposit > 0 ? settings.minDeposit : 10;
  const [amount, setAmount] = useState(100);
  const [fx, setFx] = useState<Fx | null>(null);
  const [gw, setGw] = useState<GwInfo | null>(null);
  const [from, setFrom] = useState('USD');
  const [to, setTo] = useState('EUR');
  const [fxAmount, setFxAmount] = useState(100);
  const [mpesaOpen, setMpesaOpen] = useState(false);
  const [phone, setPhone] = useState('+254717702563');
  const [crypto, setCrypto] = useState<string | null>(null);
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const loadFx = async () => setFx(await api<Fx>('/fx'));
  useEffect(() => { loadFx(); }, []);
  useEffect(() => { api<GwInfo>('/gateway-info').then(setGw).catch(() => {}); }, []);

  const amountValid = Number.isFinite(amount) && amount >= minDeposit;
  const kesAmount = gw?.palpluss ? Math.round(amount * gw.palpluss.depositRate * 100) / 100 : 0;
  const cryptoMeta = crypto ? CRYPTO_META[crypto] : null;

  const quickAmounts = useMemo(() => {
    const values = [minDeposit, 25, 50, 100, 250, 500].filter((v) => v >= minDeposit);
    return Array.from(new Set(values)).sort((a, b) => a - b);
  }, [minDeposit]);

  const converted = useMemo(() => {
    if (!fx) return 0;
    const r = fx.rates;
    return (fxAmount * (r[to] ?? 1)) / (r[from] ?? 1);
  }, [fx, fxAmount, from, to]);

  const minDepositMessage = (err: unknown) => {
    const apiErr = err as ApiError;
    const code = apiErr?.code ?? (err as Error).message;
    if (code === 'MIN_DEPOSIT') {
      const serverMin = apiErr?.data && typeof (apiErr.data as { minDeposit?: unknown }).minDeposit === 'number'
        ? (apiErr.data as { minDeposit: number }).minDeposit
        : minDeposit;
      return `Minimum deposit is ${usd(serverMin)}.`;
    }
    if (code === 'LIVE_PAYMENTS_DISABLED') return 'Live payments are disabled in this environment.';
    return null;
  };

  const startMpesa = async () => {
    if (!amountValid) { setNotice(`Minimum deposit is ${usd(minDeposit)}.`); return; }
    setBusy(true); setNotice(null);
    try {
      const res = await post<{ id: string }>('/deposits/mpesa', { amount, phone });
      router.push(`/mpesa-status?id=${res.id}`);
    } catch (e) {
      setNotice(minDepositMessage(e) ?? `Could not start the STK push (${(e as Error).message}).`);
    } finally { setBusy(false); }
  };

  const startCrypto = async () => {
    if (!amountValid) { setNotice(`Minimum deposit is ${usd(minDeposit)}.`); return; }
    setBusy(true); setNotice(null);
    try {
      const inv = await post<Invoice>('/deposits/crypto', { network: crypto, usdAmount: amount });
      setInvoice(inv);
    } catch (e) {
      setNotice(minDepositMessage(e) ?? `Could not create invoice (${(e as Error).message}).`);
    } finally { setBusy(false); }
  };

  const cryptoLabel = (id: string) => CRYPTO_META[id]?.label ?? id.replace('_', ' ');

  return (
    <div className="mx-auto max-w-5xl px-4 py-6">
      <PageHead title="Deposit" subtitle="Top up your account" />

      <div className="rounded-2xl bg-[#0b0b0d] p-5 text-white shadow-xl ring-1 ring-white/10">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold">Top up your account</h2>
            <p className="text-xs text-white/45">Choose a method to deposit funds securely. Minimum deposit is {usd(minDeposit)}.</p>
          </div>
          <label className="block">
            <span className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.14em] text-white/40">Amount (USD)</span>
            <div className={cn(
              'flex items-center gap-1 rounded-lg border bg-white/[0.04] px-3 py-2',
              amountValid ? 'border-white/10' : 'border-amber-400/60',
            )}>
              <span className="text-2xl font-bold text-[var(--primary-on-dark)]"><input
                type="number"
                min={minDeposit}
                step="any"
                value={amount}
                onChange={(e) => { setAmount(Math.max(0, Number(e.target.value) || 0)); setNotice(null); }}
                className="w-24 bg-transparent text-right outline-none"
                inputMode="decimal"
                aria-label="Deposit amount in USD"
              /></span>
              <span className="text-sm text-white/50">$</span>
            </div>
          </label>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/40">Quick amounts</span>
          {quickAmounts.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => { setAmount(q); setNotice(null); }}
              className={cn(
                'rounded-lg border px-2.5 py-1 text-xs font-medium transition',
                amount === q
                  ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary-on-dark)]'
                  : 'border-white/10 text-white/60 hover:border-white/25 hover:text-white',
              )}
            >
              {usd(q)}
            </button>
          ))}
        </div>
        {!amountValid && (
          <p className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            Minimum deposit is {usd(minDeposit)}. Enter {usd(minDeposit)} or more to continue.
          </p>
        )}
      </div>

      {/* FX */}
      <Card className="mt-4 p-4">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold">Currency Converter</h3>
            <p className="text-[11px] text-[var(--muted)]">Live exchange rates · {fx ? new Date(fx.updatedAt).toLocaleTimeString() : '—'}</p>
          </div>
          <Button variant="outline" size="sm" onClick={loadFx}><RefreshCw size={13} /> Refresh</Button>
        </div>
        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_auto_1fr]">
          <Field label="From">
            <div className="flex gap-2">
              <input className="input" value={fxAmount} onChange={(e) => setFxAmount(Number(e.target.value) || 0)} inputMode="decimal" />
              <select className="input w-24" value={from} onChange={(e) => setFrom(e.target.value)}>
                {Object.keys(fx?.rates ?? { USD: 1 }).map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
          </Field>
          <div className="hidden pb-3 text-[var(--muted)] sm:block"><ArrowRight size={16} /></div>
          <Field label="To">
            <div className="flex gap-2">
              <input className="input bg-[var(--surface-2)]" value={converted.toLocaleString('en-US', { maximumFractionDigits: 4 })} readOnly />
              <select className="input w-24" value={to} onChange={(e) => setTo(e.target.value)}>
                {Object.keys(fx?.rates ?? { EUR: 1 }).map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
          </Field>
        </div>
      </Card>

      {notice && <p className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">{notice}</p>}

      {GROUPS.map((g) => {
        const Icon = g.icon;
        return (
          <div key={g.title} className="mt-6">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-semibold"><Icon size={15} /> {g.title}</h3>
              <span className="text-[10px] uppercase tracking-wide text-[var(--muted)]">{g.items.length} options</span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {g.items.map((m) => (
                <button
                  key={m.id}
                  onClick={() => {
                    if (m.id === 'mpesa') { setMpesaOpen(true); setNotice(null); }
                    else if (CRYPTO_META[m.id]) { setCrypto(m.id); setInvoice(null); setNotice(null); }
                    else setNotice(`${m.label} acquiring is not configured in this build. Use M-Pesa or crypto.`);
                  }}
                  className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-3 text-left transition hover:border-[var(--border-strong)] hover:bg-[var(--surface-2)]"
                >
                  <div className="flex items-center gap-3">
                    {m.iconKey ? (
                      <PaymentIcon id={m.iconKey} size="md" alt={`${m.label} logo`} />
                    ) : (
                      <div className="grid h-10 w-10 place-items-center rounded-xl bg-[var(--surface-2)] text-xs font-bold uppercase">{m.label.slice(0, 2)}</div>
                    )}
                    <div>
                      <p className="text-sm font-medium">{m.label}</p>
                      <p className="text-[10px] uppercase tracking-wide text-[var(--muted)]">Min {usd(minDeposit)} · Tap to select</p>
                    </div>
                  </div>
                  {m.note && <Badge tone="warning" className="h-5 px-2 text-[9px] uppercase">{m.note}</Badge>}
                </button>
              ))}
            </div>
          </div>
        );
      })}

      {/* mpesa modal */}
      <Modal open={mpesaOpen} onClose={() => setMpesaOpen(false)} title="M-Pesa deposit" width={440}>
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <PaymentIcon id="mpesa" size="sm" alt="M-Pesa logo" />
            <p className="text-sm text-[var(--muted)]">We send an STK push to your phone. Minimum deposit is {usd(minDeposit)}.</p>
          </div>
          <Field label="M-Pesa phone number">
            <input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+254712345678" />
          </Field>
          <Field label="Amount (USD)">
            <input
              className="input"
              type="number"
              min={minDeposit}
              step="any"
              value={amount}
              onChange={(e) => setAmount(Math.max(0, Number(e.target.value) || 0))}
              inputMode="decimal"
            />
          </Field>
          {!amountValid && (
            <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-300">
              Minimum deposit is {usd(minDeposit)}.
            </p>
          )}
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[var(--muted)]">You will be charged</span>
              <span className="font-semibold">KES {kesAmount.toLocaleString('en-KE', { minimumFractionDigits: 2 })}</span>
            </div>
            <p className="mt-0.5 text-[10px] text-[var(--muted)]">
              {gw?.palpluss?.configured
                ? `Rate ${gw.palpluss.depositRate} KES/USD · ${gw.palpluss.environment}`
                : 'Gateway not configured — request will be queued for review'}
            </p>
          </div>
          <p className="text-[11px] text-[var(--muted)]">Deposits are credited only after the M-Pesa confirmation is received. You can track the request on the next screen.</p>
          <Button className="w-full" onClick={startMpesa} disabled={busy || !amountValid}>Send STK push · {usd(amount)}</Button>
        </div>
      </Modal>

      {/* crypto modal */}
      <Modal open={Boolean(crypto)} onClose={() => { setCrypto(null); setInvoice(null); }} title={`${cryptoMeta?.label ?? cryptoLabel(crypto ?? '')} deposit`} width={480}>
        {!invoice ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              {cryptoMeta && <PaymentIcon id={cryptoMeta.icon} size="sm" alt={`${cryptoMeta.label} logo`} />}
              <p className="text-sm text-[var(--muted)]">
                We generate a one-time address for this deposit. Minimum {usd(minDeposit)}. The invoice expires in 30 minutes.
              </p>
            </div>
            <Field label="Amount (USD)">
              <input
                className="input"
                type="number"
                min={minDeposit}
                step="any"
                value={amount}
                onChange={(e) => setAmount(Math.max(0, Number(e.target.value) || 0))}
                inputMode="decimal"
              />
            </Field>
            {!amountValid && (
              <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-300">
                Minimum deposit is {usd(minDeposit)}.
              </p>
            )}
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--muted)]">
              You will send <span className="font-semibold text-[var(--text)]">{(amount / (cryptoMeta?.rate ?? 1)).toFixed(8)}</span> {cryptoMeta?.ticker ?? 'USDT'} to the address shown next.
            </div>
            <Button className="w-full" onClick={startCrypto} disabled={busy || !amountValid}>Generate invoice</Button>
          </div>
        ) : (
          <div className="space-y-4 text-center">
            <div className="mx-auto w-fit rounded-xl bg-white p-3">
              <QRCodeSVG value={`${invoice.network.toLowerCase()}:${invoice.address}`} size={168} />
            </div>
            <div>
              <p className="text-2xl font-bold">{invoice.cryptoAmount.toFixed(8)}</p>
              <p className="text-xs text-[var(--muted)]">{cryptoLabel(invoice.network)} · ≈ {usd(invoice.usdAmount)}</p>
            </div>
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-2.5">
              <p className="mb-1 text-[10px] uppercase tracking-wide text-[var(--muted)]">Deposit address</p>
              <p className="break-all font-mono text-[11px]">{invoice.address}</p>
              <button
                onClick={() => { navigator.clipboard?.writeText(invoice.address); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
                className="mt-2 inline-flex items-center gap-1 text-[11px] text-[var(--muted)] hover:text-[var(--text)]"
              >
                {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? 'Copied' : 'Copy address'}
              </button>
            </div>
            <p className="text-[11px] text-[var(--muted)]">
              Status: <span className="font-semibold">{invoice.status}</span>. Credited automatically after the network confirms.
              {invoice.sandbox && ' Sandbox invoice — no real funds move.'}
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
}
