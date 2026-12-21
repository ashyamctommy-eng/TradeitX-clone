import type { Metadata } from 'next';
import { MarketingShell } from '@/components/marketing-shell';
import { getPublicSettings } from '../../../server/services/appSettings';

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getPublicSettings();
  return {
    title: `Journal — ${settings.siteName}`,
    description: 'Short, honest notes on chart reading, practice and position sizing.',
  };
}

const POSTS = [
  {
    tag: 'BEGINNER',
    title: 'Why your first trades belong on a demo account',
    body: 'A demo account lets you learn the mechanics of a trade — stake, duration, entry price and settlement — without putting real money at risk. Treat the demo balance as a practice instrument: try a strategy for a few sessions, watch how a losing streak feels, and only then decide whether to move on.',
  },
  {
    tag: 'CHARTING',
    title: 'Line, area or candles: choosing the right view',
    body: 'Line and area charts strip price down to closes, which makes the overall direction easy to read. Candlesticks show the open, high, low and close of each interval, so you can see momentum and rejection wicks. Switch between them from the chart toolbar; your choice is remembered on this device.',
  },
  {
    tag: 'RISK',
    title: 'Position sizing before prediction',
    body: 'Most new traders focus on being right and forget how much they stand to lose when they are wrong. Decide a fixed stake per trade that is a small fraction of your balance, keep it consistent, and avoid increasing it after a loss. Live markets move quickly, so the habit is worth building early.',
  },
];

export default async function BlogPage() {
  const settings = await getPublicSettings();
  return (
    <MarketingShell eyebrow="JOURNAL" title="Notes from the trading desk.">
      <div className="grid gap-4 sm:grid-cols-2">
        {POSTS.map((post) => (
          <article key={post.title} className="rounded-2xl border border-white/10 bg-[#0d0d0f] p-5">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--primary-on-dark)]">{post.tag}</p>
            <h2 className="mt-2 text-lg font-semibold leading-snug text-white">{post.title}</h2>
            <p className="mt-3 text-sm leading-relaxed text-white/55">{post.body}</p>
          </article>
        ))}
        <article className="rounded-2xl border border-[var(--primary-border)] bg-[var(--primary-soft)] p-5 sm:col-span-2">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--primary-on-dark)]">LIVE MARKETS, CLEAR PRICING</p>
          <h2 className="mt-2 text-lg font-semibold text-white">Live feeds, built into the dashboard.</h2>
          <p className="mt-3 text-sm leading-relaxed text-white/60">
            Crypto prices stream from Binance and FX and metals quotes stream from Swissquote, while OTC pairs run on
            {settings.siteName}&apos;s own pricing engine. Deposits and withdrawals follow the payment methods enabled for your
            account.
          </p>
        </article>
      </div>
    </MarketingShell>
  );
}
