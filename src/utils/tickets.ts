import {
  AttachmentBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ChannelType,
  ComponentType,
  EmbedBuilder,
  Guild,
  MessageFlags,
  ModalBuilder,
  ModalSubmitInteraction,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
  TextChannel,
} from "discord.js";
import { db } from "../prisma/db.js";
import { sendModLog } from "./modlog.js";
import { getCachedGuildConfig, getOrCreateGuildConfig } from "./guild-config.js";

type TicketKind = "unban" | "support" | "other";
const pendingTicketDeletions = new Map<string, ReturnType<typeof setTimeout>>();
const ticketReminderIntervals = new Map<string, ReturnType<typeof setInterval>>();

const TICKET_LABELS: Record<TicketKind, string> = {
  unban: "Unban Appeal",
  support: "General Support",
  other: "Other",
};

function isTicketKind(value: string | undefined): value is TicketKind {
  return value === "unban" || value === "support" || value === "other";
}

function ticketQuestions(kind: TicketKind) {
  if (kind === "unban") {
    return [
      { id: "banned_user_id", label: "Discord ID of banned account", placeholder: "Paste the account's numeric Discord ID." },
      { id: "ban_reason", label: "What was the ban reason?", placeholder: "If you don't know, say so." },
      { id: "appeal_reason", label: "Why should staff review your ban?", placeholder: "Explain what happened and why you are appealing." },
    ];
  }
  if (kind === "support") {
    return [
      { id: "support_details", label: "How can staff help?", placeholder: "Describe the issue and what you have tried." },
    ];
  }
  return [
    { id: "other_details", label: "What is this ticket about?", placeholder: "Give staff the details they need." },
  ];
}

function buildTicketModal(kind: TicketKind): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId(`ticket:form:${kind}`)
    .setTitle(TICKET_LABELS[kind]);
  const rows = ticketQuestions(kind).map(({ id, label, placeholder }) =>
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder()
        .setCustomId(id)
        .setLabel(label)
        .setPlaceholder(placeholder)
        .setStyle(TextInputStyle.Paragraph)
        .setMinLength(3)
        .setMaxLength(1000)
        .setRequired(true),
    ),
  );
  return modal.addComponents(...rows);
}

function buildAddParticipantModal(channelId: string): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(`ticket:addparticipant:form:${channelId}`)
    .setTitle("Add Ticket Participant")
    .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder()
        .setCustomId("member_id")
        .setLabel("Member ID or @mention")
        .setPlaceholder("Paste the Discord ID or mention the member.")
        .setStyle(TextInputStyle.Short)
        .setMinLength(3)
        .setMaxLength(25)
        .setRequired(true),
    ));
}

