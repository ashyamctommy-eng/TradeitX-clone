-- Live market feeds on instruments + persisted AI Trader state.

ALTER TABLE "Instrument" ADD COLUMN "feed" TEXT NOT NULL DEFAULT 'sim';
ALTER TABLE "Instrument" ADD COLUMN "feedSymbol" TEXT;

-- Backfill already-seeded instruments that now have live upstream feeds.
UPDATE "Instrument" SET "feed" = 'binance', "feedSymbol" = 'BTCUSDT' WHERE "symbol" = 'BTC/USD';
UPDATE "Instrument" SET "feed" = 'binance', "feedSymbol" = 'ETHUSDT' WHERE "symbol" = 'ETH/USD';
UPDATE "Instrument" SET "feed" = 'binance', "feedSymbol" = 'SOLUSDT' WHERE "symbol" = 'SOL/USD';
UPDATE "Instrument" SET "feed" = 'binance', "feedSymbol" = 'XRPUSDT' WHERE "symbol" = 'XRP/USD';
UPDATE "Instrument" SET "feed" = 'binance', "feedSymbol" = 'LTCUSDT' WHERE "symbol" = 'LTC/USD';
UPDATE "Instrument" SET "feed" = 'binance', "feedSymbol" = 'BNBUSDT' WHERE "symbol" = 'BNB/USD';
UPDATE "Instrument" SET "feed" = 'binance', "feedSymbol" = 'DOGEUSDT' WHERE "symbol" = 'DOGE/USD';

UPDATE "Instrument" SET "feed" = 'swissquote', "feedSymbol" = 'EUR/USD' WHERE "symbol" = 'EUR/USD';
UPDATE "Instrument" SET "feed" = 'swissquote', "feedSymbol" = 'GBP/USD' WHERE "symbol" = 'GBP/USD';
UPDATE "Instrument" SET "feed" = 'swissquote', "feedSymbol" = 'USD/JPY' WHERE "symbol" = 'USD/JPY';
UPDATE "Instrument" SET "feed" = 'swissquote', "feedSymbol" = 'USD/CHF' WHERE "symbol" = 'USD/CHF';
UPDATE "Instrument" SET "feed" = 'swissquote', "feedSymbol" = 'NZD/USD' WHERE "symbol" = 'NZD/USD';
UPDATE "Instrument" SET "feed" = 'swissquote', "feedSymbol" = 'EUR/GBP' WHERE "symbol" = 'EUR/GBP';
UPDATE "Instrument" SET "feed" = 'swissquote', "feedSymbol" = 'AUD/JPY' WHERE "symbol" = 'AUD/JPY';
UPDATE "Instrument" SET "feed" = 'swissquote', "feedSymbol" = 'XAU/USD' WHERE "symbol" = 'XAU/USD';
UPDATE "Instrument" SET "feed" = 'swissquote', "feedSymbol" = 'XAG/USD' WHERE "symbol" = 'XAG/USD';

-- OTC pairs, stocks, indices and WTI keep the synthetic engine.
UPDATE "Instrument" SET "feed" = 'sim', "feedSymbol" = NULL
WHERE "symbol" LIKE '% OTC' OR "category" IN ('Stocks', 'Indices') OR "symbol" = 'WTI/USD';

CREATE TABLE "AiTraderState" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "amount" DECIMAL(65,30) NOT NULL DEFAULT 10,
    "indicator" TEXT,
    "accountType" TEXT NOT NULL DEFAULT 'real',
    "symbol" TEXT NOT NULL DEFAULT 'EUR/USD',
    "activityJson" TEXT NOT NULL DEFAULT '[]',
    "lastAnalyzedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiTraderState_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AiTraderState_userId_key" ON "AiTraderState"("userId");
CREATE INDEX "Trade_userId_triggeredBy_idx" ON "Trade"("userId", "triggeredBy");

ALTER TABLE "AiTraderState" ADD CONSTRAINT "AiTraderState_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
