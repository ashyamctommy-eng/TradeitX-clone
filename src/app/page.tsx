'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Menu, X, ArrowUpRight, ArrowRight, ChevronDown,
  CandlestickChart, Bot, Copy, Brain, Globe, Check, Headphones,
} from 'lucide-react';
import { BrandLogo } from '@/components/brand';
import { api } from '@/lib/api';
import { useSiteSettings } from '@/components/site-settings-context';
import { cn } from '@/lib/cn';

const MENU = [
  { label: 'Home', href: '#home' },
  { label: 'About', href: '#about' },
  { label: 'Features', href: '#features' },
  { label: 'Trading Guide', href: '#trading-guide' },
  { label: 'Analytics Guide', href: '#analytics-guide' },
  { label: 'Auto-Trading', href: '#auto-trading' },
  { label: 'Blog', href: '/blog' },
  { label: 'Contact', href: '/contact' },
];

const STEPS = [
  { n: '01', title: 'Make it yours.', body: 'Create your account and get to know your trading dashboard.' },
  { n: '02', title: 'Find your rhythm.', body: 'Explore charts and try your strategy with a demo account.' },
  { n: '03', title: 'Take your next step.', body: 'When you feel ready, switch to your real account and choose your market.' },
];

const FAQ = [
  {
    q: 'Can I try trading before depositing?',
    a: 'Yes. Every account opens with a demo balance so you can explore the dashboard and practise placing trades before using a real balance. Demo funds are tracked separately from real funds.',
  },
  {
    q: 'Is the market data live?',
    a: 'Live markets stream in real time: crypto prices come from Binance and FX and metals quotes come from Swissquote. OTC pairs run on the platform’s own pricing engine around the clock.',
  },
  {
    q: 'Which markets can I trade?',
    a: 'The dashboard market picker is grouped into OTC pairs, Forex majors, Crypto, Commodities, Stocks and Indices. Search for a pair, check its payout and live price, then select it to load its chart.',
  },
  {
    q: 'How do deposits and withdrawals work?',
    a: 'Open the deposit or withdrawal screen from your dashboard and follow the steps. Available payment methods and any limits are shown before you confirm.',
  },
  {
    q: 'What do auto-trading and copy trading do?',
    a: 'Auto-trading runs strategy rules on live market data for a chosen stake and frequency. Copy trading mirrors the listed trader profiles on their main pairs.',
  },
  {
    q: 'Where can I get help?',
    a: 'Open the support desk from your dashboard to start a ticket. An agent replies in the same thread, and the FAQ and Journal cover the most common questions. You can also email {supportEmail}.',
  },
];

const TRADING_GUIDE = [
  { title: 'Pick a market', body: 'Search OTC pairs, FX majors, crypto, commodities, stocks and indices from the dashboard picker.' },
  { title: 'Read the chart', body: 'Switch between Line/Area and Candles, add indicators and draw levels directly on the chart.' },
  { title: 'Place a trade', body: 'Set your stake and duration, then choose Buy or Sell. Demo mode lets you practise without risking real funds.' },
];

const ANALYTICS_GUIDE = [
  { title: '22 indicators', body: 'Trend overlays draw on the main chart while oscillators open as synchronised sub-panes below it.' },
  { title: 'AI market read', body: 'A momentum snapshot shows trend, volatility and buy/sell strength derived from recent ticks.' },
  { title: 'Auto-trade signals', body: 'Strategies run against live candles so you can review their behaviour before enabling them.' },
];

