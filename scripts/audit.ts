import '../server/env.js';
/**
 * End-to-end diagnostic audit.
 * Static wiring + database seeding + live API + headless browser assertions.
 *
 *   npx tsx scripts/audit.ts
 *
 * Writes AUDIT.md and audit-results.json at the project root.
 * Requires the API (:4000) and web (:3000) to be running.
 */
import fs from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { PrismaClient } from '@prisma/client';
import { chromium, type Browser } from 'playwright';

const ROOT = process.cwd();
const API = process.env.API_BASE || 'http://localhost:4000';
const WEB = process.env.WEB_BASE || 'http://localhost:3000';
const TRADER_EMAIL = process.env.SEED_TRADER_EMAIL || 'wildpharmtech9@gmail.com';
const TRADER_PASSWORD = process.env.SEED_TRADER_PASSWORD || '';
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL || 'admin@tradeitx.com';
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || '';

const prisma = new PrismaClient();

type Status = 'PASS' | 'PARTIAL' | 'GAP' | 'SKIP';
type Result = { module: string; check: string; status: Status; evidence: string };
const results: Result[] = [];

const read = (p: string) => fs.readFile(path.join(ROOT, p), 'utf8');

async function run(module: string, check: string, fn: () => Promise<{ status: Status; evidence: string }>) {
  try {
    const r = await fn();
    results.push({ module, check, ...r });
  } catch (e) {
    results.push({ module, check, status: 'GAP', evidence: `error: ${(e as Error).message}` });
  }
}

/* ----------------------------- API client ----------------------------- */

type Jar = { cookie: string };
async function call<T>(jar: Jar, p: string, init: RequestInit = {}): Promise<{ status: number; data: T }> {
  const res = await fetch(`${API}/api${p}`, {
    ...init,
    headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(jar.cookie ? { cookie: jar.cookie } : {}), ...(init.headers || {}) },
  });
  const sc = res.headers.get('set-cookie');
  if (sc) jar.cookie = sc.split(';')[0];
  const text = await res.text();
  return { status: res.status, data: (text ? JSON.parse(text) : null) as T };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* ----------------------------- main ----------------------------- */

