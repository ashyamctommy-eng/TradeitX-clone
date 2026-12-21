import type { Metadata } from 'next';
import { MarketingShell } from '@/components/marketing-shell';
import { getPublicSettings } from '../../../server/services/appSettings';

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getPublicSettings();
  return {
    title: `Terms of service — ${settings.siteName}`,
    description: `Terms of service for ${settings.siteName}.`,
  };
}

export default async function TermsPage() {
  const settings = await getPublicSettings();
  return (
    <MarketingShell eyebrow="LEGAL" title="Terms of service.">
      <section className="space-y-3 text-sm leading-relaxed text-white/60">
        <h2 className="text-lg font-semibold text-white">Market data</h2>
        <p>
          Live crypto prices stream from Binance and live FX and metals quotes stream from Swissquote. OTC pairs are
          priced by {settings.siteName}&apos;s own pricing engine. Payment methods and transfer availability are shown in your
          account when you start a deposit or withdrawal.
        </p>
      </section>
      <section className="space-y-3 text-sm leading-relaxed text-white/60">
        <h2 className="text-lg font-semibold text-white">Accounts</h2>
        <p>
          You are responsible for keeping your login details secure. Accounts may be frozen or reviewed where activity
          appears abusive. Support requests are handled through the in-app support desk or by email at{' '}
          <a href={`mailto:${settings.supportEmail}`} className="font-medium text-[var(--primary-on-dark)] hover:underline">
            {settings.supportEmail}
          </a>
          .
        </p>
      </section>
      <section className="space-y-3 text-sm leading-relaxed text-white/60">
        <h2 className="text-lg font-semibold text-white">Platform use</h2>
        <p>
          Charts, indicators, AI Trader, auto-trading strategies and copy-trading profiles are tools provided inside the
          platform. Use them in line with these terms and the payment method rules shown in your account.
        </p>
      </section>
    </MarketingShell>
  );
}
