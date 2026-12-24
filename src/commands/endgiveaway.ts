import { ChatInputCommandInteraction, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { endGiveawayEarly } from "../utils/giveaways.js";

export const data = new SlashCommandBuilder()
  .setName("endgiveaway")
  .setDescription("End an open giveaway early and draw its winners.")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageEvents)
  .addStringOption((option) => option.setName("id").setDescription("The giveaway ID shown when it was created.").setRequired(true));

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  await endGiveawayEarly(interaction);
}
