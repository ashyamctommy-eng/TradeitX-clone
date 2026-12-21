'use client';
import { useEffect, useState } from 'react';
import { Check, Palette, Save } from 'lucide-react';
import { put } from '@/lib/api';
import { Button, Card, Field } from '@/components/ui';
import type { AdminSettings } from '@/components/admin-instruments';
import {
  ACCENT_PRESETS,
  accentCssVars,
  applyAccentToDocument,
  normalizeHex,
} from '@/lib/site-settings';
import { cn } from '@/lib/cn';

const FALLBACK_ACCENT = '#FFCC00';

export function SettingsPanel({
  settings, onSaved,
}: {
  settings: AdminSettings;
  onSaved: (next: AdminSettings) => void | Promise<void>;
}) {
  const [form, setForm] = useState({
    announcement: settings.announcement,
    demoStartingBalance: String(settings.demoStartingBalance),
    defaultPayoutRate: String(settings.defaultPayoutRate),
    defaultMinStake: String(settings.defaultMinStake),
    defaultMaxStake: String(settings.defaultMaxStake),
    socialTradeMarkers: settings.socialTradeMarkers,
    minDeposit: String(settings.minDeposit),
    siteName: settings.siteName,
    supportEmail: settings.supportEmail,
    tagline: settings.tagline,
    accentColor: settings.accentColor,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    setForm({
      announcement: settings.announcement,
      demoStartingBalance: String(settings.demoStartingBalance),
      defaultPayoutRate: String(settings.defaultPayoutRate),
      defaultMinStake: String(settings.defaultMinStake),
      defaultMaxStake: String(settings.defaultMaxStake),
      socialTradeMarkers: settings.socialTradeMarkers,
      minDeposit: String(settings.minDeposit),
      siteName: settings.siteName,
      supportEmail: settings.supportEmail,
      tagline: settings.tagline,
      accentColor: settings.accentColor,
    });
  }, [settings]);

  const previewAccent = normalizeHex(form.accentColor) ?? FALLBACK_ACCENT;
  const previewVarsMap = accentCssVars(previewAccent);
  const previewVars = previewVarsMap as React.CSSProperties;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedMsg(null);

    const accent = normalizeHex(form.accentColor);
    if (!form.siteName.trim()) { setError('Site name is required.'); return; }
    if (form.siteName.trim().length > 60) { setError('Site name must be 60 characters or less.'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.supportEmail.trim())) { setError('Enter a valid support email address.'); return; }
    if (form.tagline.trim().length > 160) { setError('Tagline must be 160 characters or less.'); return; }
    if (!accent) { setError('Accent colour must be a valid hex value such as #FFCC00.'); return; }

    const payload = {
      announcement: form.announcement.trim(),
      demoStartingBalance: Number(form.demoStartingBalance),
      defaultPayoutRate: Number(form.defaultPayoutRate),
      defaultMinStake: Number(form.defaultMinStake),
      defaultMaxStake: Number(form.defaultMaxStake),
      socialTradeMarkers: form.socialTradeMarkers,
      minDeposit: Number(form.minDeposit),
      siteName: form.siteName.trim(),
      supportEmail: form.supportEmail.trim().toLowerCase(),
      tagline: form.tagline.trim(),
      accentColor: accent,
    };
    if (!Number.isFinite(payload.demoStartingBalance) || payload.demoStartingBalance < 0) { setError('Demo starting balance must be zero or more.'); return; }
    if (!Number.isFinite(payload.defaultPayoutRate) || payload.defaultPayoutRate < 0.1 || payload.defaultPayoutRate > 0.95) { setError('Default payout must be between 0.10 and 0.95.'); return; }
    if (!Number.isFinite(payload.defaultMinStake) || payload.defaultMinStake <= 0) { setError('Default min stake must be greater than zero.'); return; }
    if (!Number.isFinite(payload.defaultMaxStake) || payload.defaultMaxStake < payload.defaultMinStake) { setError('Default max stake must be at least the default min stake.'); return; }
    if (!Number.isFinite(payload.minDeposit) || payload.minDeposit <= 0) { setError('Minimum deposit must be greater than zero.'); return; }

    setBusy(true);
    try {
      const saved = await put<AdminSettings>('/admin/settings', payload);
      applyAccentToDocument(saved.accentColor);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('site-settings:update', {
          detail: {
            siteName: saved.siteName,
            supportEmail: saved.supportEmail,
            tagline: saved.tagline,
            accentColor: saved.accentColor,
            minDeposit: saved.minDeposit,
            announcement: saved.announcement,
            socialTradeMarkers: saved.socialTradeMarkers,
          },
        }));
      }
      await onSaved(saved);
      setSavedMsg('Settings saved — changes are live.');
    } catch (err) {
      const code = (err as Error).message;
      setError(
        code === 'MAX_STAKE_LT_MIN' ? 'Default max stake must be at least the default min stake.'
          : code === 'INVALID_ACCENT_COLOR' ? 'Accent colour must be a valid hex value such as #FFCC00.'
          : code === 'INVALID_SETTINGS' ? 'Some settings were invalid. Check the fields and try again.'
          : code,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-4">
      {error && (
        <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</p>
      )}
      {savedMsg && (
        <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">{savedMsg}</p>
      )}

      <Card className="border-white/10 bg-white/[0.03] p-4">
        <h2 className="text-sm font-semibold">Site branding</h2>
        <p className="mt-0.5 text-[11px] text-white/40">
          Used across the landing page, auth screens, dashboard, metadata and support links. Changes apply without a redeploy.
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Site name">
            <input
              className="input border-white/10 bg-white/[0.05] text-white placeholder:text-white/25"
              value={form.siteName}
              maxLength={60}
              placeholder="Autopips"
              onChange={(e) => setForm({ ...form, siteName: e.target.value })}
              required
            />
          </Field>
          <Field label="Support email">
            <input
              type="email"
              className="input border-white/10 bg-white/[0.05] text-white placeholder:text-white/25"
              value={form.supportEmail}
              maxLength={120}
              placeholder="support@autopipsmarkets.com"
              onChange={(e) => setForm({ ...form, supportEmail: e.target.value })}
              required
            />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Tagline" hint="Shown in page metadata and the footer. Optional.">
              <input
                className="input border-white/10 bg-white/[0.05] text-white placeholder:text-white/25"
                value={form.tagline}
                maxLength={160}
                placeholder="A world of markets. A platform of possibilities."
                onChange={(e) => setForm({ ...form, tagline: e.target.value })}
              />
            </Field>
          </div>
        </div>
      </Card>

      <Card className="border-white/10 bg-white/[0.03] p-4">
        <h2 className="text-sm font-semibold">Minimum deposit guard</h2>
        <p className="mt-0.5 text-[11px] text-white/40">
          Enforced server-side on every crypto invoice and M-Pesa / STK deposit request, and in the deposit UI. Admin balance adjustments and withdrawals are unchanged.
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Minimum deposit (USD)" hint={`Current minimum: $${Number(form.minDeposit || 0).toFixed(2)}`}>
            <input
              type="number" step="0.01" min="0.01"
              className="input border-white/10 bg-white/[0.05] text-white"
              value={form.minDeposit}
              onChange={(e) => setForm({ ...form, minDeposit: e.target.value })}
              required
            />
          </Field>
        </div>
      </Card>

      <Card className="border-white/10 bg-white/[0.03] p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold"><Palette size={15} /> Theme accent colour</h2>
            <p className="mt-0.5 text-[11px] text-white/40">
              Applies site-wide to buttons, highlights, chips and accents through the existing CSS variables. Default is #FFCC00.
            </p>
          </div>
        </div>

        <div className="mt-3 grid gap-4 lg:grid-cols-[1fr_220px]">
          <div className="space-y-3">
            <div>
              <p className="label mb-1.5">Presets</p>
              <div className="flex flex-wrap gap-2">
                {ACCENT_PRESETS.map((preset) => {
                  const active = previewAccent === preset.hex.toUpperCase();
                  return (
                    <button
                      key={preset.hex}
                      type="button"
                      onClick={() => setForm({ ...form, accentColor: preset.hex })}
                      className={cn(
                        'inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition',
                        active ? 'border-white/40 bg-white/10 text-white' : 'border-white/10 text-white/60 hover:bg-white/5 hover:text-white',
                      )}
                      title={preset.hex}
                    >
                      <span className="h-4 w-4 rounded-full ring-1 ring-white/20" style={{ background: preset.hex }} />
                      {preset.name}
                      {active && <Check size={12} />}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Custom colour picker">
                <input
                  type="color"
                  value={previewAccent}
                  onChange={(e) => setForm({ ...form, accentColor: e.target.value.toUpperCase() })}
                  className="h-10 w-16 cursor-pointer rounded-lg border border-white/10 bg-white/[0.04] p-1"
                />
              </Field>
              <Field label="Hex value">
                <input
                  className="input w-32 border-white/10 bg-white/[0.05] font-mono uppercase text-white"
                  value={form.accentColor}
                  maxLength={7}
                  onChange={(e) => setForm({ ...form, accentColor: e.target.value.toUpperCase() })}
                  placeholder="#FFCC00"
                />
              </Field>
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-[#0b0b0d] p-3" style={previewVars}>
            <p className="mb-2 text-[10px] uppercase tracking-wide text-white/40">Live preview</p>
            <div className="rounded-lg bg-[var(--primary)] px-3 py-2 text-xs font-semibold text-[var(--primary-ink)]">
              Primary action
            </div>
            <div className="mt-2 flex items-center gap-2">
              <span className="chip border-[var(--primary-border)] bg-[var(--primary-soft)] text-[var(--primary-on-dark)]">Chip</span>
              <span className="text-xs font-semibold text-[var(--primary-on-dark)]">Accent text</span>
            </div>
            <p className="mt-2 text-[10px] text-white/35">Hover {previewVarsMap['--primary-hover']}</p>
          </div>
        </div>
      </Card>

      <Card className="border-white/10 bg-white/[0.03] p-4">
        <h2 className="text-sm font-semibold">Site announcement banner</h2>
        <p className="mt-0.5 text-[11px] text-white/40">
          Shown at the top of the public landing page and inside the dashboard whenever it has text. Leave blank to hide.
        </p>
        <div className="mt-3">
          <Field label="Announcement text">
            <textarea
              className="input h-20 border-white/10 bg-white/[0.05] py-2 text-white placeholder:text-white/25"
              placeholder="e.g. Scheduled maintenance tonight at 22:00 UTC"
              maxLength={280}
              value={form.announcement}
              onChange={(e) => setForm({ ...form, announcement: e.target.value })}
            />
          </Field>
          <p className="mt-1 text-right text-[10px] text-white/30">{form.announcement.length}/280</p>
        </div>
      </Card>

      <Card className="border-white/10 bg-white/[0.03] p-4">
        <h2 className="text-sm font-semibold">New account &amp; instrument defaults</h2>
        <p className="mt-0.5 text-[11px] text-white/40">
          The demo balance applies to newly registered accounts. The stake and payout defaults prefill the Add instrument form.
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Demo starting balance ($)">
            <input
              type="number" step="any" min="0"
              className="input border-white/10 bg-white/[0.05] text-white"
              value={form.demoStartingBalance}
              onChange={(e) => setForm({ ...form, demoStartingBalance: e.target.value })}
              required
            />
          </Field>
          <Field label="Default payout (0.10–0.95)">
            <input
              type="number" step="0.01" min="0.1" max="0.95"
              className="input border-white/10 bg-white/[0.05] text-white"
              value={form.defaultPayoutRate}
              onChange={(e) => setForm({ ...form, defaultPayoutRate: e.target.value })}
              required
            />
          </Field>
          <Field label="Default min stake ($)">
            <input
              type="number" step="any" min="0.01"
              className="input border-white/10 bg-white/[0.05] text-white"
              value={form.defaultMinStake}
              onChange={(e) => setForm({ ...form, defaultMinStake: e.target.value })}
              required
            />
          </Field>
          <Field label="Default max stake ($)">
            <input
              type="number" step="any" min="0.01"
              className="input border-white/10 bg-white/[0.05] text-white"
              value={form.defaultMaxStake}
              onChange={(e) => setForm({ ...form, defaultMaxStake: e.target.value })}
              required
            />
          </Field>
        </div>
      </Card>

      <Card className="border-white/10 bg-white/[0.03] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">Social trade markers</h2>
            <p className="mt-0.5 text-[11px] text-white/40">
              Show the floating &quot;someone just traded&quot; markers on the dashboard chart.
            </p>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-white/70">
            <input
              type="checkbox"
              checked={form.socialTradeMarkers}
              onChange={(e) => setForm({ ...form, socialTradeMarkers: e.target.checked })}
              className="h-4 w-4 accent-[var(--primary)]"
            />
            {form.socialTradeMarkers ? 'Visible' : 'Hidden'}
          </label>
        </div>
      </Card>

      <Button type="submit" disabled={busy}>
        <Save size={14} /> {busy ? 'Saving…' : 'Save settings'}
      </Button>
    </form>
  );
}
