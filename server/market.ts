import { prisma } from './db.js';

export type FeedKind = 'sim' | 'binance' | 'swissquote';

export type SymbolConfig = {
  symbol: string;
  label: string;
  category: string;
  mode: 'OTC' | 'LIVE';
  basePrice: number;
  payoutRate: number;
  minStake: number;
  maxStake: number;
  isActive: boolean;
  digits: number;
  sortOrder: number;
  feed: FeedKind;
  feedSymbol: string | null;
};

export type Candle = { time: number; open: number; high: number; low: number; close: number };

const sim = (symbol: string, label: string, category: string, mode: 'OTC' | 'LIVE', basePrice: number, payoutRate: number, minStake: number, maxStake: number, digits: number, sortOrder: number): SymbolConfig => ({
  symbol, label, category, mode, basePrice, payoutRate, minStake, maxStake,
  isActive: true, digits, sortOrder, feed: 'sim', feedSymbol: null,
});

/**
 * Offline fallback used only before the first successful database load.
 * The Instrument table is the source of truth once `reload()` completes.
 */
export const DEFAULT_SYMBOLS: SymbolConfig[] = [
  { ...sim('EUR/USD', 'Euro / US Dollar', 'Forex', 'LIVE', 1.0852, 0.82, 1, 1000, 5, 1), feed: 'swissquote', feedSymbol: 'EUR/USD' },
  { ...sim('GBP/USD', 'British Pound / US Dollar', 'Forex', 'LIVE', 1.2714, 0.82, 1, 1000, 5, 2), feed: 'swissquote', feedSymbol: 'GBP/USD' },
  { ...sim('BTC/USD', 'Bitcoin / US Dollar', 'Crypto', 'LIVE', 67420, 0.85, 1, 2500, 2, 3), feed: 'binance', feedSymbol: 'BTCUSDT' },
  { ...sim('ETH/USD', 'Ethereum / US Dollar', 'Crypto', 'LIVE', 3284.5, 0.84, 1, 2500, 2, 4), feed: 'binance', feedSymbol: 'ETHUSDT' },
  { ...sim('XAU/USD', 'Gold / US Dollar', 'Commodities', 'LIVE', 2338.7, 0.8, 1, 2000, 2, 5), feed: 'swissquote', feedSymbol: 'XAU/USD' },
  sim('USD/KES', 'US Dollar / Kenyan Shilling', 'Forex', 'OTC', 129.35, 0.8, 1, 500, 3, 6),
];

export const BINANCE_HOSTS = ['https://api.binance.com', 'https://data-api.binance.vision'];
export const SWISSQUOTE_BASE = 'https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument';

export type MarketOptions = {
  fetchImpl?: typeof fetch;
  autoTick?: boolean;
  initialConfigs?: SymbolConfig[];
  now?: () => number;
  binanceHosts?: string[];
  swissquoteBase?: string;
  tickIntervalMs?: number;
  pollIntervalMs?: number;
  klinePollIntervalMs?: number;
  timeoutMs?: number;
  log?: (message: string, detail?: string) => void;
};

type Point = { t: number; p: number };
type KlineCache = { candles: Candle[]; fetchedAt: number };
type FeedBackoff = { failures: number; nextAttemptAt: number };

export function normalizeFeed(value: unknown): FeedKind {
  return value === 'binance' || value === 'swissquote' ? value : 'sim';
}

/** Best-effort feed symbol derived from the instrument symbol when admin leaves it blank. */
export function defaultFeedSymbol(feed: FeedKind, symbol: string): string | null {
  if (feed === 'sim') return null;
  const clean = symbol.trim().toUpperCase();
  if (feed === 'binance') {
    const compact = clean.replace(/\s+/g, '');
    if (compact.endsWith('USDT')) return compact;
    if (compact.endsWith('/USDT')) return compact.replace('/', '');
    if (compact.endsWith('/USD')) return `${compact.slice(0, -4)}USDT`;
    return compact.replace(/[^A-Z0-9]/g, '');
  }
  return clean.replace(/\s*OTC$/i, '').replace(/\s+/g, '');
}