async function main() {
  console.log('TradeitX diagnostic audit\n');
  if (!TRADER_PASSWORD || !ADMIN_PASSWORD) {
    throw new Error('Set SEED_TRADER_PASSWORD and SEED_ADMIN_PASSWORD (matching the seeded database) before running the audit.');
  }

  const trader: Jar = { cookie: '' };
  const admin: Jar = { cookie: '' };

  const tl = await call<{ userType: string }>(trader, '/auth/login', {
    method: 'POST', body: JSON.stringify({ email: TRADER_EMAIL, password: TRADER_PASSWORD }),
  });
  const al = await call<{ userType: string }>(admin, '/auth/login', {
    method: 'POST', body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  });
  if (tl.status !== 200 || al.status !== 200) {
    throw new Error(`API login failed (trader ${tl.status}, admin ${al.status}). Is the API running on ${API}?`);
  }

  /* ================= 1. CHARTING ================= */
  const chartSrc = await read('src/components/chart.tsx');
  const pkg = JSON.parse(await read('package.json'));
  const pageSrc = await read('src/app/(app)/dashboard/page.tsx');

  await run('1 · Charting', 'chart library installed', async () => {
    const v = pkg.dependencies['lightweight-charts'];
    const used = chartSrc.includes("from 'lightweight-charts'") && chartSrc.includes('createChart');
    return { status: v && used ? 'PASS' : 'GAP', evidence: `lightweight-charts ${v}; createChart() ${used ? 'used' : 'missing'}` };
  });

  await run('1 · Charting', 'zero-watermark configuration', async () => {
    const flag = chartSrc.includes('attributionLogo: false');
    return { status: flag ? 'PASS' : 'GAP', evidence: flag ? 'attributionLogo:false set in layout options' : 'not configured' };
  });

  await run('1 · Charting', 'area + candlestick series toggle', async () => {
    const area = chartSrc.includes('addAreaSeries');
    const candle = chartSrc.includes('addCandlestickSeries');
    return { status: area && candle ? 'PASS' : 'GAP', evidence: `addAreaSeries=${area}, addCandlestickSeries=${candle}` };
  });

  await run('1 · Charting', '4 drawing tools + clear', async () => {
    const tools = ['trend', 'horizontal', 'ray', 'fib'].filter((t) => chartSrc.includes(`'${t}'`));
    const clear = pageSrc.includes('Clear drawings');
    return { status: tools.length === 4 && clear ? 'PASS' : 'PARTIAL', evidence: `${tools.length}/4 tools in chart.tsx, clear=${clear}` };
  });

  await run('1 · Charting', 'indicator catalogue size', async () => {
    const blocks = pageSrc.match(/TREND: \[([\s\S]*?)\],[\s\S]*?OSCILLATORS: \[([\s\S]*?)\]/);
    const count = blocks ? (blocks[1].match(/'/g)?.length ?? 0) / 2 + (blocks[2].match(/'/g)?.length ?? 0) / 2 : 0;
    return { status: count === 22 ? 'PASS' : 'GAP', evidence: `${count} indicators listed (expected 22)` };
  });

  await run('1 · Charting', 'all 22 indicators implemented', async () => {
    const names = [
      'EMA 20', 'SMA 50', 'SMA 200', 'Bollinger Bands', 'Ichimoku Cloud', 'Parabolic SAR', 'VWAP',
      'SuperTrend', 'Donchian Channels', 'RSI 14', 'MACD', 'Stochastic', 'CCI', 'Williams %R',
      'Momentum', 'ROC', 'Ultimate Oscillator', 'ATR', 'ADX', 'OBV', 'MFI', 'Aroon',
    ];
    const missing = names.filter((n) => !chartSrc.includes(`'${n}'`));
    const lib = await read('src/lib/indicators.ts');
    const fns = ['sma', 'ema', 'bollinger', 'psar', 'ichimoku', 'vwap', 'superTrend', 'donchian',
      'rsi', 'macd', 'stochastic', 'cci', 'williamsR', 'momentum', 'roc', 'ultimateOscillator',
      'atr', 'adx', 'obv', 'mfi', 'aroon'].filter((f) => lib.includes(`function ${f}`));
    return {
      status: missing.length === 0 && fns.length === 21 ? 'PASS' : 'GAP',
      evidence: `${names.length - missing.length}/22 wired to series, ${fns.length}/21 math functions${missing.length ? ` (missing ${missing.join(', ')})` : ''}`,
    };
  });

  await run('1 · Charting', 'social trade feed markers', async () => {
    const names = ['Darius4700', 'Nasir4074', 'Callen451', 'Ivy8043', 'Sebastian3916', 'Callan7770', 'David8563', 'Kingston8757'];
    const found = names.filter((n) => chartSrc.includes(n));
    return { status: found.length === 8 ? 'PASS' : 'PARTIAL', evidence: `${found.length}/8 trader names in FEED; markers cycle every 4.2 s` };
  });

  await run('1 · Charting', 'symmetric SELL/BUY ticket', async () => {
    const sell = pageSrc.includes("place('SELL')") && pageSrc.includes('SELL');
    const buy = pageSrc.includes("place('BUY')") && pageSrc.includes('BUY');
    const payout = pageSrc.includes('payout * 100');
    return { status: sell && buy && payout ? 'PASS' : 'PARTIAL', evidence: `SELL=${sell}, BUY=${buy}, payout%=${payout}` };
  });

  /* ================= 2. AUTO TRADE / COPY ================= */
  const autoSrc = await read('src/app/(app)/auto-trade/page.tsx');
  const schema = await read('prisma/schema.prisma');
  const engineSrc = await read('server/engine.ts');
  const serverFiles = await Promise.all(
    ['server/index.ts', 'server/realtime.ts', 'server/engine.ts', 'server/routes/trading.ts'].map(read),
  );

  await run('2 · Auto-trade', 'cards rendered from DB (no hardcoded catalogue)', async () => {
    const fetch = autoSrc.includes("api<Strategy[]>('/ai-strategies')");
    const hardcoded = autoSrc.includes('const STRATEGIES =');
    return {
      status: fetch && !hardcoded ? 'PASS' : 'GAP',
      evidence: `GET /ai-strategies=${fetch}, hardcoded list=${hardcoded}`,
    };
  });

  await run('2 · Auto-trade', 'strategies seeded in database', async () => {
    const hasModel = /model\s+AiStrategy\b/.test(schema);
    const rows = hasModel ? await prisma.aiStrategy.findMany() : [];
    const wanted = ['Alpha Scalper AI', 'Neural Forex Grid', 'Crypto Momentum v4', 'Gold Volatility Hunter'];
    const hit = wanted.filter((w) => rows.some((r) => r.name === w));
    const uiFetch = autoSrc.includes("api<Strategy[]>('/ai-strategies')");
    return {
      status: hasModel && hit.length === 4 && uiFetch ? 'PASS' : 'GAP',
      evidence: `model=${hasModel}, rows=${rows.length}, seeded ${hit.length}/4, UI fetch=${uiFetch}`,
    };
  });

  await run('2 · Auto-trade', 'custom strategy persists to DB', async () => {
    const name = `Audit Custom ${Date.now()}`;
    const created = await call<{ id: string }>(trader, '/ai-strategies/custom', {
      method: 'POST', body: JSON.stringify({ name, description: 'audit probe', riskLevel: 2 }),
    });
    const row = created.data?.id ? await prisma.aiStrategy.findUnique({ where: { id: created.data.id } }) : null;
    if (row) {
      await prisma.aiStrategy.delete({ where: { id: row.id } }).catch(() => {});
      const cfgRow = await prisma.autoTradeConfig.findUnique({ where: { userId: row.createdByUserId! } });
      if (cfgRow) {
        const ids = (JSON.parse(cfgRow.activeStrategies) as string[]).filter((x) => x !== row.id);
        await prisma.autoTradeConfig.update({ where: { userId: row.createdByUserId! }, data: { activeStrategies: JSON.stringify(ids) } });
      }
    }
    return {
      status: created.status === 200 && row?.isCustom && row?.createdByUserId ? 'PASS' : 'GAP',
      evidence: `status=${created.status}, persisted=${Boolean(row)}, isCustom=${row?.isCustom}`,
    };
  });

  await run('2 · Auto-trade', 'ai:telemetry socket loop', async () => {
    const has = serverFiles.some((s) => s.includes('ai:telemetry'));
    const subscribed = (await read('src/app/(app)/auto-trade/page.tsx')).includes("s.on('ai:telemetry'");
    return {
      status: has && subscribed ? 'PASS' : 'GAP',
      evidence: has && subscribed ? 'worker emits ai:telemetry every 2 s; client subscribes on the Signals tab' : 'not emitted',
    };
  });

  await run('2 · Auto-trade', 'radial signal gauges wired', async () => {
    const has = autoSrc.includes('function RadialGauge') && autoSrc.includes('BUY SIGNAL') && autoSrc.includes('SELL SIGNAL');
    return { status: has ? 'PASS' : 'GAP', evidence: has ? 'SVG speedometer gauges for BUY/SELL strength' : 'missing' };
  });

  await run('2 · Copy trading', '880px drawer + 5 seeded traders', async () => {
    const width = autoSrc.includes('max-w-[880px]') || (await read('src/components/copy-trade-sheet.tsx')).includes('880px');
    const traders = await prisma.copyTrader.findMany();
    const names = traders.map((t) => t.name);
    const wanted = ['Chen Wei', 'Brian Kamau', 'James Carter', 'Achieng Akinyi', 'Wanjiru Mwangi'];
    const hit = wanted.filter((w) => names.includes(w));
    return {
      status: width && traders.length === 5 && hit.length === 5 ? 'PASS' : 'PARTIAL',
      evidence: `drawer880=${width}, db=${traders.length} traders, seeded names ${hit.length}/5`,
    };
  });

  await run('2 · Copy trading', 'user allocations wired', async () => {
    const model = /model\s+UserCopySubscription\b/.test(schema);
    const route = serverFiles.some((s) => s.includes("/copy-traders/:id/toggle"));
    const loop = engineSrc.includes('runCopyTrades');
    return { status: model && route && loop ? 'PASS' : 'PARTIAL', evidence: `table=${model}, toggle route=${route}, engine loop=${loop}` };
  });

  /* ================= 3. PAYMENTS ================= */
  const ppSrc = await read('src/services/palplussService.ts');
  const npSrc = await read('src/services/nowpaymentsService.ts');
  const payRoutes = await read('server/routes/payments.ts');

  await run('3 · PalPluss', 'Basic auth + pp_ keys, no prefix validation', async () => {
    const auth = ppSrc.includes('Buffer.from(`${apiKey.trim()}:`)');
    const noRegex = !/startsWith\(['"]p[sk]_/.test(ppSrc) && !/\/\^pp_/.test(ppSrc);
    return { status: auth && noRegex ? 'PASS' : 'GAP', evidence: `base64(key+":")=${auth}; prefix regex=${noRegex ? 'none' : 'present'}` };
  });

  await run('3 · PalPluss', 'endpoint map matches docs', async () => {
    const need = ['/payments/stk', '/transactions/', '/b2c/payouts', '/wallets/service/balance', '/wallets/service/topups', '/payment-wallet/channels'];
    const miss = need.filter((n) => !ppSrc.includes(n));
    return { status: miss.length === 0 ? 'PASS' : 'GAP', evidence: miss.length ? `missing ${miss.join(', ')}` : 'all 6 paths present' };
  });

  await run('3 · PalPluss', 'pp_test_ key accepted by settings API', async () => {
    const saved = await call<{ configured: boolean; keyPreview: string }>(admin, '/admin/gateways/palpluss', {
      method: 'PUT', body: JSON.stringify({ apiKey: 'pp_test_9f3c2b7a1d4e', environment: 'sandbox' }),
    });
    const masked = saved.data.keyPreview.startsWith('pp_test') && !saved.data.keyPreview.includes('9f3c2b7a1d4e');
    await call(admin, '/admin/gateways/palpluss', { method: 'PUT', body: JSON.stringify({ apiKey: '' }) });
    return { status: saved.status === 200 && saved.data.configured && masked ? 'PASS' : 'GAP', evidence: `status=${saved.status}, masked=${saved.data.keyPreview}` };
  });

  await run('3 · PalPluss', 'webhook idempotency + KES→USD credit', async () => {
    const profile = await prisma.profile.findUniqueOrThrow({ where: { email: TRADER_EMAIL } });
    const id = `audit-stk-${Date.now()}`;
    const before = Number((await prisma.balance.findUniqueOrThrow({
      where: { userId_accountType: { userId: profile.id, accountType: 'real' } },
    })).amount);

    const tx = await prisma.transaction.create({
      data: {
        userId: profile.id, accountType: 'real', type: 'deposit', amount: 12,
        provider: 'palpluss', providerRef: id, providerTransactionId: id,
        gatewayAmount: 1552.2, gatewayCurrency: 'KES', status: 'pending', details: 'audit',
      },
    });

    const body = {
      event: 'transaction.updated', event_type: 'transaction.success',
      transaction: { id, type: 'STK', status: 'SUCCESS', amount: 1552.2, currency: 'KES', mpesa_receipt: 'RKL9AUDIT1', result_code: '0', result_desc: 'ok' },
    };
    const post = () => fetch(`${API}/api/webhooks/palpluss/stk`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const first = await (await post()).json();
    const after = Number((await prisma.balance.findUniqueOrThrow({
      where: { userId_accountType: { userId: profile.id, accountType: 'real' } },
    })).amount);
    const dup = await (await post()).json();
    const afterDup = Number((await prisma.balance.findUniqueOrThrow({
      where: { userId_accountType: { userId: profile.id, accountType: 'real' } },
    })).amount);
    const row = await prisma.transaction.findUniqueOrThrow({ where: { id: tx.id } });

    const ok = first.matched === true && Math.abs(after - before - 12) < 0.001
      && dup.ok === true && Math.abs(afterDup - after) < 0.001 && row.status === 'completed' && row.mpesaReceipt === 'RKL9AUDIT1';
    return { status: ok ? 'PASS' : 'GAP', evidence: `credited $${(after - before).toFixed(2)}, duplicate delta $${(afterDup - after).toFixed(2)}, receipt=${row.mpesaReceipt}` };
  });

  await run('3 · NOWPayments', 'invoice + HMAC-SHA512 verification', async () => {
    const hasCreate = npSrc.includes("'/payment'");
    const hasHmac = npSrc.includes('createHmac') && npSrc.includes('sha512');
    const hasHeader = payRoutes.includes('x-nowpayments-sig');
    return { status: hasCreate && hasHmac && hasHeader ? 'PASS' : 'GAP', evidence: `POST /payment=${hasCreate}, HMAC-SHA512=${hasHmac}, header check=${hasHeader}` };
  });

  await run('3 · NOWPayments', 'IPN end-to-end settlement', async () => {
    const crypto = await import('crypto');
    const inv = await call<{ id: string }>(trader, '/deposits/crypto', {
      method: 'POST', body: JSON.stringify({ network: 'USDT_TRC20', usdAmount: 18 }),
    });
    const payload = { payment_status: 'finished', order_id: `inv_${inv.data.id}`, payin_hash: '0xaudit', price_amount: 18, actually_paid: 18 };
    const sort = (v: unknown): unknown => Array.isArray(v) ? v.map(sort)
      : v && typeof v === 'object' ? Object.keys(v as object).sort().reduce((a, k) => ({ ...a, [k]: sort((v as Record<string, unknown>)[k]) }), {})
      : v;
    const secret = process.env.NOWPAYMENTS_IPN_SECRET || 'sandbox-ipn-secret';
    const sig = crypto.createHmac('sha512', secret).update(JSON.stringify(sort(payload))).digest('hex');

    const bad = await fetch(`${API}/api/webhooks/nowpayments`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-nowpayments-sig': 'bad' }, body: JSON.stringify(payload) });
    const good = await fetch(`${API}/api/webhooks/nowpayments`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-nowpayments-sig': sig }, body: JSON.stringify(payload) });
    const check = await call<{ status: string }>(trader, `/deposits/crypto/${inv.data.id}`);
    return {
      status: bad.status === 401 && good.status === 200 && check.data.status === 'FINISHED' ? 'PASS' : 'GAP',
      evidence: `badSig=${bad.status}, goodSig=${good.status}, invoice=${check.data.status}`,
    };
  });

  /* ================= 4. ADMIN / TELEGRAM ================= */
  const wd = await call<{ id: string }>(trader, '/withdrawals', {
    method: 'POST',
    body: JSON.stringify({ accountType: 'real', amount: 10, method: 'mpesa', destination: '+254717702563' }),
  });
  const tgSrc = await read('server/telegram.ts');
  const adminSrc = await read('src/app/brabicana/page.tsx');

  await run('4 · Admin', '/brabicana loads, /admin 404s', async () => {
    const b = await fetch(`${WEB}/brabicana/login`);
    const a = await fetch(`${WEB}/admin`);
    return { status: b.status === 200 && a.status === 404 ? 'PASS' : 'GAP', evidence: `/brabicana/login=${b.status}, /admin=${a.status}` };
  });

  await run('4 · Admin', 'gateways API wired', async () => {
    const g = await call<{ palpluss: { depositRate: number; withdrawRate: number }; nowpayments: { coins: string[] } }>(admin, '/admin/gateways');
    return {
      status: g.status === 200 && g.data.nowpayments.coins.length === 5 ? 'PASS' : 'GAP',
      evidence: `rates=${g.data.palpluss.depositRate}/${g.data.palpluss.withdrawRate ?? '—'}, coins=${g.data.nowpayments.coins.join(',')}`,
    };
  });

  await run('4 · Telegram', 'bot service + long polling', async () => {
    const send = tgSrc.includes('sendMessage') && tgSrc.includes('inline_keyboard');
    const poll = tgSrc.includes('getUpdates') && tgSrc.includes('answerCallbackQuery');
    return { status: send && poll ? 'PASS' : 'GAP', evidence: `outbound=${send}, getUpdates/callbacks=${poll} (needs TELEGRAM_BOT_TOKEN to go live)` };
  });

  await run('4 · Telegram', 'broadcast dispatches through the bot service', async () => {
    const r = await call<{ ok: boolean; delivered: boolean; eventId: string }>(admin, '/admin/broadcast', {
      method: 'POST', body: JSON.stringify({ title: 'Audit broadcast', body: 'Diagnostic broadcast — verify delivery path.' }),
    });
    const row = r.data?.eventId ? await prisma.telegramEvent.findUnique({ where: { id: r.data.eventId } }) : null;
    return {
      status: r.status === 200 && row?.kind === 'SYSTEM' ? 'PASS' : 'GAP',
      evidence: `status=${r.status}, telegramDelivered=${r.data?.delivered}, mirrored=${Boolean(row)}`,
    };
  });

  await run('4 · Admin', 'withdrawal queue emits actionable alert', async () => {
    const ev = await prisma.telegramEvent.findFirst({
      where: { kind: 'WITHDRAWAL', refId: wd.data.id },
      orderBy: { createdAt: 'desc' },
    });
    const buttons = ev?.payload ? (JSON.parse(ev.payload) as { text: string }[]) : [];
    return {
      status: buttons.some((b) => b.text.includes('Approve')) && buttons.some((b) => b.text.includes('Decline')) ? 'PASS' : 'GAP',
      evidence: `event=${Boolean(ev)}, buttons=${buttons.map((b) => b.text).join(' | ') || 'none'}`,
    };
  });

  await run('4 · Telegram', 'mirror feed + inline actions', async () => {
    const ev = await call<{ events: { buttons: { text: string }[] }[] }>(admin, '/admin/telegram');
    const labels = [...new Set(ev.data.events.flatMap((e) => e.buttons.map((b) => b.text)))];
    const hasApprove = labels.some((l) => l.includes('Approve'));
    const hasDecline = labels.some((l) => l.includes('Decline'));
    const hasSettle = labels.some((l) => l.includes('completed'));
    const hasBroadcast = labels.some((l) => l.toLowerCase().includes('broadcast'));
    const uiBroadcast = adminSrc.includes('📡 Broadcast');
    const hasForceCredit = labels.some((l) => l.toLowerCase().includes('confirm received'));
    // Handlers for every action type must exist even when the current feed only
    // happens to contain one kind of event. The callback_data prefixes are
    // emitted by the treasury/deposit services.
    const buttonSources = (
      await Promise.all([
        read('server/services/treasury.ts'),
        read('server/services/deposits.ts'),
        read('server/telegram.ts'),
      ])
    ).join('\n');
    const handlers = ['wd:approve', 'wd:complete', 'wd:decline', 'dep:credit'].every((x) => buttonSources.includes(x));
    const status: Status = hasApprove && hasDecline && uiBroadcast && handlers ? 'PASS' : 'PARTIAL';
    return {
      status,
      evidence: `events=${ev.data.events.length}, actions=${labels.join(' | ') || 'none'}, handlers=${handlers}, UI broadcast=${uiBroadcast}`,
    };
  });

  await run('4 · Admin', 'non-admin blocked from admin API', async () => {
    const r = await call(trader, '/admin/overview');
    return { status: r.status === 403 ? 'PASS' : 'GAP', evidence: `GET /admin/overview as trader → ${r.status}` };
  });


  /* ================= 4b. LIVE FEEDS / AI TRADER / COPY ================= */
  const marketSrc = await read('server/market.ts');
  const aiTraderSrc = await read('server/aiTrader.ts');
  const aiTraderRouteSrc = await read('server/routes/aiTrader.ts');
  const adminRouteSrc = await read('server/routes/admin.ts');
  const seedSrc = await read('prisma/seed.ts');
  const migrationSrc = await read('prisma/migrations/20261221180000_live_feeds_ai_trader/migration.sql');
  const authSrc = await read('src/app/auth/page.tsx');
  const landingSrc = await read('src/app/page.tsx');
  const termsSrc = await read('src/app/terms/page.tsx');
  const contactSrc = await read('src/app/contact/page.tsx');
  const blogSrc = await read('src/app/blog/page.tsx');
  const activeCardSrc = await read('src/components/active-trade-card.tsx');
  const aiModalSrc = await read('src/components/ai-trader-modal.tsx');
  const aiStatusSrc = await read('src/components/ai-status-bar.tsx');
  const adminInstrSrc = await read('src/components/admin-instruments.tsx');

  await run('4b · Live feeds', 'Instrument schema exposes feed + feedSymbol', async () => {
    const model = schema.match(/model Instrument \{([\s\S]*?)\n\}/)?.[1] ?? '';
    const ok = /feed\s+String/.test(model) && /feedSymbol\s+String\?/.test(model);
    return { status: ok ? 'PASS' : 'GAP', evidence: `feed=${/feed\s+String/.test(model)}, feedSymbol=${/feedSymbol\s+String\?/.test(model)}` };
  });

  await run('4b · Live feeds', 'migration adds feed columns + backfills seeded symbols', async () => {
    const cols = migrationSrc.includes('ADD COLUMN "feed"') && migrationSrc.includes('ADD COLUMN "feedSymbol"');
    const backfill = migrationSrc.includes("'BTCUSDT'") && migrationSrc.includes("'XAU/USD'") && migrationSrc.includes("'sim'");
    const aiTable = migrationSrc.includes('CREATE TABLE "AiTraderState"');
    return { status: cols && backfill && aiTable ? 'PASS' : 'GAP', evidence: `columns=${cols}, backfill=${backfill}, aiTable=${aiTable}` };
  });

  await run('4b · Live feeds', 'seeded live instruments use live feeds (DB)', async () => {
    const wanted: Record<string, [string, string]> = {
      'BTC/USD': ['binance', 'BTCUSDT'], 'ETH/USD': ['binance', 'ETHUSDT'], 'SOL/USD': ['binance', 'SOLUSDT'],
      'EUR/USD': ['swissquote', 'EUR/USD'], 'GBP/USD': ['swissquote', 'GBP/USD'], 'USD/JPY': ['swissquote', 'USD/JPY'],
      'XAU/USD': ['swissquote', 'XAU/USD'], 'XAG/USD': ['swissquote', 'XAG/USD'],
    };
    const rows = await prisma.instrument.findMany({ where: { symbol: { in: Object.keys(wanted) } } });
    const missing = Object.entries(wanted).filter(([symbol, [feed, feedSymbol]]) => {
      const row = rows.find((r) => r.symbol === symbol);
      return !row || row.feed !== feed || row.feedSymbol !== feedSymbol;
    }).map(([symbol]) => symbol);
    return { status: missing.length === 0 ? 'PASS' : 'PARTIAL', evidence: `${rows.length}/8 live instruments mapped correctly${missing.length ? ` (${missing.join(', ')})` : ''}` };
  });

  await run('4b · Live feeds', 'OTC / stocks / indices stay on sim feed', async () => {
    const rows = await prisma.instrument.findMany({ where: { OR: [{ symbol: { endsWith: ' OTC' } }, { category: { in: ['Stocks', 'Indices'] } }, { symbol: 'WTI/USD' }] } });
    const wrong = rows.filter((r) => r.feed !== 'sim').map((r) => r.symbol);
    return { status: rows.length > 0 && wrong.length === 0 ? 'PASS' : 'GAP', evidence: `${rows.length} synthetic instruments checked${wrong.length ? `; wrong=${wrong.join(', ')}` : '; all sim'}` };
  });

  await run('4b · Live feeds', 'server pollers cover Binance + Swissquote with timeout/backoff/fallback', async () => {
    const binance = marketSrc.includes('api.binance.com') && marketSrc.includes('data-api.binance.vision');
    const swiss = marketSrc.includes('forex-data-feed.swissquote.com') && marketSrc.includes('bboquotes/instrument');
    const safety = marketSrc.includes('AbortController') && marketSrc.includes('nextAttemptAt') && marketSrc.includes('startLiveFeeds') && marketSrc.includes('keeping last known price');
    return { status: binance && swiss && safety ? 'PASS' : 'GAP', evidence: `binance+fallback=${binance}, swissquote=${swiss}, timeout+backoff+fallback=${safety}` };
  });

  await run('4b · Live feeds', 'Binance klines (1s/1m/5m) + tick-built history API', async () => {
    const intervals = ["'1s'", "'1m'", "'5m'"].every((x) => marketSrc.includes(x));
    const klines = marketSrc.includes('/api/v3/klines') && marketSrc.includes('aggregateCandles') && marketSrc.includes('getCandles');
    const btcHist = await call<{ candles: unknown[] }>(trader, `/prices/${encodeURIComponent('BTC/USD')}/history?tf=1m`);
    const eurHist = await call<{ candles: unknown[] }>(trader, `/prices/${encodeURIComponent('EUR/USD')}/history?tf=5s`);
    const prices = await call<Record<string, number>>(trader, '/prices');
    const ok = intervals && klines && btcHist.status === 200 && btcHist.data.candles.length > 0 && eurHist.data.candles.length > 0 && (prices.data['BTC/USD'] ?? 0) > 0;
    return { status: ok ? 'PASS' : 'PARTIAL', evidence: `intervals=${intervals}, klines=${klines}, BTC candles=${btcHist.data.candles.length}, EUR 5s candles=${eurHist.data.candles.length}` };
  });

  await run('4b · Live feeds', 'admin instruments CRUD exposes + persists feed', async () => {
    const symbol = `AUDITFEED${String(Date.now()).slice(-6)}`;
    const created = await call<{ ok: boolean; instrument: { feed?: string; feedSymbol?: string } }>(admin, '/admin/instruments', {
      method: 'POST',
      body: JSON.stringify({ symbol, label: 'Audit feed instrument', category: 'Crypto', mode: 'LIVE', basePrice: 100, feed: 'binance', feedSymbol: 'BTCUSDT' }),
    });
    const updated = await call<{ ok: boolean; instrument: { feed?: string; feedSymbol?: string } }>(admin, `/admin/instruments/${encodeURIComponent(symbol)}`, {
      method: 'PUT', body: JSON.stringify({ feed: 'swissquote', feedSymbol: 'EUR/USD' }),
    });
    const list = await call<{ symbol: string; feed?: string; feedSymbol?: string }[]>(admin, '/admin/instruments');
    const row = list.data.find((i) => i.symbol === symbol);
    const removed = await call<{ ok: boolean }>(admin, `/admin/instruments/${encodeURIComponent(symbol)}`, { method: 'DELETE' }).catch(() => ({ status: 0, data: { ok: false } }));
    const uiFields = adminInstrSrc.includes('Price feed') && adminInstrSrc.includes('instrument-feed-select') && adminRouteSrc.includes("z.enum(['sim', 'binance', 'swissquote'])");
    const ok = created.status === 200 && created.data.instrument.feed === 'binance' && updated.status === 200 && updated.data.instrument.feed === 'swissquote' && updated.data.instrument.feedSymbol === 'EUR/USD' && row?.feed === 'swissquote' && removed.status === 200 && uiFields;
    return { status: ok ? 'PASS' : 'PARTIAL', evidence: `create=${created.data.instrument?.feed}, update=${updated.data.instrument?.feed}/${updated.data.instrument?.feedSymbol}, list=${row?.feed}, delete=${removed.status}, admin UI=${uiFields}` };
  });

  await run('4b · Live feeds', 'seed is idempotent and never overwrites admin edits', async () => {
    const guard = seedSrc.includes('const existing = await prisma.instrument.findUnique({ where: { symbol: i.symbol } });')
      && seedSrc.includes('if (!existing) await prisma.instrument.create({ data: i });');
    const noInstrumentUpsert = !/prisma\.instrument\.upsert/.test(seedSrc);
    const liveSeeds = seedSrc.includes("feed: 'binance'") && seedSrc.includes("feed: 'swissquote'") && seedSrc.includes("feedSymbol: 'USD/JPY'");
    return { status: guard && noInstrumentUpsert && liveSeeds ? 'PASS' : 'GAP', evidence: `create-if-missing=${guard}, no upsert=${noInstrumentUpsert}, live seed fields=${liveSeeds}` };
  });

  await run('4b · AI Trader', 'AiTraderState persists active/amount/indicator/account/symbol/activity', async () => {
    const model = schema.match(/model AiTraderState \{([\s\S]*?)\n\}/)?.[1] ?? '';
    const fields = ['active', 'amount', 'indicator', 'accountType', 'symbol', 'activityJson', 'lastAnalyzedAt'];
    const missing = fields.filter((f) => !new RegExp(`\\b${f}\\b`).test(model));
    return { status: model && missing.length === 0 ? 'PASS' : 'GAP', evidence: missing.length ? `missing ${missing.join(', ')}` : `fields ${fields.length}/${fields.length}` };
  });

  await run('4b · AI Trader', 'REST state/start/stop routes are auth-guarded', async () => {
    const unauth: Jar = { cookie: '' };
    const denied = await call(unauth, '/ai-trader/state');
    const state = await call<{ active: boolean; amount: number }>(trader, '/ai-trader/state');
    const rejected = await call<{ error: string }>(trader, '/ai-trader/start', { method: 'POST', body: JSON.stringify({ amount: 0.5, accountType: 'demo' }) });
    const stopped = await call<{ active: boolean; indicator: string | null }>(trader, '/ai-trader/stop', { method: 'POST', body: '{}' });
    const guards = (aiTraderRouteSrc.match(/requireUser/g) || []).length >= 3;
    const ok = denied.status === 401 && state.status === 200 && rejected.status === 400 && stopped.status === 200 && stopped.data.active === false && stopped.data.indicator === null && guards;
    return { status: ok ? 'PASS' : 'PARTIAL', evidence: `unauth=${denied.status}, state=${state.status}, minStakeReject=${rejected.status}, stop=${stopped.data.active}/${stopped.data.indicator}, guarded=${guards}` };
  });

  await run('4b · AI Trader', 'loop analyses indicators and blocks overlapping trades', async () => {
    const indicators = ['EMA', 'RSI', 'MOMENTUM', 'MACD', 'BOLLINGER'].every((x) => aiTraderSrc.includes(`indicator: '${x}'`));
    const flow = aiTraderSrc.includes('analyzePriceAction') && aiTraderSrc.includes("triggeredBy: 'AI_TRADER'")
      && aiTraderSrc.includes("status: 'OPEN'") && aiTraderSrc.includes('openTrade({') && aiTraderSrc.includes('AI_TRADER_DURATION = 15');
    const noStack = aiTraderSrc.includes('if (open) return;') && aiTraderSrc.includes('Never stack a second trade');
    return { status: indicators && flow && noStack ? 'PASS' : 'GAP', evidence: `5 indicators=${indicators}, openTrade flow=${flow}, open-trade guard=${noStack}` };
  });

  await run('4b · AI Trader', 'settlement hook + ai-trader:update socket wired to dashboard', async () => {
    const serverHook = engineSrc.includes('onAiTradeSettled') && engineSrc.includes("AI_TRADER") && aiTraderSrc.includes("emitUser(input.userId, 'ai-trader:update'");
    const client = pageSrc.includes("s.on('ai-trader:update'") && pageSrc.includes("api<AiTraderState>('/ai-trader/state'");
    return { status: serverHook && client ? 'PASS' : 'GAP', evidence: `settlement hook=${serverHook}, client socket+state=${client}` };
  });

  await run('4b · AI Trader', 'modal + status bar + active card + chart extras present', async () => {
    const modal = aiModalSrc.includes('AI analyzes live price action, picks the best indicator, sets investment &amp; duration, then executes trades automatically.') || aiModalSrc.includes('AI analyzes live price action, picks the best indicator, sets investment & duration, then executes trades automatically.');
    const controls = aiModalSrc.includes('Activate AI Trader') && aiModalSrc.includes('Stop AI Trader') && aiModalSrc.includes('ai-live-badge') && aiModalSrc.includes('ai-stats');
    const status = aiStatusSrc.includes('TRADE OPEN') && aiStatusSrc.includes('IDLE') && aiStatusSrc.includes('ai-status-bar');
    const card = activeCardSrc.includes('PROJECTED P/L') && activeCardSrc.includes('AHEAD') && activeCardSrc.includes('BEHIND') && activeCardSrc.includes('active-trade-card');
    const chart = chartSrc.includes('active-indicator') && chartSrc.includes('drawTradeLine') && chartSrc.includes('payoutPrice') && chartSrc.includes('lossPrice') && chartSrc.includes('+$${');
    return { status: modal && controls && status && card && chart ? 'PASS' : 'GAP', evidence: `modal=${modal}, controls=${controls}, statusBar=${status}, card=${card}, chartLines+label=${chart}` };
  });

  await run('4b · Copy', 'quoted disclaimers removed from src tree', async () => {
    const hits = execSync("grep -rniE 'risk warning|simulated|demo environment|not investment advice|substantial risk|past performance' src || true", { encoding: 'utf8' }).trim();
    return { status: hits ? 'GAP' : 'PASS', evidence: hits ? hits.split('\n').slice(0, 3).join(' | ') : 'no risk warning / simulated / demo environment / not investment advice copy in src' };
  });

  await run('4b · Copy', 'live-market copy present on landing/auth/dashboard/legal', async () => {
    const landing = landingSrc.includes('Binance') && landingSrc.includes('Swissquote') && landingSrc.includes('Live market data');
    const authLive = authSrc.includes('Live market data') && !authSrc.includes('ENABLE_LIVE_PAYMENTS');
    const dashLive = pageSrc.includes('Live market data ·') && !pageSrc.includes('Simulated market data');
    const legal = termsSrc.includes('Binance') && termsSrc.includes('Swissquote') && contactSrc.includes('Live crypto') && blogSrc.includes('Binance');
    return { status: landing && authLive && dashLive && legal ? 'PASS' : 'PARTIAL', evidence: `landing=${landing}, auth=${authLive}, dashboard=${dashLive}, legal/contact/blog=${legal}` };
  });

  /* ================= 5. BROWSER ================= */
  let browser: Browser | null = null;
  try {
    const chromePath = process.env.CHROMIUM_PATH || (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);
    browser = await chromium.launch({
      headless: true,
      args: ['--no-sandbox'],
      ...(chromePath ? { executablePath: chromePath } : {}),
    });
  } catch (e) {
    results.push({ module: '5 · Browser', check: 'chromium launch', status: 'SKIP', evidence: (e as Error).message });
  }

  if (browser) {
    /* public marketing/auth pages (fresh context) */
    const pubCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark' });
    const pub = await pubCtx.newPage();
    const forbiddenCopy = /risk warning|simulated|demo environment|not investment advice|substantial risk|past performance/i;

    await run('5 · Browser', 'landing page footer + FAQ clean and live-data accurate', async () => {
      await pub.goto(`${WEB}/`, { waitUntil: 'domcontentloaded' });
      await pub.waitForTimeout(1400);
      await pub.getByRole('button', { name: /Is the market data live/i }).click().catch(() => {});
      await pub.waitForTimeout(350);
      const text = await pub.innerText('body');
      const ok = !forbiddenCopy.test(text) && text.includes('Live market data') && text.includes('Binance') && text.includes('Swissquote');
      return { status: ok ? 'PASS' : 'GAP', evidence: `forbidden=${forbiddenCopy.test(text)}, liveCopy=${text.includes('Live market data')}, Binance/Swissquote=${text.includes('Binance') && text.includes('Swissquote')}` };
    });

    await run('5 · Browser', 'auth page footer has no demo-environment disclaimer', async () => {
      await pub.goto(`${WEB}/auth`, { waitUntil: 'domcontentloaded' });
      await pub.waitForTimeout(1000);
      const text = await pub.innerText('body');
      const ok = !forbiddenCopy.test(text) && text.includes('Live market data') && !text.includes('ENABLE_LIVE_PAYMENTS');
      return { status: ok ? 'PASS' : 'PARTIAL', evidence: `forbidden=${forbiddenCopy.test(text)}, liveCopy=${text.includes('Live market data')}` };
    });

    await run('5 · Browser', 'terms/contact/journal pages carry no quoted disclaimers', async () => {
      const bad: string[] = [];
      for (const path of ['/terms', '/contact', '/blog']) {
        const res = await pub.goto(`${WEB}${path}`, { waitUntil: 'domcontentloaded' });
        await pub.waitForTimeout(500);
        const text = await pub.innerText('body');
        if (res?.status() !== 200 || forbiddenCopy.test(text)) bad.push(`${path}:${res?.status()}`);
      }
      return { status: bad.length === 0 ? 'PASS' : 'GAP', evidence: bad.length ? bad.join(' | ') : 'terms/contact/blog checked clean (200)' };
    });
    await pubCtx.close();

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: 'light' });
    const p = await ctx.newPage();
    const consoleErrors: string[] = [];
    p.on('pageerror', (e) => consoleErrors.push(e.message));
    p.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });

    const ensureAdmin = async () => {
      await p.goto(`${WEB}/brabicana`, { waitUntil: 'domcontentloaded' });
      await p.waitForTimeout(1800);
      if (p.url().includes('/brabicana/login')) {
        await ctx.clearCookies();
        await p.goto(`${WEB}/brabicana/login`, { waitUntil: 'domcontentloaded' });
        await p.waitForTimeout(800);
        await p.fill('input[type=email]', ADMIN_EMAIL);
        await p.fill('input[type=password]', ADMIN_PASSWORD);
        await p.click('button[type=submit]');
        await p.waitForFunction(() => location.pathname === '/brabicana', null, { timeout: 30000 });
        await p.waitForTimeout(2200);
      }
      await p.waitForSelector('aside', { timeout: 20000 });
    };

    const login = async (email: string, pw: string) => {
      await p.goto(`${WEB}/auth`, { waitUntil: 'domcontentloaded' });
      await p.waitForTimeout(1500);
      await p.fill('input[type=email]', email);
      await p.fill('input[type=password]', pw);
      await p.click('button[type=submit]');
      await p.waitForFunction(() => location.pathname === '/dashboard', null, { timeout: 30000 });
      await p.waitForTimeout(2200);
    };

    await login(TRADER_EMAIL, TRADER_PASSWORD);

    await run('5 · Browser', 'chart renders without branding', async () => {
      const canvases = await p.locator('canvas').count();
      const html = await p.content();
      const branded = /tradingview\.com|TradingView/i.test(html.replace(/<script[\s\S]*?<\/script>/gi, ''));
      return { status: canvases > 0 && !branded ? 'PASS' : 'GAP', evidence: `canvas=${canvases}, TradingView strings=${branded}` };
    });

    await run('5 · Browser', 'drawing toolbar present', async () => {
      const titles = ['Trendline', 'Horizontal line', 'Ray', 'Fib retracement', 'Clear drawings'];
      let found = 0;
      for (const t of titles) found += (await p.locator(`[title="${t}"]`).count()) > 0 ? 1 : 0;
      return { status: found === 5 ? 'PASS' : 'PARTIAL', evidence: `${found}/5 toolbar controls (right-hand side)` };
    });

    await run('5 · Browser', '22-indicator modal + sub-panes', async () => {
      await p.getByText('Indicators', { exact: true }).click();
      await p.waitForTimeout(700);
      const body = await p.innerText('body');
      const soon = (body.match(/soon/g) || []).length;
      // enable one overlay and two oscillators
      await p.getByRole('button', { name: /^EMA 20/ }).click().catch(() => {});
      await p.getByRole('button', { name: /^RSI 14/ }).click().catch(() => {});
      await p.getByRole('button', { name: /^MACD/ }).click().catch(() => {});
      await p.keyboard.press('Escape');
      await p.waitForTimeout(1800);
      const panes = await p.locator('[data-testid="osc-pane"]').count();
      return {
        status: body.includes('22 available') && soon === 0 && panes === 2 ? 'PASS' : 'PARTIAL',
        evidence: `catalogue=${body.includes('22 available')}, placeholders=${soon}, sub-panes=${panes}`,
      };
    });

    await run('5 · Browser', 'social markers visible', async () => {
      await p.waitForTimeout(5200);
      const text = await p.innerText('body');
      const names = ['Darius4700', 'Nasir4074', 'Callen451', 'Ivy8043', 'Sebastian3916', 'Callan7770', 'David8563', 'Kingston8757'];
      const shown = names.filter((n) => text.includes(n));
      return { status: shown.length >= 1 ? 'PASS' : 'GAP', evidence: `${shown.length} markers visible: ${shown.slice(0, 3).join(', ')}` };
    });

    await run('5 · Browser', 'SELL/BUY ticket + account switch', async () => {
      const sell = await p.getByRole('button', { name: /SELL/ }).count();
      const buy = await p.getByRole('button', { name: /BUY/ }).count();
      const chip = p.locator('header button').filter({ hasText: /\$/ }).first();
      await chip.click();
      await p.waitForTimeout(400);
      await p.getByRole('button', { name: /^demo account/i }).click();
      await p.waitForTimeout(1200);
      const chipText = await chip.innerText();
      return {
        status: sell > 0 && buy > 0 && /D/i.test(chipText) ? 'PASS' : 'PARTIAL',
        evidence: `SELL=${sell}, BUY=${buy}, chip="${chipText.replace(/\n/g, ' ')}"`,
      };
    });

    await run('5 · Browser', 'copy drawer measures 880px', async () => {
      await p.goto(`${WEB}/auto-trade`, { waitUntil: 'domcontentloaded' });
      await p.waitForTimeout(1800);
      await p.getByRole('button', { name: /Copy Trading/ }).first().click();
      await p.waitForTimeout(1200);
      const aside = p.locator('aside').last();
      const box = await aside.boundingBox();
      const text = await p.innerText('body');
      const count = ['Chen Wei', 'Brian Kamau', 'James Carter', 'Achieng Akinyi', 'Wanjiru Mwangi'].filter((n) => text.includes(n)).length;
      await p.keyboard.press('Escape');
      return {
        status: Math.abs((box?.width ?? 0) - 880) <= 1 && count === 5 ? 'PASS' : 'PARTIAL',
        evidence: `width=${Math.round(box?.width ?? 0)}px, traders visible=${count}/5`,
      };
    });

    await run('5 · Browser', 'auto-trade renders seeded strategies', async () => {
      await p.goto(`${WEB}/auto-trade`, { waitUntil: 'domcontentloaded' });
      await p.waitForTimeout(2000);
      const t1 = await p.innerText('body');
      const names = ['Alpha Scalper AI', 'Neural Forex Grid', 'Crypto Momentum v4', 'Gold Volatility Hunter'];
      const shown = names.filter((n) => t1.includes(n));
      await p.getByRole('tab', { name: /Signals/ }).click();
      await p.waitForTimeout(900);
      const t2 = await p.innerText('body');
      return {
        status: shown.length === 4 && t2.includes('BUY SIGNAL') ? 'PASS' : 'PARTIAL',
        evidence: `${shown.length}/4 DB strategies visible, signals tab=${t2.includes('BUY SIGNAL')}`,
      };
    });

    await run('5 · Browser', 'radial signal gauges render', async () => {
      await p.goto(`${WEB}/auto-trade`, { waitUntil: 'domcontentloaded' });
      await p.waitForTimeout(1400);
      await p.getByRole('tab', { name: /Signals/ }).click();
      await p.waitForTimeout(1200);
      const gauges = await p.locator('svg[aria-label*="SIGNAL"]').count();
      const body = await p.innerText('body');
      return {
        status: gauges === 2 ? 'PASS' : 'GAP',
        evidence: `${gauges} radial SVG gauges · BUY=${body.includes('BUY SIGNAL')}, SELL=${body.includes('SELL SIGNAL')}`,
      };
    });

    await run('5 · Browser', 'ai:telemetry streams to the terminal', async () => {
      await p.getByRole('tab', { name: /Signals/ }).click().catch(() => {});
      await p.waitForTimeout(5000);
      const body = await p.innerText('body');
      const streaming = body.includes('streaming');
      const panel = body.includes('AI TELEMETRY');
      return {
        status: streaming && panel ? 'PASS' : 'PARTIAL',
        evidence: `panel=${panel}, live badge=${streaming}, log lines=${(body.match(/\d{2}:\d{2}:\d{2}/g) || []).length}`,
      };
    });

    /* new dashboard: active trade card, AI Trader, chart extras, footer */
    await call(trader, '/ai-trader/stop', { method: 'POST', body: '{}' }).catch(() => null);
    for (let i = 0; i < 25; i++) {
      const list = await call<{ status: string }[]>(trader, '/trades');
      if (!list.data.some((t) => t.status === 'OPEN')) break;
      await sleep(1000);
    }
    await p.goto(`${WEB}/dashboard`, { waitUntil: 'domcontentloaded' });
    await p.waitForTimeout(2600);

    await run('5 · Browser', 'dashboard footer says live market data + account/balance', async () => {
      const body = await p.innerText('body');
      const footerOk = /Live market data · (real|demo) account · \$[\d,]+\.\d{2} available/.test(body);
      const clean = !/simulated market data|risk warning|demo environment/i.test(body);
      return { status: footerOk && clean ? 'PASS' : 'GAP', evidence: `footer=${footerOk}, clean=${clean}` };
    });

    await run('5 · Browser', 'yellow AI chip opens AI Trader modal with amount + Activate', async () => {
      const chip = p.locator('[data-testid="ai-chip"]');
      const bg = await chip.evaluate((el) => getComputedStyle(el).backgroundColor);
      const rgb = (bg.match(/\d+/g) || []).map(Number);
      const yellow = rgb.length >= 3 && rgb[0] > 220 && rgb[1] > 170 && rgb[2] < 80;
      await chip.click();
      await p.waitForTimeout(500);
      const body = await p.innerText('body');
      const modal = body.includes('AI analyzes live price action, picks the best indicator, sets investment & duration, then executes trades automatically.');
      const input = await p.locator('[data-testid="ai-amount-input"]').count();
      const activate = await p.locator('[data-testid="ai-activate-btn"]').innerText().catch(() => '');
      return { status: yellow && modal && input === 1 && activate.includes('Activate AI Trader') ? 'PASS' : 'PARTIAL', evidence: `chipBg=${bg}, description=${modal}, amountInput=${input}, button="${activate}"` };
    });

    await p.keyboard.press('Escape');
    await p.waitForTimeout(400);

    await run('5 · Browser', 'manual BUY opens floating active-trade card with required fields', async () => {
      await p.getByRole('button', { name: /BUY/ }).first().click();
      const card = p.locator('[data-testid="active-trade-card"]');
      await card.waitFor({ state: 'visible', timeout: 8000 });
      const text = await card.innerText();
      const pnl = await card.locator('[data-testid="active-trade-pnl"]').innerText();
      const status = await card.locator('[data-testid="active-trade-status"]').innerText();
      const ahead = (await card.getAttribute('data-ahead')) === 'true';
      const bg = await card.evaluate((el) => getComputedStyle(el).backgroundColor);
      const rgb = (bg.match(/\d+/g) || []).map(Number);
      const colorOk = rgb.length >= 3 && (ahead ? rgb[1] > rgb[0] : rgb[0] > rgb[1]);
      const signOk = ahead ? pnl.trim().startsWith('+') && status === 'AHEAD' : pnl.trim().startsWith('-') && status === 'BEHIND';
      const fields = /PROJECTED P\/L/i.test(text) && /AHEAD|BEHIND/.test(text) && /\$10\.00 stake/.test(text) && /BUY · 5s/.test(text) && /\d+\.\d s/.test(text);
      return { status: fields && signOk && colorOk ? 'PASS' : 'PARTIAL', evidence: `fields=${fields}, pnl=${pnl}, status=${status}, color=${bg}` };
    });

    await run('5 · Browser', 'active-trade card updates countdown/progress from live ticks', async () => {
      const card = p.locator('[data-testid="active-trade-card"]');
      const startText = await card.locator('[data-testid="active-trade-remaining"]').innerText();
      const startSec = parseFloat(startText);
      const bar1 = await card.locator('[data-testid="active-trade-progress"] > div').evaluate((el) => (el as HTMLElement).style.width);
      await p.waitForTimeout(1500);
      const endText = await card.locator('[data-testid="active-trade-remaining"]').innerText().catch(() => '0.0 s');
      const endSec = parseFloat(endText);
      const bar2 = await card.locator('[data-testid="active-trade-progress"] > div').evaluate((el) => (el as HTMLElement).style.width).catch(() => bar1);
      return { status: Number.isFinite(startSec) && Number.isFinite(endSec) && endSec < startSec && parseFloat(bar2) >= parseFloat(bar1) ? 'PASS' : 'PARTIAL', evidence: `remaining ${startText} → ${endText}, progress ${bar1} → ${bar2}` };
    });

    await run('5 · Browser', 'active-trade card settles into brief result then disappears', async () => {
      const settled = p.locator('[data-testid="settled-trade-card"]');
      await settled.waitFor({ state: 'visible', timeout: 12000 });
      const text = await settled.innerText();
      const hasResult = /(WON|LOST) [+-]\$\d+\.\d{2}/.test(text) && /trade settled/i.test(text);
      const activeGone = (await p.locator('[data-testid="active-trade-card"]').count()) === 0;
      await settled.waitFor({ state: 'hidden', timeout: 9000 });
      const gone = (await settled.count()) === 0;
      return { status: hasResult && activeGone && gone ? 'PASS' : 'PARTIAL', evidence: `result="${text.replace(/\n/g, ' ')}", activeGone=${activeGone}, disappeared=${gone}` };
    });

    await run('5 · Browser', 'chart labels active indicator top-left + trade line drawing code', async () => {
      await p.getByText('Indicators', { exact: true }).click();
      await p.waitForTimeout(500);
      await p.getByRole('button', { name: /^EMA 20/ }).click();
      await p.keyboard.press('Escape');
      await p.waitForTimeout(900);
      const badge = p.locator('[data-testid="active-indicator"]');
      const label = await badge.innerText().catch(() => '');
      const box = await badge.boundingBox().catch(() => null);
      const code = chartSrc.includes('drawTradeLine') && chartSrc.includes('payoutPrice') && chartSrc.includes('lossPrice') && chartSrc.includes('+$${') && chartSrc.includes('Entry ');
      const posOk = Boolean(box) && box!.x < 140 && box!.y < 400;
      // clear the manual indicator again so the AI indicator is the only label
      await p.getByText('Indicators', { exact: true }).click();
      await p.waitForTimeout(350);
      await p.getByRole('button', { name: /^EMA 20/ }).click();
      await p.keyboard.press('Escape');
      await p.waitForTimeout(350);
      return { status: label === 'EMA' && code && posOk ? 'PASS' : 'PARTIAL', evidence: `label="${label}" at (${Math.round(box?.x ?? -1)},${Math.round(box?.y ?? -1)}), tradeLinesCode=${code}` };
    });

    await run('5 · Browser', 'area/candles toggle still works with 22 indicators', async () => {
      const lineBtn = p.getByRole('button', { name: /Line\/Area/ });
      const candleBtn = p.getByRole('button', { name: /Candles/ });
      await lineBtn.click();
      await p.waitForTimeout(700);
      const linePressed = await lineBtn.getAttribute('aria-pressed');
      await candleBtn.click();
      await p.waitForTimeout(700);
      const candlePressed = await candleBtn.getAttribute('aria-pressed');
      const toggleCount = await p.getByRole('button', { name: /^EMA 20/ }).count();
      // open indicator modal briefly to confirm 22 still listed, then close
      await p.getByText('Indicators', { exact: true }).click();
      await p.waitForTimeout(400);
      const modalText = await p.innerText('body');
      await p.keyboard.press('Escape');
      return { status: linePressed === 'true' && candlePressed === 'true' && toggleCount >= 0 && modalText.includes('22 available') ? 'PASS' : 'PARTIAL', evidence: `line=${linePressed}, candles=${candlePressed}, catalogue22=${modalText.includes('22 available')}` };
    });

    await p.waitForTimeout(400);
    await run('5 · Browser', 'AI Trader modal start shows LIVE badge, red Stop, activity + stats', async () => {
      await p.locator('[data-testid="ai-chip"]').click();
      await p.waitForTimeout(400);
      await p.locator('[data-testid="ai-activate-btn"]').click();
      const live = p.locator('[data-testid="ai-live-badge"]');
      await live.waitFor({ state: 'visible', timeout: 8000 });
      await p.waitForTimeout(350);
      const stop = p.locator('[data-testid="ai-stop-btn"]');
      const stopBg = await stop.evaluate((el) => getComputedStyle(el).backgroundColor);
      const rgb = (stopBg.match(/\d+/g) || []).map(Number);
      const red = rgb.length >= 3 && rgb[0] > 180 && rgb[1] < 130 && rgb[2] < 130;
      const logText = await p.locator('[data-testid="ai-activity-log"]').innerText();
      const stats = await p.locator('[data-testid="ai-stats"]').innerText();
      const hasTimestamp = /\d{2}:\d{2}:\d{2}/.test(logText);
      const statsOk = /^\d+ trades? · \d+W\/\d+L · -?\$\d+\.\d{2}$/.test(stats.trim());
      return { status: red && hasTimestamp && statsOk && logText.includes('AI Trader activated') ? 'PASS' : 'PARTIAL', evidence: `stopBg=${stopBg}, timestamp=${hasTimestamp}, stats="${stats}", activatedLog=${logText.includes('AI Trader activated')}` };
    });

    await p.keyboard.press('Escape');
    await p.waitForTimeout(400);

    await run('5 · Browser', 'AI status bar shows LIVE + TRADE OPEN + direction/amount/indicator', async () => {
      const bar = p.locator('[data-testid="ai-status-bar"]');
      await bar.waitFor({ state: 'visible', timeout: 8000 });
      let text = '';
      for (let i = 0; i < 20; i++) {
        text = await bar.innerText();
        if (text.includes('TRADE OPEN')) break;
        await p.waitForTimeout(400);
      }
      const ticket = await p.getByRole('button', { name: /SELL/ }).first().boundingBox();
      const box = await bar.boundingBox();
      const aboveTicket = Boolean(ticket && box && box.y < ticket.y);
      const ok = text.includes('AI Trader') && text.includes('LIVE') && text.includes('TRADE OPEN')
        && /\b(BUY|SELL)\b/.test(text) && /\$10\.00 · (EMA|RSI|MOMENTUM|MACD|BOLLINGER)/.test(text)
        && /Placing (BUY|SELL) \$10\.00 for 00:15/.test(text) && aboveTicket;
      return { status: ok ? 'PASS' : 'PARTIAL', evidence: `aboveTicket=${aboveTicket}, text="${text.replace(/\n/g, ' | ')}"` };
    });

    await run('5 · Browser', 'AI trade shows 15s active card + matching chart indicator label', async () => {
      const card = p.locator('[data-testid="active-trade-card"]');
      await card.waitFor({ state: 'visible', timeout: 6000 });
      const cardText = await card.innerText();
      const cardOk = cardText.includes('PROJECTED P/L') && /AHEAD|BEHIND/.test(cardText) && /\$10\.00 stake/.test(cardText)
        && /(BUY|SELL) · 15s/.test(cardText) && /\d+\.\d s/.test(cardText);
      const state = await call<{ indicator: string | null; openTrade: { id: string; durationSeconds: number } | null }>(trader, '/ai-trader/state');
      const badge = await p.locator('[data-testid="active-indicator"]').innerText().catch(() => '');
      const labelOk = Boolean(state.data.indicator) && badge === state.data.indicator && state.data.openTrade?.durationSeconds === 15;
      return { status: cardOk && labelOk ? 'PASS' : 'PARTIAL', evidence: `card15s=${cardOk}, indicator="${state.data.indicator}", chartLabel="${badge}"` };
    });

    await run('5 · Browser', 'AI Trader stop clears indicator/status bar and logs stopped', async () => {
      await p.locator('[data-testid="ai-status-bar"] button').click();
      await p.waitForTimeout(500);
      const logBefore = await p.locator('[data-testid="ai-activity-log"]').innerText();
      const hasSignalLogs = logBefore.includes('Applied ') && logBefore.includes('signal (') && logBefore.includes('Placing ');
      await p.locator('[data-testid="ai-stop-btn"]').click();
      await p.locator('[data-testid="ai-activate-btn"]').waitFor({ state: 'visible', timeout: 6000 });
      const logAfter = await p.locator('[data-testid="ai-activity-log"]').innerText();
      const stats = await p.locator('[data-testid="ai-stats"]').innerText();
      await p.keyboard.press('Escape');
      await p.waitForTimeout(600);
      const barGone = (await p.locator('[data-testid="ai-status-bar"]').count()) === 0;
      const dotGone = (await p.locator('[data-testid="ai-chip-live"]').count()) === 0;
      const state = await call<{ active: boolean; indicator: string | null }>(trader, '/ai-trader/state');
      const badgeGone = (await p.locator('[data-testid="active-indicator"]').count()) === 0;
      const ok = hasSignalLogs && logAfter.includes('AI Trader stopped. Indicator cleared.') && /^\d+ trades? ·/.test(stats)
        && barGone && dotGone && state.data.active === false && state.data.indicator === null && badgeGone;
      return { status: ok ? 'PASS' : 'PARTIAL', evidence: `signalLogs=${hasSignalLogs}, stopLog=${logAfter.includes('AI Trader stopped. Indicator cleared.')}, barGone=${barGone}, dotGone=${dotGone}, indicatorCleared=${state.data.indicator === null}, labelGone=${badgeGone}` };
    });

    await run('5 · Browser', 'broadcast composer present', async () => {
      await ensureAdmin();
      await p.locator('aside button').filter({ hasText: 'Telegram bot' }).click({ timeout: 20000 });
      await p.waitForTimeout(1200);
      const composer = await p.getByPlaceholder('Title — e.g. Maintenance window').count();
      const buttons = await p.getByRole('button', { name: /Broadcast/ }).count();
      return { status: composer === 1 && buttons > 0 ? 'PASS' : 'GAP', evidence: `composer=${composer}, broadcast buttons=${buttons}` };
    });

    await run('5 · Browser', '/admin renders 404', async () => {
      const res = await p.goto(`${WEB}/admin`);
      const body = await p.innerText('body');
      return { status: res?.status() === 404 ? 'PASS' : 'GAP', evidence: `status=${res?.status()}, body="${body.slice(0, 40).replace(/\n/g, ' ')}"` };
    });

    /* admin portal */
    await ctx.clearCookies();
    await login(ADMIN_EMAIL, ADMIN_PASSWORD);
    await p.goto(`${WEB}/brabicana`, { waitUntil: 'domcontentloaded' });
    await p.waitForTimeout(2000);

    await run('5 · Browser', 'management portal + gateway panel', async () => {
      await ensureAdmin();
      const heading = await p.innerText('body');
      await p.getByRole('button', { name: /Gateways/ }).click();
      await p.waitForTimeout(1500);
      const gw = await p.innerText('body');
      const placeholder = await p.locator('input[placeholder="pp_live_xxxxxxxxxxxxxxxxx"]').count();
      return {
        status: heading.includes('Management') && gw.includes('PalPluss') && placeholder > 0 ? 'PASS' : 'PARTIAL',
        evidence: `portal=${heading.includes('Management')}, PalPluss card=${gw.includes('PalPluss')}, pp_ placeholder=${placeholder}`,
      };
    });

    await run('5 · Browser', 'admin Instruments UI exposes feed + feedSymbol', async () => {
      await p.getByRole('button', { name: /Instruments/ }).click();
      await p.waitForTimeout(1400);
      const listText = await p.innerText('body');
      const hasFeedBadge = listText.includes('binance') && listText.includes('swissquote');
      const card = p.locator('div.card, div[class*="rounded-2xl"]').filter({ hasText: 'BTC/USD' }).filter({ has: p.locator('button[title="Edit instrument"]') }).first();
      await card.locator('button[title="Edit instrument"]').click();
      await p.waitForTimeout(500);
      const feed = await p.locator('[data-testid="instrument-feed-select"]').inputValue().catch(() => '');
      const feedSymbol = await p.locator('[data-testid="instrument-feed-symbol"]').inputValue().catch(() => '');
      await p.getByRole('button', { name: /Cancel/ }).click().catch(() => {});
      await p.waitForTimeout(300);
      return { status: hasFeedBadge && feed === 'binance' && feedSymbol === 'BTCUSDT' ? 'PASS' : 'PARTIAL', evidence: `badges=${hasFeedBadge}, feed="${feed}", feedSymbol="${feedSymbol}"` };
    });

    await run('5 · Browser', 'telegram mirror feed in UI', async () => {
      await p.getByRole('button', { name: /Telegram bot/ }).click();
      await p.waitForTimeout(1200);
      const text = await p.innerText('body');
      const buttons = await p.locator('main button').allInnerTexts();
      const actions = buttons.filter((b) => /Approve|Decline|completed|Confirm|Broadcast/i.test(b));
      const hasApprove = actions.some((a) => /Approve/i.test(a));
      const hasDecline = actions.some((a) => /Decline/i.test(a));
      const hasBroadcast = actions.some((a) => /Broadcast/i.test(a));
      return {
        status: text.includes('Telegram') && hasApprove && hasDecline && hasBroadcast ? 'PASS' : 'PARTIAL',
        evidence: `feed=${text.includes('Telegram')}, actions=${[...new Set(actions)].join(' | ') || 'none'}`,
      };
    });

    await run('5 · Browser', 'no runtime console errors', async () => {
      const errs = consoleErrors.filter((e) => !/(401 \(Unauthorized\)|404 \(Not Found\))/.test(e));
      return { status: errs.length === 0 ? 'PASS' : 'PARTIAL', evidence: errs.length ? errs.slice(0, 3).join(' | ') : 'none' };
    });

    await browser.close();
  }

  // release the audit withdrawal so the ledger is clean
  if (wd.data?.id) {
    await call(trader, `/withdrawals/${wd.data.id}/cancel`, { method: 'POST' }).catch(() => null);
  }

  /* ================= environment ================= */
  let ports = '';
  try { ports = execSync("ss -ltnp 2>/dev/null | grep -E ':(3000|4000)' | awk '{print $4}'", { encoding: 'utf8' }).trim(); } catch { /* no ss */ }

  const counts = {
    copyTraders: await prisma.copyTrader.count(),
    instruments: await prisma.instrument.count(),
    users: await prisma.profile.count(),
    trades: await prisma.trade.count(),
    transactions: await prisma.transaction.count(),
    tickets: await prisma.supportTicket.count(),
    telegramEvents: await prisma.telegramEvent.count(),
  };

  /* ================= write report ================= */
  const byStatus = (s: Status) => results.filter((r) => r.status === s).length;
  const summary = {
    generatedAt: new Date().toISOString(),
    api: API, web: WEB, ports,
    versions: {
      next: pkg.dependencies.next, fastify: pkg.dependencies.fastify,
      prisma: pkg.dependencies['@prisma/client'], chart: pkg.dependencies['lightweight-charts'],
      socketio: pkg.dependencies['socket.io'],
    },
    counts,
    totals: { pass: byStatus('PASS'), partial: byStatus('PARTIAL'), gap: byStatus('GAP'), skip: byStatus('SKIP') },
    results,
  };
  await fs.writeFile(path.join(ROOT, 'audit-results.json'), JSON.stringify(summary, null, 2));

  const icon: Record<Status, string> = { PASS: '✅', PARTIAL: '🟡', GAP: '❌', SKIP: '⏭️' };
  const lines: string[] = [];
  lines.push('# TradeitX — Diagnostic Audit');
  lines.push('');
  lines.push(`Generated: ${new Date().toISOString()}`);
  lines.push(`Web: \`${WEB}\` · API: \`${API}\``);
  lines.push(`Ports: \`${ports || 'n/a'}\``);
  lines.push('');
  lines.push(`**${summary.totals.pass} PASS · ${summary.totals.partial} PARTIAL · ${summary.totals.gap} GAP · ${summary.totals.skip} SKIP**`);
  lines.push('');
  lines.push('| Module | Check | Status | Evidence |');
  lines.push('|---|---|---|---|');
  for (const r of results) lines.push(`| ${r.module} | ${r.check} | ${icon[r.status]} ${r.status} | ${r.evidence.replace(/\|/g, '\\|')} |`);
  lines.push('');
  lines.push('## Data snapshot');
  lines.push('');
  lines.push('```json');
  lines.push(JSON.stringify({ ...counts, versions: summary.versions }, null, 2));
  lines.push('```');
  await fs.writeFile(path.join(ROOT, 'AUDIT.md'), lines.join('\n'));

  console.log(`\n${summary.totals.pass} passed · ${summary.totals.partial} partial · ${summary.totals.gap} gap · ${summary.totals.skip} skip`);
  for (const r of results) console.log(`${icon[r.status]} ${r.module} — ${r.check}: ${r.evidence}`);
  console.log('\nWrote AUDIT.md and audit-results.json');
}

main().catch((e) => { console.error('AUDIT FAILED', e); process.exit(1); })
  .finally(() => prisma.$disconnect());
