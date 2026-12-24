import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ChatInputCommandInteraction,
  EmbedBuilder,
} from "discord.js";
import { db } from "../prisma/db.js";
import { toDatabaseDateTime, toJsDate } from "./timestamps.js";

function eventEmbed(event: { title: string; description: string; startAt: unknown }, attendees: number): EmbedBuilder {
  const startAt = toJsDate(event.startAt);
  return new EmbedBuilder()
    .setColor(0x8b5cf6)
    .setTitle(`📅 ${event.title}`)
    .setDescription(`${event.description}\n\n**Starts:** <t:${Math.floor(startAt.getTime() / 1000)}:F> (<t:${Math.floor(startAt.getTime() / 1000)}:R>)\n**Going:** ${attendees}`)
    .setFooter({ text: "Tap RSVP to let the community know you're coming." });
}

function eventButtons(id: string): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`event:rsvp:${id}`).setLabel("I'm going").setEmoji("🎟️").setStyle(ButtonStyle.Success),
  );
}

export async function createCommunityEvent(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild || !interaction.channel?.isSendable()) {
    await interaction.reply({ content: "Create events in a server text channel.", ephemeral: true });
    return;
  }
  const title = interaction.options.getString("title", true).trim();
  const description = interaction.options.getString("description", true).trim();
  const hours = interaction.options.getInteger("hours-from-now", true);
  const startAt = new Date(Date.now() + hours * 60 * 60 * 1000);
  const id = crypto.randomUUID();
  const message = await interaction.channel.send({
    embeds: [eventEmbed({ title, description, startAt }, 0)],
    components: [eventButtons(id)],
    allowedMentions: { parse: [] },
  });
  await db.orm.public.CommunityEvent.create({
    id, guildId: interaction.guild.id, channelId: interaction.channelId, messageId: message.id,
    title, description, startAt: toDatabaseDateTime(startAt), createdBy: interaction.user.id,
  });
  await interaction.reply({ content: `Event posted. Members can RSVP on the post. Event ID: \`${id}\``, ephemeral: true });
}

export async function handleEventRSVP(interaction: ButtonInteraction): Promise<void> {
  const id = interaction.customId.slice("event:rsvp:".length);
  if (!interaction.guild) {
    await interaction.reply({ content: "This RSVP button only works in the event's server.", ephemeral: true });
    return;
  }
  const rows = await db.orm.public.CommunityEvent.where({ id, guildId: interaction.guild.id }).all();
  const event = rows[0];
  if (!event) {
    await interaction.reply({ content: "This event is no longer available.", ephemeral: true });
    return;
  }
  const existing = await db.orm.public.EventRSVP.where({ eventId: id, userId: interaction.user.id }).all();
  if (existing.length) {
    await db.runtime().execute(db.raw.sql`DELETE FROM "public"."EventRSVP" WHERE "eventId" = ${id} AND "userId" = ${interaction.user.id}`.affectedCount().build());
  } else {
    await db.runtime().execute(db.raw.sql`
      INSERT INTO "public"."EventRSVP" ("id", "eventId", "userId", "createdAt")
      VALUES (${crypto.randomUUID()}, ${id}, ${interaction.user.id}, NOW())
      ON CONFLICT ("eventId", "userId") DO NOTHING
    `.affectedCount().build());
  }
  const updated = await db.orm.public.EventRSVP.where({ eventId: id }).all();
  await interaction.message.edit({ embeds: [eventEmbed(event, updated.length)], components: [eventButtons(id)] }).catch(() => undefined);
  await interaction.reply({ content: existing.length ? "RSVP removed." : "You're on the RSVP list!", ephemeral: true });
}

export async function cancelCommunityEvent(client: import("discord.js").Client, guildId: string, id: string): Promise<void> {
  const rows = await db.orm.public.CommunityEvent.where({ id, guildId, status: "SCHEDULED" }).all();
  const event = rows[0];
  if (!event) throw new Error("Scheduled event not found.");
  await db.orm.public.CommunityEvent.where({ id, guildId, status: "SCHEDULED" }).update({ status: "CANCELED" });
  const guild = client.guilds.cache.get(guildId) ?? await client.guilds.fetch(guildId).catch(() => null);
  const channel = guild?.channels.cache.get(event.channelId) ?? await guild?.channels.fetch(event.channelId).catch(() => null);
  if (channel?.isTextBased() && "messages" in channel) {
    const message = await channel.messages.fetch(event.messageId).catch(() => null);
    if (message) {
      const embed = EmbedBuilder.from(message.embeds[0] ?? new EmbedBuilder()).setColor(0x6b7280).setTitle(`❌ Canceled: ${event.title}`).setFooter({ text: "This event was canceled by staff." });
      await message.edit({ embeds: [embed], components: [] }).catch(() => undefined);
    }
  }
}
