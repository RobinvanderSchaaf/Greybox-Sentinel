import { ChatInputCommandInteraction, SlashCommandBuilder } from "discord.js";
import { claimCurrency, getOrCreateWallet } from "../utils/economy.js";

const DAILY_AMOUNT = 100;

export const data = new SlashCommandBuilder().setName("daily").setDescription("Claim your daily Greybox Credits reward.");

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "This command can only be used in the server.", ephemeral: true });
    return;
  }
  const claimed = await claimCurrency(interaction.guild.id, interaction.user.id, "DAILY", DAILY_AMOUNT);
  if (claimed) {
    await interaction.reply({ content: `🌙 Daily claimed: **${DAILY_AMOUNT} Greybox Credits** added to your balance.` });
    return;
  }
  const wallet = await getOrCreateWallet(interaction.guild.id, interaction.user.id);
  const availableAt = new Date((wallet?.lastDailyAt?.getTime() ?? Date.now()) + 24 * 60 * 60 * 1000);
  await interaction.reply({ content: `You've already claimed today. Your next daily is available <t:${Math.floor(availableAt.getTime() / 1000)}:R>.`, ephemeral: true });
}
