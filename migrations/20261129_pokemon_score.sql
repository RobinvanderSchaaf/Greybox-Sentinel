ALTER TABLE "GuildConfig"
  ADD COLUMN IF NOT EXISTS "pokemonScheduleEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "pokemonChannelId" TEXT,
  ADD COLUMN IF NOT EXISTS "pokemonIntervalMinutes" INTEGER NOT NULL DEFAULT 30;

CREATE TABLE IF NOT EXISTS "PokemonScore" (
  "id" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "correctGuesses" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PokemonScore_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "PokemonScore_guildId_userId_key" ON "PokemonScore"("guildId", "userId");
CREATE INDEX IF NOT EXISTS "PokemonScore_guildId_correctGuesses_idx" ON "PokemonScore"("guildId", "correctGuesses");
