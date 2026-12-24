import {
  ButtonInteraction,
  ChannelType,
  Client,
  ComponentType,
  Guild,
  ModalSubmitInteraction,
} from "discord.js";
import { Temporal } from "@js-temporal/polyfill";
import { db } from "../prisma/db.js";
import { getOrCreateGuildConfig } from "./guild-config.js";
import { consumeRateLimit } from "./rate-limit.js";
import { suggestionButtons, suggestionEmbed, suggestionPanel } from "./suggestion-ui.js";
import { containsBlockedTerm } from "./content-filter.js";

export type SuggestionStatus = "OPEN" | "PLANNED" | "ACCEPTED" | "DECLINED";

function dateMillis(value: unknown): number {
  const raw = value instanceof Date ? value.toISOString() : String(value);
  const text = raw.replace(/(\.\d{3})\d+(?=Z|[+-]\d{2}:\d{2}|$)/i, "$1");
  const normalized = /(?:Z|[+-]\d{2}:\d{2})$/i.test(text) ? text : `${text}Z`;
  return Date.parse(normalized);
}

export function suggestionDateIso(value: unknown): string {
  const raw = value instanceof Date ? value.toISOString() : String(value);
  const text = raw.replace(/(\.\d{3})\d+(?=Z|[+-]\d{2}:\d{2}|$)/i, "$1");
  const normalized = /(?:Z|[+-]\d{2}:\d{2})$/i.test(text) ? text : `${text}Z`;
  const date = new Date(normalized);
  return Number.isNaN(date.valueOf()) ? new Date(0).toISOString() : date.toISOString();
}

type SuggestionRecord = {
  id: string;
  guildId: string;
  authorId: string;
  title: string;
  description: string;
  status: string;
  channelId: string | null;
  messageId: string | null;
  reviewedBy: string | null;
  reviewNote: string | null;
  createdAt: unknown;
  updatedAt: unknown;
};

type VoteRecord = { id: string; guildId: string; suggestionId: string; userId: string; value: number };

async function getVoteCounts(suggestionId: string): Promise<{ upvotes: number; downvotes: number }> {
  const votes = await db.orm.public.SuggestionVote.where({ suggestionId }).all() as VoteRecord[];
  return {
    upvotes: votes.filter((vote) => vote.value > 0).length,
    downvotes: votes.filter((vote) => vote.value < 0).length,
  };
}

export async function ensureSuggestionPanel(guild: Guild): Promise<void> {
  const config = await getOrCreateGuildConfig(guild.id);
  if (!config.suggestionsEnabled) return;
  const channelId = config.suggestionsChannelId;
  if (!channelId) return;
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel || channel.type !== ChannelType.GuildText) return;
  try {
    const recent = await channel.messages.fetch({ limit: 50 });
    const botId = guild.client.user?.id;
    const existing = recent.find((message) =>
      message.author.id === botId && message.components.some((row) =>
        row.type === ComponentType.ActionRow && row.components.some((component) => "customId" in component && component.customId === "suggestion:open"),
      ),
    );
    if (existing) await existing.edit(suggestionPanel());
    else await channel.send(suggestionPanel());
  } catch (error) {
    console.error(`❌ Suggestions: couldn't post the panel in #${channel.name}. Check View Channel, Read Message History, Send Messages, and Embed Links permissions.`, error);
  }
}

async function getSuggestion(id: string): Promise<SuggestionRecord | undefined> {
  const rows = await db.orm.public.Suggestion.where({ id }).all();
  return rows[0] as SuggestionRecord | undefined;
}

async function refreshSuggestionPost(client: Client, suggestion: SuggestionRecord): Promise<void> {
  if (!suggestion.channelId || !suggestion.messageId) return;
  const channel = await client.channels.fetch(suggestion.channelId).catch(() => null);
  if (!channel?.isTextBased() || !channel.isSendable()) return;
  const message = await channel.messages.fetch(suggestion.messageId).catch(() => null);
  if (!message) return;
  const counts = await getVoteCounts(suggestion.id);
  const isClosed = suggestion.status === "ACCEPTED" || suggestion.status === "DECLINED";
  await message.edit({
    embeds: [suggestionEmbed({ ...suggestion, ...counts })],
    components: isClosed ? [] : [suggestionButtons()],
    allowedMentions: { parse: [] },
  });
}

export async function createSuggestion(
  client: Client,
  guildId: string,
  authorId: string,
  title: string,
  description: string,
): Promise<void> {
  const config = await getOrCreateGuildConfig(guildId);
  if (!config.suggestionsEnabled) throw new Error("Suggestions are disabled in this server's dashboard settings.");
  const channelId = config.suggestionsChannelId;
  if (!channelId) throw new Error("SUGGESTIONS_CHANNEL_ID is not configured.");
  const channel = await client.channels.fetch(channelId);
  if (!channel?.isTextBased() || !channel.isSendable()) throw new Error("The configured suggestions channel is unavailable.");
  if ("guildId" in channel && channel.guildId !== guildId) throw new Error("The suggestions channel must belong to this server.");

  const record = await db.orm.public.Suggestion.create({
    guildId,
    authorId,
    title: title.trim(),
    description: description.trim(),
    status: "OPEN",
    channelId,
  }) as SuggestionRecord;

  try {
    const message = await channel.send({
      embeds: [suggestionEmbed({ ...record, upvotes: 0, downvotes: 0 })],
      components: [suggestionButtons()],
      allowedMentions: { parse: [] },
    });
    await db.orm.public.Suggestion.where({ id: record.id }).update({ messageId: message.id, updatedAt: Temporal.Now.plainDateTimeISO("UTC") });
  } catch (error) {
    console.error(`❌ Suggestion ${record.id} was saved but could not be posted:`, error);
    throw new Error("Your suggestion was saved, but I couldn't post it in #suggestions. Please tell staff.");
  }
}

