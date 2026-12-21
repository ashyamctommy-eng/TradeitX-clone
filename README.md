# TradeitX Platform

A full-stack trading terminal, bot suite and back-office — **Next.js 15 · Fastify · Prisma · Socket.io · PostgreSQL**.

Built as a transparent rebuild of the TradeitX/Netapal product: real maker-checker withdrawals, no rigged odds, and no invented
blockchain confirmations. The reference recon lives in `../recon/REPORT-AUTHENTICATED.md`.

---

## Access and seeded accounts

No admin or trader passwords are published in this repository. The seed script creates accounts from environment variables:

- **Admin (`Brabicana`)** at `/brabicana`: requires `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` (12+ characters).
- **Demo trader** at `/auth`: optional, created only when `SEED_TRADER_PASSWORD` is set. It starts with a **$10,000 DEMO** balance and the historical failed $16.00 M-Pesa row.

Copy `.env.example` to `.env`, set the seed variables, then run `npm run db:seed` locally. On Heroku the release phase runs the same seed from config vars. If `SEED_TRADER_PASSWORD` is omitted in production, an existing demo trader is locked to a random password. Treat any credentials from older commits as revoked.

`/admin` returns a hard 404 for everyone; the management portal lives at `/brabicana`.

## Tech stack

| Layer | Choice |
|---|---|
| Frontend | Next.js 15 (App Router), React 19, Tailwind CSS, lucide-react |
| Charting | lightweight-charts 4.2.3 — area/candlestick, 22 indicators, drawing tools |
| API | Fastify 5, JWT httpOnly cookie auth, Zod validation |
| Realtime | Socket.io 4 — prices, trades, support chat, admin events, `ai:telemetry` |
| Data | Prisma 6 + PostgreSQL (committed migrations) |
| Payments | PalPluss (M-Pesa STK + B2C) · NOWPayments (crypto, HMAC-SHA512 IPN) |
| Ops | Heroku single-port gateway ([HEROKU.md](HEROKU.md)); PM2 + Nginx on Oracle ([DEPLOYMENT.md](DEPLOYMENT.md)) |

---

## Architecture

```
tradeitx-platform/
├── prisma/
│   ├── schema.prisma        Profile, Balance, Transaction, Trade, Instrument,
│   │                        AiStrategy, AutoTradeConfig, CopyTrader,
│   │                        UserCopySubscription, CryptoDepositInvoice,
│   │                        SupportTicket/Message, TelegramEvent, AppSetting
│   ├── migrations/          committed PostgreSQL migrations (`prisma migrate deploy`)
│   └── seed.ts              env-driven admin + optional demo trader + strategies/copy traders/instruments
├── server/
│   ├── gateway.ts           Heroku/production gateway: Fastify on $PORT + Next.js loopback upstream
│   ├── app.ts               Fastify routes/plugins (API, Socket.io, optional page proxy)
│   ├── index.ts             standalone Fastify API for local dev / PM2
│   ├── auth.ts              JWT cookie, requireUser / requireAdmin
│   ├── market.ts            live feeds (Binance + Swissquote), OTC pricing engine, candles, history
│   ├── engine.ts            settlement, auto-trade, copy-trade, ai:telemetry
│   ├── aiTrader.ts          AI Trader state, indicator selection, loop, settlement hook
│   ├── realtime.ts          Socket.io rooms (user / admin / ticket / market / ai)
│   ├── telegram.ts          Bot API send + callback_query long-polling
│   ├── services/            treasury, deposits, gateway settings
│   └── routes/              auth, trading, aiTrader, payments, admin
├── src/
│   ├── app/(app)/           terminal and trader routes
│   ├── app/brabicana/       management portal
│   ├── app/admin/           hard 404
│   ├── components/          shell, chart, active-trade card, AI Trader modal/status, copy drawer, UI kit
│   ├── lib/indicators.ts    22 technical indicators (pure functions)
│   ├── lib/trade-math.ts    projected P/L, target lines, countdown helpers
│   └── services/            PalPluss + NOWPayments clients
├── scripts/                 smoke, audit, webhook tests, demo reset
├── Procfile                 Heroku release + web commands
└── ecosystem.config.js      PM2 process definition for the Oracle VM
```

---

## Routes

