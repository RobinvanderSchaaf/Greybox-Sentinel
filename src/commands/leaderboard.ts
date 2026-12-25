import { ChatInputCommandInteraction, EmbedBuilder, SlashCommandBuilder } from "discord.js";
import { getGuildXPLeaderboard } from "../utils/xp.js";

export const data = new SlashCommandBuilder()
  .setName("leaderboard")
  .setDescription("Show the server's top members by level and XP.");

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  const guild = interaction.guild;
  if (!guild) {
    await interaction.reply({ content: "This command can only be used in the server.", ephemeral: true });
    return;
  }

  const records = await getGuildXPLeaderboard(guild.id);
  const activeRecords = records.filter((record) => guild.members.cache.has(record.userId));
  if (!activeRecords.length) {
    await interaction.reply({ content: "No XP has been earned yet. Chat in the server to start the leaderboard!" });
    return;
  }

  const lines = activeRecords.slice(0, 10).map((record, index) => {
    const member = guild.members.cache.get(record.userId);
    const name = member?.displayName ?? member?.user.username ?? `Member ${record.userId}`;
    return `**${index + 1}.** ${name} — **Level ${record.level}** · ${record.xp} XP`;
  });
  const embed = new EmbedBuilder()
    .setColor(0x858b96)
    .setTitle("⭐ Greybox Sentinel XP Leaderboard")
    .setDescription(lines.join("\n"))
    .setFooter({ text: `Showing top ${Math.min(10, activeRecords.length)} of ${activeRecords.length} ranked members · Level first, then XP` })
    .setTimestamp();

  await interaction.reply({ embeds: [embed], allowedMentions: { parse: [] } });
}