export default function LandingPage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const { settings } = useSiteSettings();
  const [faqOpen, setFaqOpen] = useState<number[]>([]);
  const faq = FAQ.map((item) => ({ ...item, a: item.a.replace('{supportEmail}', settings.supportEmail) }));

  useEffect(() => {
    api<{ id: string }>('/me').then(() => setSignedIn(true)).catch(() => setSignedIn(false));
  }, []);

  useEffect(() => {
    document.body.style.overflow = menuOpen ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [menuOpen]);

  const dashHref = signedIn ? '/dashboard' : '/auth?next=%2Fdashboard';
  const routeHref = (path: string) => (signedIn ? path : `/auth?next=${encodeURIComponent(path)}`);

  const goToSection = (e: React.MouseEvent<HTMLAnchorElement>, href: string) => {
    if (!href.startsWith('#')) { setMenuOpen(false); return; }
    e.preventDefault();
    setMenuOpen(false);
    window.setTimeout(() => {
      document.querySelector(href)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const allFaqOpen = faqOpen.length === faq.length;
  const toggleFaq = (i: number) =>
    setFaqOpen((prev) => (prev.includes(i) ? prev.filter((x) => x !== i) : [...prev, i]));

  return (
    <div className="min-h-screen bg-[#050505] text-white">
      <header className="sticky top-0 z-50 border-b border-white/10 bg-[#050505]/95 backdrop-blur">
        <div className="mx-auto flex h-[68px] max-w-6xl items-center justify-between gap-3 px-4">
          <Link href="#home" aria-label={`${settings.siteName} home`} onClick={(e) => goToSection(e, '#home')}>
            <BrandLogo siteName={settings.siteName} />
          </Link>
          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              href={dashHref}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[var(--primary)] px-4 text-sm font-semibold text-[var(--primary-ink)] transition hover:brightness-95"
            >
              Dashboard <ArrowUpRight size={15} strokeWidth={2.5} />
            </Link>
            <button
              aria-label="Open menu"
              onClick={() => setMenuOpen(true)}
              className="grid h-10 w-10 place-items-center rounded-lg text-white/80 transition hover:bg-white/10 hover:text-white"
            >
              <Menu size={22} />
            </button>
          </div>
        </div>
      </header>

      {settings.announcement && (
        <div className="border-b border-black/10 bg-[var(--primary)] text-[var(--primary-ink)]">
          <div className="mx-auto flex max-w-6xl items-start gap-2 px-4 py-2.5 text-xs font-medium sm:items-center sm:text-sm">
            <span className="mt-0.5 shrink-0 rounded bg-black/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide sm:mt-0">
              Notice
            </span>
            <span>{settings.announcement}</span>
          </div>
        </div>
      )}

      {menuOpen && (
        <div className="fixed inset-0 z-[70] flex flex-col bg-[#050505]">
          <div className="flex h-[68px] items-center justify-between px-4">
            <BrandLogo allYellow siteName={settings.siteName} />
            <button
              aria-label="Close menu"
              onClick={() => setMenuOpen(false)}
              className="grid h-10 w-10 place-items-center rounded-lg text-white transition hover:bg-white/10"
            >
              <X size={24} />
            </button>
          </div>
          <nav className="flex-1 overflow-y-auto px-5 pb-6">
            {MENU.map((item) => (
              item.href.startsWith('#') ? (
                <a
                  key={item.label}
                  href={item.href}
                  onClick={(e) => goToSection(e, item.href)}
                  className="block border-b border-white/5 py-4 text-2xl font-medium text-white/90 transition hover:text-white"
                >
                  {item.label}
                </a>
              ) : (
                <Link
                  key={item.label}
                  href={item.href}
                  onClick={() => setMenuOpen(false)}
                  className="block border-b border-white/5 py-4 text-2xl font-medium text-white/90 transition hover:text-white"
                >
                  {item.label}
                </Link>
              )
            ))}
            <div className="mt-8">
              <Link
                href={dashHref}
                onClick={() => setMenuOpen(false)}
                className="flex h-12 w-full items-center justify-center rounded-lg bg-[var(--primary)] text-base font-semibold text-[var(--primary-ink)] transition hover:brightness-95"
              >
                Trade Now
              </Link>
            </div>
          </nav>
        </div>
      )}

      <main>
        {/* Hero */}
        <section id="home" className="scroll-mt-20 overflow-hidden bg-[var(--primary)] text-[var(--primary-ink)]">
          <div className="relative mx-auto max-w-6xl px-5 pb-16 pt-14 sm:pb-24 sm:pt-20">
            <div className="relative z-10 max-w-2xl">
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--primary-ink)] opacity-70">
                YOUR MARKETS. YOUR MOMENT.
              </p>
              <h1 className="mt-5 text-[44px] font-semibold leading-[1.04] tracking-tight sm:text-6xl md:text-7xl">
                Ready for your next move?
              </h1>
              <Link
                href={dashHref}
                className="mt-8 inline-flex h-12 items-center gap-2 rounded-lg bg-[var(--primary-ink)] px-6 text-sm font-semibold text-[var(--primary)] transition hover:opacity-90"
              >
                Open dashboard <ArrowUpRight size={16} strokeWidth={2.5} />
              </Link>
            </div>
            <HeroChartArt className="pointer-events-none absolute -right-8 bottom-3 h-48 w-64 text-[var(--primary-ink)] opacity-20 sm:bottom-10 sm:right-6 sm:h-72 sm:w-96" />
          </div>
        </section>

        {/* Steps / About */}
        <section id="about" className="scroll-mt-20 bg-[#050505]">
          <div className="mx-auto max-w-6xl px-5 py-14 sm:py-20">
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--primary-on-dark)]">
              FROM CURIOUS TO CONFIDENT
            </p>
            <h2 className="mt-3 text-[36px] font-semibold leading-tight tracking-tight sm:text-5xl">
              Your first move,<br className="hidden sm:block" /> made simple.
            </h2>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-white/55">
              Start with practice. Get comfortable. Move at your own pace.
            </p>
            <div className="mt-10 border-t border-white/10">
              {STEPS.map((step) => (
                <div key={step.n} className="border-b border-white/10 py-7">
                  <div className="flex items-start justify-between gap-4">
                    <span className="text-4xl font-semibold leading-none text-[var(--primary-on-dark)] sm:text-5xl">{step.n}</span>
                    <ArrowUpRight size={18} className="mt-1 text-white/40" />
                  </div>
                  <h3 className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">{step.title}</h3>
                  <p className="mt-2 max-w-md text-sm leading-relaxed text-white/55">{step.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="scroll-mt-20 bg-[#050505]">
          <div className="mx-auto max-w-6xl px-5 pb-14 sm:pb-20">
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--primary-on-dark)]">
              POWERFUL TRADING FEATURES
            </p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Everything in one place.</h2>

            <div className="mt-8 grid gap-4 md:grid-cols-2">
              {/* 01 charting */}
              <article className="flex flex-col rounded-2xl border border-white/10 bg-[#0d0d0f] p-6 sm:p-7">
                <div className="flex items-center justify-between">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-white/5 text-white">
                    <CandlestickChart size={20} />
                  </span>
                  <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40">
                    01 / CHARTING
                  </span>
                </div>
                <h3 className="mt-6 text-2xl font-semibold tracking-tight sm:text-3xl">Explore charting</h3>
                <p className="mt-3 text-sm leading-relaxed text-white/55">
                  Follow markets with line, area and candlestick charts, 22 indicators and drawing tools built for small
                  screens.
                </p>
                <Link href={dashHref} className="mt-8 inline-flex items-center gap-2 text-sm font-semibold text-white">
                  Explore charting <ArrowRight size={16} />
                </Link>
              </article>

              {/* 02 automation */}
              <article id="auto-trading" className="flex scroll-mt-24 flex-col rounded-2xl bg-[var(--primary)] p-6 text-[var(--primary-ink)] sm:p-7">
                <div className="flex items-center justify-between">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-black/10 text-[var(--primary-ink)]">
                    <Bot size={20} />
                  </span>
                  <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--primary-ink)] opacity-55">
                    02 / AUTOMATION
                  </span>
                </div>
                <h3 className="mt-6 text-2xl font-semibold leading-tight tracking-tight sm:text-3xl">
                  Your strategy.<br />On autopilot.
                </h3>
                <p className="mt-3 text-sm leading-relaxed text-[var(--primary-ink)] opacity-70">
                  Choose a strategy, set your investment, and manage your trading session from one place.
                </p>
                <Link href={routeHref('/auto-trade')} className="mt-8 inline-flex items-center gap-2 text-sm font-semibold text-[var(--primary-ink)]">
                  Meet auto trade <ArrowRight size={16} />
                </Link>
              </article>

              {/* 03 copy trading */}
              <article className="flex flex-col rounded-2xl bg-[#eef0f2] p-6 text-[#0a0a0a] sm:p-7">
                <div className="flex items-center justify-between">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-black/5 text-black">
                    <Copy size={20} />
                  </span>
                  <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-black/50">
                    03 / COPY TRADING
                  </span>
                </div>
                <h3 className="mt-6 text-2xl font-semibold tracking-tight sm:text-3xl">Find your inspiration.</h3>
                <p className="mt-3 text-sm leading-relaxed text-black/60">
                  Explore trader profiles and discover a different approach to your next trade.
                </p>
                <Link href={routeHref('/auto-trade?copy=1')} className="mt-8 inline-flex items-center gap-2 text-sm font-semibold text-black">
                  Explore copy trade <ArrowRight size={16} />
                </Link>
              </article>

              {/* 04 AI analysis */}
              <article className="flex flex-col rounded-2xl bg-[#b8e6cf] p-6 text-[#0a0a0a] sm:p-7">
                <div className="flex items-center justify-between">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-black/5 text-black">
                    <Brain size={20} />
                  </span>
                  <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-black/50">
                    04 / AI ANALYSIS
                  </span>
                </div>
                <h3 className="mt-6 text-2xl font-semibold tracking-tight sm:text-3xl">A fresh perspective.</h3>
                <p className="mt-3 text-sm leading-relaxed text-black/60">
                  Explore chart-based analysis and possible trade setups before making your decision.
                </p>
                <Link href={dashHref} className="mt-8 inline-flex items-center gap-2 text-sm font-semibold text-black">
                  Explore AI analysis <ArrowRight size={16} />
                </Link>
              </article>
            </div>
          </div>
        </section>

        {/* Guides */}
        <section id="trading-guide" className="scroll-mt-20 border-t border-white/10 bg-[#0a0a0b]">
          <div className="mx-auto max-w-6xl px-5 py-14 sm:py-16">
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--primary-on-dark)]">TRADING GUIDE</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">From chart to position.</h2>
            <div className="mt-8 grid gap-4 sm:grid-cols-3">
              {TRADING_GUIDE.map((item, i) => (
                <div key={item.title} className="rounded-2xl border border-white/10 bg-[#0d0d0f] p-5">
                  <span className="text-xs font-bold text-[var(--primary-on-dark)]">0{i + 1}</span>
                  <h3 className="mt-2 text-lg font-semibold">{item.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-white/55">{item.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="analytics-guide" className="scroll-mt-20 border-t border-white/10 bg-[#0a0a0b]">
          <div className="mx-auto max-w-6xl px-5 pb-14 sm:pb-16">
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--primary-on-dark)]">ANALYTICS GUIDE</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Signals without the noise.</h2>
            <div className="mt-8 grid gap-4 sm:grid-cols-3">
              {ANALYTICS_GUIDE.map((item) => (
                <div key={item.title} className="rounded-2xl border border-white/10 bg-[#0d0d0f] p-5">
                  <h3 className="text-lg font-semibold">{item.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-white/55">{item.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Take your next step */}
        <section id="take-next-step" className="scroll-mt-20 bg-[#050505]">
          <div className="mx-auto max-w-6xl px-5 py-6 sm:py-10">
            <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Take your next step.</h2>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-white/55">
              When you feel ready, switch to your real account and choose your market.
            </p>
            <ul className="mt-8 border-t border-white/10">
              <li className="flex items-center gap-3 border-b border-white/10 py-4 text-sm text-white/85">
                <Globe size={18} className="text-[var(--primary-on-dark)]" /> Desktop &amp; mobile
              </li>
              <li className="flex items-center gap-3 border-b border-white/10 py-4 text-sm text-white/85">
                <Check size={18} className="text-[var(--primary-on-dark)]" /> Demo &amp; real accounts
              </li>
              <li className="flex items-center gap-3 border-b border-white/10 py-4 text-sm text-white/85">
                <Headphones size={18} className="text-[var(--primary-on-dark)]" />
                <Link href="/contact" className="inline-flex items-center gap-2 font-semibold text-white hover:text-[var(--primary-on-dark)]">
                  Support when you need it <ArrowUpRight size={15} />
                </Link>
              </li>
            </ul>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="scroll-mt-20 border-t border-white/10 bg-[#0f0f10]">
          <div className="mx-auto max-w-6xl px-5 py-14 sm:py-20">
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--primary-on-dark)]">A LITTLE MORE CLARITY</p>
            <h2 className="mt-3 text-[36px] font-semibold leading-tight tracking-tight sm:text-5xl">
              Good questions.<br className="hidden sm:block" /> Straight answers.
            </h2>
            <button
              onClick={() => setFaqOpen(allFaqOpen ? [] : faq.map((_, i) => i))}
              className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-white transition hover:text-[var(--primary-on-dark)]"
            >
              All questions <ArrowRight size={16} />
            </button>
            <div className="mt-8 border-t border-white/10">
              {faq.map((item, i) => {
                const open = faqOpen.includes(i);
                return (
                  <div key={item.q} className="border-b border-white/10">
                    <button
                      aria-expanded={open}
                      onClick={() => toggleFaq(i)}
                      className="flex w-full items-center justify-between gap-4 py-5 text-left text-base font-semibold text-white sm:text-lg"
                    >
                      <span>{item.q}</span>
                      <ChevronDown size={18} className={cn('shrink-0 text-white/50 transition-transform', open && 'rotate-180')} />
                    </button>
                    {open && <p className="max-w-2xl pb-5 text-sm leading-relaxed text-white/55">{item.a}</p>}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/10 bg-[#050505]">
        <div className="mx-auto max-w-6xl px-5 py-12">
          <BrandLogo siteName={settings.siteName} />
          <p className="mt-4 text-sm text-white/50">{settings.tagline}</p>
          <p className="mt-2 text-xs text-white/40">
            Support: <a href={`mailto:${settings.supportEmail}`} className="text-[var(--primary-on-dark)] hover:underline">{settings.supportEmail}</a>
          </p>
          <div className="mt-8 grid max-w-md grid-cols-2 gap-x-8 gap-y-3 text-sm text-white/75">
            <a href="#about" className="hover:text-[var(--primary-on-dark)]">About</a>
            <a href="#trading-guide" className="hover:text-[var(--primary-on-dark)]">Trading Guide</a>
            <Link href="/blog" className="hover:text-[var(--primary-on-dark)]">Journal</Link>
            <Link href="/contact" className="hover:text-[var(--primary-on-dark)]">Contact</Link>
            <Link href="/terms" className="hover:text-[var(--primary-on-dark)]">Terms of service</Link>
            <a href="#faq" className="hover:text-[var(--primary-on-dark)]">FAQ</a>
          </div>
          <p className="mt-10 max-w-2xl text-[11px] leading-relaxed text-white/35">
            Live market data · Crypto prices by Binance · FX and metals quotes by Swissquote · OTC markets priced by
            {settings.siteName}.
          </p>
        </div>
      </footer>
    </div>
  );
}

function HeroChartArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 360 230" className={className} fill="none" aria-hidden="true">
      <path d="M10 180 70 132l50 24 56-60 42 26 50-56 66-34" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M304 32h34v34" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="44" y="158" width="10" height="62" rx="4" fill="currentColor" />
      <rect x="92" y="174" width="10" height="46" rx="4" fill="currentColor" />
      <rect x="140" y="146" width="10" height="74" rx="4" fill="currentColor" />
      <rect x="190" y="166" width="10" height="54" rx="4" fill="currentColor" />
      <rect x="240" y="126" width="10" height="94" rx="4" fill="currentColor" />
      <rect x="294" y="150" width="10" height="70" rx="4" fill="currentColor" />
    </svg>
  );
}
