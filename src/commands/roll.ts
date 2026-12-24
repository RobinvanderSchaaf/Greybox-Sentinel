import { ChatInputCommandInteraction, SlashCommandBuilder } from "discord.js";

export const data = new SlashCommandBuilder()
  .setName("roll")
  .setDescription("Roll a die.")
  .addIntegerOption((option) => option.setName("sides").setDescription("Number of sides (default 6).").setMinValue(2).setMaxValue(1000));

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  const sides = interaction.options.getInteger("sides") ?? 6;
  await interaction.reply({ content: `🎲 You rolled **${Math.floor(Math.random() * sides) + 1}** (d${sides}).` });
}
