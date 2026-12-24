import { ChatInputCommandInteraction, SlashCommandBuilder } from "discord.js";

export const data = new SlashCommandBuilder().setName("coinflip").setDescription("Flip a coin.");

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  await interaction.reply({ content: Math.random() < 0.5 ? "🪙 Heads!" : "🪙 Tails!" });
}