function ticketControls(kind: TicketKind, claimantId?: string, appealDecided = false) {
  const buttons = [
    new ButtonBuilder()
      .setCustomId(claimantId ? `ticket:unclaim:${claimantId}` : "ticket:claim")
      .setLabel(claimantId ? "Unclaim" : "Claim")
      .setEmoji(claimantId ? "↩️" : "🙋")
      .setStyle(claimantId ? ButtonStyle.Secondary : ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId("ticket:addparticipant")
      .setLabel("Add Participant")
      .setEmoji("👥")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId("ticket:close")
      .setLabel("Close Ticket")
      .setEmoji("🔒")
      .setStyle(ButtonStyle.Danger),
  ];
  if (kind === "unban") {
    buttons.push(
      new ButtonBuilder()
        .setCustomId("ticket:appeal:approve")
        .setLabel("Approve Unban")
        .setEmoji("✅")
        .setStyle(ButtonStyle.Success)
        .setDisabled(appealDecided),
      new ButtonBuilder()
        .setCustomId("ticket:appeal:deny")
        .setLabel("Deny Appeal")
        .setEmoji("❌")
        .setStyle(ButtonStyle.Danger)
        .setDisabled(appealDecided),
    );
  }
  return new ActionRowBuilder<ButtonBuilder>().addComponents(buttons);
}

function getTicketKindFromChannel(channel: TextChannel): TicketKind | null {
  const name = channel.name.replace(/^closed-/, "");
  const kind = name.match(/^ticket-(unban|support|other)-/)?.[1];
  return isTicketKind(kind) ? kind : null;
}

function getTicketOwnerId(channel: TextChannel): string | null {
  const legacy = ticketInfo(channel.topic);
  if (legacy) return legacy.ownerId;
  const ownerFromTopic = channel.topic?.match(/Opened by <@!?(\d{17,20})>/)?.[1];
  if (ownerFromTopic) return ownerFromTopic;
  const botId = channel.client.user?.id;
  const staffRoleIds = new Set(getStaffRoles(channel.guild).map((role) => role.id));
  return [...channel.permissionOverwrites.cache.values()]
    .find((overwrite) =>
      overwrite.id !== botId &&
      !staffRoleIds.has(overwrite.id) &&
      !channel.guild.roles.cache.has(overwrite.id),
    )?.id ?? null;
}

function hasAppealDecision(content: string): boolean {
  return /\n\n⚖️ Appeal (approved|denied) by /.test(content);
}

async function isTicketStaff(interaction: ButtonInteraction | ModalSubmitInteraction): Promise<boolean> {
  if (!interaction.guild) return false;
  if (interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) return true;
  await interaction.guild.roles.fetch().catch(() => undefined);
  const staffRoles = getStaffRoles(interaction.guild);
  const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
  return Boolean(member?.roles.cache.some((role) => staffRoles.some((staffRole) => staffRole.id === role.id)));
}

function findOpenTicket(guild: Guild, userId: string, kind: TicketKind) {
  return guild.channels.cache.find((channel) => {
    if (channel.type !== ChannelType.GuildText) return false;
    const info = ticketInfo(channel.topic);
    return (info?.ownerId === userId && info.kind === kind) ||
      (channel.name.startsWith(`ticket-${kind}-`) && getTicketOwnerId(channel) === userId);
  });
}

function getStaffRoles(guild: Guild) {
  const config = getCachedGuildConfig(guild.id);
  const configured = config
    ? config.ticketStaffRoleIds.filter(Boolean)
    : (process.env.TICKET_STAFF_ROLE_ID ?? "").split(",").map((value) => value.trim()).filter(Boolean);

  if (configured.length > 0) {
    return configured
      .map((id) => guild.roles.cache.get(id))
      .filter((role): role is NonNullable<typeof role> => Boolean(role));
  }

  const zeroCoreRole = guild.roles.cache.find(
    (role) => ["greybox core", "zerocore"].includes(role.name.toLowerCase()),
  );
  if (zeroCoreRole) {
    return guild.roles.cache
      .filter(
        (role) =>
          role.id !== guild.id &&
          !role.managed &&
          role.position >= zeroCoreRole.position,
      )
      .map((role) => role);
  }

  const namedRoles = guild.roles.cache.filter(
    (role) =>
      role.id !== guild.id &&
      !role.managed &&
      /\b(staff|support|mod|mods|moderator|moderators|moderation)\b/i.test(role.name),
  );
  if (namedRoles.size > 0) return [...namedRoles.values()];

  const staffPermissions = [
    PermissionFlagsBits.Administrator,
    PermissionFlagsBits.ManageGuild,
    PermissionFlagsBits.ManageChannels,
    PermissionFlagsBits.ManageMessages,
    PermissionFlagsBits.ModerateMembers,
    PermissionFlagsBits.KickMembers,
    PermissionFlagsBits.BanMembers,
  ];
  return guild.roles.cache.filter(
    (role) =>
      role.id !== guild.id &&
      !role.managed &&
      staffPermissions.some((permission) => role.permissions.has(permission)),
  ).map((role) => role);
}

function panelPayload() {
  const options: Array<{ kind: TicketKind; label: string; emoji: string }> = [
    { kind: "unban", label: "Unban Appeal", emoji: "⚖️" },
    { kind: "support", label: "General Support", emoji: "💬" },
    { kind: "other", label: "Other", emoji: "🎫" },
  ];

  const buttons = options.map(({ kind, label, emoji }) =>
    new ButtonBuilder()
      .setCustomId(`ticket:create:${kind}`)
      .setLabel(label)
      .setEmoji(emoji)
      .setStyle(ButtonStyle.Primary),
  );

  return {
    content: [
      "🎫 **Support Tickets**",
      "Choose an option below and answer a few questions. Greybox Sentinel will then create a private channel for you and the staff team.",
    ].join("\n"),
    embeds: [],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(buttons)],
    allowedMentions: { parse: [] as never[] },
  };
}

async function findOrCreatePanelChannel(guild: Guild): Promise<TextChannel | null> {
  const configuredId = getCachedGuildConfig(guild.id)?.ticketPanelChannelId?.trim();
  if (configuredId) {
    const configured = guild.channels.cache.get(configuredId);
    if (configured?.type === ChannelType.GuildText) return configured;
    console.warn(`⚠️ Tickets: the configured ticket panel channel is unavailable in ${guild.name}; choose a text channel in dashboard settings.`);
  }

  const existing = guild.channels.cache.find(
    (channel) => channel.type === ChannelType.GuildText && channel.name.toLowerCase() === "tickets",
  );
  if (existing?.type === ChannelType.GuildText) return existing;

  try {
    const botId = guild.client.user?.id;
    return await guild.channels.create({
      name: "tickets",
      type: ChannelType.GuildText,
      permissionOverwrites: [
        {
          id: guild.id,
          allow: [PermissionFlagsBits.ViewChannel],
          deny: [PermissionFlagsBits.SendMessages],
        },
        ...(botId
          ? [{
              id: botId,
              allow: [
                PermissionFlagsBits.ViewChannel,
                PermissionFlagsBits.SendMessages,
                PermissionFlagsBits.ReadMessageHistory,
                PermissionFlagsBits.ManageChannels,
              ],
            }]
          : []),
      ],
      reason: "Create the support ticket panel channel",
    });
  } catch (error) {
    console.error(`❌ Tickets: couldn't create #tickets in ${guild.name}. Check Manage Channels permission.`, error);
    return null;
  }
}

