import Link from 'next/link';
import { ArrowLeft, ArrowUpRight } from 'lucide-react';
import { BrandLogo } from './brand';

export function MarketingShell({
  eyebrow, title, children,
}: { eyebrow?: string; title: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#050505] text-white">
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#050505]/95 backdrop-blur">
        <div className="mx-auto flex h-[68px] max-w-4xl items-center justify-between gap-3 px-4">
          <Link href="/" aria-label="Tradeitx home"><BrandLogo /></Link>
          <Link
            href="/auth?next=%2Fdashboard"
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#FFCC00] px-4 text-sm font-semibold text-black transition hover:brightness-95"
          >
            Dashboard <ArrowUpRight size={15} strokeWidth={2.5} />
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-5 py-12">
        {eyebrow && <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#FFCC00]">{eyebrow}</p>}
        <h1 className="mt-3 text-4xl font-semibold tracking-tight sm:text-5xl">{title}</h1>
        <div className="mt-8 space-y-8">{children}</div>
      </main>
      <footer className="border-t border-white/10 px-5 py-8">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 text-xs text-white/45">
          <Link href="/" className="inline-flex items-center gap-1.5 hover:text-white">
            <ArrowLeft size={13} /> Back to home
          </Link>
          <div className="flex gap-4">
            <Link href="/blog" className="hover:text-white">Journal</Link>
            <Link href="/contact" className="hover:text-white">Contact</Link>
            <Link href="/terms" className="hover:text-white">Terms</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
