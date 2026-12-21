import '../server/env.js';
/**
 * AI Trader end-to-end API test: start → analysis → trade → settle → stop.
 * Uses a freshly registered demo account so the assertions are deterministic.
 */
const BASE = process.env.API_BASE || 'http://localhost:4000';

type Jar = { cookie: string };
async function call<T>(jar: Jar, path: string, init: RequestInit = {}): Promise<{ status: number; data: T }> {
  const res = await fetch(`${BASE}/api${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(jar.cookie ? { cookie: jar.cookie } : {}),
      ...(init.headers || {}),
    },
  });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) jar.cookie = setCookie.split(';')[0];
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  return { status: res.status, data: data as T };
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, extra = '') {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name} ${extra}`); }
}

type Trade = {
  id: string; symbol: string; direction: string; stake: number; durationSeconds: number;
  entryPrice: number; exitPrice: number | null; pnl: number | null; status: string;
  triggeredBy: string; strategy: string | null; accountType: string; createdAt: string; expiresAt: string;
};
type Activity = { ts: number; level: string; message: string };
type State = {
  active: boolean; amount: number; indicator: string | null; accountType: string; symbol: string;
  activity: Activity[]; stats: { trades: number; wins: number; losses: number; pnl: number };
  openTrade: Trade | null;
};