export async function ensureTicketPanel(guild: Guild): Promise<void> {
  const config = await getOrCreateGuildConfig(guild.id);
  if (!config.ticketsEnabled) return;
  for (const channel of guild.channels.cache.values()) {
    if (channel.type !== ChannelType.GuildText) continue;
    const info = ticketInfo(channel.topic);
    if (!info) continue;
    await channel.setTopic(
      `${TICKET_LABELS[info.kind]} • Opened by <@${info.ownerId}>`,
      "Replace internal ticket metadata with a readable topic",
    ).catch((error) => {
      console.warn(`⚠️ Tickets: couldn't clean the topic for #${channel.name}.`, error);
    });
  }

  const staffRoles = getStaffRoles(guild);
  if (staffRoles.length === 0) {
    console.error(
      `❌ Tickets: couldn't find a ticket staff role in ${guild.name}. Configure ticket staff roles in dashboard settings.`,
    );
    return;
  }

  const channel = await findOrCreatePanelChannel(guild);
  if (!channel) return;

  const botId = guild.client.user?.id;
  if (!botId) return;

  try {
    const recent = await channel.messages.fetch({ limit: 50 });
    const existingPanel = recent.find(
      (message) =>
        message.author.id === botId &&
        message.components.some((component) =>
          component.type === ComponentType.ActionRow &&
          component.components.some(
            (component) =>
              "customId" in component &&
              typeof component.customId === "string" &&
              component.customId.startsWith("ticket:create:"),
          ),
        ),
    );

    if (existingPanel) {
      await existingPanel.edit(panelPayload());
    } else {
      await channel.send(panelPayload());
    }
  } catch (error) {
    console.error(
      `❌ Tickets: couldn't post the panel in #${channel.name}. Give Greybox Sentinel View Channel, Read Message History, and Send Messages.`,
      error,
    );
  }
}

function ticketInfo(topic: string | null): { ownerId: string; kind: TicketKind } | null {
  const prefix = "voidbot-ticket:v2";
  if (!topic?.startsWith(`${prefix};`)) return null;
  const values = new Map<string, string>();
  for (const entry of topic.slice(prefix.length + 1).split(";")) {
    const separator = entry.indexOf("=");
    if (separator > 0) values.set(entry.slice(0, separator), entry.slice(separator + 1));
  }
  const ownerId = values.get("owner");
  const kind = values.get("kind");
  if (!ownerId || !/^\d{17,20}$/.test(ownerId) || !isTicketKind(kind)) return null;
  return { ownerId, kind };
}

function safeChannelSuffix(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 45) || "member";
}

function ticketLogOverwrites(guild: Guild) {
  const botId = guild.client.user?.id;
  return [
    { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
    ...getStaffRoles(guild).map((role) => ({
      id: role.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
      ],
    })),
    ...(botId ? [{
      id: botId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.ManageChannels,
      ],
    }] : []),
  ];
}

async function findOrCreateTicketLog(guild: Guild): Promise<TextChannel> {
  if (getStaffRoles(guild).length === 0) {
    throw new Error("No ticket staff roles are configured; refusing to create a non-staff transcript channel.");
  }
  const configuredId = getCachedGuildConfig(guild.id)?.ticketLogChannelId?.trim();
  if (configuredId) {
    const configured = guild.channels.cache.get(configuredId);
    if (configured?.type === ChannelType.GuildText) return configured;
    throw new Error("The configured ticket transcript channel is unavailable. Choose a text channel in dashboard settings.");
  }
  const existing = guild.channels.cache.find(
    (channel) => channel.type === ChannelType.GuildText && channel.name.toLowerCase() === "ticketslog",
  );
  if (existing?.type === ChannelType.GuildText) {
    await existing.permissionOverwrites.set(
      ticketLogOverwrites(guild),
      "Keep ticket transcripts visible to staff only",
    );
    return existing;
  }

  return guild.channels.create({
    name: "ticketslog",
    type: ChannelType.GuildText,
    permissionOverwrites: ticketLogOverwrites(guild),
    reason: "Create a staff-only channel for ticket transcripts",
  });
}

