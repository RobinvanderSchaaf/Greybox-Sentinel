CREATE TABLE IF NOT EXISTS "Suggestion" (
  "id" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "authorId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "channelId" TEXT,
  "messageId" TEXT,
  "reviewedBy" TEXT,
  "reviewNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Suggestion_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "Suggestion_messageId_key" ON "Suggestion"("messageId");
CREATE INDEX IF NOT EXISTS "Suggestion_guildId_status_createdAt_idx" ON "Suggestion"("guildId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "Suggestion_guildId_authorId_idx" ON "Suggestion"("guildId", "authorId");

CREATE TABLE IF NOT EXISTS "SuggestionVote" (
  "id" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "suggestionId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "value" INTEGER NOT NULL CHECK ("value" IN (-1, 0, 1)),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SuggestionVote_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SuggestionVote_suggestionId_fkey" FOREIGN KEY ("suggestionId") REFERENCES "Suggestion"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "SuggestionVote_suggestionId_userId_key" ON "SuggestionVote"("suggestionId", "userId");
CREATE INDEX IF NOT EXISTS "SuggestionVote_suggestionId_value_idx" ON "SuggestionVote"("suggestionId", "value");
CREATE INDEX IF NOT EXISTS "SuggestionVote_guildId_suggestionId_idx" ON "SuggestionVote"("guildId", "suggestionId");
