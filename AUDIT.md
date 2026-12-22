# TradeitX — Diagnostic Audit

Generated: 2026-12-22T10:52:23.845Z
Web: `http://localhost:4000` · API: `http://localhost:4000`
Ports: `0.0.0.0:4000
0.0.0.0:3000`

**72 PASS · 0 PARTIAL · 0 GAP · 0 SKIP**

| Module | Check | Status | Evidence |
|---|---|---|---|
| 1 · Charting | chart library installed | ✅ PASS | lightweight-charts 4.2.3; createChart() used |
| 1 · Charting | zero-watermark configuration | ✅ PASS | attributionLogo:false set in layout options |
| 1 · Charting | area + candlestick series toggle | ✅ PASS | addAreaSeries=true, addCandlestickSeries=true |
| 1 · Charting | 4 drawing tools + clear | ✅ PASS | 4/4 tools in chart.tsx, clear=true |
| 1 · Charting | indicator catalogue size | ✅ PASS | 22 indicators listed (expected 22) |
| 1 · Charting | all 22 indicators implemented | ✅ PASS | 22/22 wired to series, 21/21 math functions |
| 1 · Charting | social trade feed markers | ✅ PASS | 8/8 trader names in FEED; markers cycle every 4.2 s |
| 1 · Charting | symmetric SELL/BUY ticket | ✅ PASS | SELL=true, BUY=true, payout%=true |
| 2 · Auto-trade | cards rendered from DB (no hardcoded catalogue) | ✅ PASS | GET /ai-strategies=true, hardcoded list=false |
| 2 · Auto-trade | strategies seeded in database | ✅ PASS | model=true, rows=4, seeded 4/4, UI fetch=true |
| 2 · Auto-trade | custom strategy persists to DB | ✅ PASS | status=200, persisted=true, isCustom=true |
| 2 · Auto-trade | ai:telemetry socket loop | ✅ PASS | worker emits ai:telemetry every 2 s; client subscribes on the Signals tab |
| 2 · Auto-trade | radial signal gauges wired | ✅ PASS | SVG speedometer gauges for BUY/SELL strength |
| 2 · Copy trading | 880px drawer + 5 seeded traders | ✅ PASS | drawer880=true, db=5 traders, seeded names 5/5 |
| 2 · Copy trading | user allocations wired | ✅ PASS | table=true, toggle route=true, engine loop=true |
| 3 · PalPluss | Basic auth + pp_ keys, no prefix validation | ✅ PASS | base64(key+":")=true; prefix regex=none |
| 3 · PalPluss | endpoint map matches docs | ✅ PASS | all 6 paths present |
| 3 · PalPluss | pp_test_ key accepted by settings API | ✅ PASS | status=200, masked=pp_test••••1d4e |
| 3 · PalPluss | webhook idempotency + KES→USD credit | ✅ PASS | credited $12.00, duplicate delta $0.00, receipt=RKL9AUDIT1 |
| 3 · NOWPayments | invoice + HMAC-SHA512 verification | ✅ PASS | POST /payment=true, HMAC-SHA512=true, header check=true |
| 3 · NOWPayments | IPN end-to-end settlement | ✅ PASS | badSig=401, goodSig=200, invoice=FINISHED |
| 4 · Admin | /brabicana loads, /admin 404s | ✅ PASS | /brabicana/login=200, /admin=404 |
| 4 · Admin | gateways API wired | ✅ PASS | rates=129.35/128.5, coins=btc,eth,usdttrc20,usdterc20,ltc |
| 4 · Telegram | bot service + long polling | ✅ PASS | outbound=true, getUpdates/callbacks=true (needs TELEGRAM_BOT_TOKEN to go live) |
| 4 · Telegram | broadcast dispatches through the bot service | ✅ PASS | status=200, telegramDelivered=false, mirrored=true |
| 4 · Admin | withdrawal queue emits actionable alert | ✅ PASS | event=true, buttons=✅ Approve \| ❌ Decline |
| 4 · Telegram | mirror feed + inline actions | ✅ PASS | events=60, actions=✅ Approve \| ❌ Decline \| ✅ Mark completed \| ✅ Confirm received, handlers=true, UI broadcast=true |
| 4 · Admin | non-admin blocked from admin API | ✅ PASS | GET /admin/overview as trader → 403 |
| 4b · Live feeds | Instrument schema exposes feed + feedSymbol | ✅ PASS | feed=true, feedSymbol=true |
| 4b · Live feeds | migration adds feed columns + backfills seeded symbols | ✅ PASS | columns=true, backfill=true, aiTable=true |
| 4b · Live feeds | seeded live instruments use live feeds (DB) | ✅ PASS | 8/8 live instruments mapped correctly |
| 4b · Live feeds | OTC / stocks / indices stay on sim feed | ✅ PASS | 19 synthetic instruments checked; all sim |
| 4b · Live feeds | server pollers cover Binance + Swissquote with timeout/backoff/fallback | ✅ PASS | binance+fallback=true, swissquote=true, timeout+backoff+fallback=true |
| 4b · Live feeds | Binance klines (1s/1m/5m) + tick-built history API | ✅ PASS | intervals=true, klines=true, BTC candles=320, EUR 5s candles=320 |
| 4b · Live feeds | admin instruments CRUD exposes + persists feed | ✅ PASS | create=binance, update=swissquote/EUR/USD, list=swissquote, delete=200, admin UI=true |
| 4b · Live feeds | seed is idempotent and never overwrites admin edits | ✅ PASS | create-if-missing=true, no upsert=true, live seed fields=true |
| 4b · AI Trader | AiTraderState persists active/amount/indicator/account/symbol/activity | ✅ PASS | fields 7/7 |
| 4b · AI Trader | REST state/start/stop routes are auth-guarded | ✅ PASS | unauth=401, state=200, minStakeReject=400, stop=false/null, guarded=true |
| 4b · AI Trader | loop analyses indicators and blocks overlapping trades | ✅ PASS | 5 indicators=true, openTrade flow=true, open-trade guard=true |
| 4b · AI Trader | settlement hook + ai-trader:update socket wired to dashboard | ✅ PASS | settlement hook=true, client socket+state=true |
| 4b · AI Trader | modal + status bar + active card + chart extras present | ✅ PASS | modal=true, controls=true, statusBar=true, card=true, chartLines+label=true |
| 4b · Copy | quoted disclaimers removed from src tree | ✅ PASS | no risk warning / simulated / demo environment / not investment advice copy in src |
| 4b · Copy | live-market copy present on landing/auth/dashboard/legal | ✅ PASS | landing=true, auth=true, dashboard=true, legal/contact/blog=true |
| 5 · Browser | landing page footer + FAQ clean and live-data accurate | ✅ PASS | forbidden=false, liveCopy=true, Binance/Swissquote=true |
| 5 · Browser | auth page footer has no demo-environment disclaimer | ✅ PASS | forbidden=false, liveCopy=true |
| 5 · Browser | terms/contact/journal pages carry no quoted disclaimers | ✅ PASS | terms/contact/blog checked clean (200) |
| 5 · Browser | chart renders without branding | ✅ PASS | canvas=8, TradingView strings=false |
| 5 · Browser | drawing toolbar present | ✅ PASS | 5/5 toolbar controls (right-hand side) |
| 5 · Browser | 22-indicator modal + sub-panes | ✅ PASS | catalogue=true, placeholders=0, sub-panes=2 |
| 5 · Browser | social markers visible | ✅ PASS | 3 markers visible: Darius4700, Callen451, Kingston8757 |
| 5 · Browser | SELL/BUY ticket + account switch | ✅ PASS | SELL=1, BUY=1, chip="D $10,008.70" |
| 5 · Browser | copy drawer measures 880px | ✅ PASS | width=880px, traders visible=5/5 |
| 5 · Browser | auto-trade renders seeded strategies | ✅ PASS | 4/4 DB strategies visible, signals tab=true |
| 5 · Browser | radial signal gauges render | ✅ PASS | 2 radial SVG gauges · BUY=true, SELL=true |
| 5 · Browser | ai:telemetry streams to the terminal | ✅ PASS | panel=true, live badge=true, log lines=0 |
| 5 · Browser | dashboard footer says live market data + account/balance | ✅ PASS | footer=true, clean=true |
| 5 · Browser | yellow AI chip opens AI Trader modal with amount + Activate | ✅ PASS | chipBg=rgb(255, 204, 0), description=true, amountInput=1, button="Activate AI Trader" |
| 5 · Browser | manual BUY opens floating active-trade card with required fields | ✅ PASS | fields=true, pnl=+$0.00, status=AHEAD, color=rgb(5, 150, 105) |
| 5 · Browser | active-trade card updates countdown/progress from live ticks | ✅ PASS | remaining 5.0 s → 3.5 s, progress 0.36% → 30.84% |
| 5 · Browser | active-trade card settles into brief result then disappears | ✅ PASS | result="EUR/USD · BUY SETTLED WON +$8.20 TRADE SETTLED", activeGone=true, disappeared=true |
| 5 · Browser | chart labels active indicator top-left + trade line drawing code | ✅ PASS | label="EMA" at (8,211), tradeLinesCode=true |
| 5 · Browser | area/candles toggle still works with 22 indicators | ✅ PASS | line=true, candles=true, catalogue22=true |
| 5 · Browser | AI Trader modal start shows LIVE badge, red Stop, activity + stats | ✅ PASS | stopBg=rgb(239, 68, 68), timestamp=true, stats="9 trades · 4W/5L · -$17.20", activatedLog=true |
| 5 · Browser | AI status bar shows LIVE + TRADE OPEN + direction/amount/indicator | ✅ PASS | aboveTicket=true, text="AI Trader \| LIVE \| TRADE OPEN \| SELL \| $10.00 · EMA \|  \| Placing SELL $10.00 for 00:15" |
| 5 · Browser | AI trade shows 15s active card + matching chart indicator label | ✅ PASS | card15s=true, indicator="EMA", chartLabel="EMA" |
| 5 · Browser | AI Trader stop clears indicator/status bar and logs stopped | ✅ PASS | signalLogs=true, stopLog=true, barGone=true, dotGone=true, indicatorCleared=true, labelGone=true |
| 5 · Browser | broadcast composer present | ✅ PASS | composer=1, broadcast buttons=18 |
| 5 · Browser | /admin renders 404 | ✅ PASS | status=404, body="404 This page could not be found." |
| 5 · Browser | management portal + gateway panel | ✅ PASS | portal=true, PalPluss card=true, pp_ placeholder=1 |
| 5 · Browser | admin Instruments UI exposes feed + feedSymbol | ✅ PASS | badges=true, feed="binance", feedSymbol="BTCUSDT" |
| 5 · Browser | telegram mirror feed in UI | ✅ PASS | feed=true, actions=📡 Broadcast \| ✅ Approve \| ❌ Decline \| ✅ Mark completed \| ✅ Confirm received |
| 5 · Browser | no runtime console errors | ✅ PASS | none |

## Data snapshot

```json
{
  "copyTraders": 5,
  "instruments": 36,
  "users": 7,
  "trades": 26,
  "transactions": 70,
  "tickets": 5,
  "telegramEvents": 159,
  "versions": {
    "next": "15.1.6",
    "fastify": "5.2.1",
    "prisma": "6.1.0",
    "chart": "4.2.3",
    "socketio": "4.8.1"
  }
}
```