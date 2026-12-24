import {
  ActionRowBuilder,
  ButtonInteraction,
  ChannelType,
  ModalBuilder,
  ModalSubmitInteraction,
  OverwriteType,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
  VoiceChannel,
  VoiceState,
} from "discord.js";
import { buildVoicePanelPayload } from "../commands/voicepanel.js";
import { containsBlockedTerm } from "./content-filter.js";
import { getCachedGuildConfig, getOrCreateGuildConfig } from "./guild-config.js";


function voiceSettings(guildId: string) {
  const config = getCachedGuildConfig(guildId);
  return {
    createChannelId: config?.voiceCreateChannelId ?? process.env.VOICE_CREATE_CHANNEL_ID,
    categoryId: config?.voiceCategoryId ?? process.env.VOICE_CATEGORY_ID,
  };
}

function ownerIdFor(channel: VoiceChannel): string | null {
  const botId = channel.guild.client.user?.id;
  const ownerOverwrite = channel.permissionOverwrites.cache.find(
    (overwrite) =>
      overwrite.type === OverwriteType.Member &&
      overwrite.id !== botId &&
      overwrite.allow.has(PermissionFlagsBits.ManageChannels),
  );
  return ownerOverwrite?.id ?? null;
}

function hasBotControlOverwrite(channel: VoiceChannel): boolean {
  const botId = channel.guild.client.user?.id;
  if (!botId) return false;

  const botOverwrite = channel.permissionOverwrites.cache.get(botId);
  return Boolean(
    botOverwrite?.type === OverwriteType.Member &&
      botOverwrite.allow.has(PermissionFlagsBits.ManageChannels),
  );
}

function isTemporary(channel: VoiceChannel): boolean {
  const { createChannelId, categoryId } = voiceSettings(channel.guild.id);
  return Boolean(
    categoryId &&
      channel.id !== createChannelId &&
      channel.parentId === categoryId &&
      hasBotControlOverwrite(channel) &&
      ownerIdFor(channel),
  );
}

async function ownedTemporaryChannel(
  interaction: ButtonInteraction | ModalSubmitInteraction,
): Promise<VoiceChannel | null> {
  if (!interaction.guild) return null;

  const member = await interaction.guild.members.fetch(interaction.user.id);
  const channel = member.voice.channel;
  if (
    !channel ||
    channel.type !== ChannelType.GuildVoice ||
    !isTemporary(channel) ||
    ownerIdFor(channel) !== interaction.user.id
  ) {
    return null;
  }
  return channel;
}

function privateReply(interaction: ButtonInteraction | ModalSubmitInteraction, content: string) {
  return interaction.reply({ content, ephemeral: true });
}

