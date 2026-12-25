import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ChatInputCommandInteraction,
  Client,
  EmbedBuilder,
  PermissionFlagsBits,
} from "discord.js";
import { db } from "../prisma/db.js";
import { safeErrorMessage } from "./errors.js";
import { toDatabaseDateTime, toJsDate } from "./timestamps.js";

function giveawayEmbed(prize: string, endAt: unknown, winners: number, entrants: number, ended = false, canceled = false): EmbedBuilder {
  const endSeconds = Math.floor(toJsDate(endAt).getTime() / 1000);
  return new EmbedBuilder()
    .setColor(ended ? 0x6b7280 : 0xc99a50)
    .setTitle(canceled ? "Giveaway canceled" : ended ? "🎉 Giveaway ended" : "🎉 Giveaway")
    .setDescription(`**Prize:** ${prize}\n**Winners:** ${winners}\n**Entries:** ${entrants}\n${canceled ? "**Status:** Canceled" : `**${ended ? "Ended" : "Ends"}:** <t:${endSeconds}:F> (<t:${endSeconds}:R>)`}`)
    .setFooter({ text: canceled ? "This giveaway was canceled." : ended ? "Thanks for entering!" : "Press Enter to join. Winners are drawn automatically." });
}

function entryButton(id: string): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`giveaway:enter:${id}`).setLabel("Enter giveaway").setEmoji("🎟️").setStyle(ButtonStyle.Primary),
  );
}

export async function createGiveaway(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild || !interaction.channel?.isSendable()) {
    await interaction.reply({ content: "Create giveaways in a server text channel.", ephemeral: true });
    return;
  }
  const prize = interaction.options.getString("prize", true).trim();
  const minutes = interaction.options.getInteger("duration-minutes", true);
  const winnerCount = interaction.options.getInteger("winners", true);
  const endAt = new Date(Date.now() + minutes * 60_000);
  const id = crypto.randomUUID();
  const message = await interaction.channel.send({
    embeds: [giveawayEmbed(prize, endAt, winnerCount, 0)],
    components: [entryButton(id)],
    allowedMentions: { parse: [] },
  });
  await db.orm.public.Giveaway.create({
    id, guildId: interaction.guild.id, channelId: interaction.channelId, messageId: message.id,
    prize, winnerCount, endAt: toDatabaseDateTime(endAt), createdBy: interaction.user.id,
  });
  await interaction.reply({ content: `Giveaway posted and will draw automatically. ID: \`${id}\``, ephemeral: true });
}

export async function handleGiveawayEntry(interaction: ButtonInteraction): Promise<void> {
  const id = interaction.customId.slice("giveaway:enter:".length);
  if (!interaction.guild) {
    await interaction.reply({ content: "This giveaway is only available in its server.", ephemeral: true });
    return;
  }
  const rows = await db.orm.public.Giveaway.where({ id, guildId: interaction.guild.id, status: "OPEN" }).all();
  const giveaway = rows[0];
  if (!giveaway || toJsDate(giveaway.endAt).getTime() <= Date.now()) {
    await interaction.reply({ content: "This giveaway has ended.", ephemeral: true });
    return;
  }
  const result = await db.runtime().execute(db.raw.sql`
    INSERT INTO "public"."GiveawayEntry" ("id", "giveawayId", "userId", "createdAt")
    VALUES (${crypto.randomUUID()}, ${id}, ${interaction.user.id}, NOW())
    ON CONFLICT ("giveawayId", "userId") DO NOTHING
  `.affectedCount().build());
  if (!result.affectedRows) {
    await interaction.reply({ content: "You're already entered in this giveaway.", ephemeral: true });
    return;
  }
  const entries = await db.orm.public.GiveawayEntry.where({ giveawayId: id }).all();
  await interaction.message.edit({ embeds: [giveawayEmbed(giveaway.prize, giveaway.endAt, giveaway.winnerCount, entries.length)], components: [entryButton(id)] }).catch(() => undefined);
  await interaction.reply({ content: "You're entered. Good luck!", ephemeral: true });
}

