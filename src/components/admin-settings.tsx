'use client';
import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { put } from '@/lib/api';
import { Button, Card, Field } from '@/components/ui';
import type { AdminSettings } from '@/components/admin-instruments';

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
    });
  }, [settings]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedMsg(null);

    const payload = {
      announcement: form.announcement.trim(),
      demoStartingBalance: Number(form.demoStartingBalance),
      defaultPayoutRate: Number(form.defaultPayoutRate),
      defaultMinStake: Number(form.defaultMinStake),
      defaultMaxStake: Number(form.defaultMaxStake),
      socialTradeMarkers: form.socialTradeMarkers,
    };
    if (!Number.isFinite(payload.demoStartingBalance) || payload.demoStartingBalance < 0) { setError('Demo starting balance must be zero or more.'); return; }
    if (!Number.isFinite(payload.defaultPayoutRate) || payload.defaultPayoutRate < 0.1 || payload.defaultPayoutRate > 0.95) { setError('Default payout must be between 0.10 and 0.95.'); return; }
    if (!Number.isFinite(payload.defaultMinStake) || payload.defaultMinStake <= 0) { setError('Default min stake must be greater than zero.'); return; }
    if (!Number.isFinite(payload.defaultMaxStake) || payload.defaultMaxStake < payload.defaultMinStake) { setError('Default max stake must be at least the default min stake.'); return; }

    setBusy(true);
    try {
      const saved = await put<AdminSettings>('/admin/settings', payload);
      await onSaved(saved);
      setSavedMsg('Settings saved — changes are live.');
    } catch (err) {
      const code = (err as Error).message;
      setError(code === 'MAX_STAKE_LT_MIN' ? 'Default max stake must be at least the default min stake.' : code);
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
              className="h-4 w-4 accent-[#FFCC00]"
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
