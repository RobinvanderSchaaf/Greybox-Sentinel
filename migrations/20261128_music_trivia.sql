CREATE TABLE IF NOT EXISTS "MusicQueueState" (
  "guildId" TEXT NOT NULL,
  "tracks" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MusicQueueState_pkey" PRIMARY KEY ("guildId")
);

CREATE TABLE IF NOT EXISTS "TriviaScore" (
  "id" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "points" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TriviaScore_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "TriviaScore_guildId_userId_key" ON "TriviaScore"("guildId", "userId");
CREATE INDEX IF NOT EXISTS "TriviaScore_guildId_points_idx" ON "TriviaScore"("guildId", "points");