async function finalizeGiveaway(giveaway: {
  id: string; guildId: string; channelId: string; messageId: string; prize: string; winnerCount: number; endAt: unknown;
}, client: Client): Promise<boolean> {
  const claimed = await db.runtime().execute(db.raw.sql`
    UPDATE "public"."Giveaway" SET "status" = 'ENDED' WHERE "id" = ${giveaway.id} AND "status" = 'OPEN'
  `.affectedCount().build());
  if (!claimed.affectedRows) return false;

  const entries = await db.orm.public.GiveawayEntry.where({ giveawayId: giveaway.id }).all();
  const pool = [...entries];
  const winners: string[] = [];
  while (pool.length && winners.length < giveaway.winnerCount) {
    const index = Math.floor(Math.random() * pool.length);
    winners.push(pool.splice(index, 1)[0].userId);
  }
  for (const userId of winners) {
    await db.orm.public.GiveawayWinner.create({ id: crypto.randomUUID(), giveawayId: giveaway.id, userId });
  }
  const guild = client.guilds.cache.get(giveaway.guildId) ?? await client.guilds.fetch(giveaway.guildId).catch(() => null);
  const channel = guild?.channels.cache.get(giveaway.channelId) ?? await guild?.channels.fetch(giveaway.channelId).catch(() => null);
  if (!channel?.isTextBased() || !("messages" in channel)) return true;
  const message = await channel.messages.fetch(giveaway.messageId).catch(() => null);
  if (message) {
    await message.edit({ embeds: [giveawayEmbed(giveaway.prize, giveaway.endAt, giveaway.winnerCount, entries.length, true)], components: [] }).catch(() => undefined);
  }
  await channel.send({
    content: winners.length ? `🎉 Congratulations ${winners.map((id) => `<@${id}>`).join(", ")}! You won **${giveaway.prize}**.` : `No one entered the giveaway for **${giveaway.prize}**.`,
    allowedMentions: { users: winners },
  });
  return true;
}

export async function listOpenGiveaways(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageEvents)) {
    await interaction.reply({ content: "You need Manage Events to view active giveaways.", ephemeral: true });
    return;
  }
  const rows = await db.orm.public.Giveaway.where({ guildId: interaction.guild.id, status: "OPEN" }).all();
  const active = [...rows].sort((a, b) => toJsDate(a.endAt).getTime() - toJsDate(b.endAt).getTime());
  const embed = new EmbedBuilder().setColor(0x858b96).setTitle("Active giveaways")
    .setDescription(active.length ? active.slice(0, 20).map((item) => `**${item.prize}** · <#${item.channelId}> · ends <t:${Math.floor(toJsDate(item.endAt).getTime() / 1000)}:R>\nID: \`${item.id}\``).join("\n\n") : "There are no open giveaways.");
  await interaction.reply({ embeds: [embed], ephemeral: true });
}

export async function cancelGiveaway(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageEvents)) {
    await interaction.reply({ content: "You need Manage Events to cancel a giveaway.", ephemeral: true });
    return;
  }
  const id = interaction.options.getString("id", true).trim();
  const rows = await db.orm.public.Giveaway.where({ id, guildId: interaction.guild.id, status: "OPEN" }).all();
  const giveaway = rows[0];
  if (!giveaway) {
    await interaction.reply({ content: "I couldn't find an open giveaway with that ID in this server.", ephemeral: true });
    return;
  }
  const claim = await db.runtime().execute(db.raw.sql`UPDATE "public"."Giveaway" SET "status" = 'CANCELED' WHERE "id" = ${id} AND "status" = 'OPEN'`.affectedCount().build());
  if (!claim.affectedRows) {
    await interaction.reply({ content: "That giveaway has already ended or was canceled.", ephemeral: true });
    return;
  }
  const entries = await db.orm.public.GiveawayEntry.where({ giveawayId: id }).all();
  const channel = await interaction.guild.channels.fetch(giveaway.channelId).catch(() => null);
  if (channel?.isTextBased() && "messages" in channel) {
    const message = await channel.messages.fetch(giveaway.messageId).catch(() => null);
    await message?.edit({ embeds: [giveawayEmbed(giveaway.prize, giveaway.endAt, giveaway.winnerCount, entries.length, false, true)], components: [] }).catch(() => undefined);
    await channel.send(`The giveaway for **${giveaway.prize}** was canceled. No winner was drawn.`).catch(() => undefined);
  }
  await interaction.reply({ content: `Canceled the giveaway for **${giveaway.prize}**.`, ephemeral: true });
}

