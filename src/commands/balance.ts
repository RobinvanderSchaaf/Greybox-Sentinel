import { ChatInputCommandInteraction, EmbedBuilder, SlashCommandBuilder } from "discord.js";
import { getOrCreateWallet } from "../utils/economy.js";

export const data = new SlashCommandBuilder()
  .setName("balance")
  .setDescription("Check your Greybox Credits balance.")
  .addUserOption((option) => option.setName("member").setDescription("View another member's balance."));

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "This command can only be used in the server.", ephemeral: true });
    return;
  }
  const user = interaction.options.getUser("member") ?? interaction.user;
  const wallet = await getOrCreateWallet(interaction.guild.id, user.id);
  const embed = new EmbedBuilder().setColor(0x858b96).setAuthor({ name: `${user.username}'s Greybox Credits balance`, iconURL: user.displayAvatarURL() }).setDescription(`◈ **${(wallet?.balance ?? 0).toLocaleString()} Greybox Credits**`).setTimestamp();
  await interaction.reply({ embeds: [embed] });
}