async function buildTicketTranscript(channel: TextChannel): Promise<string> {
  const messages = [];
  let before: string | undefined;
  let capped = false;
  while (messages.length < 5000) {
    const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    if (batch.size === 0) break;
    messages.push(...batch.values());
    before = batch.last()?.id;
    if (batch.size < 100) break;
  }
  if (messages.length >= 5000) capped = true;

  const lines = messages
    .sort((a, b) => a.createdTimestamp - b.createdTimestamp)
    .map((message) => {
      const timestamp = new Date(message.createdTimestamp).toISOString();
      const author = `${message.author.tag} (${message.author.id})`;
      const body = message.content || "";
      const embeds = message.embeds.map((embed) => {
        const parts = [embed.title, embed.description].filter(Boolean);
        parts.push(...embed.fields.map((field) => `${field.name}: ${field.value}`));
        return parts.length ? `[Embed: ${parts.join(" — ")}]` : "[Embed]";
      });
      const attachments = [...message.attachments.values()].map((file) => `[Attachment: ${file.name ?? "file"}] ${file.url}`);
      return [`[${timestamp}] ${author}`, body, ...embeds, ...attachments].filter(Boolean).join("\n");
    });
  let transcript = `Transcript for #${channel.name}\nGuild: ${channel.guild.name} (${channel.guild.id})\nClosed: ${new Date().toISOString()}\n\n${lines.join("\n\n")}\n`;
  const maxBytes = 7 * 1024 * 1024;
  while (Buffer.byteLength(transcript, "utf8") > maxBytes) {
    lines.pop();
    transcript = `Transcript for #${channel.name}\nGuild: ${channel.guild.name} (${channel.guild.id})\nClosed: ${new Date().toISOString()}\n\n${lines.join("\n\n")}\n`;
    capped = true;
  }
  if (capped) transcript += "\n[Transcript truncated to fit the upload limit or message cap.]\n";
  return transcript;
}

