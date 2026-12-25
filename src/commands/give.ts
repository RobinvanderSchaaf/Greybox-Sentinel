import { ChatInputCommandInteraction, SlashCommandBuilder } from "discord.js";
import { transferCurrency } from "../utils/economy.js";

export const data = new SlashCommandBuilder()
  .setName("give")
  .setDescription("Give Greybox Credits to another server member.")
  .addUserOption((option) => option.setName("member").setDescription("Who should receive the currency?").setRequired(true))
  .addIntegerOption((option) => option.setName("amount").setDescription("Amount to transfer.").setRequired(true).setMinValue(1).setMaxValue(100000));

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "This command can only be used in the server.", ephemeral: true });
    return;
  }
  const recipient = interaction.options.getUser("member", true);
  const amount = interaction.options.getInteger("amount", true);
  if (recipient.id === interaction.user.id || recipient.bot) {
    await interaction.reply({ content: "Choose another human member as the recipient.", ephemeral: true });
    return;
  }
  const member = await interaction.guild.members.fetch(recipient.id).catch(() => null);
  if (!member) {
    await interaction.reply({ content: "The recipient must be a member of this server.", ephemeral: true });
    return;
  }
  const transferred = await transferCurrency(interaction.guild.id, interaction.user.id, recipient.id, amount);
  if (!transferred) {
    await interaction.reply({ content: "You don't have enough Greybox Credits for that transfer.", ephemeral: true });
    return;
  }
  await interaction.reply({ content: `◈ You gave **${amount.toLocaleString()} Greybox Credits** to ${recipient}.`, allowedMentions: { users: [recipient.id] } });
}
