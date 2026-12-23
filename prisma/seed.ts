import '../server/env.js';
import crypto from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const env = (name: string) => process.env[name]?.trim() ?? '';

/**
 * Retire accounts that used the old published development credentials when
 * the configured seed email points somewhere else. On a fresh database this
 * is a no-op.
 */
async function lockLegacyAccount(email: string, demoteAdmin: boolean) {
  const existing = await prisma.profile.findUnique({ where: { email } });
  if (!existing) return;
  const lockedPass = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);
  await prisma.profile.update({
    where: { id: existing.id },
    data: { passwordHash: lockedPass, ...(demoteAdmin ? { userType: 'standard' } : {}) },
  });
  console.log(`[seed] retired legacy account ${email}`);
}

const LEGACY_DOMAIN = 'autopipsmarkets.com';
const CORRECT_DOMAIN = 'autopipstrades.com';
const LEGACY_SUPPORT_EMAIL_DEFAULT = `support@${LEGACY_DOMAIN}`;

/**
 * Update stored settings that still hold the old published domain default.
 * Admin-customised values are left untouched, even if they mention the old
 * domain, because only the exact legacy default is migrated.
 */
async function migrateLegacyDomainDefaults() {
  const rows = await prisma.appSetting.findMany({
    where: { value: { contains: LEGACY_DOMAIN } },
  });
  for (const row of rows) {
    if (row.value.trim().toLowerCase() !== LEGACY_SUPPORT_EMAIL_DEFAULT) continue;
    const nextValue = row.value.replace(/autopipsmarkets\.com/gi, CORRECT_DOMAIN);
    await prisma.appSetting.update({ where: { key: row.key }, data: { value: nextValue } });
    console.log(`[seed] updated legacy domain default in ${row.key}`);
  }
}

