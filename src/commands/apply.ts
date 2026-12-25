import { ChatInputCommandInteraction, ModalBuilder, SlashCommandBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder } from "discord.js";

export const data = new SlashCommandBuilder()
  .setName("apply")
  .setDescription("Submit an application to join the Greybox Sentinel staff team.");

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "Applications can only be submitted in the server.", ephemeral: true });
    return;
  }
  const modal = new ModalBuilder()
    .setCustomId("application:submit")
    .setTitle("Greybox Sentinel staff application")
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("experience").setLabel("Your community or moderation experience").setStyle(TextInputStyle.Paragraph).setMinLength(20).setMaxLength(900).setRequired(true)),
      new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("motivation").setLabel("Why do you want to join the staff team?").setStyle(TextInputStyle.Paragraph).setMinLength(20).setMaxLength(900).setRequired(true)),
      new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("availability").setLabel("Weekly availability and time zone").setStyle(TextInputStyle.Short).setMaxLength(180).setRequired(true)),
    );
  await interaction.showModal(modal);
}
