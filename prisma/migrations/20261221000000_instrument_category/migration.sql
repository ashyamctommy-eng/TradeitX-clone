-- Add market category to instruments and backfill existing rows.

ALTER TABLE "Instrument" ADD COLUMN "category" TEXT NOT NULL DEFAULT 'Forex';

UPDATE "Instrument" SET "category" = 'Crypto' WHERE "symbol" IN ('BTC/USD', 'ETH/USD', 'SOL/USD', 'XRP/USD', 'LTC/USD', 'BNB/USD', 'DOGE/USD');
UPDATE "Instrument" SET "category" = 'Commodities' WHERE "symbol" IN ('XAU/USD', 'XAG/USD', 'WTI/USD');
UPDATE "Instrument" SET "category" = 'Stocks' WHERE "symbol" IN ('AAPL/USD', 'TSLA/USD', 'NVDA/USD');
UPDATE "Instrument" SET "category" = 'Indices' WHERE "symbol" IN ('SPX500/USD', 'US100/USD', 'GER40/USD');
UPDATE "Instrument" SET "category" = 'OTC' WHERE "symbol" LIKE '% OTC';