export async function handleTicketButton(interaction: ButtonInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "Tickets can only be opened in a server.", ephemeral: true });
    return;
  }

  const guild = interaction.guild;
  if (interaction.customId.startsWith("ticket:reopen:")) {
    const channelId = interaction.customId.split(":")[2];
    const channel = await guild.channels.fetch(channelId).catch(() => null);
    if (channel?.type !== ChannelType.GuildText || !channel.name.startsWith("closed-ticket-")) {
      await interaction.reply({ content: "This ticket's reopen window has expired.", ephemeral: true });
      return;
    }
    const ownerId = getTicketOwnerId(channel);
    if (ownerId !== interaction.user.id && !(await isTicketStaff(interaction))) {
      await interaction.reply({ content: "Only the ticket opener or staff can reopen this ticket.", ephemeral: true });
      return;
    }
    const timer = pendingTicketDeletions.get(channel.id);
    if (timer) clearTimeout(timer);
    pendingTicketDeletions.delete(channel.id);
    const botId = guild.client.user?.id;
    const ticketUserIds = [...channel.permissionOverwrites.cache.keys()]
      .filter((id) => id !== botId && !guild.roles.cache.has(id));
    for (const userId of ticketUserIds) {
      await channel.permissionOverwrites.edit(userId, {
        ViewChannel: true,
        SendMessages: true,
        ReadMessageHistory: true,
        AttachFiles: true,
        EmbedLinks: true,
      }, { reason: `Ticket reopened by ${interaction.user.tag}` });
    }
    await channel.setName(channel.name.replace(/^closed-/, ""), `Ticket reopened by ${interaction.user.tag}`);
    const kind = getTicketKindFromChannel(channel);
    if (kind && ownerId) {
      await channel.setTopic(`${TICKET_LABELS[kind]} • Opened by <@${ownerId}>`);
    }
    await channel.send({
      content: `🔓 Ticket reopened by <@${interaction.user.id}>.`,
      allowedMentions: { users: [interaction.user.id] },
    });
    await interaction.reply({ content: `Ticket reopened: ${channel}`, ephemeral: true });
    void sendModLog(guild, "🎫 TICKET REOPENED", `**Ticket:** #${channel.name}\n**Reopened by:** ${interaction.user.tag} (<@${interaction.user.id}>)`, 0x858b96);
    return;
  }

  if (interaction.customId === "ticket:close") {
    const channel = interaction.channel;
    if (channel?.type !== ChannelType.GuildText || !channel.name.startsWith("ticket-")) {
      await interaction.reply({ content: "This isn't an active ticket channel.", ephemeral: true });
      return;
    }
    const ownerId = getTicketOwnerId(channel);
    const isOwner = ownerId === interaction.user.id;
    const isStaff = await isTicketStaff(interaction);
    if (!isOwner && !isStaff) {
      await interaction.reply({
        content: "Only the ticket opener or staff can close this ticket.",
        ephemeral: true,
        allowedMentions: { parse: [] },
      });
      return;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      const transcript = await buildTicketTranscript(channel);
      const logChannel = await findOrCreateTicketLog(guild);
      await logChannel.send({
        embeds: [new EmbedBuilder()
          .setColor(0x858b96)
          .setTitle("Ticket Closed")
          .setDescription(`**Ticket:** #${channel.name}\n**Closed by:** <@${interaction.user.id}>`)
          .setTimestamp()],
        files: [new AttachmentBuilder(Buffer.from(transcript, "utf8"), {
          name: `${safeChannelSuffix(channel.name)}-transcript.txt`,
        })],
        allowedMentions: { parse: [] },
      });
      const botId = guild.client.user?.id;
      const ticketUserIds = [...channel.permissionOverwrites.cache.keys()]
        .filter((id) => id !== botId && !guild.roles.cache.has(id));
      for (const userId of ticketUserIds) {
        await channel.permissionOverwrites.edit(userId, {
          ViewChannel: false,
          SendMessages: false,
        }, { reason: `Ticket closed by ${interaction.user.tag}` });
      }
      await channel.setName(`closed-${channel.name}`.slice(0, 100), `Ticket closed by ${interaction.user.tag}`);
      if (ownerId) {
        await channel.setTopic(`${TICKET_LABELS[getTicketKindFromChannel(channel) ?? "other"]} • Opened by <@${ownerId}>`);
      }
      const reopenButton = new ButtonBuilder()
        .setCustomId(`ticket:reopen:${channel.id}`)
        .setLabel("Reopen Ticket")
        .setEmoji("🔓")
        .setStyle(ButtonStyle.Secondary);
      const config = await getOrCreateGuildConfig(guild.id);
      const deleteDelaySeconds = config.ticketDeleteDelaySeconds;
      await interaction.editReply({
        content: `🔒 Ticket closed. It will be deleted in ${deleteDelaySeconds} seconds. Reopen it during that time if needed. Transcript saved in ${logChannel}.`,
        components: [new ActionRowBuilder<ButtonBuilder>().addComponents(reopenButton)],
      });
      void sendModLog(guild, "🎫 TICKET CLOSED", `**Ticket:** #${channel.name}\n**Closed by:** ${interaction.user.tag} (<@${interaction.user.id}>)\n**Transcript:** ${logChannel}`, 0x858b96);
      const timer = setTimeout(() => {
        pendingTicketDeletions.delete(channel.id);
        void channel.delete(`Delete closed ticket after the ${deleteDelaySeconds}-second grace period`).catch((error) => {
          console.error(`❌ Tickets: couldn't delete closed channel ${channel.id}.`, error);
        });
      }, deleteDelaySeconds * 1000);
      pendingTicketDeletions.set(channel.id, timer);
    } catch (error) {
      console.error("❌ Tickets: couldn't save the transcript or close the ticket.", error);
      const detail = error instanceof Error ? error.message.slice(0, 250) : "Unknown error";
      await interaction.editReply({ content: `❌ I couldn't save the transcript or close the ticket, so it was left open. Check Greybox Sentinel's access to ticket history, #ticketslog, and channel permissions. Details: ${detail}` });
    }
    return;
  }

  if (!(await getOrCreateGuildConfig(guild.id)).ticketsEnabled) {
    await interaction.reply({ content: "Tickets are disabled for this server in dashboard settings.", ephemeral: true });
    return;
  }

  const ticketChannel = interaction.channel?.type === ChannelType.GuildText
    ? interaction.channel
    : null;
  const kindForAction = ticketChannel ? getTicketKindFromChannel(ticketChannel) : null;
  const isActiveTicket = Boolean(ticketChannel?.name.startsWith("ticket-") && kindForAction);

  if (interaction.customId === "ticket:claim" || interaction.customId.startsWith("ticket:unclaim:")) {
    if (!ticketChannel || !isActiveTicket || !kindForAction || !(await isTicketStaff(interaction))) {
      await interaction.reply({ content: "Only staff can claim or unclaim an active ticket.", ephemeral: true });
      return;
    }
    const currentClaimButton = interaction.message.components
      .flatMap((row) => row.type === ComponentType.ActionRow ? row.components : [])
      .find((component) => "customId" in component && typeof component.customId === "string" && component.customId.startsWith("ticket:unclaim:"));
    const currentClaim = currentClaimButton && "customId" in currentClaimButton && typeof currentClaimButton.customId === "string"
      ? currentClaimButton.customId.split(":")[2]
      : null;
    if (interaction.customId === "ticket:claim") {
      if (currentClaim) {
        await interaction.reply({ content: `This ticket is already claimed by <@${currentClaim}>.`, ephemeral: true });
        return;
      }
      const content = `${interaction.message.content}\n\n👤 **Claimed by:** <@${interaction.user.id}>`;
      await interaction.message.edit({ content, components: [ticketControls(kindForAction, interaction.user.id, hasAppealDecision(interaction.message.content))] });
      await interaction.reply({ content: "You claimed this ticket.", ephemeral: true });
      void sendModLog(guild, "🎫 TICKET CLAIMED", `**Ticket:** #${ticketChannel.name}\n**Claimed by:** ${interaction.user.tag} (<@${interaction.user.id}>)`, 0x858b96);
      return;
    }
    const claimedBy = interaction.customId.split(":")[2];
    if (claimedBy !== interaction.user.id && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
      await interaction.reply({ content: "Only the assigned staff member or a channel manager can unclaim this ticket.", ephemeral: true });
      return;
    }
    const content = interaction.message.content.replace(/\n\n👤 \*\*Claimed by:\*\* <@!?\d+>/, "");
    await interaction.message.edit({ content, components: [ticketControls(kindForAction, undefined, hasAppealDecision(interaction.message.content))] });
    await interaction.reply({ content: "Ticket unclaimed.", ephemeral: true });
    void sendModLog(guild, "🎫 TICKET UNCLAIMED", `**Ticket:** #${ticketChannel.name}\n**Unclaimed by:** ${interaction.user.tag} (<@${interaction.user.id}>)`, 0x858b96);
    return;
  }

  if (interaction.customId === "ticket:addparticipant") {
    if (!ticketChannel || !isActiveTicket || !(await isTicketStaff(interaction))) {
      await interaction.reply({ content: "Only staff can add participants to an active ticket.", ephemeral: true });
      return;
    }
    await interaction.showModal(buildAddParticipantModal(ticketChannel.id));
    return;
  }

  if (interaction.customId === "ticket:appeal:approve" || interaction.customId === "ticket:appeal:deny") {
    if (!ticketChannel || !isActiveTicket || kindForAction !== "unban" || !(await isTicketStaff(interaction))) {
      await interaction.reply({ content: "Only staff can decide an unban appeal in an active appeal ticket.", ephemeral: true });
      return;
    }
    if (hasAppealDecision(interaction.message.content)) {
      await interaction.reply({ content: "A decision has already been recorded for this appeal.", ephemeral: true });
      return;
    }
    const approved = interaction.customId.endsWith(":approve");
    const idField = interaction.message.embeds[0]?.fields.find((field) => field.name === "Discord ID of banned account");
    const targetId = idField?.value.match(/^<@!?(\d{17,20})>$/)?.[1] ?? idField?.value.match(/^\d{17,20}$/)?.[0];
    if (approved) {
      if (!targetId) {
        await interaction.reply({ content: "The appeal form doesn't contain a valid Discord ID for the banned account.", ephemeral: true });
        return;
      }
      try {
        await guild.members.unban(targetId, `Unban appeal approved by ${interaction.user.tag}`);
      } catch (error) {
        const detail = error instanceof Error ? error.message : "Unknown error";
        await interaction.reply({ content: `Couldn't unban that account. Check the bot's Ban Members permission and role position. Details: ${detail.slice(0, 180)}`, ephemeral: true });
        return;
      }
    }
    const result = approved ? `approved for <@${targetId}>` : "denied";
    const content = `${interaction.message.content}\n\n⚖️ Appeal ${result} by <@${interaction.user.id}>.`;
    const claimButton = interaction.message.components
      .flatMap((row) => row.type === ComponentType.ActionRow ? row.components : [])
      .find((component) => "customId" in component && typeof component.customId === "string" && component.customId.startsWith("ticket:unclaim:"));
    const claimantId = claimButton && "customId" in claimButton && typeof claimButton.customId === "string"
      ? claimButton.customId.split(":")[2]
      : undefined;
    await interaction.message.edit({ content, components: [ticketControls("unban", claimantId, true)] });
    await interaction.reply({ content: approved ? `Appeal approved; <@${targetId}> was unbanned.` : "Appeal denied and recorded.", ephemeral: true });
    void sendModLog(guild, `⚖️ UNBAN APPEAL ${approved ? "APPROVED" : "DENIED"}`, `**Ticket:** #${ticketChannel.name}\n**Account:** ${targetId ? `<@${targetId}> (${targetId})` : "Not applicable"}\n**Decision by:** ${interaction.user.tag} (<@${interaction.user.id}>)`, approved ? 0x4f9d79 : 0xc85f6b);
    return;
  }

  const [, action, kindValue] = interaction.customId.split(":");
  if (action !== "create" || !isTicketKind(kindValue)) {
    await interaction.reply({ content: "That ticket option is unavailable.", ephemeral: true });
    return;
  }

  const staffRoles = getStaffRoles(guild);
  if (staffRoles.length === 0) {
    await interaction.reply({
      content: "The ticket staff role isn't configured yet. Please contact a server administrator.",
      ephemeral: true,
    });
    return;
  }

  const existing = findOpenTicket(guild, interaction.user.id, kindValue);
  if (existing) {
    await interaction.reply({
      content: `You already have a ${TICKET_LABELS[kindValue]} ticket: ${existing}.`,
      ephemeral: true,
    });
    return;
  }

  await interaction.showModal(buildTicketModal(kindValue));
}

