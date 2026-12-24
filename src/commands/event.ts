import { ChatInputCommandInteraction, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { createCommunityEvent } from "../utils/events.js";

export const data = new SlashCommandBuilder()
  .setName("event")
  .setDescription("Create an event with an RSVP button.")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageEvents)
  .addStringOption((option) => option.setName("title").setDescription("Event name.").setRequired(true).setMaxLength(100))
  .addStringOption((option) => option.setName("description").setDescription("What members should know.").setRequired(true).setMaxLength(1200))
  .addIntegerOption((option) => option.setName("hours-from-now").setDescription("Start time, in whole hours from now.").setRequired(true).setMinValue(1).setMaxValue(720));

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  await createCommunityEvent(interaction);
}