export async function rerollGiveaway(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageEvents)) {
    await interaction.reply({ content: "You need Manage Events to reroll a giveaway.", ephemeral: true });
    return;
  }
  const id = interaction.options.getString("id", true).trim();
  const rows = await db.orm.public.Giveaway.where({ id, guildId: interaction.guild.id, status: "ENDED" }).all();
  const giveaway = rows[0];
  if (!giveaway) {
    await interaction.reply({ content: "I couldn't find an ended giveaway with that ID in this server.", ephemeral: true });
    return;
  }
  const [entries, previousWinners] = await Promise.all([
    db.orm.public.GiveawayEntry.where({ giveawayId: id }).all(),
    db.orm.public.GiveawayWinner.where({ giveawayId: id }).all(),
  ]);
  const previous = new Set(previousWinners.map((winner) => winner.userId));
  const remaining = entries.filter((entry) => !previous.has(entry.userId));
  if (!remaining.length) {
    await interaction.reply({ content: "There are no eligible entries left to reroll.", ephemeral: true });
    return;
  }
  const winner = remaining[Math.floor(Math.random() * remaining.length)].userId;
  await db.orm.public.GiveawayWinner.create({ id: crypto.randomUUID(), giveawayId: id, userId: winner });
  const channel = await interaction.guild.channels.fetch(giveaway.channelId).catch(() => null);
  if (channel?.isTextBased() && "send" in channel) {
    await channel.send({ content: `🎉 Reroll winner for **${giveaway.prize}**: <@${winner}>!`, allowedMentions: { users: [winner] } });
  }
  await interaction.reply({ content: `Rerolled **${giveaway.prize}**. New winner: <@${winner}>.`, allowedMentions: { users: [winner] }, ephemeral: true });
}

export async function endGiveawayEarly(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageEvents)) {
    await interaction.reply({ content: "You need Manage Events to end a giveaway.", ephemeral: true });
    return;
  }
  const id = interaction.options.getString("id", true).trim();
  const rows = await db.orm.public.Giveaway.where({ id, guildId: interaction.guild.id, status: "OPEN" }).all();
  const giveaway = rows[0];
  if (!giveaway) {
    await interaction.reply({ content: "I couldn't find an open giveaway with that ID in this server.", ephemeral: true });
    return;
  }
  const ended = await finalizeGiveaway(giveaway, interaction.client);
  await interaction.reply({ content: ended ? `Giveaway for **${giveaway.prize}** ended and winners were drawn.` : "That giveaway has already ended.", ephemeral: true });
}

export async function getActiveGiveaways(guildId: string) {
  const items = await db.orm.public.Giveaway.where({ guildId, status: "OPEN" }).all();
  return Promise.all([...items].sort((a, b) => toJsDate(a.endAt).getTime() - toJsDate(b.endAt).getTime()).map(async (item) => ({
    ...item,
    endAt: toJsDate(item.endAt).toISOString(),
    entries: (await db.orm.public.GiveawayEntry.where({ giveawayId: item.id }).all()).length,
  })));
}

