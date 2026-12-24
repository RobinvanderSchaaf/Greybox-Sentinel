import { ChatInputCommandInteraction, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { cancelGiveaway, listOpenGiveaways, rerollGiveaway } from "../utils/giveaways.js";

export const data = new SlashCommandBuilder()
  .setName("giveaways")
  .setDescription("Manage active and ended giveaways.")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageEvents)
  .addSubcommand((sub) => sub.setName("list").setDescription("Show open giveaways and their IDs."))
  .addSubcommand((sub) => sub.setName("cancel").setDescription("Cancel an open giveaway without drawing.").addStringOption((option) => option.setName("id").setDescription("Giveaway ID").setRequired(true)))
  .addSubcommand((sub) => sub.setName("reroll").setDescription("Draw a new winner from an ended giveaway.").addStringOption((option) => option.setName("id").setDescription("Giveaway ID").setRequired(true)));

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  const action = interaction.options.getSubcommand();
  if (action === "list") return listOpenGiveaways(interaction);
  if (action === "cancel") return cancelGiveaway(interaction);
  return rerollGiveaway(interaction);
}