| Route | Purpose |
|---|---|
| `/` | Public landing page (hero, steps, feature cards, guides, FAQ with live-feed answers, footer) with signed-out CTAs routed through `/auth?next=/dashboard` |
| `/auth` | Sign in / sign up; honours `next` / `redirect` and returns to the requested app route |
| `/blog` · `/contact` · `/terms` | Public journal, support contact and terms/risk pages |
| `/dashboard` | Terminal: 105 px header, DB-backed grouped market picker, Line/Area + candles toggle, 22 indicators, drawing tools, social feed, floating active-trade card, yellow AI Trader chip/modal + status bar, SELL/BUY ticket, R/D switcher |
| `/auto-trade` | DB-backed strategies, config, `ai:telemetry` stream, radial gauges, history |
| `/finances` | Balances, deposit/withdraw, recent activity |
| `/transactions` | Filters + CSV export |
| `/deposit-options` | Amount, 13-currency FX, cards / mobile money / crypto |
| `/payment-methods` | Method minimums and SLAs |
| `/withdrawal` | Request + stage timeline + cancel-while-pending |
| `/mpesa-status` | STK polling screen |
| `/profile` | Personal + Finances tabs |
| `/support` | New / Current / Past tickets, live chat |
| `/brabicana` | Users, balances, flags, deposit queue, withdrawal approvals, full instrument CRUD (categories, live reload), platform settings, gateways, support desk, Telegram |
| `/admin` | 404 |

---

## Features

### Terminal
- **Live market data**: server-side pollers fetch crypto tickers from Binance (primary host with `data-api.binance.vision` fallback) and FX/metals quotes from Swissquote (~1.5 s), with request timeouts, exponential backoff and graceful fallback to the last known price. Binance klines drive 1s/1m/5m crypto history; Swissquote and OTC ticks build candle history. Live price ticks stream over Socket.io (`market:tick`) and are used for entries and settlement.
- Instrument `feed` (`sim` · `binance` · `swissquote`) + optional `feedSymbol` in Prisma; admin Instruments CRUD exposes both fields. Seeded live instruments map to their feeds; OTC, stocks, indices and WTI stay on `sim`. Seed only creates missing rows so admin edits survive redeploys.
- **Floating active-trade card** (top-right over the chart): direction + symbol, live projected P/L (green AHEAD / red BEHIND), countdown, progress bar, stake and duration. Settles into a brief result card.
- **AI Trader** from the yellow AI chip: modal with trade amount, Activate/Stop, LIVE badge, stats (`N trades · W/L · $P&L`) and timestamped activity (analysis, applied indicator + reason, signal + confidence, placement, WIN/LOSS + balance, stop + indicator clear). A compact LIVE / TRADE OPEN|IDLE status bar sits above the order ticket. Server-side `AiTraderState` persists amount, indicator, account, symbol and activity; a loop picks the strongest of EMA/RSI/Momentum/MACD/Bollinger, opens one 15 s trade at a time through `openTrade`, and settles via the engine, pushing `ai-trader:update` over Socket.io.
- Chart labels the active top indicator (e.g. `EMA`, `MOMENTUM`) and draws the open trade's entry, payout (`+$`) and loss (`-$`) lines as dashed green/red horizontals.
- lightweight-charts with **zero attribution** (no TradingView branding in the DOM).
- **22 indicators**, all computed client-side from the live candle series:
  - *Overlays*: EMA 20, SMA 50, SMA 200, Bollinger Bands, Ichimoku Cloud, Parabolic SAR, VWAP, SuperTrend, Donchian Channels.
  - *Sub-panes*: RSI 14, MACD (with histogram), Stochastic, CCI, Williams %R, Momentum, ROC, Ultimate Oscillator, ATR, ADX (+DI/−DI), OBV, MFI, Aroon.
- Drawing tools: trendline, horizontal line, ray, Fibonacci retracement, clear.
- Social trade markers (can be disabled in admin settings), live price badges, symmetric `SELL 82%` / `BUY 82%` ticket, $1 stake stepping, 5 s → 5 m durations.
- Real ⇄ Demo account switcher; demo starts at $10,000 by default (configurable for new registrations in admin settings).

### Auto-trading
- Strategies stored in **`AiStrategy`** (`Alpha Scalper AI`, `Neural Forex Grid`, `Crypto Momentum v4`, `Gold Volatility Hunter`).
- Users create custom strategies (persisted with `isCustom` + owner) and toggle any strategy on/off.
- Server-side execution loop resolves the strategy's `configJson` (symbol, duration) and settles against the shared price stream.
- **`ai:telemetry`** socket worker pushes running state, signal, win rate / P&L and execution logs every 2 s; the Signals tab renders a live terminal drawer and two radial gauges.

### Payments
- **PalPluss** — Basic auth with any `pp_live_…` / `pp_test_…` key (no prefix validation), STK Push, B2C payouts, service-wallet balance/top-up, channel CRUD. Exact contract and path corrections: [docs/palpluss.md](docs/palpluss.md).
- **NOWPayments** — invoice creation, status polling, HMAC-SHA512 IPN.
- Webhooks: `/api/webhooks/palpluss/stk`, `/api/webhooks/palpluss/b2c`, `/api/webhooks/nowpayments` — idempotent on `transaction.id` / `payment_id`.
- Withdrawals are a real maker-checker flow: `PENDING_REVIEW → PROCESSING → COMPLETED / DECLINED`, user-visible, cancellable, auto-refund on decline.
- `ENABLE_LIVE_PAYMENTS=false` disables all real money movement; without gateway keys the M-Pesa and crypto flows fall back to a clearly labelled sandbox queue.