export async function handleVoiceStateUpdate(
  oldState: VoiceState,
  newState: VoiceState,
): Promise<void> {
  try {
    const config = await getOrCreateGuildConfig(newState.guild.id);
    const { createChannelId, categoryId } = voiceSettings(newState.guild.id);
    const oldChannel = oldState.channel;
    if (
      oldChannel?.type === ChannelType.GuildVoice &&
      isTemporary(oldChannel) &&
      oldChannel.members.size === 0
    ) {
      const botMember = oldChannel.guild.members.me;
      const botPermissions = botMember
        ? oldChannel.permissionsFor(botMember)
        : null;

      if (
        !botPermissions?.has([
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.ManageChannels,
        ])
      ) {
        console.warn(
          `⚠️ Dynamic Voice: cannot delete empty room ${oldChannel.id}; grant the bot View Channel and Manage Channels in the voice category.`,
        );
      } else {
        try {
          await oldChannel.delete("Temporary voice channel is empty");
        } catch (error) {
          const errorCode =
            typeof error === "object" && error !== null && "code" in error
              ? error.code
              : undefined;
          console.warn(
            `⚠️ Dynamic Voice: Discord refused to delete empty room ${oldChannel.id}${errorCode ? ` (code ${errorCode})` : ""}; check the bot's channel and category access.`,
          );
        }
      }
    }

    if (
      !config.dynamicVoiceEnabled ||
      !createChannelId ||
      !categoryId ||
      newState.channelId !== createChannelId ||
      oldState.channelId === createChannelId
    ) return;

    const member = newState.member;
    const guild = newState.guild;
    if (!member || member.user.bot) return;

    const category = guild.channels.cache.get(categoryId);
    if (!category || category.type !== ChannelType.GuildCategory) {
      console.error("❌ Dynamic Voice: configured category was not found.");
      return;
    }

    const displayName = member.displayName.trim().slice(0, 80);
    const safeName = displayName
      .replace(/[^\p{L}\p{N}\s_-]/gu, "")
      .trim()
      .slice(0, 80);
    const roomName = containsBlockedTerm(displayName, guild.id)
      ? "Voice Room"
      : safeName || "Voice Room";

    const botId = guild.client.user?.id;
    const channel = await guild.channels.create({
      name: `🔊 ${roomName}`,
      type: ChannelType.GuildVoice,
      parent: categoryId,
      userLimit: config.voiceDefaultUserLimit,
      permissionOverwrites: [
        {
          id: guild.id,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect],
        },
        ...(botId
          ? [
              {
                id: botId,
                allow: [
                  PermissionFlagsBits.ViewChannel,
                  PermissionFlagsBits.Connect,
                  PermissionFlagsBits.ManageChannels,
                  PermissionFlagsBits.MoveMembers,
                  PermissionFlagsBits.SendMessages,
                ],
              },
            ]
          : []),
        {
          id: member.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.Connect,
            PermissionFlagsBits.ManageChannels,
          ],
        },
      ],
      reason: `Temporary voice room for ${member.user.tag}`,
    });

    try {
      await channel.send(buildVoicePanelPayload(member.id));
    } catch (error) {
      console.warn(
        `⚠️ Dynamic Voice: created ${channel.name}, but couldn't post its controls. Check Send Messages permission in the voice-room chat.`,
        error,
      );
    }

    const botMember = guild.members.me;
    const canMoveMember = Boolean(
      botMember &&
        (botMember.permissions.has(PermissionFlagsBits.MoveMembers) ||
          newState.channel
            ?.permissionsFor(botMember)
            ?.has(PermissionFlagsBits.MoveMembers) ||
          channel.permissionsFor(botMember)?.has(PermissionFlagsBits.MoveMembers)),
    );

    if (!canMoveMember) {
      console.warn(
        `⚠️ Dynamic Voice: created ${channel.name}, but could not move ${member.user.tag}. Grant the bot Move Members on the server or both voice channels; the member can join the new room manually for now.`,
      );
      return;
    }

    try {
      await member.voice.setChannel(channel, "Moved into temporary voice room");
    } catch (error) {
      const errorCode =
        typeof error === "object" && error !== null && "code" in error
          ? error.code
          : undefined;

      if (errorCode === 50013) {
        console.warn(
          `⚠️ Dynamic Voice: created ${channel.name}, but Discord refused the move. Check the bot's Move Members permission and the member's Connect permission; the member can join manually.`,
        );
        return;
      }

      await channel
        .delete("Could not move owner into temporary voice room")
        .catch(() => undefined);
      throw error;
    }
  } catch (error) {
    console.error("❌ Dynamic Voice error:", error);
  }
}

