import { ChatInputCommandInteraction, EmbedBuilder, SlashCommandBuilder } from "discord.js";
import { getGuildXPLeaderboard, getUserXP, xpForNextLevel } from "../utils/xp.js";

export const data = new SlashCommandBuilder()
  .setName("rank")
  .setDescription("View your current level and XP.")
  .addUserOption((option) => option
    .setName("member")
    .setDescription("View another member's rank."));

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  const guild = interaction.guild;
  if (!guild) {
    await interaction.reply({ content: "This command can only be used in the server.", ephemeral: true });
    return;
  }

  const selectedUser = interaction.options.getUser("member") ?? interaction.user;
  const member = await guild.members.fetch(selectedUser.id).catch(() => null);
  if (!member) {
    await interaction.reply({ content: "That user is not currently a member of this server.", ephemeral: true });
    return;
  }

  const [record, records] = await Promise.all([
    getUserXP(guild.id, selectedUser.id),
    getGuildXPLeaderboard(guild.id),
  ]);
  const currentXP = record?.xp ?? 0;
  const level = record?.level ?? 0;
  const requiredXP = xpForNextLevel(level);
  const progress = Math.min(1, currentXP / requiredXP);
  const filled = Math.round(progress * 12);
  const bar = `${"▰".repeat(filled)}${"▱".repeat(12 - filled)}`;
  const activeRecords = records.filter((row) => guild.members.cache.has(row.userId));
  const rank = activeRecords.findIndex((row) => row.userId === selectedUser.id);

  const embed = new EmbedBuilder()
    .setColor(0x8b5cf6)
    .setAuthor({ name: `${member.displayName}'s Rank`, iconURL: selectedUser.displayAvatarURL() })
    .setThumbnail(selectedUser.displayAvatarURL({ size: 256 }))
    .addFields(
      { name: "Level", value: `${level}`, inline: true },
      { name: "Current XP", value: `${currentXP} / ${requiredXP}`, inline: true },
      { name: "Server Rank", value: rank >= 0 ? `#${rank + 1}` : "Unranked", inline: true },
      { name: "Progress to next level", value: `${bar}  ${Math.floor(progress * 100)}%`, inline: false },
    )
    .setFooter({ text: "Earn XP from eligible chat. The server's XP settings may vary." })
    .setTimestamp();

  await interaction.reply({ embeds: [embed] });
}
