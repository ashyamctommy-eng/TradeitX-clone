import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowUpRight, MessageCircle, Mail } from 'lucide-react';
import { MarketingShell } from '@/components/marketing-shell';
import { getPublicSettings } from '../../../server/services/appSettings';

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getPublicSettings();
  return {
    title: `Contact — ${settings.siteName}`,
    description: `How to reach the ${settings.siteName} support desk.`,
  };
}

export default async function ContactPage() {
  const settings = await getPublicSettings();
  return (
    <MarketingShell eyebrow="CONTACT" title="We are here when you need us.">
      <div className="rounded-2xl border border-white/10 bg-[#0d0d0f] p-6">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-on-dark)]">
            <MessageCircle size={18} />
          </span>
          <div>
            <h2 className="text-lg font-semibold text-white">In-app support desk</h2>
            <p className="mt-2 text-sm leading-relaxed text-white/55">
              Open a ticket from inside your dashboard and an agent will reply in the same thread. Include the market,
              your stake and what you expected to happen so the team can help quickly.
            </p>
            <Link
              href="/support"
              className="mt-4 inline-flex h-10 items-center gap-1.5 rounded-lg bg-[var(--primary)] px-4 text-sm font-semibold text-[var(--primary-ink)] transition hover:brightness-95"
            >
              Open support desk <ArrowUpRight size={15} strokeWidth={2.5} />
            </Link>
          </div>
        </div>
      </div>
      <div className="rounded-2xl border border-white/10 bg-[#0d0d0f] p-6">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-on-dark)]">
            <Mail size={18} />
          </span>
          <div>
            <h2 className="text-lg font-semibold text-white">Email support</h2>
            <p className="mt-2 text-sm leading-relaxed text-white/55">
              Prefer email? Reach the {settings.siteName} support team at{' '}
              <a href={`mailto:${settings.supportEmail}`} className="font-medium text-[var(--primary-on-dark)] hover:underline">
                {settings.supportEmail}
              </a>
              . We reply to messages in the order they are received.
            </p>
          </div>
        </div>
      </div>
      <div className="rounded-2xl border border-white/10 bg-[#0d0d0f] p-6">
        <h2 className="text-lg font-semibold text-white">Before you write in</h2>
        <ul className="mt-3 space-y-2 text-sm leading-relaxed text-white/55">
          <li>• Live crypto, FX and metals prices stream directly into your dashboard.</li>
          <li>• Account balances, deposits and withdrawals are managed from your dashboard and reviewed by the support team.</li>
          <li>• For guidance on learning the platform, read the Journal and the FAQ on the home page.</li>
        </ul>
      </div>
    </MarketingShell>
  );
}