export async function handleVoicePanelButton(interaction: ButtonInteraction): Promise<void> {
  const channel = await ownedTemporaryChannel(interaction);
  if (!channel) {
    await privateReply(interaction, "Join your own temporary voice room to use these controls.");
    return;
  }

  const action = interaction.customId.slice("voice_".length);
  if (action === "lock") {
    const everyone = interaction.guild!.roles.everyone;
    const locked = channel.permissionOverwrites.cache.get(everyone.id)?.deny.has(PermissionFlagsBits.Connect) ?? false;
    await channel.permissionOverwrites.edit(everyone, { Connect: locked ? null : false }, {
      reason: `Voice room ${locked ? "unlocked" : "locked"} by its owner`,
    });
    await privateReply(interaction, `🔒 Room ${locked ? "unlocked" : "locked"}.`);
    return;
  }

  if (action === "visibility") {
    const everyone = interaction.guild!.roles.everyone;
    const isPrivate = channel.permissionOverwrites.cache.get(everyone.id)?.deny.has(PermissionFlagsBits.ViewChannel) ?? false;
    await channel.permissionOverwrites.edit(everyone, { ViewChannel: isPrivate ? null : false }, {
      reason: "Voice room visibility changed by its owner",
    });
    await privateReply(interaction, `👁️ Room is now ${isPrivate ? "public" : "private"}.`);
    return;
  }

  const titles: Record<string, string> = {
    rename: "Rename voice room",
    limit: "Set user limit",
    invite: "Invite a user",
    transfer: "Transfer ownership",
  };
  const title = titles[action];
  if (!title) {
    await privateReply(interaction, "That voice control is unavailable.");
    return;
  }

  const input = new TextInputBuilder()
    .setCustomId("value")
    .setLabel(action === "rename" ? "New room name" : action === "limit" ? "User limit (2–99)" : "Member mention or user ID")
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(action === "rename" ? 100 : 25);
  const modal = new ModalBuilder()
    .setCustomId(`voice_modal_${action}`)
    .setTitle(title)
    .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
  await interaction.showModal(modal);
}

export async function handleVoicePanelModal(interaction: ModalSubmitInteraction): Promise<void> {
  const channel = await ownedTemporaryChannel(interaction);
  if (!channel) {
    await privateReply(interaction, "Join your own temporary voice room to use these controls.");
    return;
  }

  const action = interaction.customId.slice("voice_modal_".length);
  const value = interaction.fields.getTextInputValue("value").trim();

  if (action === "rename") {
    if (!value) {
      await privateReply(interaction, "Enter a room name.");
      return;
    }
    if (containsBlockedTerm(value, interaction.guild!.id)) {
      await privateReply(
        interaction,
        "That room name contains language this server filters. Choose another name.",
      );
      return;
    }
    await channel.setName(value.slice(0, 100), "Renamed by its owner");
    await privateReply(interaction, "✏️ Room renamed.");
    return;
  }

  if (action === "limit") {
    const limit = Number(value);
    if (!Number.isInteger(limit) || limit < 2 || limit > 99) {
      await privateReply(interaction, "Enter a whole number from 2 to 99.");
      return;
    }
    await channel.setUserLimit(limit, "Limit changed by its owner");
    await privateReply(interaction, `👥 User limit set to ${limit}.`);
    return;
  }

  if (action !== "invite" && action !== "transfer") {
    await privateReply(interaction, "That voice control is unavailable.");
    return;
  }

  const userId = value.replace(/[<@!>]/g, "");
  if (!/^\d{17,20}$/.test(userId) || userId === interaction.user.id) {
    await privateReply(interaction, "Enter a valid member mention or user ID other than your own.");
    return;
  }
  const member = await interaction.guild!.members.fetch(userId).catch(() => null);
  if (!member || member.user.bot) {
    await privateReply(interaction, "I couldn't find that server member.");
    return;
  }

  if (action === "invite") {
    await channel.permissionOverwrites.edit(member, { ViewChannel: true, Connect: true }, {
      reason: `Invited by voice room owner ${interaction.user.tag}`,
    });
    await interaction.reply({
      content: `➕ Invited ${member} to your room.`,
      ephemeral: true,
      allowedMentions: { users: [] },
    });
    return;
  }

  if (member.voice.channelId !== channel.id) {
    await privateReply(interaction, "The new owner must be in your voice room.");
    return;
  }
  await channel.permissionOverwrites.edit(interaction.user.id, { ManageChannels: null });
  await channel.permissionOverwrites.edit(member.id, {
    ViewChannel: true,
    Connect: true,
    ManageChannels: true,
  });
  await interaction.reply({
    content: `👑 Ownership transferred to ${member}.`,
    ephemeral: true,
    allowedMentions: { users: [] },
  });
}

