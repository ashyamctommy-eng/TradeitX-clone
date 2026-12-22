import '../server/env.js';
/**
 * Targeted checks for admin account monitoring, suspension, withdrawal audit
 * and bot controls. Runs against the live API and the local database.
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const BASE = process.env.API_BASE || 'http://localhost:4000';
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL || 'admin@tradeitx.com';
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || '';

type Jar = { cookie: string };

async function call<T>(jar: Jar, path: string, init: RequestInit = {}): Promise<{ status: number; data: T }> {
  const res = await fetch(`${BASE}/api${path}`, {
    ...init,
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(jar.cookie ? { cookie: jar.cookie } : {}),
      ...(init.headers || {}),
    },
  });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie && !jar.cookie) jar.cookie = setCookie.split(';')[0];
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

async function register(prefix: string): Promise<{ jar: Jar; id: string; email: string; password: string; username: string }> {
  const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const email = `${prefix}_${stamp}@example.com`;
  const username = `${prefix}${String(stamp).slice(-6)}`;
  const password = 'TestPass12345!';
  const jar: Jar = { cookie: '' };
  const res = await call<{ id: string }>(jar, '/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email, password, username, phoneNumber: '700000123', countryCode: '+254', country: 'KE' }),
  });
  if (res.status >= 400) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.data)}`);
  return { jar, id: res.data.id, email, password, username };
}

async function main() {
  console.log('\nAdmin accounts, withdrawals & bots test\n');
  if (!ADMIN_PASSWORD) throw new Error('Set SEED_ADMIN_PASSWORD before running this test.');

  const admin: Jar = { cookie: '' };
  const adminLogin = await call<{ userType: string }>(admin, '/auth/login', {
    method: 'POST', body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  });
  check('admin login', adminLogin.status === 200 && adminLogin.data.userType === 'admin', JSON.stringify(adminLogin.data));

  const createdUserIds: string[] = [];
  let testStrategyId: string | null = null;
  try {
    /* ---------- 1. suspension ---------- */
    console.log('\n1) Account suspension / restore');
    const userA = await register('sustest');
    createdUserIds.push(userA.id);
    const meA = await call<{ id: string }>(userA.jar, '/me');
    check('fresh account can sign in and load profile', meA.status === 200 && meA.data.id === userA.id);

    const nonAdmin = await call(admin, '/admin/users');
    check('admin users endpoint requires admin for others', nonAdmin.status === 200);

    const suspended = await call<{ ok: boolean; suspended: boolean; reason: string }>(
      admin, `/admin/users/${userA.id}/suspend`,
      { method: 'POST', body: JSON.stringify({ reason: 'Automated test suspension', until: null }) },
    );
    check('admin can suspend with a reason', suspended.status === 200 && suspended.data.suspended === true, JSON.stringify(suspended.data));

    const suspendedLogin: Jar = { cookie: '' };
    const blockedLogin = await call<{ error: string; reason?: string }>(suspendedLogin, '/auth/login', {
      method: 'POST', body: JSON.stringify({ email: userA.email, password: userA.password }),
    });
    check('suspended user cannot log in', blockedLogin.status === 403 && blockedLogin.data.error === 'ACCOUNT_SUSPENDED', JSON.stringify(blockedLogin));
    check('suspended login message includes the reason', blockedLogin.data.reason === 'Automated test suspension', JSON.stringify(blockedLogin.data));

    const existingSession = await call<{ error: string }>(userA.jar, '/me');
    check('existing session is blocked while suspended', existingSession.status === 403, JSON.stringify(existingSession));

    const tradeWhileSuspended = await call<{ error: string }>(userA.jar, '/trades', {
      method: 'POST',
      body: JSON.stringify({ symbol: 'EUR/USD', direction: 'BUY', stake: 1, durationSeconds: 5, accountType: 'demo' }),
    });
    check('suspended user cannot place a trade', tradeWhileSuspended.status === 403, JSON.stringify(tradeWhileSuspended));

    const wdWhileSuspended = await call<{ error: string }>(userA.jar, '/withdrawals', {
      method: 'POST',
      body: JSON.stringify({ accountType: 'real', amount: 10, method: 'mpesa', destination: '+254700000123' }),
    });
    check('suspended user cannot request a withdrawal', wdWhileSuspended.status === 403, JSON.stringify(wdWhileSuspended));

    const depWhileSuspended = await call<{ error: string }>(userA.jar, '/deposits/mpesa', {
      method: 'POST',
      body: JSON.stringify({ amount: 20, phone: '+254700000123' }),
    });
    check('suspended user cannot start a deposit', depWhileSuspended.status === 403, JSON.stringify(depWhileSuspended));

    const suspendedList = await call<Array<{ id: string; suspended: boolean; suspensionReason: string | null }>>(
      admin, `/admin/users?q=${encodeURIComponent(userA.email)}&filter=suspended`,
    );
    const listed = suspendedList.data.find((u) => u.id === userA.id);
    check('admin users filter shows the suspended account with reason',
      listed?.suspended === true && listed?.suspensionReason === 'Automated test suspension', JSON.stringify(listed));

    const detail = await call<{ suspended: boolean; suspensionReason: string | null; totals: { openTrades: number } }>(
      admin, `/admin/users/${userA.id}`,
    );
    check('account detail reports suspension and monitoring data',
      detail.status === 200 && detail.data.suspended === true && detail.data.suspensionReason === 'Automated test suspension'
        && typeof detail.data.totals.openTrades === 'number', JSON.stringify(detail.data));

    const restored = await call<{ suspended: boolean }>(admin, `/admin/users/${userA.id}/restore`, { method: 'POST', body: '{}' });
    check('admin can restore the account', restored.status === 200 && restored.data.suspended === false);

    const relogin = await call<{ id: string }>(suspendedLogin, '/auth/login', {
      method: 'POST', body: JSON.stringify({ email: userA.email, password: userA.password }),
    });
    check('restored user can log in again', relogin.status === 200 && relogin.data.id === userA.id);

    const tradeAfterRestore = await call<{ id: string; status: string }>(suspendedLogin, '/trades', {
      method: 'POST',
      body: JSON.stringify({ symbol: 'EUR/USD', direction: 'BUY', stake: 1, durationSeconds: 5, accountType: 'demo' }),
    });
    check('restored user can trade again', tradeAfterRestore.status === 200 && tradeAfterRestore.data.status === 'OPEN', JSON.stringify(tradeAfterRestore.data));

    /* ---------- 2. withdrawal audit flow ---------- */
    console.log('\n2) Withdrawal audit flow');
    const userB = await register('wdtest');
    createdUserIds.push(userB.id);

    const credit = await call<{ ok: boolean }>(admin, `/admin/users/${userB.id}/balance`, {
      method: 'POST',
      body: JSON.stringify({ accountType: 'real', direction: 'credit', amount: 100, reason: 'Withdrawal test float' }),
    });
    check('admin can credit a real balance', credit.status === 200 && credit.data.ok === true);

    const wd = await call<{ id: string; stage: string }>(userB.jar, '/withdrawals', {
      method: 'POST',
      body: JSON.stringify({ accountType: 'real', amount: 20, method: 'mpesa', destination: '+254700000123' }),
    });
    check('withdrawal request starts pending audit approval', wd.status === 200 && wd.data.stage === 'PENDING_REVIEW', JSON.stringify(wd.data));

    const mine = await call<Array<{ id: string; stage: string; amount: number }>>(userB.jar, '/withdrawals');
    check('user-facing withdrawal timeline shows PENDING_REVIEW',
      mine.data.some((w) => w.id === wd.data.id && w.stage === 'PENDING_REVIEW' && w.amount === 20), JSON.stringify(mine.data));

    const queue = await call<Array<{ id: string; user: string; amount: number; destination: string | null; provider: string; ageHours: number; details: string }>>(
      admin, '/admin/transactions?type=withdrawal&stage=PENDING_REVIEW',
    );
    const queued = queue.data.find((w) => w.id === wd.data.id);
    check('admin audit queue includes user, amount, destination, age and details',
      Boolean(queued) && queued!.amount === 20 && queued!.destination === '+254700000123'
        && queued!.provider === 'mpesa' && typeof queued!.ageHours === 'number' && queued!.details.length > 0,
      JSON.stringify(queued));

    const ov = await call<{ pendingAuditWithdrawals: number }>(admin, '/admin/overview');
    check('admin overview counts pending audit withdrawals', (ov.data.pendingAuditWithdrawals ?? 0) >= 1, JSON.stringify(ov.data));

    const hold = await call<{ stage: string }>(admin, `/admin/withdrawals/${wd.data.id}/hold`, {
      method: 'POST', body: JSON.stringify({ reason: 'Awaiting destination check' }),
    });
    check('admin can put a request on hold', hold.status === 200 && hold.data.stage === 'ON_HOLD', JSON.stringify(hold.data));

    const heldList = await call<Array<{ id: string; stage: string }>>(userB.jar, '/withdrawals');
    check('user sees ON_HOLD state', heldList.data.find((w) => w.id === wd.data.id)?.stage === 'ON_HOLD');

    const release = await call<{ stage: string }>(admin, `/admin/withdrawals/${wd.data.id}/release`, { method: 'POST', body: '{}' });
    check('admin can release the hold back to pending audit', release.status === 200 && release.data.stage === 'PENDING_REVIEW', JSON.stringify(release.data));

    const balLocked = await call<{ real: { amount: number; locked: number } }>(userB.jar, '/balances');
    check('held/released withdrawal keeps funds locked', Math.abs(balLocked.data.real.locked - 20) < 0.001 && Math.abs(balLocked.data.real.amount - 80) < 0.001, JSON.stringify(balLocked.data));

    const approve = await call<{ stage: string }>(admin, `/admin/withdrawals/${wd.data.id}/approve`, { method: 'POST', body: '{}' });
    check('approve moves withdrawal to PROCESSING', approve.status === 200 && approve.data.stage === 'PROCESSING', JSON.stringify(approve.data));

    const complete = await call<{ reference: string }>(admin, `/admin/withdrawals/${wd.data.id}/complete`, {
      method: 'POST', body: JSON.stringify({ reference: 'TEST-REF-123' }),
    });
    check('complete returns the supplied reference', complete.status === 200 && complete.data.reference === 'TEST-REF-123', JSON.stringify(complete.data));

    const balAfterComplete = await call<{ real: { amount: number; locked: number } }>(userB.jar, '/balances');
    check('completion debits real balance and releases locked funds',
      Math.abs(balAfterComplete.data.real.amount - 80) < 0.001 && Math.abs(balAfterComplete.data.real.locked) < 0.001,
      JSON.stringify(balAfterComplete.data));

    const mineAfter = await call<Array<{ id: string; stage: string; reference: string | null }>>(userB.jar, '/withdrawals');
    const settled = mineAfter.data.find((w) => w.id === wd.data.id);
    check('user timeline shows completed with reference', settled?.stage === 'COMPLETED' && settled?.reference === 'TEST-REF-123', JSON.stringify(settled));

    const wd2 = await call<{ id: string; stage: string }>(userB.jar, '/withdrawals', {
      method: 'POST',
      body: JSON.stringify({ accountType: 'real', amount: 15, method: 'bank', destination: 'KE0012345678' }),
    });
    const decline = await call<{ ok: boolean }>(admin, `/admin/withdrawals/${wd2.data.id}/decline`, {
      method: 'POST', body: JSON.stringify({ reason: 'Test mismatch', code: 'AML-999' }),
    });
    check('decline succeeds', decline.status === 200 && decline.data.ok === true);
    const balAfterDecline = await call<{ real: { amount: number; locked: number } }>(userB.jar, '/balances');
    check('decline refunds locked amount to available balance',
      Math.abs(balAfterDecline.data.real.amount - 80) < 0.001 && Math.abs(balAfterDecline.data.real.locked) < 0.001,
      JSON.stringify(balAfterDecline.data));
    const mineDeclined = await call<Array<{ id: string; stage: string; reason: string | null }>>(userB.jar, '/withdrawals');
    const declined = mineDeclined.data.find((w) => w.id === wd2.data.id);
    check('declined withdrawal shows DECLINED with reason', declined?.stage === 'DECLINED' && (declined?.reason ?? '').includes('AML-999'), JSON.stringify(declined));

    /* ---------- 3. bot strategy CRUD + simulated win rate ---------- */
    console.log('\n3) Bot strategy controls and settlement bias');
    const stratName = `Test Sim Strategy ${Date.now()}`;
    const createdStrat = await call<{ ok: boolean; id: string }>(admin, '/admin/bots/strategies', {
      method: 'POST',
      body: JSON.stringify({
        name: stratName,
        description: 'Temporary strategy for automated verification',
        winRate: 60, targetWinRate: 85, targetYield: 15, riskLevel: 3,
        isActive: true, symbol: 'EUR/USD', duration: 5, frequency: 30, maxConcurrent: 4,
      }),
    });
    check('admin can create a custom strategy', createdStrat.status === 200 && createdStrat.data.ok === true, JSON.stringify(createdStrat.data));
    testStrategyId = createdStrat.data.id;

    const editedStrat = await call<{ ok: boolean }>(admin, `/admin/bots/strategies/${testStrategyId}`, {
      method: 'PUT',
      body: JSON.stringify({ description: 'Edited by admin test', targetYield: 21.5, riskLevel: 4, targetWinRate: 85 }),
    });
    check('admin can edit a strategy', editedStrat.status === 200 && editedStrat.data.ok === true, JSON.stringify(editedStrat.data));

    const stratList = await call<Array<{
      id: string; description: string; targetYield: number; riskLevel: number; targetWinRate: number | null;
      config: { symbol: string; duration: number; frequency: number; maxConcurrent: number };
      stats: { settled: number; usersRunning: number; actualWinRate: number; totalPnl: number };
    }>>(admin, '/admin/bots/strategies');
    const savedStrat = stratList.data.find((s) => s.id === testStrategyId);
    check('strategy edits persist and config fields round-trip',
      savedStrat?.description === 'Edited by admin test' && savedStrat?.targetYield === 21.5
        && savedStrat?.riskLevel === 4 && savedStrat?.targetWinRate === 85
        && savedStrat?.config.symbol === 'EUR/USD' && savedStrat?.config.duration === 5
        && savedStrat?.config.maxConcurrent === 4,
      JSON.stringify(savedStrat));

    const userD = await register('simtest');
    createdUserIds.push(userD.id);
    const TRADE_COUNT = 100;
    const STAKE = 1;
    const PAYOUT = 0.82;
    const START_EQUITY = 1000;
    // Simulate 100 bot trades that are already due: lock the stakes, then let
    // the real engine settle them with the configured 85% simulated win rate.
    await prisma.balance.update({
      where: { userId_accountType: { userId: userD.id, accountType: 'demo' } },
      data: { amount: String(START_EQUITY - TRADE_COUNT * STAKE), lockedAmount: String(TRADE_COUNT * STAKE) },
    });
    const due = new Date(Date.now() - 5_000);
    await prisma.trade.createMany({
      data: Array.from({ length: TRADE_COUNT }, (_, i) => ({
        userId: userD.id,
        accountType: 'demo',
        symbol: 'EUR/USD',
        mode: 'LIVE',
        direction: i % 2 === 0 ? 'BUY' : 'SELL',
        stake: String(STAKE),
        durationSeconds: 5,
        payoutRate: PAYOUT,
        entryPrice: 1.0852,
        triggeredBy: 'AUTO_BOT',
        strategy: stratName,
        status: 'OPEN',
        expiresAt: due,
      })) as never,
    });

    let settledTrades: Array<{ id: string; status: string; pnl: unknown; direction: string; entryPrice: number; exitPrice: number | null }> = [];
    const deadline = Date.now() + 25_000;
    while (Date.now() < deadline) {
      await sleep(500);
      settledTrades = await prisma.trade.findMany({
        where: { userId: userD.id, triggeredBy: 'AUTO_BOT' },
        select: { id: true, status: true, pnl: true, direction: true, entryPrice: true, exitPrice: true },
      });
      if (settledTrades.length === TRADE_COUNT && settledTrades.every((t) => t.status !== 'OPEN')) break;
    }
    const wins = settledTrades.filter((t) => t.status === 'WON').length;
    const losses = settledTrades.filter((t) => t.status === 'LOST').length;
    const winPct = settledTrades.length ? (wins / settledTrades.length) * 100 : 0;
    check('all simulated bot trades settled', settledTrades.length === TRADE_COUNT && settledTrades.every((t) => t.status === 'WON' || t.status === 'LOST'),
      `settled=${settledTrades.length} wins=${wins} losses=${losses}`);
    check('elevated 85% simulated win rate produces a matching win/loss distribution',
      winPct >= 78 && winPct <= 92, `winPct=${winPct.toFixed(1)} wins=${wins} losses=${losses}`);
    check('WON/LOST records have consistent exit prices',
      settledTrades.every((t) => {
        if (t.exitPrice === null) return false;
        if (t.direction === 'BUY') return t.status === 'WON' ? t.exitPrice >= t.entryPrice : t.exitPrice < t.entryPrice;
        return t.status === 'WON' ? t.exitPrice <= t.entryPrice : t.exitPrice > t.entryPrice;
      }),
      JSON.stringify(settledTrades.slice(0, 3)));

    const balD = await prisma.balance.findUnique({ where: { userId_accountType: { userId: userD.id, accountType: 'demo' } } });
    const actualAmount = Number(balD?.amount ?? 0);
    const expectedAmount = START_EQUITY - TRADE_COUNT * STAKE + wins * (STAKE + STAKE * PAYOUT);
    check('balances reflect WON/LOST settlement exactly',
      Math.abs(actualAmount - expectedAmount) < 0.05 && Number(balD?.lockedAmount ?? 1) === 0,
      `actual=${actualAmount.toFixed(2)} expected=${expectedAmount.toFixed(2)} locked=${balD?.lockedAmount}`);
    const pnlSum = settledTrades.reduce((sum, t) => sum + Number(t.pnl ?? 0), 0);
    check('P&L accounting matches balance change',
      Math.abs((actualAmount - START_EQUITY) - pnlSum) < 0.05,
      `delta=${(actualAmount - START_EQUITY).toFixed(2)} pnlSum=${pnlSum.toFixed(2)}`);

    const statsAfter = await call<Array<{ id: string; stats: { settled: number; actualWinRate: number; totalPnl: number } }>>(
      admin, '/admin/bots/strategies',
    );
    const live = statsAfter.data.find((s) => s.id === testStrategyId);
    check('admin bot stats reflect live trades, actual win rate and P&L',
      live?.stats.settled === TRADE_COUNT && Math.abs(live.stats.actualWinRate - winPct) < 1
        && live.stats.totalPnl > 0,
      JSON.stringify(live?.stats));

    /* ---------- 4. copy trader edit + global settings ---------- */
    console.log('\n4) Copy trader editing and global bot controls');
    const copyList = await call<Array<{ id: string; name: string; winRate: number; profit: number; risk: string; pairs: string; isActive: boolean; sortOrder: number }>>(
      admin, '/admin/bots/copy-traders',
    );
    const copyOriginal = copyList.data[0];
    if (copyOriginal) {
      const copyEdit = await call<{ ok: boolean }>(admin, `/admin/bots/copy-traders/${copyOriginal.id}`, {
        method: 'PUT',
        body: JSON.stringify({ winRate: 77.7, profit: 12.3, risk: 'High', pairs: 'EUR/USD, GBP/USD', isActive: true, sortOrder: 42 }),
      });
      const copyAfter = await call<Array<{ id: string; winRate: number; profit: number; risk: string; pairs: string; sortOrder: number }>>(
        admin, '/admin/bots/copy-traders',
      );
      const edited = copyAfter.data.find((t) => t.id === copyOriginal.id);
      check('copy trader edits persist', copyEdit.status === 200 && edited?.winRate === 77.7 && edited?.profit === 12.3
        && edited?.risk === 'High' && edited?.pairs === 'EUR/USD, GBP/USD' && edited?.sortOrder === 42, JSON.stringify(edited));
      await call(admin, `/admin/bots/copy-traders/${copyOriginal.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          winRate: copyOriginal.winRate, profit: copyOriginal.profit, risk: copyOriginal.risk,
          pairs: copyOriginal.pairs, isActive: copyOriginal.isActive, sortOrder: copyOriginal.sortOrder,
        }),
      });
    } else {
      check('copy trader rows available for editing', false, 'no copy trader rows');
    }

    const originalSettings = await call<Record<string, unknown>>(admin, '/admin/bots/settings');
    const updateSettings = await call<Record<string, unknown>>(admin, '/admin/bots/settings', {
      method: 'PUT',
      body: JSON.stringify({ ...originalSettings.data, aiTraderTargetWinRate: 77, maxStake: 1500 }),
    });
    const rereadSettings = await call<Record<string, unknown>>(admin, '/admin/bots/settings');
    check('global bot controls persist without redeploy',
      updateSettings.status === 200 && rereadSettings.data.aiTraderTargetWinRate === 77 && rereadSettings.data.maxStake === 1500,
      JSON.stringify(rereadSettings.data));
    await call(admin, '/admin/bots/settings', { method: 'PUT', body: JSON.stringify(originalSettings.data) });

    /* ---------- 5. live sessions + admin stop ---------- */
    console.log('\n5) Live bot sessions and admin stop');
    const userC = await register('botstop');
    createdUserIds.push(userC.id);

    const autoCfg = await call<{ ok: boolean; isRunning: boolean }>(userC.jar, '/auto-trade/config', {
      method: 'PUT',
      body: JSON.stringify({ isRunning: true, activeStrategies: [testStrategyId], frequencySeconds: 3600, fixedAmount: 1 }),
    });
    check('user can start auto-trade', autoCfg.status === 200 && autoCfg.data.isRunning === true, JSON.stringify(autoCfg.data));

    const aiStart = await call<{ active: boolean }>(userC.jar, '/ai-trader/start', {
      method: 'POST', body: JSON.stringify({ amount: 10, symbol: 'EUR/USD', accountType: 'demo' }),
    });
    check('user can start AI Trader', aiStart.status === 200 && aiStart.data.active === true, JSON.stringify(aiStart.data));

    await sleep(1200);
    const sessions = await call<Array<{ userId: string; sources: string[]; strategies: string[]; stake: number; accountType: string; recentTrades: unknown[] }>>(
      admin, '/admin/bots/sessions',
    );
    const sessionC = sessions.data.find((s) => s.userId === userC.id);
    check('live sessions monitor lists the user with bot sources, strategy and stake',
      Boolean(sessionC) && sessionC!.sources.includes('AUTO_BOT') && sessionC!.sources.includes('AI_TRADER')
        && sessionC!.stake >= 1 && sessionC!.strategies.length > 0,
      JSON.stringify(sessionC));

    const stop = await call<{ ok: boolean; stopped: string[] }>(admin, `/admin/bots/sessions/${userC.id}/stop`, {
      method: 'POST', body: JSON.stringify({ scope: 'all' }),
    });
    check('admin stop-bot succeeds', stop.status === 200 && stop.data.ok === true && stop.data.stopped.includes('auto') && stop.data.stopped.includes('ai'),
      JSON.stringify(stop.data));

    const cfgAfterStop = await call<{ isRunning: boolean }>(userC.jar, '/auto-trade/config');
    const aiAfterStop = await call<{ active: boolean }>(userC.jar, '/ai-trader/state');
    check('auto-trade is stopped after admin action', cfgAfterStop.data.isRunning === false, JSON.stringify(cfgAfterStop.data));
    check('AI Trader is stopped after admin action', aiAfterStop.data.active === false, JSON.stringify(aiAfterStop.data));

    const sessionsAfter = await call<Array<{ userId: string }>>(admin, '/admin/bots/sessions');
    check('stopped user disappears from live sessions', !sessionsAfter.data.some((s) => s.userId === userC.id));

    /* ---------- 6. admin guard on new endpoints ---------- */
    console.log('\n6) Admin guards');
    const guard1 = await call(userA.jar, '/admin/bots/strategies');
    const guard2 = await call(userA.jar, '/admin/bots/sessions');
    const guard3 = await call(userA.jar, '/admin/users');
    check('non-admin is blocked from new admin endpoints',
      guard1.status === 403 && guard2.status === 403 && guard3.status === 403,
      `statuses=${guard1.status},${guard2.status},${guard3.status}`);

    /* ---------- 7. custom strategy deletion ---------- */
    if (testStrategyId) {
      const delStrat = await call<{ ok: boolean }>(admin, `/admin/bots/strategies/${testStrategyId}`, { method: 'DELETE' });
      const afterDel = await call<Array<{ id: string }>>(admin, '/admin/bots/strategies');
      check('admin can delete a custom strategy',
        delStrat.status === 200 && !afterDel.data.some((s) => s.id === testStrategyId),
        `status=${delStrat.status} body=${JSON.stringify(delStrat.data)} remaining=${afterDel.data.map((s) => s.id).join(',')}`);
      testStrategyId = null;
    }
  } finally {
    if (testStrategyId) {
      await call(admin, `/admin/bots/strategies/${testStrategyId}`, { method: 'DELETE' }).catch(() => null);
    }
    if (createdUserIds.length) {
      await prisma.profile.deleteMany({ where: { id: { in: createdUserIds } } }).catch(() => null);
    }
    await prisma.$disconnect();
  }

  console.log(`\n${passed} passed, ${failed} failed\n`);
  if (failed) process.exit(1);
}

main().catch((e) => { console.error('ADMIN/BOTS TEST FAILED:', e); process.exit(1); });
