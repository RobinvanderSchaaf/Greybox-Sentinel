import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  EmbedBuilder,
  Client,
  ModalSubmitInteraction,
  PermissionFlagsBits,
} from "discord.js";
import { db } from "../prisma/db.js";
import { getOrCreateGuildConfig } from "./guild-config.js";
import { sendModLog } from "./modlog.js";
import { containsBlockedTerm } from "./content-filter.js";
import { toDatabaseDateTime } from "./timestamps.js";
import { writeDashboardAudit } from "./dashboard-audit.js";

export async function handleApplicationSubmit(interaction: ModalSubmitInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "Applications can only be submitted in the server.", ephemeral: true });
    return;
  }
  const rate = await db.orm.public.StaffApplication.where({ guildId: interaction.guild.id, applicantId: interaction.user.id, status: "PENDING" }).all();
  if (rate.length) {
    await interaction.reply({ content: "You already have an application waiting for staff review.", ephemeral: true });
    return;
  }
  const config = await getOrCreateGuildConfig(interaction.guild.id);
  const channelId = config.applicationChannelId;
  const channel = channelId ? await interaction.guild.channels.fetch(channelId).catch(() => null) : null;
  if (!channel?.isTextBased()) {
    await interaction.reply({ content: "Applications are temporarily unavailable. Ask staff to configure the applications channel.", ephemeral: true });
    return;
  }
  const experience = interaction.fields.getTextInputValue("experience").trim();
  const motivation = interaction.fields.getTextInputValue("motivation").trim();
  const availability = interaction.fields.getTextInputValue("availability").trim();
  if ([experience, motivation, availability].some((value) => containsBlockedTerm(value, interaction.guild!.id))) {
    await interaction.reply({ content: "Please remove prohibited language from your application and submit it again.", ephemeral: true });
    return;
  }
  const id = crypto.randomUUID();
  const embed = new EmbedBuilder()
    .setColor(0x858b96)
    .setTitle("📝 New staff application")
    .setDescription(`**Applicant:** <@${interaction.user.id}> (\`${interaction.user.id}\`)`)
    .addFields(
      { name: "Experience", value: experience },
      { name: "Motivation", value: motivation },
      { name: "Availability", value: availability },
    )
    .setFooter({ text: `Application ${id}` })
    .setTimestamp();
  const controls = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`application:review:${id}:accept`).setLabel("Accept").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`application:review:${id}:decline`).setLabel("Decline").setStyle(ButtonStyle.Danger),
  );
  const post = await channel.send({ embeds: [embed], components: [controls], allowedMentions: { parse: [], users: [] } });
  await db.orm.public.StaffApplication.create({
    id, guildId: interaction.guild.id, applicantId: interaction.user.id, channelId: channel.id,
    messageId: post.id, experience, motivation, availability,
  });
  await interaction.reply({ content: "Your application was submitted. Staff will review it in private.", ephemeral: true });
}

export async function handleApplicationReview(interaction: ButtonInteraction): Promise<void> {
  if (!interaction.guild || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ content: "Only server managers can review staff applications.", ephemeral: true });
    return;
  }
  const [, , id, decision] = interaction.customId.split(":");
  if (!id || (decision !== "accept" && decision !== "decline")) {
    await interaction.reply({ content: "This application control is invalid.", ephemeral: true });
    return;
  }
  const rows = await db.orm.public.StaffApplication.where({ id, guildId: interaction.guild.id }).all();
  const application = rows[0];
  if (!application || application.status !== "PENDING") {
    await interaction.reply({ content: "This application has already been reviewed or is unavailable.", ephemeral: true });
    return;
  }
  const status = decision === "accept" ? "ACCEPTED" : "DECLINED";
  await db.orm.public.StaffApplication.where({ id }).update({ status, reviewedBy: interaction.user.id, updatedAt: toDatabaseDateTime(new Date()) });
  await writeDashboardAudit(interaction.guild.id, interaction.user.id, `Staff application ${status.toLowerCase()}`, application.applicantId, `Application ${id} reviewed.`);
  const embed = EmbedBuilder.from(interaction.message.embeds[0] ?? new EmbedBuilder())
    .setColor(decision === "accept" ? 0x4f9d79 : 0xc85f6b)
    .addFields({ name: "Decision", value: `**${status}** by <@${interaction.user.id}>` })
    .setTimestamp();
  await interaction.message.edit({ embeds: [embed], components: [] });
  await interaction.reply({ content: `Application ${status.toLowerCase()}.`, ephemeral: true });
  await sendModLog(interaction.guild, "📝 STAFF APPLICATION REVIEWED", [`**Applicant:** <@${application.applicantId}>`, `**Decision:** ${status}`, `**Reviewer:** <@${interaction.user.id}>`].join("\n"), decision === "accept" ? 0x4f9d79 : 0xc85f6b);
  const applicant = await interaction.guild.members.fetch(application.applicantId).catch(() => null);
  await applicant?.send({ content: `Your Greybox Sentinel staff application has been **${status.toLowerCase()}**.` }).catch(() => undefined);
}

export async function reviewApplicationFromDashboard(client: Client, guildId: string, applicationId: string, reviewerId: string, decision: "accept" | "decline"): Promise<void> {
  const rows = await db.orm.public.StaffApplication.where({ id: applicationId, guildId, status: "PENDING" }).all();
  const application = rows[0];
  if (!application) throw new Error("Application not found or already reviewed.");
  const status = decision === "accept" ? "ACCEPTED" : "DECLINED";
  await db.orm.public.StaffApplication.where({ id: applicationId }).update({ status, reviewedBy: reviewerId, updatedAt: toDatabaseDateTime(new Date()) });
  await writeDashboardAudit(guildId, reviewerId, `Staff application ${status.toLowerCase()}`, application.applicantId, `Application ${applicationId} reviewed.`);
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return;
  const channel = await guild.channels.fetch(application.channelId).catch(() => null);
  if (channel?.isTextBased() && "messages" in channel) {
    const message = await channel.messages.fetch(application.messageId).catch(() => null);
    if (message) {
      const embed = EmbedBuilder.from(message.embeds[0] ?? new EmbedBuilder()).setColor(decision === "accept" ? 0x4f9d79 : 0xc85f6b).addFields({ name: "Decision", value: `**${status}** by <@${reviewerId}>` }).setTimestamp();
      await message.edit({ embeds: [embed], components: [] }).catch(() => undefined);
    }
  }
  await sendModLog(guild, "📝 STAFF APPLICATION REVIEWED", [`**Applicant:** <@${application.applicantId}>`, `**Decision:** ${status}`, `**Reviewer:** <@${reviewerId}>`].join("\n"), decision === "accept" ? 0x4f9d79 : 0xc85f6b);
  const applicant = await guild.members.fetch(application.applicantId).catch(() => null);
  await applicant?.send({ content: `Your Greybox Sentinel staff application was **${status.toLowerCase()}**.` }).catch(() => undefined);
}