export async function handleTicketModal(interaction: ModalSubmitInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "Tickets can only be opened in a server.", ephemeral: true });
    return;
  }

  if (interaction.customId.startsWith("ticket:addparticipant:form:")) {
    const channelId = interaction.customId.split(":")[3];
    const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
    if (channel?.type !== ChannelType.GuildText || !channel.name.startsWith("ticket-")) {
      await interaction.reply({ content: "This ticket is no longer open.", ephemeral: true });
      return;
    }
    if (!(await isTicketStaff(interaction))) {
      await interaction.reply({ content: "Only staff can add participants to a ticket.", ephemeral: true });
      return;
    }
    const rawId = interaction.fields.getTextInputValue("member_id").trim();
    const memberId = rawId.match(/^<@!?(\d{17,20})>$/)?.[1] ?? rawId.match(/^\d{17,20}$/)?.[0];
    if (!memberId) {
      await interaction.reply({ content: "Enter a valid member ID or mention.", ephemeral: true });
      return;
    }
    const member = await interaction.guild.members.fetch(memberId).catch(() => null);
    if (!member || member.user.bot) {
      await interaction.reply({ content: "I couldn't find that human member in this server.", ephemeral: true });
      return;
    }
    await channel.permissionOverwrites.edit(member.id, {
      ViewChannel: true,
      SendMessages: true,
      ReadMessageHistory: true,
      AttachFiles: true,
      EmbedLinks: true,
    }, { reason: `Added to ticket by ${interaction.user.tag}` });
    await channel.send({
      content: `👥 <@${member.id}> was added to the ticket by <@${interaction.user.id}>.`,
      allowedMentions: { users: [member.id, interaction.user.id] },
    });
    await interaction.reply({ content: `Added ${member} to ${channel}.`, ephemeral: true });
    void sendModLog(interaction.guild, "🎫 TICKET PARTICIPANT ADDED", `**Ticket:** #${channel.name}\n**Member added:** ${member.user.tag} (<@${member.id}>)\n**Added by:** ${interaction.user.tag} (<@${interaction.user.id}>)`, 0x858b96);
    return;
  }

  if (!(await getOrCreateGuildConfig(interaction.guild.id)).ticketsEnabled) {
    await interaction.reply({ content: "Tickets are disabled for this server in dashboard settings.", ephemeral: true });
    return;
  }

  const [, action, kindValue] = interaction.customId.split(":");
  if (action !== "form" || !isTicketKind(kindValue)) {
    await interaction.reply({ content: "That ticket form is unavailable.", ephemeral: true });
    return;
  }

  const guild = interaction.guild;
  const staffRoles = getStaffRoles(guild);
  if (staffRoles.length === 0) {
    await interaction.reply({ content: "The ticket staff role isn't configured yet. Please contact a server administrator.", ephemeral: true });
    return;
  }
  const existing = findOpenTicket(guild, interaction.user.id, kindValue);
  if (existing) {
    await interaction.reply({ content: `You already have a ${TICKET_LABELS[kindValue]} ticket: ${existing}.`, ephemeral: true });
    return;
  }

  const answers = ticketQuestions(kindValue).map(({ id, label }) => ({
    name: label,
    value: interaction.fields.getTextInputValue(id).trim(),
  }));
  let parentId: string | null = null;
  const configuredCategoryId = getCachedGuildConfig(guild.id)?.ticketCategoryId?.trim();
  if (configuredCategoryId) {
    const category = guild.channels.cache.get(configuredCategoryId);
    if (category?.type !== ChannelType.GuildCategory) {
      await interaction.reply({
        content: "The configured ticket category is missing. Please contact a server administrator.",
        ephemeral: true,
      });
      return;
    }
    parentId = category.id;
  } else if (interaction.channel?.type === ChannelType.GuildText) {
    parentId = interaction.channel.parentId;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const staffRoleIds = staffRoles.map((role) => role.id);
  const readableTopic = `${TICKET_LABELS[kindValue]} • Opened by <@${interaction.user.id}>`.slice(0, 1024);
  const botId = guild.client.user?.id;
  let channel: TextChannel | null = null;
  try {
    channel = await guild.channels.create({
    name: `ticket-${kindValue}-${safeChannelSuffix(interaction.user.username)}`,
    type: ChannelType.GuildText,
    ...(parentId ? { parent: parentId } : {}),
    topic: readableTopic,
    permissionOverwrites: [
      { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
      {
        id: interaction.user.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.AttachFiles,
          PermissionFlagsBits.EmbedLinks,
        ],
      },
      ...staffRoleIds.map((id) => ({
        id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.ManageMessages,
        ],
      })),
      ...(botId
        ? [{
            id: botId,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory,
              PermissionFlagsBits.ManageChannels,
              PermissionFlagsBits.ManageMessages,
            ],
          }]
        : []),
    ],
    reason: `${TICKET_LABELS[kindValue]} opened by ${interaction.user.tag}`,
  });

    let xp = 0;
    let level = 0;
    let warningCount = 0;
    try {
      const [xpRows, warnings] = await Promise.all([
        db.orm.public.UserXP.where({ guildId: guild.id, userId: interaction.user.id }).all(),
        db.orm.public.Warning.where({ guildId: guild.id, userId: interaction.user.id }).all(),
      ]);
      xp = xpRows[0]?.xp ?? 0;
      level = xpRows[0]?.level ?? 0;
      warningCount = warnings.length;
    } catch (error) {
      console.error("❌ Tickets: couldn't load member stats from the database.", error);
    }
    const member = await guild.members.fetch(interaction.user.id).catch(() => null);
    const statsEmbed = new EmbedBuilder()
      .setColor(0x858b96)
      .setTitle("📊 Member Statistics")
      .setThumbnail(interaction.user.displayAvatarURL({ size: 128 }))
      .addFields(
        { name: "Level", value: `${level}`, inline: true },
        { name: "XP", value: `${xp}`, inline: true },
        { name: "Warnings", value: `${warningCount}`, inline: true },
        { name: "Joined server", value: member?.joinedTimestamp ? `<t:${Math.floor(member.joinedTimestamp / 1000)}:D>` : "Unavailable", inline: true },
        { name: "Discord account", value: `<t:${Math.floor(interaction.user.createdTimestamp / 1000)}:D>`, inline: true },
      )
      .setFooter({ text: "Visible to the ticket opener and staff" });
    const detailsEmbed = new EmbedBuilder()
      .setColor(0x858b96)
      .setTitle("📝 Ticket Details")
      .addFields(answers);
    await channel.send({
      content: [
        `🎫 **${TICKET_LABELS[kindValue]}**`,
        `<@${interaction.user.id}> ${staffRoleIds.map((id) => `<@&${id}>`).join(" ")}`,
        "Please describe what you need help with. Only you and the support team can see this channel.",
      ].join("\n"),
      embeds: [detailsEmbed, statsEmbed],
      components: [ticketControls(kindValue)],
      allowedMentions: { users: [interaction.user.id], roles: staffRoleIds },
    });
    await interaction.editReply({ content: `✅ Your private ticket is ready: ${channel}` });
    void sendModLog(guild, "🎫 TICKET OPENED", `**Ticket:** #${channel.name}\n**Type:** ${TICKET_LABELS[kindValue]}\n**Opened by:** ${interaction.user.tag} (<@${interaction.user.id}>)`, 0x858b96);
  } catch (error) {
    if (channel) await channel.delete("Ticket setup failed").catch(() => undefined);
    console.error("❌ Tickets: couldn't create a ticket from the submitted form.", error);
    const detail = error instanceof Error ? error.message.slice(0, 200) : "Unknown error";
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply({ content: `❌ I couldn't create your ticket. Please contact staff. Details: ${detail}` });
    } else {
      await interaction.reply({ content: `❌ I couldn't create your ticket. Please contact staff. Details: ${detail}`, ephemeral: true });
    }
  }
}

