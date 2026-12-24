import {
  ActionRowBuilder,
  ButtonInteraction,
  ChatInputCommandInteraction,
  ModalBuilder,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import { getOrCreateGuildConfig } from "../utils/guild-config.js";

export const data = new SlashCommandBuilder()
  .setName("suggest")
  .setDescription("Submit an idea for the community.");

function suggestionModal(): ModalBuilder {
  return new ModalBuilder()
    .setCustomId("suggestion:create")
    .setTitle("Submit a suggestion")
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder().setCustomId("title").setLabel("Short title").setStyle(TextInputStyle.Short).setMinLength(4).setMaxLength(100).setRequired(true),
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder().setCustomId("description").setLabel("What would you like to suggest?").setStyle(TextInputStyle.Paragraph).setMinLength(10).setMaxLength(1800).setRequired(true),
      ),
    );
}

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "Suggestions can only be submitted in the server.", ephemeral: true });
    return;
  }

  const config = await getOrCreateGuildConfig(interaction.guild.id);
  const channelId = config.suggestionsChannelId;
  if (!config.suggestionsEnabled || !channelId) {
    await interaction.reply({ content: "The suggestions channel is not configured yet.", ephemeral: true });
    return;
  }

  await interaction.showModal(suggestionModal());
}

export async function handleSuggestionOpenButton(interaction: ButtonInteraction): Promise<void> {
  const config = interaction.guild ? await getOrCreateGuildConfig(interaction.guild.id) : null;
  const channelId = config?.suggestionsChannelId;
  if (!interaction.guild || !config?.suggestionsEnabled || interaction.channelId !== channelId) {
    await interaction.reply({ content: "Use the suggestions panel in #suggestions to submit an idea.", ephemeral: true });
    return;
  }
  await interaction.showModal(suggestionModal());
}