async function main() {
  const adminEmail = (env('SEED_ADMIN_EMAIL') || 'admin@tradeitx.com').toLowerCase();
  const adminUsername = env('SEED_ADMIN_USERNAME') || 'Brabicana';
  const adminPassword = env('SEED_ADMIN_PASSWORD');
  if (!adminPassword) {
    throw new Error('SEED_ADMIN_PASSWORD is required (set it in .env locally or Heroku config vars).');
  }
  if (adminPassword.length < 12 || adminPassword.includes('replace-with')) {
    throw new Error('SEED_ADMIN_PASSWORD must be a real password of at least 12 characters (replace the example placeholder).');
  }
  const adminPass = await bcrypt.hash(adminPassword, 10);

  const admin = await prisma.profile.upsert({
    where: { email: adminEmail },
    update: { userType: 'admin', username: adminUsername, passwordHash: adminPass },
    create: {
      email: adminEmail,
      passwordHash: adminPass,
      username: adminUsername,
      userType: 'admin',
      country: 'KE',
      countryCode: '+254',
      phoneNumber: '700000001',
    },
  });

  const traderEmail = (env('SEED_TRADER_EMAIL') || 'wildpharmtech9@gmail.com').toLowerCase();
  const traderUsername = env('SEED_TRADER_USERNAME') || 'Blvd';
  const traderPassword = env('SEED_TRADER_PASSWORD');
  let trader: { id: string } | null = null;

  if (traderPassword) {
    if (traderPassword.length < 8 || traderPassword.includes('replace-with')) {
      throw new Error('SEED_TRADER_PASSWORD must be a real password of at least 8 characters (replace the example placeholder).');
    }
    const traderPass = await bcrypt.hash(traderPassword, 10);
    trader = await prisma.profile.upsert({
      where: { email: traderEmail },
      update: { passwordHash: traderPass, username: traderUsername },
      create: {
        email: traderEmail,
        passwordHash: traderPass,
        username: traderUsername,
        country: 'KE',
        countryCode: '+254',
        phoneNumber: '717702563',
        preferredAccountType: 'real',
        createdAt: new Date('2026-10-25T12:33:41Z'),
      },
    });
  } else {
    const existingTrader = await prisma.profile.findUnique({ where: { email: traderEmail } });
    if (existingTrader) {
      const lockedPass = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);
      await prisma.profile.update({ where: { id: existingTrader.id }, data: { passwordHash: lockedPass } });
      console.log('[seed] SEED_TRADER_PASSWORD not set — existing demo trader password rotated; sign-in disabled');
    } else {
      console.log('[seed] SEED_TRADER_PASSWORD not set — demo trader account skipped');
    }
  }

  if (adminEmail !== 'admin@tradeitx.com') await lockLegacyAccount('admin@tradeitx.com', true);
  if (traderEmail !== 'wildpharmtech9@gmail.com') await lockLegacyAccount('wildpharmtech9@gmail.com', false);

  for (const uid of [admin.id, ...(trader ? [trader.id] : [])]) {
    await prisma.balance.upsert({
      where: { userId_accountType: { userId: uid, accountType: 'real' } },
      update: {},
      create: { userId: uid, accountType: 'real', amount: 0, lockedAmount: 0 },
    });
    await prisma.balance.upsert({
      where: { userId_accountType: { userId: uid, accountType: 'demo' } },
      update: {},
      create: { userId: uid, accountType: 'demo', amount: 10000, lockedAmount: 0 },
    });
    await prisma.autoTradeConfig.upsert({
      where: { userId: uid },
      update: {},
      create: { userId: uid, activeStrategies: '["strat_alpha"]' },
    });
  }

  if (trader) {
    const existingTx = await prisma.transaction.findFirst({
      where: { userId: trader.id, providerRef: 'ws_CO_25102026153901329717702563' },
    });
    if (!existingTx) {
      await prisma.transaction.create({
        data: {
          userId: trader.id,
          accountType: 'real',
          type: 'deposit',
          amount: 16,
          feeAmount: 0,
          provider: 'mpesa',
          providerRef: 'ws_CO_25102026153901329717702563',
          status: 'failed',
          statusReason: 'Rail declined the STK request',
          details: 'M-Pesa deposit via Nexus Pay: ws_CO_25102026153901329717702563',
          createdAt: new Date('2026-10-25T12:39:25Z'),
        },
      });
    }
  }

  const traders = [
    { name: 'Chen Wei', flag: '🇨🇳', strategy: 'Algo Mean Reversion', pairs: 'EUR/USD, USD/JPY', risk: 'Medium', winRate: 89.2, profit: 11.3, trades: 309, drawdown: 4.7, followers: 4200, lastTradeMins: 15, sortOrder: 1 },
    { name: 'Brian Kamau', flag: '🇰🇪', strategy: 'Scalping Master', pairs: 'EUR/USD, GBP/USD', risk: 'Medium', winRate: 88.2, profit: 13.3, trades: 321, drawdown: 8.5, followers: 2900, lastTradeMins: 7, sortOrder: 2 },
    { name: 'James Carter', flag: '🇺🇸', strategy: 'USD Day Trader', pairs: 'USD/CHF, USD/CAD', risk: 'High', winRate: 85.7, profit: 15.0, trades: 364, drawdown: 11.1, followers: 4600, lastTradeMins: 30, sortOrder: 3 },
    { name: 'Achieng Akinyi', flag: '🇰🇪', strategy: 'Forex Breakout', pairs: 'USD/JPY, EUR/USD', risk: 'Medium', winRate: 82.8, profit: 9.1, trades: 165, drawdown: 11.2, followers: 1500, lastTradeMins: 60, sortOrder: 4 },
    { name: 'Wanjiru Mwangi', flag: '🇰🇪', strategy: 'Swing Trader', pairs: 'EUR/JPY, GBP/JPY', risk: 'Low', winRate: 82.3, profit: 10.8, trades: 183, drawdown: 11.3, followers: 2200, lastTradeMins: 240, sortOrder: 5 },
  ];
  // Copy-trader stats are seeded once; admin edits made in the Bots panel survive deploys.
  for (const t of traders) {
    const existing = await prisma.copyTrader.findFirst({ where: { name: t.name } });
    if (!existing) await prisma.copyTrader.create({ data: { ...t, isActive: true } });
  }

  const strategies = [
    {
      id: 'strat_alpha', name: 'Alpha Scalper AI',
      description: 'Low-latency scalper that hunts 5–15 second reversions on major FX pairs.',
      winRate: 87.4, targetYield: 18.5, riskLevel: 4,
      configJson: JSON.stringify({ symbol: 'EUR/USD', frequency: 15, duration: 5, maxConcurrent: 2 }),
    },
    {
      id: 'strat_neural', name: 'Neural Forex Grid',
      description: 'Neural grid that layers entries across support and resistance bands.',
      winRate: 82.1, targetYield: 12.8, riskLevel: 3,
      configJson: JSON.stringify({ symbol: 'GBP/USD', frequency: 30, duration: 15, maxConcurrent: 3 }),
    },
    {
      id: 'strat_crypto', name: 'Crypto Momentum v4',
      description: 'Momentum engine tuned for BTC/ETH volatility bursts, 1–5 minute holds.',
      winRate: 79.6, targetYield: 24.2, riskLevel: 5,
      configJson: JSON.stringify({ symbol: 'BTC/USD', frequency: 60, duration: 60, maxConcurrent: 1 }),
    },
    {
      id: 'strat_gold', name: 'Gold Volatility Hunter',
      description: 'Trades XAU/USD expansion phases with volatility-scaled stake sizing.',
      winRate: 84.3, targetYield: 15.9, riskLevel: 3,
      configJson: JSON.stringify({ symbol: 'XAU/USD', frequency: 45, duration: 30, maxConcurrent: 2 }),
    },
  ];
  // Built-in strategies are seeded once; admin edits (simulated win rate,
  // display fields, config) must survive subsequent releases.
  for (const st of strategies) {
    const existing = await prisma.aiStrategy.findUnique({ where: { id: st.id } });
    if (!existing) await prisma.aiStrategy.create({ data: { ...st, simulatedWinRate: null } });
  }

  // migrate legacy strategy names to the seeded ids
  const legacy = await prisma.autoTradeConfig.findMany();
  for (const c of legacy) {
    if (c.activeStrategies.includes('Trend Following')) {
      await prisma.autoTradeConfig.update({ where: { userId: c.userId }, data: { activeStrategies: '["strat_alpha"]' } });
    }
  }

  // Market catalogue. Seeded rows are only created when missing so admin
  // edits (payouts, stakes, symbols, active flags) survive every release.
  const instr = [
    // OTC pairs
    { symbol: 'EUR/USD OTC', label: 'Euro / US Dollar OTC', category: 'OTC', mode: 'OTC', basePrice: 1.0852, payoutRate: 0.82, minStake: 1, maxStake: 1000, isActive: true, digits: 5, sortOrder: 1 },
    { symbol: 'GBP/USD OTC', label: 'British Pound / US Dollar OTC', category: 'OTC', mode: 'OTC', basePrice: 1.2714, payoutRate: 0.82, minStake: 1, maxStake: 1000, isActive: true, digits: 5, sortOrder: 2 },
    { symbol: 'AUD/CAD OTC', label: 'Australian Dollar / Canadian Dollar OTC', category: 'OTC', mode: 'OTC', basePrice: 0.92156, payoutRate: 0.82, minStake: 1, maxStake: 1000, isActive: true, digits: 5, sortOrder: 3 },
    { symbol: 'NZD/CAD OTC', label: 'New Zealand Dollar / Canadian Dollar OTC', category: 'OTC', mode: 'OTC', basePrice: 0.81445, payoutRate: 0.82, minStake: 1, maxStake: 1000, isActive: true, digits: 5, sortOrder: 4 },
    { symbol: 'EUR/AUD OTC', label: 'Euro / Australian Dollar OTC', category: 'OTC', mode: 'OTC', basePrice: 1.64723, payoutRate: 0.82, minStake: 1, maxStake: 1000, isActive: true, digits: 5, sortOrder: 5 },
    { symbol: 'GBP/AUD OTC', label: 'British Pound / Australian Dollar OTC', category: 'OTC', mode: 'OTC', basePrice: 1.92568, payoutRate: 0.82, minStake: 1, maxStake: 1000, isActive: true, digits: 5, sortOrder: 6 },
    { symbol: 'EUR/CAD OTC', label: 'Euro / Canadian Dollar OTC', category: 'OTC', mode: 'OTC', basePrice: 1.51789, payoutRate: 0.82, minStake: 1, maxStake: 1000, isActive: true, digits: 5, sortOrder: 7 },
    { symbol: 'USD/JPY OTC', label: 'US Dollar / Japanese Yen OTC', category: 'OTC', mode: 'OTC', basePrice: 154.28, payoutRate: 0.82, minStake: 1, maxStake: 1000, isActive: true, digits: 3, sortOrder: 8 },
    { symbol: 'GBP/JPY OTC', label: 'British Pound / Japanese Yen OTC', category: 'OTC', mode: 'OTC', basePrice: 198.42, payoutRate: 0.82, minStake: 1, maxStake: 1000, isActive: true, digits: 3, sortOrder: 9 },
    { symbol: 'AUD/USD OTC', label: 'Australian Dollar / US Dollar OTC', category: 'OTC', mode: 'OTC', basePrice: 0.65842, payoutRate: 0.82, minStake: 1, maxStake: 1000, isActive: true, digits: 5, sortOrder: 10 },
    { symbol: 'USD/CAD OTC', label: 'US Dollar / Canadian Dollar OTC', category: 'OTC', mode: 'OTC', basePrice: 1.37125, payoutRate: 0.82, minStake: 1, maxStake: 1000, isActive: true, digits: 5, sortOrder: 11 },
    { symbol: 'EUR/JPY OTC', label: 'Euro / Japanese Yen OTC', category: 'OTC', mode: 'OTC', basePrice: 167.45, payoutRate: 0.82, minStake: 1, maxStake: 1000, isActive: true, digits: 3, sortOrder: 12 },
    // FX majors
    { symbol: 'EUR/USD', label: 'Euro / US Dollar', category: 'Forex', mode: 'LIVE', basePrice: 1.0852, payoutRate: 0.82, minStake: 1, maxStake: 2000, isActive: true, digits: 5, sortOrder: 13, feed: 'swissquote', feedSymbol: 'EUR/USD' },
    { symbol: 'GBP/USD', label: 'British Pound / US Dollar', category: 'Forex', mode: 'LIVE', basePrice: 1.2714, payoutRate: 0.82, minStake: 1, maxStake: 2000, isActive: true, digits: 5, sortOrder: 14, feed: 'swissquote', feedSymbol: 'GBP/USD' },
    { symbol: 'USD/JPY', label: 'US Dollar / Japanese Yen', category: 'Forex', mode: 'LIVE', basePrice: 161.68, payoutRate: 0.82, minStake: 1, maxStake: 2000, isActive: true, digits: 3, sortOrder: 36, feed: 'swissquote', feedSymbol: 'USD/JPY' },
    { symbol: 'USD/CHF', label: 'US Dollar / Swiss Franc', category: 'Forex', mode: 'LIVE', basePrice: 0.8842, payoutRate: 0.82, minStake: 1, maxStake: 2000, isActive: true, digits: 5, sortOrder: 15, feed: 'swissquote', feedSymbol: 'USD/CHF' },
    { symbol: 'NZD/USD', label: 'New Zealand Dollar / US Dollar', category: 'Forex', mode: 'LIVE', basePrice: 0.6084, payoutRate: 0.82, minStake: 1, maxStake: 2000, isActive: true, digits: 5, sortOrder: 16, feed: 'swissquote', feedSymbol: 'NZD/USD' },
    { symbol: 'EUR/GBP', label: 'Euro / British Pound', category: 'Forex', mode: 'LIVE', basePrice: 0.8536, payoutRate: 0.82, minStake: 1, maxStake: 2000, isActive: true, digits: 5, sortOrder: 17, feed: 'swissquote', feedSymbol: 'EUR/GBP' },
    { symbol: 'AUD/JPY', label: 'Australian Dollar / Japanese Yen', category: 'Forex', mode: 'LIVE', basePrice: 101.56, payoutRate: 0.82, minStake: 1, maxStake: 2000, isActive: true, digits: 3, sortOrder: 18, feed: 'swissquote', feedSymbol: 'AUD/JPY' },
    { symbol: 'USD/KES', label: 'US Dollar / Kenyan Shilling', category: 'Forex', mode: 'OTC', basePrice: 129.35, payoutRate: 0.8, minStake: 1, maxStake: 500, isActive: true, digits: 3, sortOrder: 19 },
    // Crypto
    { symbol: 'BTC/USD', label: 'Bitcoin / US Dollar', category: 'Crypto', mode: 'LIVE', basePrice: 67420, payoutRate: 0.85, minStake: 1, maxStake: 2500, isActive: true, digits: 2, sortOrder: 20, feed: 'binance', feedSymbol: 'BTCUSDT' },
    { symbol: 'ETH/USD', label: 'Ethereum / US Dollar', category: 'Crypto', mode: 'LIVE', basePrice: 3284.5, payoutRate: 0.84, minStake: 1, maxStake: 2500, isActive: true, digits: 2, sortOrder: 21, feed: 'binance', feedSymbol: 'ETHUSDT' },
    { symbol: 'SOL/USD', label: 'Solana / US Dollar', category: 'Crypto', mode: 'LIVE', basePrice: 142.8, payoutRate: 0.84, minStake: 1, maxStake: 2500, isActive: true, digits: 2, sortOrder: 22, feed: 'binance', feedSymbol: 'SOLUSDT' },
    { symbol: 'XRP/USD', label: 'XRP / US Dollar', category: 'Crypto', mode: 'LIVE', basePrice: 0.524, payoutRate: 0.83, minStake: 1, maxStake: 2500, isActive: true, digits: 4, sortOrder: 23, feed: 'binance', feedSymbol: 'XRPUSDT' },
    { symbol: 'LTC/USD', label: 'Litecoin / US Dollar', category: 'Crypto', mode: 'LIVE', basePrice: 84.2, payoutRate: 0.83, minStake: 1, maxStake: 2500, isActive: true, digits: 2, sortOrder: 24, feed: 'binance', feedSymbol: 'LTCUSDT' },
    { symbol: 'BNB/USD', label: 'BNB / US Dollar', category: 'Crypto', mode: 'LIVE', basePrice: 592.4, payoutRate: 0.84, minStake: 1, maxStake: 2500, isActive: true, digits: 2, sortOrder: 25, feed: 'binance', feedSymbol: 'BNBUSDT' },
    { symbol: 'DOGE/USD', label: 'Dogecoin / US Dollar', category: 'Crypto', mode: 'LIVE', basePrice: 0.1482, payoutRate: 0.82, minStake: 1, maxStake: 2500, isActive: true, digits: 5, sortOrder: 26, feed: 'binance', feedSymbol: 'DOGEUSDT' },
    // Commodities
    { symbol: 'XAU/USD', label: 'Gold / US Dollar', category: 'Commodities', mode: 'LIVE', basePrice: 2338.7, payoutRate: 0.8, minStake: 1, maxStake: 2000, isActive: true, digits: 2, sortOrder: 27, feed: 'swissquote', feedSymbol: 'XAU/USD' },
    { symbol: 'XAG/USD', label: 'Silver / US Dollar', category: 'Commodities', mode: 'LIVE', basePrice: 27.85, payoutRate: 0.8, minStake: 1, maxStake: 2000, isActive: true, digits: 3, sortOrder: 28, feed: 'swissquote', feedSymbol: 'XAG/USD' },
    { symbol: 'WTI/USD', label: 'Crude Oil WTI / US Dollar', category: 'Commodities', mode: 'LIVE', basePrice: 78.42, payoutRate: 0.8, minStake: 1, maxStake: 2000, isActive: true, digits: 2, sortOrder: 29 },
    // Stocks
    { symbol: 'AAPL/USD', label: 'Apple Inc.', category: 'Stocks', mode: 'LIVE', basePrice: 214.35, payoutRate: 0.78, minStake: 1, maxStake: 1500, isActive: true, digits: 2, sortOrder: 30 },
    { symbol: 'TSLA/USD', label: 'Tesla Inc.', category: 'Stocks', mode: 'LIVE', basePrice: 248.6, payoutRate: 0.78, minStake: 1, maxStake: 1500, isActive: true, digits: 2, sortOrder: 31 },
    { symbol: 'NVDA/USD', label: 'NVIDIA Corp.', category: 'Stocks', mode: 'LIVE', basePrice: 128.45, payoutRate: 0.78, minStake: 1, maxStake: 1500, isActive: true, digits: 2, sortOrder: 32 },
    // Indices
    { symbol: 'SPX500/USD', label: 'US 500 Index', category: 'Indices', mode: 'LIVE', basePrice: 5432.1, payoutRate: 0.8, minStake: 1, maxStake: 2000, isActive: true, digits: 2, sortOrder: 33 },
    { symbol: 'US100/USD', label: 'US Tech 100 Index', category: 'Indices', mode: 'LIVE', basePrice: 19845.2, payoutRate: 0.8, minStake: 1, maxStake: 2000, isActive: true, digits: 2, sortOrder: 34 },
    { symbol: 'GER40/USD', label: 'Germany 40 Index', category: 'Indices', mode: 'LIVE', basePrice: 18432.6, payoutRate: 0.8, minStake: 1, maxStake: 2000, isActive: true, digits: 2, sortOrder: 35 },
  ];
  for (const i of instr) {
    const existing = await prisma.instrument.findUnique({ where: { symbol: i.symbol } });
    if (!existing) await prisma.instrument.create({ data: i });
  }

  if (trader) {
    const ticketCount = await prisma.supportTicket.count({ where: { userId: trader.id } });
    if (ticketCount === 0) {
      await prisma.supportTicket.create({
        data: {
          userId: trader.id,
          subject: 'Verification timeline',
          status: 'CLOSED',
          assignedAgentName: 'Brabicana',
          messages: {
            create: [
              { senderType: 'USER', senderName: traderUsername, body: 'How long does account verification usually take?' },
              { senderType: 'AGENT', senderName: 'Brabicana', body: 'Usually under 24 hours once documents are received. Reply here if it takes longer.' },
            ],
          },
        },
      });
    }
  }

  // Seed new platform defaults only when absent so admin customisation survives deploys.
  await prisma.appSetting.createMany({
    data: [
      { key: 'site.name', value: 'Autopips' },
      { key: 'site.supportEmail', value: 'support@autopipstrades.com' },
      { key: 'site.tagline', value: 'A world of markets. A platform of possibilities.' },
      { key: 'site.accentColor', value: '#FFCC00' },
      { key: 'payments.minDeposit', value: '10' },
      { key: 'bots.autoEnabled', value: 'true' },
      { key: 'bots.copyEnabled', value: 'true' },
      { key: 'bots.aiTraderEnabled', value: 'true' },
      { key: 'bots.defaultStake', value: '10' },
      { key: 'bots.maxStake', value: '1000' },
      { key: 'bots.minFrequencySeconds', value: '5' },
      { key: 'bots.maxFrequencySeconds', value: '3600' },
      { key: 'bots.aiTraderWinRate', value: '' },
    ],
    skipDuplicates: true,
  });
  await migrateLegacyDomainDefaults();
  await prisma.appSetting.upsert({ where: { key: 'seed_version' }, update: { value: '6' }, create: { key: 'seed_version', value: '6' } });

  console.log('Seed complete');
  console.log(`  admin : ${adminEmail} (password from SEED_ADMIN_PASSWORD)`);
  if (trader) console.log(`  trader: ${traderEmail} (password from SEED_TRADER_PASSWORD)`);
}

main()
  .catch((err) => {
    console.error('[seed] failed:', (err as Error).message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