export function startTicketInactivityReminders(guild: Guild): void {
  if (ticketReminderIntervals.has(guild.id)) return;
  const configuredHours = Number(getCachedGuildConfig(guild.id)?.ticketInactivityHours ?? process.env.TICKET_INACTIVITY_HOURS ?? 24);
  const hours = Number.isFinite(configuredHours) && configuredHours > 0 ? configuredHours : 24;
  const inactivityMs = hours * 60 * 60 * 1000;

  const scan = async () => {
    for (const candidate of guild.channels.cache.values()) {
      if (candidate.type !== ChannelType.GuildText || !candidate.name.startsWith("ticket-")) continue;
      try {
        const messages = await candidate.messages.fetch({ limit: 100 });
        const recent = [...messages.values()].sort((a, b) => b.createdTimestamp - a.createdTimestamp);
        const latestHuman = recent.find((message) => !message.author.bot);
        const lastActivity = latestHuman?.createdTimestamp ?? candidate.createdTimestamp;
        const reminderAfterActivity = recent.some((message) =>
          message.author.id === guild.client.user?.id &&
          message.content.startsWith("⏰ **Ticket inactivity reminder**") &&
          message.createdTimestamp > lastActivity,
        );
        if (Date.now() - lastActivity < inactivityMs || reminderAfterActivity) continue;
        await candidate.send({
          content: `⏰ **Ticket inactivity reminder**\nThis ticket has had no new messages for ${hours} hours. Staff can follow up or close it if the issue is resolved.`,
          allowedMentions: { parse: [] },
        });
      } catch (error) {
        console.warn(`⚠️ Tickets: couldn't check inactivity for #${candidate.name}.`, error);
      }
    }
  };

  void scan();
  const interval = setInterval(() => void scan(), 60 * 60 * 1000);
  ticketReminderIntervals.set(guild.id, interval);
}