export async function manageGiveaway(guildId: string, id: string, action: "end" | "cancel" | "reroll", client: Client): Promise<string> {
  const state = action === "reroll" ? "ENDED" : "OPEN";
  const rows = await db.orm.public.Giveaway.where({ id, guildId, status: state }).all();
  const giveaway = rows[0];
  if (!giveaway) throw new Error(action === "reroll" ? "Ended giveaway not found." : "Open giveaway not found.");
  if (action === "end") {
    if (!await finalizeGiveaway(giveaway, client)) throw new Error("Giveaway already ended.");
    return `Ended giveaway for ${giveaway.prize}.`;
  }
  if (action === "cancel") {
    const result = await db.runtime().execute(db.raw.sql`UPDATE "public"."Giveaway" SET "status" = 'CANCELED' WHERE "id" = ${id} AND "guildId" = ${guildId} AND "status" = 'OPEN'`.affectedCount().build());
    if (!result.affectedRows) throw new Error("Giveaway already ended.");
    const count = (await db.orm.public.GiveawayEntry.where({ giveawayId: id }).all()).length;
    const guild = client.guilds.cache.get(guildId) ?? await client.guilds.fetch(guildId).catch(() => null);
    const channel = guild?.channels.cache.get(giveaway.channelId) ?? await guild?.channels.fetch(giveaway.channelId).catch(() => null);
    if (channel?.isTextBased() && "messages" in channel) {
      const message = await channel.messages.fetch(giveaway.messageId).catch(() => null);
      await message?.edit({ embeds: [giveawayEmbed(giveaway.prize, giveaway.endAt, giveaway.winnerCount, count, false, true)], components: [] }).catch(() => undefined);
      await channel.send(`The giveaway for **${giveaway.prize}** was canceled. No winner was drawn.`).catch(() => undefined);
    }
    return `Canceled giveaway for ${giveaway.prize}.`;
  }
  const [entries, previousWinners] = await Promise.all([
    db.orm.public.GiveawayEntry.where({ giveawayId: id }).all(),
    db.orm.public.GiveawayWinner.where({ giveawayId: id }).all(),
  ]);
  const previous = new Set(previousWinners.map((winner) => winner.userId));
  const remaining = entries.filter((entry) => !previous.has(entry.userId));
  if (!remaining.length) throw new Error("There are no eligible entries left to reroll.");
  const winner = remaining[Math.floor(Math.random() * remaining.length)].userId;
  await db.orm.public.GiveawayWinner.create({ id: crypto.randomUUID(), giveawayId: id, userId: winner });
  const guild = client.guilds.cache.get(guildId) ?? await client.guilds.fetch(guildId).catch(() => null);
  const channel = guild?.channels.cache.get(giveaway.channelId) ?? await guild?.channels.fetch(giveaway.channelId).catch(() => null);
  if (channel?.isTextBased() && "send" in channel) await channel.send({ content: `🎉 Reroll winner for **${giveaway.prize}**: <@${winner}>!`, allowedMentions: { users: [winner] } });
  return `Rerolled ${giveaway.prize}; new winner is <@${winner}>.`;
}

let schedulerStarted = false;
let schedulerRunning = false;

export function startGiveawayScheduler(client: Client): void {
  if (schedulerStarted) return;
  schedulerStarted = true;
  const finalizeDueGiveaways = async () => {
    if (schedulerRunning) return;
    schedulerRunning = true;
    try {
      const open = await db.orm.public.Giveaway.where({ status: "OPEN" }).all();
      for (const giveaway of open) {
        if (toJsDate(giveaway.endAt).getTime() > Date.now()) continue;
        await finalizeGiveaway(giveaway, client);
      }
    } catch (error) {
      console.error(`❌ Giveaway scheduler failed: ${safeErrorMessage(error)}`);
    } finally {
      schedulerRunning = false;
    }
  };
  void finalizeDueGiveaways();
  setInterval(() => void finalizeDueGiveaways(), 30_000).unref();
}