### Admin & Telegram
- `/brabicana`: user search, credit/debit, freeze, KYC flag, deposit queue, withdrawal approvals (approve / complete / decline with codes), full instrument management (add/edit/rename/disable/delete, categories, mode, payout, stakes, digits, sort order, live feed + feed symbol, live reload from DB), platform settings (announcement banner, demo starting balance, new-instrument defaults, social marker toggle), support desk.
- **Gateways**: PalPluss key + Live/Sandbox, deposit/withdraw rates, wallet balance + top-up, channel manager, connection test; NOWPayments key, IPN secret, coin toggles, test.
- **Telegram**: outbound alerts with inline Approve / Decline / Mark completed / Confirm received, long-polling callbacks, and a broadcast composer with `📡 Broadcast`. Without a token the same events render in the in-app mirror feed.

---

## Local development

Requires Node.js 22 (Heroku pins `22.x`) and a PostgreSQL database (local or Neon). SQLite is no longer supported.

```bash
cp .env.example .env   # set DATABASE_URL, JWT_SECRET, PUBLIC_URL and SEED_* values
npm install
npm run setup          # prisma migrate deploy + seed
npm run dev            # API :4000 + web :3000
```

Production-style run locally (single public port, Next proxied internally):

```bash
npm run build
NODE_ENV=production PORT=3000 PUBLIC_URL=http://localhost:3000 npm start
```

The gateway requires `DATABASE_URL`, `JWT_SECRET`, and `PUBLIC_URL` in production mode. Use an `http://` `PUBLIC_URL` only for local HTTP testing; on Heroku it must be `https://`.

## Testing

```bash
npm run smoke          # 25 API assertions (needs seeded trader + admin)
npm run test:palpluss  # 14 PalPluss webhook / key assertions
npm run test:webhook   # NOWPayments HMAC IPN
npm run audit          # full diagnostic (static + DB + API + headless UI) -> AUDIT.md
npm run db:reset       # restore seeded demo ledger
```

Tests read credentials from `SEED_ADMIN_*` and `SEED_TRADER_*` in `.env`. Payment-flow tests exercise real deposit/withdrawal routes, so set `ENABLE_LIVE_PAYMENTS=true` in your local test environment only; keep it `false` on Heroku until licensing and KYC are live.

## Configuration

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string (use the direct/unpooled Neon URL for migrations) |
| `JWT_SECRET` | Session signing key, 32+ chars in production (`openssl rand -hex 32`) |
| `PUBLIC_URL` | Public HTTPS origin used for payment callbacks and secure cookies |
| `ENABLE_LIVE_PAYMENTS` | Master switch for real deposits/withdrawals; default `false` |
| `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` | Admin account created/updated by `db:seed` (password 12+ chars) |
| `SEED_TRADER_EMAIL` / `SEED_TRADER_PASSWORD` | Optional demo trader; omit password to skip in production |
| `PORT` | Public port injected by Heroku; the gateway listens on `0.0.0.0:$PORT` (defaults to 3000 locally) |
| `API_PORT` / `API_URL` | Local dev only: standalone Fastify port / Next rewrite target |
| `NEXT_PUBLIC_SOCKET_URL` | Optional Socket.io override; defaults to same-origin in production |
| `PALPLUSS_API_KEY` / `PALPLUSS_ENV` | M-Pesa gateway (or configure in `/brabicana -> Gateways`) |
| `NOWPAYMENTS_API_KEY` / `NOWPAYMENTS_IPN_SECRET` | Crypto gateway |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_ADMIN_CHAT_ID` | Admin bot |

## Production

- **Heroku (temporary production host):** see **[HEROKU.md](HEROKU.md)** for the Eco dyno, single-port gateway, Neon/Postgres, release migrations + seed, cPanel CNAME/custom domain, and `/api/health` keep-awake ping.
- **Oracle VM (later):** see **[DEPLOYMENT.md](DEPLOYMENT.md)** for Ubuntu, PostgreSQL, PM2, Nginx, SSL, backups, and the go-live checklist.

## Limitations

- Live crypto, FX and metals markets stream from Binance and Swissquote; OTC pairs, stocks, indices and WTI run on the platform's synthetic pricing engine.
- Card/wallet acquirers are placeholders; PalPluss M-Pesa and NOWPayments are the wired rails.
- Volume-based indicators (VWAP, OBV, MFI) use candle range as a volume proxy until a feed provides volume.
- Single-currency ledger in USD; the FX converter is display-only.
