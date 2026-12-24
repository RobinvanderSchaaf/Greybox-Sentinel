ALTER TABLE "GuildConfig"
  ADD COLUMN IF NOT EXISTS "xpMultiplierRoleId" TEXT,
  ADD COLUMN IF NOT EXISTS "xpMultiplierPercent" INTEGER NOT NULL DEFAULT 200,
  ADD COLUMN IF NOT EXISTS "blockedTermAction" TEXT NOT NULL DEFAULT 'delete',
  ADD COLUMN IF NOT EXISTS "blockedTermTimeoutMinutes" INTEGER NOT NULL DEFAULT 10;

CREATE TABLE IF NOT EXISTS "GiveawayWinner" (
  "id" TEXT NOT NULL,
  "giveawayId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GiveawayWinner_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "GiveawayWinner_giveawayId_userId_key" ON "GiveawayWinner"("giveawayId", "userId");
CREATE INDEX IF NOT EXISTS "GiveawayWinner_giveawayId_idx" ON "GiveawayWinner"("giveawayId");

CREATE TABLE IF NOT EXISTS "ScheduledPrompt" (
  "id" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "channelId" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "sendAt" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ScheduledPrompt_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ScheduledPrompt_status_sendAt_idx" ON "ScheduledPrompt"("status", "sendAt");
CREATE INDEX IF NOT EXISTS "ScheduledPrompt_guildId_createdAt_idx" ON "ScheduledPrompt"("guildId", "createdAt");
