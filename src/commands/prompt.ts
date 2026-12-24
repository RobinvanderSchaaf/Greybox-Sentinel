import { ChannelType, ChatInputCommandInteraction, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { db } from "../prisma/db.js";
import { containsBlockedTerm } from "../utils/content-filter.js";
import { toDatabaseDateTime } from "../utils/timestamps.js";

export const data = new SlashCommandBuilder().setName("prompt").setDescription("Schedule a community conversation prompt.")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
  .addSubcommand((sub) => sub.setName("schedule").setDescription("Post a prompt later.")
    .addChannelOption((option) => option.setName("channel").setDescription("Where to post it.").addChannelTypes(ChannelType.GuildText).setRequired(true))
    .addIntegerOption((option) => option.setName("minutes-from-now").setDescription("When to post the prompt.").setMinValue(1).setMaxValue(10080).setRequired(true))
    .addStringOption((option) => option.setName("message").setDescription("The question or conversation starter.").setMinLength(5).setMaxLength(1500).setRequired(true)))
  .addSubcommand((sub) => sub.setName("cancel").setDescription("Cancel a pending prompt.").addStringOption((option) => option.setName("id").setDescription("Prompt ID returned when scheduled.").setRequired(true)));

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
    await interaction.reply({ content: "Manage Messages permission is required.", ephemeral: true });
    return;
  }
  const action = interaction.options.getSubcommand();
  if (action === "schedule") {
    const channel = interaction.options.getChannel("channel", true);
    const minutes = interaction.options.getInteger("minutes-from-now", true);
    const message = interaction.options.getString("message", true).trim();
    if (channel.type !== ChannelType.GuildText || containsBlockedTerm(message, interaction.guild.id)) {
      await interaction.reply({ content: "Choose a text channel and use a prompt without prohibited language.", ephemeral: true });
      return;
    }
    const id = crypto.randomUUID();
    const sendAt = new Date(Date.now() + minutes * 60_000);
    await db.orm.public.ScheduledPrompt.create({ id, guildId: interaction.guild.id, channelId: channel.id, message, sendAt: toDatabaseDateTime(sendAt), createdBy: interaction.user.id });
    await interaction.reply({ content: `Prompt scheduled for <t:${Math.floor(sendAt.getTime() / 1000)}:F>. ID: \`${id}\``, ephemeral: true });
    return;
  }
  const id = interaction.options.getString("id", true).trim();
  const result = await db.runtime().execute(db.raw.sql`UPDATE "public"."ScheduledPrompt" SET "status" = 'CANCELED' WHERE "id" = ${id} AND "guildId" = ${interaction.guild.id} AND "status" = 'PENDING'`.affectedCount().build());
  await interaction.reply({ content: result.affectedRows ? "Scheduled prompt canceled." : "No pending prompt matched that ID.", ephemeral: true });
}
