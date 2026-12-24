// Keep this starter list private to the bot. Server-specific terms are configurable
// in dashboard settings; messages and matched terms are never copied to logs.
import { getCachedGuildConfig } from "./guild-config.js";
const DEFAULT_BLOCKED_TERMS = [
  "nigger", "nigga", "niggers", "niggas",
  "faggot", "fag", "faggots", "tranny",
  "retard", "retarded", "kike", "chink", "spic", "wetback",
  "coon", "beaner", "dyke", "gook", "cracker",
  "fuck", "fucking", "motherfucker", "shit", "bitch", "cunt",
];

function normalizeForMatching(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[013457@$!]/g, (character) => ({
      "0": "o",
      "1": "i",
      "3": "e",
      "4": "a",
      "5": "s",
      "7": "t",
      "@": "a",
      "$": "s",
      "!": "i",
    })[character] ?? character);
}

function termPattern(term: string): RegExp | null {
  const normalized = normalizeForMatching(term);
  const lettersAndDigits = [...normalized].filter((character) =>
    /[\p{L}\p{N}]/u.test(character),
  );
  if (lettersAndDigits.length < 2) return null;

  // Allow punctuation, spaces, or symbols between letters so simple obfuscation
  // does not bypass the filter, while keeping whole-word boundaries.
  const body = lettersAndDigits
    .map((character) => character.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("[^\\p{L}\\p{N}]*");
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${body}(?=$|[^\\p{L}\\p{N}])`, "iu");
}

const blockedTermPatterns = [...DEFAULT_BLOCKED_TERMS]
  .map(termPattern)
  .filter((pattern): pattern is RegExp => pattern !== null);

export function containsBlockedTerm(content: string, guildId?: string): boolean {
  const normalized = normalizeForMatching(content);
  const customPatterns = (guildId ? getCachedGuildConfig(guildId)?.customBlockedTerms ?? [] : [])
    .map(termPattern)
    .filter((pattern): pattern is RegExp => pattern !== null);
  return [...blockedTermPatterns, ...customPatterns].some((pattern) => pattern.test(normalized));
}
