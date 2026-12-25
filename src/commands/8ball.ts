import { ChatInputCommandInteraction, SlashCommandBuilder } from "discord.js";

const answers = [
  "Absolutely.", "Looks good to me.", "Yes — go for it.", "The odds are in your favor.",
  "Ask again in a bit.", "Hard to tell right now.", "I wouldn't count on it.", "Probably not.", "Nope.",
];

export const data = new SlashCommandBuilder()
  .setName("8ball")
  .setDescription("Ask Greybox Sentinel a question and get a random answer.")
  .addStringOption((option) => option.setName("question").setDescription("What do you want to ask?").setRequired(true).setMaxLength(300));

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  const question = interaction.options.getString("question", true);
  const answer = answers[Math.floor(Math.random() * answers.length)];
  await interaction.reply({ content: `🎱 **${question}**\n${answer}`, allowedMentions: { parse: [] } });
}
