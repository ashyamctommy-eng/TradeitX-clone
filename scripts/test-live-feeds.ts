import {
  Market, parseBinancePrices, parseSwissquoteMid, parseBinanceKlines, aggregateCandles,
  defaultFeedSymbol, type SymbolConfig,
} from '../server/market.js';
import {
  projectedPnl, tradeProgress, payoutPrice, lossPrice, targetMove,
  formatSignedUsd, formatStakeUsd, formatTradeDuration, tradeRemainingMs,
} from '../src/lib/trade-math.js';

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, extra = '') {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name} ${extra}`); }
}

const baseCfg = (symbol: string, feed: SymbolConfig['feed'], feedSymbol: string | null, basePrice: number, digits = 2): SymbolConfig => ({
  symbol, label: symbol, category: feed === 'binance' ? 'Crypto' : 'Forex', mode: feed === 'sim' ? 'OTC' : 'LIVE',
  basePrice, payoutRate: 0.82, minStake: 1, maxStake: 1000, isActive: true, digits, sortOrder: 1, feed, feedSymbol,
});

const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json' },
});

const SWISS_FIXTURE = [
  {
    topo: { platform: 'SwissquoteLtd', server: 'Live5' },
    spreadProfilePrices: [
      { spreadProfile: 'premium', bid: 1.07, ask: 1.0702 },
      { spreadProfile: 'standard', bid: 1.07078, ask: 1.07097 },
      { spreadProfile: 'prime', bid: 1.07081, ask: 1.07093 },
    ],
  },
];

async function main() {
  console.log('\nLive feed + trade math fixture tests\n');

  /* parsers */
  check('Binance ticker parser reads string prices',
    parseBinancePrices([{ symbol: 'BTCUSDT', price: '45035.06' }, { symbol: 'BAD', price: 'x' }]).length === 1);
  const mid = parseSwissquoteMid(SWISS_FIXTURE);
  check('Swissquote parser uses standard profile mid', mid !== null && Math.abs(mid - ((1.07078 + 1.07097) / 2)) < 1e-9, String(mid));
  const fallbackMid = parseSwissquoteMid([{ spreadProfilePrices: [{ spreadProfile: 'premium', bid: 1.1, ask: 1.2 }] }]);
  check('Swissquote parser falls back to premium profile', fallbackMid === 1.15, String(fallbackMid));
  const klines = parseBinanceKlines([
    [1_787_861_060_000, '45106.89', '45116.82', '45090.84', '45091.60'],
    [1_787_861_120_000, '45091.61', '45055.76', '45017.00', '45030.91'],
  ]);
  check('Binance kline parser converts OHLC + seconds', klines.length === 2 && klines[0].time === 1_787_861_060 && klines[0].close === 45091.6);
  const agg = aggregateCandles([
    { time: 100, open: 10, high: 11, low: 9, close: 10.5 },
    { time: 101, open: 10.5, high: 12, low: 10, close: 11 },
    { time: 105, open: 11, high: 13, low: 10.5, close: 12 },
  ], 5);
  check('candle aggregation merges 1s bars into 5s buckets',
    agg.length === 2 && agg[0].time === 100 && agg[0].high === 12 && agg[1].time === 105 && agg[1].close === 12);
  check('feed symbol defaults derive BTCUSDT / EUR/USD',
    defaultFeedSymbol('binance', 'BTC/USD') === 'BTCUSDT' && defaultFeedSymbol('swissquote', 'EUR/USD OTC') === 'EUR/USD');

  /* Binance fallback + backoff */
  let now = 1_800_000_000_000;
  let binanceMode: 'fallback' | 'fail' | 'ok' = 'fallback';
  let binancePriceBtc = 45000;
  const calls: string[] = [];
  const logs: string[] = [];
  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    calls.push(url);
    if (url.includes('api.binance.com')) return jsonResponse({ msg: 'restricted' }, 451);
    if (url.includes('data-api.binance.vision')) {
      if (binanceMode === 'fail') return jsonResponse({ msg: 'down' }, 503);
      return jsonResponse([
        { symbol: 'BTCUSDT', price: String(binancePriceBtc) },
        { symbol: 'ETHUSDT', price: '1481.4' },
      ]);
    }
    return jsonResponse({}, 404);
  };
  const m = new Market({
    autoTick: false, fetchImpl, now: () => now,
    initialConfigs: [
      baseCfg('BTC/USD', 'binance', 'BTCUSDT', 67000),
      baseCfg('ETH/USD', 'binance', 'ETHUSDT', 3200),
      baseCfg('EUR/USD OTC', 'sim', null, 1.08, 5),
    ],
    log: (message) => logs.push(message),
  });
  const ticks: { symbol: string; price: number; prev: number }[] = [];
  m.subscribe((symbol, price, prev) => ticks.push({ symbol, price, prev }));

  const first = await m.pollBinanceOnce();
  check('Binance ticker falls back to data-api host', first.ok && first.updated === 2 && m.price('BTC/USD') === 45000);
  check('Binance fallback emits market ticks + updates history',
    ticks.length === 2 && m.points('BTC/USD').at(-1)?.p === 45000);
  check('Binance host preference sticks to working fallback',
    calls.some((u) => u.includes('data-api.binance.vision')) && calls[0].includes('api.binance.com'));

  binanceMode = 'fail';
  const failedPoll = await m.pollBinanceOnce();
  check('Binance outage keeps last known price', !failedPoll.ok && m.price('BTC/USD') === 45000);
  check('Binance outage logs upstream failure', logs.some((l) => l.includes('binance ticker failed')));
  const callsBeforeSkip = calls.length;
  const skipped = await m.pollBinanceOnce();
  check('Binance backoff skips immediate retry', Boolean(skipped.skipped) && calls.length === callsBeforeSkip);
  now += 2500;
  binanceMode = 'ok';
  binancePriceBtc = 45123.45;
  const recovered = await m.pollBinanceOnce();
  check('Binance recovers after backoff and updates price', recovered.ok && m.price('BTC/USD') === 45123.45);

  /* Swissquote polling */
  let swissMode: 'ok' | 'fail' = 'ok';
  const swissCalls: string[] = [];
  const swissLogs: string[] = [];
  now = 1_800_100_000_000;
  const swissFetch: typeof fetch = async (input) => {
    const url = String(input);
    swissCalls.push(url);
    if (swissMode === 'fail') return jsonResponse({}, 502);
    return jsonResponse(SWISS_FIXTURE);
  };
  const sm = new Market({
    autoTick: false, fetchImpl: swissFetch, now: () => now,
    initialConfigs: [baseCfg('EUR/USD', 'swissquote', 'EUR/USD', 1.05, 5), baseCfg('EUR/USD OTC', 'sim', null, 1.08, 5)],
    log: (message) => swissLogs.push(message),
  });
  const sq = await sm.pollSwissquoteOnce();
  check('Swissquote quote updates price to standard-profile mid',
    sq.ok && sq.updated === 1 && Math.abs(sm.price('EUR/USD') - 1.070875) < 1e-9);
  check('Swissquote requests the instrument path with feedSymbol', swissCalls[0].endsWith('/instrument/EUR/USD'));
  swissMode = 'fail';
  const sqFail = await sm.pollSwissquoteOnce();
  check('Swissquote failure keeps last price', !sqFail.ok && Math.abs(sm.price('EUR/USD') - 1.070875) < 1e-9);
  check('Swissquote failure logs + backs off', swissLogs.some((l) => l.includes('swissquote quote failed')));
  const swissCallsBefore = swissCalls.length;
  await sm.pollSwissquoteOnce();
  check('Swissquote backoff skips immediate retry', swissCalls.length === swissCallsBefore);
  now += 2500;
  swissMode = 'ok';
  const sqRecovered = await sm.pollSwissquoteOnce();
  check('Swissquote recovers after backoff', sqRecovered.ok && Math.abs(sm.price('EUR/USD') - 1.070875) < 1e-9);

  /* Swissquote tick history -> candles */
  now += 5000;
  const swissPointCountBefore = sm.points('EUR/USD').length;
  const sq2 = await sm.pollSwissquoteOnce();
  const candlesSwiss = await sm.getCandles('EUR/USD', 5, 10);
  check('Swissquote accumulates ticks and builds candle history',
    sq2.ok && sm.points('EUR/USD').length > swissPointCountBefore && candlesSwiss.length === 10
      && Math.abs(candlesSwiss.at(-1)!.close - sm.price('EUR/USD')) < 1e-9);

  /* Sim symbols are untouched by pollers */
  const simOnly = new Market({
    autoTick: false, fetchImpl: async () => { throw new Error('should not fetch'); }, now: () => now,
    initialConfigs: [baseCfg('EUR/USD OTC', 'sim', null, 1.08, 5)],
    log: () => {},
  });
  const simPoll = await simOnly.pollBinanceOnce();
  check('Sim-only catalogue makes no upstream calls', simPoll.ok && simPoll.updated === 0);

  /* Binance klines -> 5s aggregated candles with fallback host */
  now = 1_787_862_000_000;
  const klineFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('api.binance.com')) return jsonResponse({ msg: 'restricted' }, 451);
    if (url.includes('/klines')) {
      const rows = [];
      for (let i = 0; i < 10; i++) {
        const t = (1_787_862_000 + i - 5) * 1000;
        rows.push([t, String(100 + i), String(101 + i), String(99 + i), String(100.5 + i)]);
      }
      return jsonResponse(rows);
    }
    if (url.includes('/ticker/price')) return jsonResponse([{ symbol: 'BTCUSDT', price: '109.5' }]);
    return jsonResponse({}, 404);
  };
  now = 1_787_862_004_500;
  const km = new Market({
    autoTick: false, fetchImpl: klineFetch, now: () => now,
    initialConfigs: [baseCfg('BTC/USD', 'binance', 'BTCUSDT', 67000)],
    log: () => {},
  });
  await km.pollBinanceOnce();
  const klineCandles = await km.getCandles('BTC/USD', 5, 20);
  check('Binance klines drive 5s candle history via fallback host',
    klineCandles.length === 2 && klineCandles[0].time % 5 === 0 && klineCandles[1].close === 109.5 && klineCandles[1].high >= 109.5);

  /* Active-trade card math */
  const buy = { direction: 'BUY', stake: 100, payoutRate: 0.8, entryPrice: 100, durationSeconds: 15, createdAt: new Date(now).toISOString(), expiresAt: new Date(now + 15000).toISOString() };
  check('target move respects tick size + percentage', targetMove(100, 2) === 0.1 && Math.abs(targetMove(1.08, 5) - 0.000864) < 1e-9);
  check('BUY projected P/L half-way ahead is positive', projectedPnl(buy, 100.05, 2) === 40);
  check('BUY projected P/L caps at payout', projectedPnl(buy, 100.2, 2) === 80);
  check('BUY projected P/L half-way behind is negative', projectedPnl(buy, 99.95, 2) === -50);
  check('BUY projected P/L floors at -stake', projectedPnl(buy, 99.7, 2) === -100);
  check('SELL projected P/L flips with direction', projectedPnl({ ...buy, direction: 'SELL' }, 99.95, 2) > 0 && projectedPnl({ ...buy, direction: 'SELL' }, 100.05, 2) < 0);
  check('trade progress clamps to [-1, 1]', tradeProgress(buy, 200, 2) === 1 && tradeProgress(buy, 1, 2) === -1);
  check('payout/loss lines bracket the entry', payoutPrice(buy, 2) === 100.1 && lossPrice(buy, 2) === 99.9);
  check('payout/loss lines flip for SELL', payoutPrice({ ...buy, direction: 'SELL' }, 2) === 99.9 && lossPrice({ ...buy, direction: 'SELL' }, 2) === 100.1);
  check('card formatting helpers', formatSignedUsd(18.194) === '+$18.19' && formatSignedUsd(-3.75) === '-$3.75' && formatStakeUsd(10) === '$10.00' && formatTradeDuration(15) === '15s' && formatTradeDuration(60) === '1m');
  check('countdown remaining ms uses expiresAt', tradeRemainingMs(buy, now + 3500) === 11500);

  console.log(`\n${passed} passed, ${failed} failed\n`);
  if (failed) process.exit(1);
}

main().catch((err) => { console.error('LIVE FEED TEST FAILED:', err); process.exit(1); });
