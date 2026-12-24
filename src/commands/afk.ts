import { ChatInputCommandInteraction, Message, SlashCommandBuilder } from "discord.js";
import { containsBlockedTerm } from "../utils/content-filter.js";

type AfkEntry = { reason: string; since: number };
const afkUsers = new Map<string, AfkEntry>();
const mentionNotices = new Map<string, number>();

export const data = new SlashCommandBuilder()
  .setName("afk")
  .setDescription("Set your AFK status; use it again to clear it.")
  .addStringOption((option) => option.setName("reason").setDescription("Optional reason for being away.").setMaxLength(120));

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "AFK status is only available in a server.", ephemeral: true });
    return;
  }
  const key = `${interaction.guild.id}:${interaction.user.id}`;
  const current = afkUsers.get(key);
  if (current) {
    afkUsers.delete(key);
    await interaction.reply({ content: `Welcome back! Your AFK status (${current.reason}) has been cleared.` });
    return;
  }
  const reason = interaction.options.getString("reason")?.trim() || "AFK";
  if (containsBlockedTerm(reason, interaction.guild.id)) {
    await interaction.reply({ content: "Please remove prohibited language from your AFK reason.", ephemeral: true });
    return;
  }
  afkUsers.set(key, { reason, since: Date.now() });
  await interaction.reply({ content: `💤 You're marked AFK: ${reason}`, allowedMentions: { parse: [] } });
}

export async function handleAfkMessage(message: Message): Promise<void> {
  if (!message.guild || message.author.bot) return;
  const key = `${message.guild.id}:${message.author.id}`;
  const ownStatus = afkUsers.get(key);
  if (ownStatus) {
    afkUsers.delete(key);
    const durationMinutes = Math.max(1, Math.floor((Date.now() - ownStatus.since) / 60_000));
    await message.reply({ content: `Welcome back, ${message.author.username}! You were AFK for ${durationMinutes} minute(s).`, allowedMentions: { parse: [] } }).catch(() => undefined);
  }
  for (const user of message.mentions.users.values()) {
    if (user.id === message.author.id) continue;
    const targetKey = `${message.guild.id}:${user.id}`;
    const status = afkUsers.get(targetKey);
    if (!status) continue;
    const previousNotice = mentionNotices.get(`${targetKey}:${message.author.id}`) ?? 0;
    if (Date.now() - previousNotice < 30_000) continue;
    mentionNotices.set(`${targetKey}:${message.author.id}`, Date.now());
    await message.reply({ content: `💤 **${user.username}** is AFK: ${status.reason}`, allowedMentions: { parse: [] } }).catch(() => undefined);
  }
}
