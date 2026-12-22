-- Account suspension fields + last activity tracking.
ALTER TABLE "Profile" ADD COLUMN "suspendedAt" TIMESTAMP(3);
ALTER TABLE "Profile" ADD COLUMN "suspendedUntil" TIMESTAMP(3);
ALTER TABLE "Profile" ADD COLUMN "suspensionReason" TEXT;
ALTER TABLE "Profile" ADD COLUMN "lastActiveAt" TIMESTAMP(3);

-- Real performance controls for bot-triggered trades.
ALTER TABLE "AiStrategy" ADD COLUMN "simulatedWinRate" DOUBLE PRECISION;
ALTER TABLE "CopyTrader" ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "CopyTrader" ADD COLUMN "simulatedWinRate" DOUBLE PRECISION;

-- Withdrawal audit queue lookups (PENDING_REVIEW / ON_HOLD / PROCESSING).
CREATE INDEX "Transaction_type_reviewStage_idx" ON "Transaction"("type", "reviewStage");
