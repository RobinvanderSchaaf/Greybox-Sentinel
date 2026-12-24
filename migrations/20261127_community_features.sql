ALTER TABLE "GuildConfig"
  ADD COLUMN IF NOT EXISTS "applicationChannelId" TEXT,
  ADD COLUMN IF NOT EXISTS "xpEnabled" BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS "xpCooldownSeconds" INTEGER NOT NULL DEFAULT 60,
  ADD COLUMN IF NOT EXISTS "xpMinReward" INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS "xpMaxReward" INTEGER NOT NULL DEFAULT 20,
  ADD COLUMN IF NOT EXISTS "xpExcludedChannelIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE TABLE IF NOT EXISTS "XPLevelReward" (
  "id" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "level" INTEGER NOT NULL,
  "roleId" TEXT NOT NULL,
  CONSTRAINT "XPLevelReward_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "XPLevelReward_guildId_level_key" ON "XPLevelReward"("guildId", "level");
CREATE INDEX IF NOT EXISTS "XPLevelReward_guildId_roleId_idx" ON "XPLevelReward"("guildId", "roleId");

CREATE TABLE IF NOT EXISTS "CommunityEvent" (
  "id" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "channelId" TEXT NOT NULL,
  "messageId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "startAt" TIMESTAMP(3) NOT NULL,
  "createdBy" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommunityEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "CommunityEvent_messageId_key" ON "CommunityEvent"("messageId");
CREATE INDEX IF NOT EXISTS "CommunityEvent_guildId_startAt_idx" ON "CommunityEvent"("guildId", "startAt");

CREATE TABLE IF NOT EXISTS "EventRSVP" (
  "id" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EventRSVP_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "EventRSVP_eventId_userId_key" ON "EventRSVP"("eventId", "userId");
CREATE INDEX IF NOT EXISTS "EventRSVP_eventId_idx" ON "EventRSVP"("eventId");

CREATE TABLE IF NOT EXISTS "Giveaway" (
  "id" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "channelId" TEXT NOT NULL,
  "messageId" TEXT NOT NULL,
  "prize" TEXT NOT NULL,
  "winnerCount" INTEGER NOT NULL DEFAULT 1,
  "endAt" TIMESTAMP(3) NOT NULL,
  "createdBy" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Giveaway_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "Giveaway_messageId_key" ON "Giveaway"("messageId");
CREATE INDEX IF NOT EXISTS "Giveaway_guildId_status_endAt_idx" ON "Giveaway"("guildId", "status", "endAt");

CREATE TABLE IF NOT EXISTS "GiveawayEntry" (
  "id" TEXT NOT NULL,
  "giveawayId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GiveawayEntry_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "GiveawayEntry_giveawayId_userId_key" ON "GiveawayEntry"("giveawayId", "userId");
CREATE INDEX IF NOT EXISTS "GiveawayEntry_giveawayId_idx" ON "GiveawayEntry"("giveawayId");

CREATE TABLE IF NOT EXISTS "StaffApplication" (
  "id" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "applicantId" TEXT NOT NULL,
  "channelId" TEXT NOT NULL,
  "messageId" TEXT NOT NULL,
  "experience" TEXT NOT NULL,
  "motivation" TEXT NOT NULL,
  "availability" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "reviewedBy" TEXT,
  "reviewNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StaffApplication_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "StaffApplication_messageId_key" ON "StaffApplication"("messageId");
CREATE INDEX IF NOT EXISTS "StaffApplication_guildId_status_createdAt_idx" ON "StaffApplication"("guildId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "StaffApplication_guildId_applicantId_idx" ON "StaffApplication"("guildId", "applicantId");

CREATE TABLE IF NOT EXISTS "VoidWallet" (
  "id" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "balance" INTEGER NOT NULL DEFAULT 0 CHECK ("balance" >= 0),
  "lastDailyAt" TIMESTAMP(3),
  "lastWorkAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VoidWallet_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "VoidWallet_guildId_userId_key" ON "VoidWallet"("guildId", "userId");
CREATE INDEX IF NOT EXISTS "VoidWallet_guildId_balance_idx" ON "VoidWallet"("guildId", "balance");

CREATE TABLE IF NOT EXISTS "ShopItem" (
  "id" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "price" INTEGER NOT NULL,
  "roleId" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ShopItem_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ShopItem_guildId_name_key" ON "ShopItem"("guildId", "name");
CREATE INDEX IF NOT EXISTS "ShopItem_guildId_enabled_idx" ON "ShopItem"("guildId", "enabled");

CREATE TABLE IF NOT EXISTS "WalletTransaction" (
  "id" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "actorId" TEXT,
  "kind" TEXT NOT NULL,
  "amount" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WalletTransaction_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "WalletTransaction_guildId_userId_createdAt_idx" ON "WalletTransaction"("guildId", "userId", "createdAt");
