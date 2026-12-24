import { ChatInputCommandInteraction, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { createGiveaway } from "../utils/giveaways.js";

export const data = new SlashCommandBuilder()
  .setName("giveaway")
  .setDescription("Create a giveaway with automatic winner selection.")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageEvents)
  .addStringOption((option) => option.setName("prize").setDescription("What is being given away?").setRequired(true).setMaxLength(150))
  .addIntegerOption((option) => option.setName("duration-minutes").setDescription("How long entries stay open.").setRequired(true).setMinValue(10).setMaxValue(10080))
  .addIntegerOption((option) => option.setName("winners").setDescription("Number of winners to draw.").setRequired(true).setMinValue(1).setMaxValue(5));

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  await createGiveaway(interaction);
}
