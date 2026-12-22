'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { api, post } from '@/lib/api';
import { Button, Field } from '@/components/ui';
import { cn } from '@/lib/cn';
import { useSiteSettings } from '@/components/site-settings-context';

function safeNextPath(raw: string | null) {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/auth')) return '/dashboard';
  return raw;
}

export default function AuthPage() {
  const router = useRouter();
  const { settings } = useSiteSettings();
  const [nextPath, setNextPath] = useState('/dashboard');
  const [tab, setTab] = useState<'signin' | 'signup'>('signin');
  const [form, setForm] = useState({ email: '', password: '', username: '', phoneNumber: '', countryCode: '+254', country: 'KE' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const target = safeNextPath(params.get('next') || params.get('redirect'));
    setNextPath(target);
    // Already signed in? Skip the form and continue to the requested page.
    api<{ id: string }>('/me').then(() => router.replace(target)).catch(() => {});
  }, [router]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      if (tab === 'signin') await post('/auth/login', { email: form.email, password: form.password });
      else await post('/auth/register', form);
      router.replace(nextPath);
      router.refresh();
    } catch (err) {
      const code = (err as Error).message;
      const data = (err as { data?: { reason?: string | null; suspendedUntil?: string | null } }).data;
      const untilText = data?.suspendedUntil
        ? ` Suspension ends ${new Date(data.suspendedUntil).toLocaleString()}.`
        : '';
      setError(
        code === 'INVALID_CREDENTIALS' ? 'Email or password is incorrect.'
          : code === 'EMAIL_TAKEN' ? 'An account with that email already exists.'
          : code === 'ACCOUNT_SUSPENDED' || code === 'ACCOUNT_FROZEN'
            ? `This account is suspended${data?.reason ? `: ${data.reason}` : ''}.${untilText} Contact support at ${settings.supportEmail}.`
          : code,
      );
    } finally { setBusy(false); }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#050505] px-4 py-10">
      <div className="w-full max-w-[430px]">
        <div className="mb-6 flex items-center justify-between">
          <button onClick={() => router.push('/')} className="flex items-center gap-2 text-sm text-white/50 hover:text-white">
            <ArrowLeft size={15} /> Back
          </button>
          <span className="text-xs uppercase tracking-[0.2em] text-white/30">{settings.siteName}</span>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#0d0d0f] p-6 shadow-2xl">
          <h1 className="mb-5 text-lg font-semibold text-white">Account Access</h1>

          <div className="mb-5 grid grid-cols-2 gap-1 rounded-lg bg-white/[0.04] p-1">
            {(['signin', 'signup'] as const).map((t) => (
              <button
                key={t}
                onClick={() => { setTab(t); setError(null); }}
                className={cn(
                  'rounded-md py-2 text-sm font-medium transition',
                  tab === t ? 'bg-[var(--primary)] text-[var(--primary-ink)]' : 'text-white/60 hover:text-white',
                )}
              >
                {t === 'signin' ? 'Sign In' : 'Sign Up'}
              </button>
            ))}
          </div>

          <form onSubmit={submit} className="space-y-4">
            {tab === 'signup' && (
              <Field label="Username">
                <input className="input bg-white/[0.03] text-white placeholder:text-white/25" placeholder="johndoe"
                  value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required />
              </Field>
            )}
            <Field label="Email">
              <input type="email" className="input bg-white/[0.03] text-white placeholder:text-white/25" placeholder="name@example.com"
                value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
            </Field>
            {tab === 'signup' && (
              <div className="grid grid-cols-[86px_1fr] gap-2">
                <Field label="Code">
                  <input className="input bg-white/[0.03] text-white" value={form.countryCode}
                    onChange={(e) => setForm({ ...form, countryCode: e.target.value })} />
                </Field>
                <Field label="Phone number">
                  <input className="input bg-white/[0.03] text-white placeholder:text-white/25" placeholder="712345678"
                    value={form.phoneNumber} onChange={(e) => setForm({ ...form, phoneNumber: e.target.value })} />
                </Field>
              </div>
            )}
            <Field label="Password">
              <input type="password" className="input bg-white/[0.03] text-white placeholder:text-white/25" placeholder="••••••••"
                value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
            </Field>
            {error && <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</p>}
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? 'Please wait…' : tab === 'signin' ? 'Sign In' : 'Create Account'}
            </Button>
          </form>

          <p className="mt-4 text-center text-[11px] leading-relaxed text-white/30">
            Live market data · Crypto, FX &amp; metals · Secure account access
          </p>
          <p className="mt-2 text-center text-[11px] text-white/30">
            Need help? <a href={`mailto:${settings.supportEmail}`} className="text-[var(--primary-on-dark)] hover:underline">{settings.supportEmail}</a>
          </p>
        </div>
      </div>
    </div>
  );
}
