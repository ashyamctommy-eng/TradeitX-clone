import type { Metadata } from 'next';
import { MarketingShell } from '@/components/marketing-shell';

export const metadata: Metadata = {
  title: 'Terms of service — TradeitX',
  description: 'Terms, risk warning and demo environment notice for TradeitX.',
};

export default function TermsPage() {
  return (
    <MarketingShell eyebrow="LEGAL" title="Terms of service.">
      <section className="space-y-3 text-sm leading-relaxed text-white/60">
        <h2 className="text-lg font-semibold text-white">Demo environment</h2>
        <p>
          TradeitX is currently operated as a demonstration platform. Market prices are simulated by the platform&apos;s
          own pricing engine and are not connected to live exchanges. Live payment rails are disabled; no real-money
          deposits, withdrawals or payouts are processed through this site.
        </p>
      </section>
      <section className="space-y-3 text-sm leading-relaxed text-white/60">
        <h2 className="text-lg font-semibold text-white">No financial advice</h2>
        <p>
          Charts, indicators, AI market reads, auto-trading strategies and copy-trading profiles are provided for
          education and practice only. Nothing on this platform is a recommendation, solicitation or personalised
          advice to buy or sell any instrument.
        </p>
      </section>
      <section className="space-y-3 text-sm leading-relaxed text-white/60">
        <h2 className="text-lg font-semibold text-white">Risk warning</h2>
        <p>
          Trading involves substantial risk and may result in the loss of your invested capital. Past performance does
          not guarantee future results. Only risk money you can afford to lose, and seek independent advice if you are
          unsure whether trading is suitable for you.
        </p>
      </section>
      <section className="space-y-3 text-sm leading-relaxed text-white/60">
        <h2 className="text-lg font-semibold text-white">Accounts</h2>
        <p>
          You are responsible for keeping your login details secure. Accounts may be frozen or reviewed where activity
          appears abusive. Support requests are handled through the in-app support desk.
        </p>
      </section>
    </MarketingShell>
  );
}
