import { ChatInputCommandInteraction, SlashCommandBuilder } from "discord.js";

export const data = new SlashCommandBuilder()
  .setName("choose")
  .setDescription("Let Greybox Sentinel choose between options.")
  .addStringOption((option) => option.setName("option1").setDescription("First option.").setRequired(true).setMaxLength(100))
  .addStringOption((option) => option.setName("option2").setDescription("Second option.").setRequired(true).setMaxLength(100))
  .addStringOption((option) => option.setName("option3").setDescription("Third option.").setMaxLength(100))
  .addStringOption((option) => option.setName("option4").setDescription("Fourth option.").setMaxLength(100));

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  const options = [1, 2, 3, 4].map((number) => interaction.options.getString(`option${number}`)).filter((value): value is string => Boolean(value?.trim())).map((value) => value.trim());
  const choice = options[Math.floor(Math.random() * options.length)];
  await interaction.reply({ content: `🤔 I choose: **${choice}**`, allowedMentions: { parse: [] } });
}