async function main() {
  console.log('\nAI Trader end-to-end API test\n');
  const jar: Jar = { cookie: '' };
  const email = `ai_trader_${Date.now()}@example.com`;
  const reg = await call<{ userType: string }>(jar, '/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      email, password: 'AiTraderTest123!', username: `ai${String(Date.now()).slice(-6)}`,
      phoneNumber: '700000099', countryCode: '+254', country: 'KE',
    }),
  });
  check('fresh demo account registered', reg.status === 200 || reg.status === 201);

  const unauth: Jar = { cookie: '' };
  const denied = await call(unauth, '/ai-trader/state');
  check('AI Trader state requires authentication', denied.status === 401, `status=${denied.status}`);

  const initial = await call<State>(jar, '/ai-trader/state');
  check('initial AI Trader state is idle with zero stats',
    initial.status === 200 && initial.data.active === false && initial.data.stats.trades === 0 && initial.data.activity.length === 0,
    JSON.stringify(initial.data));

  const minReject = await call<{ error: string }>(jar, '/ai-trader/start', {
    method: 'POST', body: JSON.stringify({ amount: 0.5, symbol: 'EUR/USD', accountType: 'demo' }),
  });
  check('start validates instrument min stake', minReject.status === 400 && minReject.data.error.startsWith('MIN_STAKE_'), JSON.stringify(minReject.data));

  const beforeBal = (await call<{ demo: { amount: number } }>(jar, '/balances')).data.demo.amount;
  const started = await call<State>(jar, '/ai-trader/start', {
    method: 'POST', body: JSON.stringify({ amount: 10, symbol: 'EUR/USD', accountType: 'demo' }),
  });
  check('start persists active amount/account/symbol',
    started.status === 200 && started.data.active === true && started.data.amount === 10
      && started.data.accountType === 'demo' && started.data.symbol === 'EUR/USD',
    JSON.stringify(started.data));
  check('activation is recorded in activity', started.data.activity.some((a) => a.message.includes('AI Trader activated')),
    JSON.stringify(started.data.activity));

  /* wait for the first trade to open */
  let state: State = started.data;
  let opened: Trade | null = null;
  const openDeadline = Date.now() + 12_000;
  while (Date.now() < openDeadline) {
    await sleep(400);
    state = (await call<State>(jar, '/ai-trader/state')).data;
    if (state.openTrade) { opened = state.openTrade; break; }
  }
  check('AI Trader opens a trade through the engine', Boolean(opened), JSON.stringify(state));
  check('opened trade is AI_TRADER · 15s · $10 · chosen indicator',
    Boolean(opened) && opened!.triggeredBy === 'AI_TRADER' && opened!.durationSeconds === 15
      && opened!.stake === 10 && Boolean(opened!.strategy) && opened!.status === 'OPEN',
    JSON.stringify(opened));
  check('state persists the chosen indicator', Boolean(state.indicator) && state.indicator === opened?.strategy, String(state.indicator));

  const messages = state.activity.map((a) => a.message).join('\n');
  check('activity logs analysis, applied indicator, signal and placement',
    messages.includes('Analyzing EUR/USD price action') && messages.includes('Applied ')
      && messages.includes('signal (') && messages.includes('conf)')
      && messages.includes(`Placing ${opened?.direction} $10.00 for 00:15`),
    messages);

  /* must not stack a second trade while one is open */
  await sleep(2200);
  const during = await call<State>(jar, '/ai-trader/state');
  const tradesDuring = await call<Trade[]>(jar, '/trades');
  const openAiTrades = tradesDuring.data.filter((t) => t.triggeredBy === 'AI_TRADER' && t.status === 'OPEN');
  check('no second trade is opened while one is open',
    openAiTrades.length === 1 && during.data.openTrade?.id === opened?.id,
    `open=${openAiTrades.length}`);

  /* wait for settlement */
  const settleDeadline = Date.now() + 28_000;
  let settledState = during.data;
  let settledTrade: Trade | undefined;
  while (Date.now() < settleDeadline) {
    await sleep(700);
    settledState = (await call<State>(jar, '/ai-trader/state')).data;
    const trades = (await call<Trade[]>(jar, '/trades')).data;
    settledTrade = trades.find((t) => t.id === opened?.id);
    if (settledTrade && settledTrade.status !== 'OPEN' && !settledState.openTrade) break;
  }
  check('engine settles the AI trade', Boolean(settledTrade) && (settledTrade!.status === 'WON' || settledTrade!.status === 'LOST'),
    JSON.stringify(settledTrade));
  check('AI Trader stats include the settled result',
    settledState.stats.trades === 1 && (settledState.stats.wins + settledState.stats.losses === 1)
      && Math.abs(settledState.stats.pnl - Number(settledTrade?.pnl ?? NaN)) < 0.011,
    JSON.stringify(settledState.stats));
  const afterBal = (await call<{ demo: { amount: number } }>(jar, '/balances')).data.demo.amount;
  check('settlement moves the balance', Math.abs(afterBal - beforeBal) > 0.5, `${beforeBal} → ${afterBal}`);
  check('activity logs WIN/LOSS with balance',
    settledState.activity.some((a) => /(WIN|LOSS) [+-]\$\d+\.\d{2} • Balance \$\d+\.\d{2}/.test(a.message)),
    settledState.activity.slice(-4).map((a) => a.message).join(' | '));

  const stopped = await call<State>(jar, '/ai-trader/stop', { method: 'POST', body: '{}' });
  check('stop deactivates and clears the indicator',
    stopped.status === 200 && stopped.data.active === false && stopped.data.indicator === null,
    JSON.stringify(stopped.data));
  check('stop is recorded in activity',
    stopped.data.activity.at(-1)?.message.includes('AI Trader stopped. Indicator cleared.') ?? false,
    stopped.data.activity.at(-1)?.message ?? '');

  await sleep(2200);
  const afterStop = await call<State>(jar, '/ai-trader/state');
  const tradesAfter = await call<Trade[]>(jar, '/trades');
  const aiOpenAfter = tradesAfter.data.filter((t) => t.triggeredBy === 'AI_TRADER' && t.status === 'OPEN');
  check('stopped AI Trader places no further trades', aiOpenAfter.length === 0 && afterStop.data.active === false);

  console.log(`\n${passed} passed, ${failed} failed\n`);
  if (failed) process.exit(1);
}

main().catch((err) => { console.error('AI TRADER TEST FAILED:', err); process.exit(1); });
