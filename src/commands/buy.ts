import { ChatInputCommandInteraction, SlashCommandBuilder } from "discord.js";
import { purchaseRole } from "../utils/economy.js";

export const data = new SlashCommandBuilder()
  .setName("buy")
  .setDescription("Purchase a role reward from the Greybox Credits shop.")
  .addStringOption((option) => option.setName("item").setDescription("Item name from /shop list.").setRequired(true).setMaxLength(40));

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "Purchases can only be made in the server.", ephemeral: true });
    return;
  }
  const member = await interaction.guild.members.fetch(interaction.user.id);
  try {
    const result = await purchaseRole(interaction.guild, member, interaction.options.getString("item", true).trim());
    await interaction.reply({ content: `${result.message} Your balance is now **${result.balance.toLocaleString()} Greybox Credits**.`, allowedMentions: { parse: [] } });
  } catch (error) {
    await interaction.reply({ content: error instanceof Error ? error.message : "Purchase failed.", ephemeral: true });
  }
}