/* ------------------------------------------------------------------ */
/* Upstream response parsers (exported for fixture tests)              */
/* ------------------------------------------------------------------ */

export function parseBinancePrices(data: unknown): { symbol: string; price: number }[] {
  if (!Array.isArray(data)) return [];
  const out: { symbol: string; price: number }[] = [];
  for (const row of data) {
    if (!row || typeof row !== 'object') continue;
    const raw = row as { symbol?: unknown; price?: unknown };
    if (typeof raw.symbol !== 'string') continue;
    const price = Number(raw.price);
    if (Number.isFinite(price) && price > 0) out.push({ symbol: raw.symbol, price });
  }
  return out;
}

export function parseSwissquoteMid(data: unknown): number | null {
  if (!Array.isArray(data)) return null;
  const standard: number[] = [];
  let fallback: number | null = null;
  for (const entry of data) {
    if (!entry || typeof entry !== 'object') continue;
    const prices = (entry as { spreadProfilePrices?: unknown }).spreadProfilePrices;
    if (!Array.isArray(prices)) continue;
    for (const row of prices) {
      if (!row || typeof row !== 'object') continue;
      const p = row as { spreadProfile?: unknown; bid?: unknown; ask?: unknown };
      const bid = Number(p.bid);
      const ask = Number(p.ask);
      if (!Number.isFinite(bid) || !Number.isFinite(ask) || bid <= 0 || ask <= 0) continue;
      const mid = (bid + ask) / 2;
      const profile = String(p.spreadProfile ?? '').toLowerCase();
      if (profile === 'standard') standard.push(mid);
      else if (fallback === null && ['premium', 'prime', 'elite'].includes(profile)) fallback = mid;
    }
  }
  if (standard.length) return standard.reduce((a, b) => a + b, 0) / standard.length;
  return fallback;
}