export async function handleSuggestionModal(interaction: ModalSubmitInteraction, client: Client): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "This can only be used in the server.", ephemeral: true });
    return;
  }
  const rate = consumeRateLimit(`suggestion:create:${interaction.guild.id}:${interaction.user.id}`, 3, 10 * 60 * 1000);
  if (!rate.allowed) {
    await interaction.reply({ content: "⏳ You have submitted suggestions too quickly. Try again later.", ephemeral: true });
    return;
  }
  const title = interaction.fields.getTextInputValue("title").trim();
  const description = interaction.fields.getTextInputValue("description").trim();
  if (containsBlockedTerm(title, interaction.guild.id) || containsBlockedTerm(description, interaction.guild.id)) {
    await interaction.reply({ content: "❌ Please remove prohibited language before submitting your suggestion.", ephemeral: true });
    return;
  }
  await interaction.deferReply({ ephemeral: true });
  try {
    await createSuggestion(client, interaction.guild.id, interaction.user.id, title, description);
    await interaction.editReply("✅ Your suggestion has been added to #suggestions.");
  } catch (error) {
    const message = error instanceof Error ? error.message : "Something went wrong saving your suggestion.";
    await interaction.editReply(`❌ ${message}`);
  }
}

export async function handleSuggestionVote(interaction: ButtonInteraction): Promise<void> {
  if (!interaction.guildId || !interaction.message) {
    await interaction.reply({ content: "This suggestion vote is unavailable.", ephemeral: true });
    return;
  }
  const rate = consumeRateLimit(`suggestion:vote:${interaction.guildId}:${interaction.user.id}`, 30, 60_000);
  if (!rate.allowed) {
    await interaction.reply({ content: "⏳ You're voting too quickly. Try again in a moment.", ephemeral: true });
    return;
  }
  await interaction.deferUpdate();
  const rows = await db.orm.public.Suggestion.where({ messageId: interaction.message.id, guildId: interaction.guildId }).all();
  const suggestion = rows[0] as SuggestionRecord | undefined;
  if (!suggestion || suggestion.status === "ACCEPTED" || suggestion.status === "DECLINED") {
    await interaction.followUp({ content: "This suggestion is closed for voting.", ephemeral: true });
    return;
  }
  const value = interaction.customId === "suggestion:vote:up" ? 1 : -1;
  const previousRows = await db.orm.public.SuggestionVote.where({ suggestionId: suggestion.id, userId: interaction.user.id }).all();
  const previous = previousRows[0] as VoteRecord | undefined;
  if (previous) {
    await db.orm.public.SuggestionVote.where({ id: previous.id }).update({ value: previous.value === value ? 0 : value, updatedAt: Temporal.Now.plainDateTimeISO("UTC") });
  } else {
    await db.orm.public.SuggestionVote.create({ guildId: interaction.guildId, suggestionId: suggestion.id, userId: interaction.user.id, value });
  }
  const counts = await getVoteCounts(suggestion.id);
  await interaction.editReply({
    embeds: [suggestionEmbed({ ...suggestion, ...counts })],
    components: [suggestionButtons()],
    allowedMentions: { parse: [] },
  });
}

export async function listSuggestions(guildId: string): Promise<Array<SuggestionRecord & { upvotes: number; downvotes: number }>> {
  const rows = await db.orm.public.Suggestion.where({ guildId }).all() as SuggestionRecord[];
  const sorted = rows.sort((a, b) => dateMillis(b.createdAt) - dateMillis(a.createdAt));
  const votes = await db.orm.public.SuggestionVote.where({ guildId }).all() as VoteRecord[];
  return sorted.map((row) => {
    const relevant = votes.filter((vote) => vote.suggestionId === row.id);
    return { ...row, upvotes: relevant.filter((vote) => vote.value > 0).length, downvotes: relevant.filter((vote) => vote.value < 0).length };
  });
}

export async function updateSuggestionStatus(
  client: Client,
  guildId: string,
  suggestionId: string,
  status: SuggestionStatus,
  reviewerId: string,
  reviewNote: string | null,
): Promise<SuggestionRecord> {
  const suggestion = await getSuggestion(suggestionId);
  if (!suggestion || suggestion.guildId !== guildId) throw new Error("Suggestion not found.");
  const updatedAt = Temporal.Now.plainDateTimeISO("UTC");
  await db.orm.public.Suggestion.where({ id: suggestionId }).update({ status, reviewedBy: reviewerId, reviewNote, updatedAt });
  const updated = { ...suggestion, status, reviewedBy: reviewerId, reviewNote, updatedAt };
  await refreshSuggestionPost(client, updated);
  return updated;
}
