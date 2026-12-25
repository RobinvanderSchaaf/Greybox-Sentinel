import { ChatInputCommandInteraction, SlashCommandBuilder } from "discord.js";
import { claimCurrency, getOrCreateWallet } from "../utils/economy.js";

export const data = new SlashCommandBuilder().setName("work").setDescription("Do a job for a random Greybox Credits reward (one hour cooldown).");

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "This command can only be used in the server.", ephemeral: true });
    return;
  }
  const amount = Math.floor(Math.random() * 41) + 20;
  const claimed = await claimCurrency(interaction.guild.id, interaction.user.id, "WORK", amount);
  if (claimed) {
    await interaction.reply({ content: `🛠️ Shift complete — you earned **${amount} Greybox Credits**.` });
    return;
  }
  const wallet = await getOrCreateWallet(interaction.guild.id, interaction.user.id);
  const availableAt = new Date((wallet?.lastWorkAt?.getTime() ?? Date.now()) + 60 * 60 * 1000);
  await interaction.reply({ content: `You're off shift. Try again <t:${Math.floor(availableAt.getTime() / 1000)}:R>.`, ephemeral: true });
}