export function parseBinanceKlines(data: unknown): Candle[] {
  if (!Array.isArray(data)) return [];
  const byTime = new Map<number, Candle>();
  for (const row of data) {
    if (!Array.isArray(row) || row.length < 5) continue;
    const openTime = Number(row[0]);
    const open = Number(row[1]);
    const high = Number(row[2]);
    const low = Number(row[3]);
    const close = Number(row[4]);
    if (![openTime, open, high, low, close].every(Number.isFinite) || open <= 0) continue;
    const time = Math.floor(openTime / 1000);
    byTime.set(time, { time, open, high, low, close });
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

export function aggregateCandles(candles: Candle[], seconds: number): Candle[] {
  if (seconds <= 1) return candles;
  const buckets = new Map<number, Candle>();
  for (const c of candles) {
    const time = Math.floor(c.time / seconds) * seconds;
    const existing = buckets.get(time);
    if (!existing) {
      buckets.set(time, { time, open: c.open, high: c.high, low: c.low, close: c.close });
    } else {
      existing.high = Math.max(existing.high, c.high);
      existing.low = Math.min(existing.low, c.low);
      existing.close = c.close;
    }
  }
  return [...buckets.values()].sort((a, b) => a.time - b.time);
}

function intervalForSeconds(seconds: number): '1s' | '1m' | '5m' {
  if (seconds < 60) return '1s';
  if (seconds < 300) return '1m';
  return '5m';
}

function httpMessage(err: unknown): string {
  if (err instanceof Error) {
    if (err.name === 'AbortError') return 'timeout';
    return err.message;
  }
  return String(err);
}

/* ------------------------------------------------------------------ */
/* Market                                                              */
/* ------------------------------------------------------------------ */

export class Market {
  private configsMap = new Map<string, SymbolConfig>();
  private prices = new Map<string, number>();
  private history = new Map<string, Point[]>();
  private listeners = new Set<(s: string, p: number, prev: number) => void>();
  private loadedFromDb = false;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly binanceHosts: string[];
  private readonly swissquoteBase: string;
  private readonly timeoutMs: number;
  private readonly pollIntervalMs: number;
  private readonly klinePollIntervalMs: number;
  private readonly log: (message: string, detail?: string) => void;

  private binanceHostIndex = 0;
  private binanceBackoff: FeedBackoff = { failures: 0, nextAttemptAt: 0 };
  private swissBackoff = new Map<string, FeedBackoff>();

  private liveSeen = new Set<string>();
  private klineCache = new Map<string, KlineCache>();
  private klineInFlight = new Map<string, Promise<Candle[] | null>>();

  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private klineTimer: ReturnType<typeof setInterval> | null = null;
  private polling = false;

  constructor(options: MarketOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
    this.now = options.now ?? (() => Date.now());
    this.binanceHosts = options.binanceHosts ?? BINANCE_HOSTS;
    this.swissquoteBase = options.swissquoteBase ?? SWISSQUOTE_BASE;
    this.timeoutMs = options.timeoutMs ?? 4000;
    this.pollIntervalMs = options.pollIntervalMs ?? 1500;
    this.klinePollIntervalMs = options.klinePollIntervalMs ?? 15_000;
    this.log = options.log ?? ((message, detail) => console.warn(`[market] ${message}${detail ? `: ${detail}` : ''}`));

    const initial = options.initialConfigs ?? DEFAULT_SYMBOLS;
    for (const raw of initial) {
      const feed = normalizeFeed(raw.feed);
      const cfg: SymbolConfig = {
        ...raw,
        feed,
        feedSymbol: feed === 'sim' ? null : (raw.feedSymbol?.trim() || defaultFeedSymbol(feed, raw.symbol)),
      };
      this.configsMap.set(cfg.symbol, cfg);
      this.prices.set(cfg.symbol, cfg.basePrice);
      this.history.set(cfg.symbol, seedHistory(cfg.basePrice, cfg.symbol, this.now()));
    }

    if (options.autoTick !== false) {
      this.tickTimer = setInterval(() => this.tick(), options.tickIntervalMs ?? 1000);
      this.tickTimer.unref?.();
    }
  }

  private ensureSeries(cfg: SymbolConfig, reset = false) {
    const hasPrice = this.prices.has(cfg.symbol) && (this.prices.get(cfg.symbol) ?? 0) > 0;
    if (reset || !hasPrice) {
      this.prices.set(cfg.symbol, cfg.basePrice);
      this.history.set(cfg.symbol, seedHistory(cfg.basePrice, cfg.symbol, this.now()));
    } else if (!this.history.has(cfg.symbol)) {
      this.history.set(cfg.symbol, seedHistory(this.prices.get(cfg.symbol)!, cfg.symbol, this.now()));
    }
  }

  /**
   * Load the active instrument catalogue from PostgreSQL. Called at boot and
   * after every admin create/update/delete so markets change live without a
   * redeploy. Prices/history for existing symbols are preserved; new symbols
   * start at their base price and deleted symbols stop streaming.
   */
  async reload(): Promise<void> {
    try {
      const rows = await prisma.instrument.findMany({
        orderBy: [{ sortOrder: 'asc' }, { symbol: 'asc' }],
      });
      if (!rows.length) return;

      const next = new Map<string, SymbolConfig>();
      for (const r of rows) {
        const feed = normalizeFeed(r.feed);
        next.set(r.symbol, {
          symbol: r.symbol,
          label: r.label,
          category: r.category || 'Forex',
          mode: r.mode === 'LIVE' ? 'LIVE' : 'OTC',
          basePrice: r.basePrice,
          payoutRate: r.payoutRate,
          minStake: r.minStake,
          maxStake: r.maxStake,
          isActive: r.isActive,
          digits: r.digits,
          sortOrder: r.sortOrder,
          feed,
          feedSymbol: feed === 'sim' ? null : (r.feedSymbol?.trim() || defaultFeedSymbol(feed, r.symbol)),
        });
      }

      for (const cfg of next.values()) {
        const prev = this.configsMap.get(cfg.symbol);
        if (prev && (prev.feed !== cfg.feed || prev.feedSymbol !== cfg.feedSymbol)) {
          for (const key of [...this.klineCache.keys()]) {
            if (key.startsWith(`${cfg.symbol}:`)) this.klineCache.delete(key);
          }
          if (prev.feed !== cfg.feed) this.liveSeen.delete(cfg.symbol);
        }
        const reset = !prev || (cfg.feed === 'sim' && prev.feed === 'sim' && prev.basePrice !== cfg.basePrice);
        this.ensureSeries(cfg, reset);
      }
      for (const symbol of [...this.configsMap.keys()]) {
        if (!next.has(symbol)) {
          this.prices.delete(symbol);
          this.history.delete(symbol);
          this.liveSeen.delete(symbol);
          for (const key of [...this.klineCache.keys()]) {
            if (key.startsWith(`${symbol}:`)) this.klineCache.delete(key);
          }
        }
      }

      this.configsMap = next;
      this.loadedFromDb = true;
    } catch (err) {
      this.log('reload failed', (err as Error).message);
    }
  }

  /** Active instruments by default; pass true to include disabled ones. */
  configs(includeInactive = false): SymbolConfig[] {
    const list = [...this.configsMap.values()].sort(
      (a, b) => a.sortOrder - b.sortOrder || a.symbol.localeCompare(b.symbol),
    );
    return includeInactive ? list : list.filter((s) => s.isActive);
  }

  config(symbol: string) {
    return this.configsMap.get(symbol);
  }

  price(symbol: string) {
    return this.prices.get(symbol) ?? 0;
  }

  /** Percentage change over the most recent 15 minutes of ticks. */
  changePct(symbol: string) {
    const h = this.history.get(symbol);
    if (!h || h.length < 2) return 0;
    const last = h[h.length - 1];
    const cutoff = last.t - 900;
    let first = h[0].p;
    for (const pt of h) {
      if (pt.t >= cutoff) { first = pt.p; break; }
    }
    return first ? ((last.p - first) / first) * 100 : 0;
  }

  subscribe(fn: (s: string, p: number, prev: number) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  points(symbol: string) {
    return this.history.get(symbol) ?? [];
  }

  /* ---------------- live upstream polling ---------------- */

  /** Starts the ~1.5 s ticker/quote pollers and periodic kline refresh. Idempotent. */
  startLiveFeeds() {
    if (this.pollTimer) return;
    this.pollTimer = setInterval(() => {
      this.pollOnce().catch((err) => this.log('poll loop error', httpMessage(err)));
    }, this.pollIntervalMs);
    this.pollTimer.unref?.();

    this.klineTimer = setInterval(() => {
      this.refreshKlines().catch((err) => this.log('kline refresh error', httpMessage(err)));
    }, this.klinePollIntervalMs);
    this.klineTimer.unref?.();

    // Prime immediately without blocking startup.
    this.pollOnce().catch((err) => this.log('initial poll error', httpMessage(err)));
    this.refreshKlines().catch((err) => this.log('initial kline refresh error', httpMessage(err)));
  }

  stopLiveFeeds() {
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.klineTimer) clearInterval(this.klineTimer);
    this.pollTimer = null;
    this.klineTimer = null;
  }

  private async pollOnce() {
    if (this.polling) return;
    this.polling = true;
    try {
      await Promise.all([this.pollBinanceOnce(), this.pollSwissquoteOnce()]);
    } finally {
      this.polling = false;
    }
  }

  private async fetchJson(url: string, timeoutMs = this.timeoutMs): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    timer.unref?.();
    try {
      const res = await this.fetchImpl(url, {
        signal: controller.signal,
        headers: { accept: 'application/json' },
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  private async fetchBinanceJson(pathWithQuery: string): Promise<unknown> {
    let lastErr: unknown = null;
    for (let attempt = 0; attempt < this.binanceHosts.length; attempt++) {
      const index = (this.binanceHostIndex + attempt) % this.binanceHosts.length;
      const url = `${this.binanceHosts[index]}${pathWithQuery}`;
      try {
        const data = await this.fetchJson(url);
        this.binanceHostIndex = index;
        return data;
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr ?? new Error('no binance hosts configured');
  }

  private applyLivePrice(cfg: SymbolConfig, price: number): boolean {
    if (!cfg.isActive || cfg.feed === 'sim') return false;
    if (!Number.isFinite(price) || price <= 0) return false;
    const prev = this.prices.get(cfg.symbol) ?? cfg.basePrice;
    if (!this.liveSeen.has(cfg.symbol)) {
      // First live tick: replace any seed-price history with a path anchored at
      // the real quote so % change and tick-built candles start accurately.
      this.liveSeen.add(cfg.symbol);
      const seeded = seedHistory(price, cfg.symbol, this.now());
      const lastSeed = seeded[seeded.length - 1];
      if (lastSeed) { lastSeed.t = Math.floor(this.now() / 1000); lastSeed.p = price; }
      this.history.set(cfg.symbol, seeded);
    } else if (!this.history.has(cfg.symbol)) {
      this.history.set(cfg.symbol, seedHistory(price, cfg.symbol, this.now()));
    }
    this.prices.set(cfg.symbol, price);
    const h = this.history.get(cfg.symbol)!;
    const t = Math.floor(this.now() / 1000);
    const last = h[h.length - 1];
    if (last && t <= last.t) {
      last.t = t;
      last.p = price;
    } else {
      h.push({ t, p: price });
    }
    if (h.length > 7200) h.splice(0, h.length - 7200);
    if (Math.abs(price - prev) > 1e-12) {
      for (const fn of this.listeners) fn(cfg.symbol, price, prev);
    }
    return true;
  }

  /** Poll Binance last prices once. Exported for fixture/backoff tests. */
  async pollBinanceOnce(): Promise<{ ok: boolean; updated: number; skipped?: boolean; error?: string }> {
    const cfgs = this.configs().filter((c) => c.feed === 'binance' && c.feedSymbol);
    if (!cfgs.length) return { ok: true, updated: 0 };
    const now = this.now();
    if (now < this.binanceBackoff.nextAttemptAt) return { ok: false, updated: 0, skipped: true };

    const symbols = [...new Set(cfgs.map((c) => c.feedSymbol!))];
    const query = encodeURIComponent(JSON.stringify(symbols));
    let data: unknown;
    try {
      data = await this.fetchBinanceJson(`/api/v3/ticker/price?symbols=${query}`);
    } catch (err) {
      const failures = this.binanceBackoff.failures + 1;
      const delay = Math.min(30_000, 1000 * 2 ** Math.min(failures, 5));
      this.binanceBackoff = { failures, nextAttemptAt: now + delay };
      if (failures === 1 || failures % 5 === 0) {
        this.log('binance ticker failed; keeping last known prices', httpMessage(err));
      }
      return { ok: false, updated: 0, error: httpMessage(err) };
    }

    const rows = parseBinancePrices(data);
    if (!rows.length) {
      const failures = this.binanceBackoff.failures + 1;
      this.binanceBackoff = { failures, nextAttemptAt: now + Math.min(30_000, 1000 * 2 ** failures) };
      this.log('binance ticker returned no usable prices; keeping last known prices');
      return { ok: false, updated: 0, error: 'NO_PRICES' };
    }

    this.binanceBackoff = { failures: 0, nextAttemptAt: 0 };
    const bySymbol = new Map(rows.map((r) => [r.symbol, r.price]));
    let updated = 0;
    for (const cfg of cfgs) {
      const price = bySymbol.get(cfg.feedSymbol!);
      if (price !== undefined && this.applyLivePrice(cfg, price)) updated++;
    }
    return { ok: true, updated };
  }

  /** Poll Swissquote quotes once. Exported for fixture/backoff tests. */
  async pollSwissquoteOnce(): Promise<{ ok: boolean; updated: number; skipped?: boolean; errors?: number }> {
    const cfgs = this.configs().filter((c) => c.feed === 'swissquote' && c.feedSymbol);
    if (!cfgs.length) return { ok: true, updated: 0 };
    const now = this.now();
    const due = cfgs.filter((c) => (this.swissBackoff.get(c.symbol)?.nextAttemptAt ?? 0) <= now);
    if (!due.length) return { ok: true, updated: 0, skipped: true };

    let updated = 0;
    let errors = 0;
    const results = await Promise.all(due.map(async (cfg) => {
      const path = cfg.feedSymbol!.split('/').map(encodeURIComponent).join('/');
      const url = `${this.swissquoteBase}/${path}`;
      try {
        const data = await this.fetchJson(url);
        const mid = parseSwissquoteMid(data);
        if (mid === null) throw new Error('NO_QUOTE');
        this.swissBackoff.delete(cfg.symbol);
        return this.applyLivePrice(cfg, mid);
      } catch (err) {
        errors++;
        const prev = this.swissBackoff.get(cfg.symbol) ?? { failures: 0, nextAttemptAt: 0 };
        const failures = prev.failures + 1;
        const delay = Math.min(30_000, 1000 * 2 ** Math.min(failures, 5));
        this.swissBackoff.set(cfg.symbol, { failures, nextAttemptAt: now + delay });
        if (failures === 1 || failures % 5 === 0) {
          this.log(`swissquote quote failed for ${cfg.symbol}; keeping last known price`, httpMessage(err));
        }
        return false;
      }
    }));
    for (const ok of results) if (ok) updated++;
    return { ok: errors === 0, updated, ...(errors ? { errors } : {}) };
  }

  private async getKlineSeries(cfg: SymbolConfig, interval: '1s' | '1m' | '5m'): Promise<Candle[] | null> {
    if (cfg.feed !== 'binance' || !cfg.feedSymbol) return null;
    const cacheKey = `${cfg.symbol}:${interval}`;
    const ttl = interval === '1s' ? 2500 : interval === '1m' ? 15_000 : 45_000;
    const cached = this.klineCache.get(cacheKey);
    if (cached && this.now() - cached.fetchedAt < ttl) return cached.candles;

    const inFlight = this.klineInFlight.get(cacheKey);
    if (inFlight) return inFlight;

    const load = (async () => {
      const limit = interval === '1s' ? 1000 : 500;
      try {
        const data = await this.fetchBinanceJson(
          `/api/v3/klines?symbol=${encodeURIComponent(cfg.feedSymbol!)}&interval=${interval}&limit=${limit}`,
        );
        const candles = parseBinanceKlines(data);
        if (!candles.length) throw new Error('NO_KLINES');
        this.klineCache.set(cacheKey, { candles, fetchedAt: this.now() });
        return candles;
      } catch (err) {
        if (cached) {
          this.log(`binance klines failed for ${cfg.symbol} ${interval}; using cached candles`, httpMessage(err));
          return cached.candles;
        }
        this.log(`binance klines failed for ${cfg.symbol} ${interval}; falling back to tick history`, httpMessage(err));
        return null;
      } finally {
        this.klineInFlight.delete(cacheKey);
      }
    })();
    this.klineInFlight.set(cacheKey, load);
    return load;
  }

  private async refreshKlines() {
    const cfgs = this.configs().filter((c) => c.feed === 'binance' && c.feedSymbol);
    await Promise.all(cfgs.flatMap((cfg) => (['1s', '1m', '5m'] as const).map((interval) => this.getKlineSeries(cfg, interval))));
  }

  private mergeLivePrice(candles: Candle[], symbol: string, seconds: number, count: number): Candle[] {
    const out = candles.map((c) => ({ ...c }));
    const price = this.price(symbol);
    if (!out.length || !price) return out.slice(-count);
    const now = Math.floor(this.now() / 1000);
    const bucket = Math.floor(now / seconds) * seconds;
    const last = out[out.length - 1];
    if (bucket === last.time) {
      last.close = price;
      last.high = Math.max(last.high, price);
      last.low = Math.min(last.low, price);
    } else if (bucket > last.time) {
      out.push({ time: bucket, open: last.close, high: Math.max(last.close, price), low: Math.min(last.close, price), close: price });
    }
    return out.slice(-count);
  }

  /** Async candle history used by the API: Binance klines for live crypto, ticks for FX/metals and sim. */
  async getCandles(symbol: string, seconds: number, count = 320): Promise<Candle[]> {
    const cfg = this.config(symbol);
    if (!cfg) return [];
    if (cfg.feed === 'binance') {
      const interval = intervalForSeconds(seconds);
      const raw = await this.getKlineSeries(cfg, interval);
      if (raw && raw.length) {
        const aggregated = aggregateCandles(raw, seconds);
        return this.mergeLivePrice(aggregated, symbol, seconds, count);
      }
    }
    return this.candles(symbol, seconds, count);
  }

  /** Synchronous candles (sim, accumulated Swissquote/sim ticks, or cached Binance klines). */
  candles(symbol: string, seconds: number, count = 320) {
    const cfg = this.config(symbol);
    if (cfg?.feed === 'binance') {
      const cached = this.klineCache.get(`${symbol}:${intervalForSeconds(seconds)}`);
      if (cached?.candles.length) {
        return this.mergeLivePrice(aggregateCandles(cached.candles, seconds), symbol, seconds, count);
      }
    }

    const now = Math.floor(this.now() / 1000);
    const end = Math.floor(now / seconds) * seconds;
    const live = this.points(symbol).filter((p) => p.t > end - count * seconds);
    const out: Candle[] = [];

    let price = cfg?.basePrice ?? 1;
    let seed = hash(symbol) + seconds;
    for (let i = count - 1; i >= 0; i--) {
      const time = end - i * seconds;
      const rnd = mulberry(seed++);
      const vol = (cfg?.basePrice ?? 1) * 0.0009;
      const open = price;
      const close = open + (rnd() - 0.5) * vol * 2;
      const high = Math.max(open, close) + rnd() * vol * 0.6;
      const low = Math.min(open, close) - rnd() * vol * 0.6;
      out.push({ time, open, high, low, close });
      price = close;
    }
    // Shift the whole synthetic path so it terminates at the live price —
    // otherwise the newest tick draws a vertical cliff on the last candle.
    const cur = this.price(symbol);
    if (out.length && cur) {
      const delta = cur - out[out.length - 1].close;
      for (const c of out) {
        c.open += delta; c.high += delta; c.low += delta; c.close += delta;
      }
    }

    // stitch live ticks into the last buckets (this is how Swissquote candles are built)
    for (const p of live) {
      const time = Math.floor(p.t / seconds) * seconds;
      const last = out[out.length - 1];
      if (!last) continue;
      if (time === last.time) {
        last.close = p.p;
        last.high = Math.max(last.high, p.p);
        last.low = Math.min(last.low, p.p);
      } else if (time > last.time) {
        out.push({ time, open: last.close, high: Math.max(last.close, p.p), low: Math.min(last.close, p.p), close: p.p });
      } else if (time < last.time) {
        // last point was in an earlier bucket than the synthetic end; ignore
      }
    }
    return out.slice(-count);
  }

  private tick() {
    for (const cfg of this.configs()) {
      if (cfg.feed !== 'sim') continue;
      if (!this.prices.has(cfg.symbol)) this.ensureSeries(cfg);
      const prev = this.prices.get(cfg.symbol)!;
      const vol = Math.max(cfg.basePrice * 0.00035, 1e-7);
      const drift = (Math.random() - 0.5) * vol * 2;
      const price = Math.max(0.0001, prev + drift);
      this.prices.set(cfg.symbol, price);
      const h = this.history.get(cfg.symbol)!;
      h.push({ t: Math.floor(this.now() / 1000), p: price });
      if (h.length > 7200) h.splice(0, h.length - 7200);
      for (const fn of this.listeners) fn(cfg.symbol, price, prev);
    }
  }

  get isLoadedFromDb() {
    return this.loadedFromDb;
  }
}

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function mulberry(a: number) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedHistory(base: number, symbol: string, nowMs: number): Point[] {
  const out: Point[] = [];
  let p = base;
  let seed = hash(symbol);
  const now = Math.floor(nowMs / 1000);
  for (let i = 900; i > 0; i--) {
    const r = mulberry(seed++);
    p = p + (r() - 0.5) * base * 0.0006;
    out.push({ t: now - i, p });
  }
  return out;
}

export const market = new Market();
