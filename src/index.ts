import "dotenv/config";

import {
  ButtonInteraction,
  ChannelType,
  ChatInputCommandInteraction,
  Client,
  Collection,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  ActivityType,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextChannel,
  Interaction,
} from "discord.js";

import * as setupCommand from "./commands/setup.js";
import * as rolesCommand from "./commands/roles.js";
import * as warnCommand from "./commands/warn.js";
import * as warningsCommand from "./commands/warnings.js";
import * as clearwarnsCommand from "./commands/clearwarns.js";
import * as timeoutCommand from "./commands/timeout.js";
import * as untimeoutCommand from "./commands/untimeout.js";
import * as kickCommand from "./commands/kick.js";
import * as banCommand from "./commands/ban.js";
import * as unbanCommand from "./commands/unban.js";
import * as purgeCommand from "./commands/purge.js";
import * as helpCommand from "./commands/help.js";
import * as profileCommand from "./commands/profile.js";
import * as userinfoCommand from "./commands/userinfo.js";
import * as serverinfoCommand from "./commands/serverinfo.js";
import * as avatarCommand from "./commands/avatar.js";
import * as gifCommand from "./commands/gif.js";
import * as pollCommand from "./commands/poll.js";
import * as slowmodeCommand from "./commands/slowmode.js";
import * as lockCommand from "./commands/lock.js";
import * as unlockCommand from "./commands/unlock.js";
import * as nickCommand from "./commands/nick.js";
import * as softbanCommand from "./commands/softban.js";
import * as configCommand from "./commands/config.js";
import * as announceCommand from "./commands/announce.js";
import * as syncmembersCommand from "./commands/syncmembers.js";

import { getOrCreateGuildConfig } from "./utils/guild-config.js";
import { startRepositoryReleaseMonitor } from "./utils/repo-updates.js";
import { sendModLog } from "./utils/modlog.js";
import { consumeRateLimit } from "./utils/rate-limit.js";
import {
  canBotWriteToChannel,
  getBotMember,
  isSafeAssignableRole,
} from "./utils/security.js";
import { safeErrorMessage } from "./utils/errors.js";
import { containsBlockedTerm } from "./utils/content-filter.js";
import { ensureTicketPanel, handleTicketButton, handleTicketModal, startTicketInactivityReminders } from "./utils/tickets.js";
import {
  handleVoicePanelButton,
  handleVoicePanelModal,
  handleVoiceStateUpdate,
} from "./utils/voice.js";
import * as voicepanelCommand from "./commands/voicepanel.js";
import * as suggestCommand from "./commands/suggest.js";
import * as rankCommand from "./commands/rank.js";
import * as leaderboardCommand from "./commands/leaderboard.js";
import * as eightBallCommand from "./commands/8ball.js";
import * as afkCommand from "./commands/afk.js";
import * as coinflipCommand from "./commands/coinflip.js";
import * as rollCommand from "./commands/roll.js";
import * as chooseCommand from "./commands/choose.js";
import * as eventCommand from "./commands/event.js";
import * as giveawayCommand from "./commands/giveaway.js";
import * as endGiveawayCommand from "./commands/endgiveaway.js";
import * as xpAdminCommand from "./commands/xpadmin.js";
import * as giveawaysCommand from "./commands/giveaways.js";
import * as triviaCommand from "./commands/trivia.js";
import * as pokemonCommand from "./commands/pokemon.js";
import { startPokemonScheduler } from "./commands/pokemon.js";
import * as promptCommand from "./commands/prompt.js";
import * as applyCommand from "./commands/apply.js";
import * as balanceCommand from "./commands/balance.js";
import * as dailyCommand from "./commands/daily.js";
import * as workCommand from "./commands/work.js";
import * as giveCommand from "./commands/give.js";
import * as shopCommand from "./commands/shop.js";
import * as buyCommand from "./commands/buy.js";
import * as musicCommand from "./commands/music.js";
import { handleAfkMessage } from "./commands/afk.js";
import { handleEventRSVP } from "./utils/events.js";
import { handleGiveawayEntry, startGiveawayScheduler } from "./utils/giveaways.js";
import { handleTriviaButton } from "./commands/trivia.js";
import { startScheduledPromptWorker } from "./utils/prompts.js";
import { handleApplicationReview, handleApplicationSubmit } from "./utils/applications.js";
import { handleSuggestionOpenButton } from "./commands/suggest.js";
import { startDashboard } from "./utils/dashboard.js";
import { ensureSuggestionPanel, handleSuggestionModal, handleSuggestionVote } from "./utils/suggestions.js";
import { giveXP } from "./utils/xp.js";
import { db } from "./prisma/db.js";
import { handleMusicButton, handleMusicLinkMessage, handleMusicVoiceStateUpdate } from "./utils/music.js";

type CommandModule = {
  data: {
    name: string;
    toJSON(): unknown;
  };
  execute(interaction: ChatInputCommandInteraction): Promise<void>;
};

const token = process.env.DISCORD_TOKEN;
if (!token) {
  throw new Error("DISCORD_TOKEN is missing from .env");
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

const commands = new Collection<string, CommandModule>();

const commandModules: CommandModule[] = [
  setupCommand,
  rolesCommand,
  warnCommand,
  warningsCommand,
  clearwarnsCommand,
  timeoutCommand,
  untimeoutCommand,
  kickCommand,
  banCommand,
  unbanCommand,
  purgeCommand,
  helpCommand,
  profileCommand,
  userinfoCommand,
  serverinfoCommand,
  avatarCommand,
  gifCommand,
  pollCommand,
  slowmodeCommand,
  lockCommand,
  unlockCommand,
  nickCommand,
  softbanCommand,
  configCommand,
  announceCommand,
  syncmembersCommand,
  voicepanelCommand,
  suggestCommand,
  rankCommand,
  leaderboardCommand,
  eightBallCommand,
  afkCommand,
  coinflipCommand,
  rollCommand,
  chooseCommand,
  eventCommand,
  giveawayCommand,
  endGiveawayCommand,
  giveawaysCommand,
  xpAdminCommand,
  triviaCommand,
  pokemonCommand,
  promptCommand,
  applyCommand,
  balanceCommand,
  dailyCommand,
  workCommand,
  giveCommand,
  shopCommand,
  buyCommand,
  musicCommand,
];

for (const command of commandModules) {
  commands.set(command.data.name, command);
}

const COMMAND_PERMISSIONS = new Map<string, bigint>([
  ["setup", PermissionFlagsBits.ManageGuild],
  ["roles", PermissionFlagsBits.ManageRoles],
  ["warn", PermissionFlagsBits.ModerateMembers],
  ["warnings", PermissionFlagsBits.ModerateMembers],
  ["clearwarns", PermissionFlagsBits.ModerateMembers],
  ["vtimeout", PermissionFlagsBits.ModerateMembers],
  ["untimeout", PermissionFlagsBits.ModerateMembers],
  ["kick", PermissionFlagsBits.KickMembers],
  ["ban", PermissionFlagsBits.BanMembers],
  ["unban", PermissionFlagsBits.BanMembers],
  ["purge", PermissionFlagsBits.ManageMessages],
  ["slowmode", PermissionFlagsBits.ManageChannels],
  ["lock", PermissionFlagsBits.ManageChannels],
  ["unlock", PermissionFlagsBits.ManageChannels],
  ["nick", PermissionFlagsBits.ManageNicknames],
  ["softban", PermissionFlagsBits.BanMembers],
  ["config", PermissionFlagsBits.ManageGuild],
  ["syncmembers", PermissionFlagsBits.ManageGuild],
]);

const COMMAND_RATE_LIMITS: Record<string, { limit: number; windowMs: number }> =
  {
    setup: { limit: 3, windowMs: 10 * 60 * 1000 },
    suggest: { limit: 5, windowMs: 10 * 60 * 1000 },
    roles: { limit: 5, windowMs: 10 * 60 * 1000 },
    config: { limit: 10, windowMs: 60 * 1000 },
    warn: { limit: 20, windowMs: 60 * 1000 },
    vtimeout: { limit: 20, windowMs: 60 * 1000 },
    kick: { limit: 10, windowMs: 60 * 1000 },
    ban: { limit: 10, windowMs: 60 * 1000 },
    softban: { limit: 10, windowMs: 60 * 1000 },
    event: { limit: 3, windowMs: 60 * 60 * 1000 },
    giveaway: { limit: 3, windowMs: 24 * 60 * 60 * 1000 },
    apply: { limit: 1, windowMs: 60 * 60 * 1000 },
    give: { limit: 5, windowMs: 60 * 1000 },
    buy: { limit: 5, windowMs: 60 * 1000 },
  };

const SELF_ROLE_KEYS = ["role_gaming", "role_simracing", "role_fps", "role_rpg", "role_streams", "role_videos", "role_announcements", "role_giveaways", "role_events"] as const;

async function handleUnexpectedInteractionError(
  interaction: Interaction,
  error: unknown,
): Promise<void> {
  console.error(`❌ Interaction failed: ${safeErrorMessage(error)}`);

  const payload = {
    content: "❌ Something went wrong while processing that action.",
    ephemeral: true,
  };

  if (!interaction.isRepliable()) {
    return;
  }

  if (interaction.replied || interaction.deferred) {
    await interaction.followUp(payload).catch(() => undefined);
  } else {
    await interaction.reply(payload).catch(() => undefined);
  }
}

client.once(Events.ClientReady, async (readyClient) => {
  readyClient.user.setPresence({ activities: [{ name: "Greybox Studios", type: ActivityType.Watching }], status: "online" });
  console.log(`[Greybox Core] ${readyClient.user.tag} is online as Greybox Sentinel.`);

  console.log("🔄 Starting automatic member resync...");

  for (const guild of readyClient.guilds.cache.values()) {
    try {
      const members = await guild.members.fetch();

      const onboardingConfig = await getOrCreateGuildConfig(guild.id);
      const residentRoleId = onboardingConfig.welcomeRoleId;
      const unverifiedRoleId = onboardingConfig.unverifiedRoleId;

      if (!residentRoleId || !unverifiedRoleId) {
        console.log(`ℹ️ Member resync skipped for ${guild.name}: configure both Resident and Unverified roles in Greybox Sentinel settings.`);
        continue;
      }

      let restored = 0;
      const botMember = await getBotMember(guild);
      const unverifiedRole = guild.roles.cache.get(unverifiedRoleId);
      const canRestoreRole = botMember.permissions.has(PermissionFlagsBits.ManageRoles) && unverifiedRole && isSafeAssignableRole(unverifiedRole, botMember);
      if (!canRestoreRole) console.error(`❌ Member resync skipped role restoration in ${guild.name}: the Unverified role is unavailable or above the bot.`);

      for (const member of members.values()) {
        if (member.user.bot) continue;

        const isResident = member.roles.cache.has(residentRoleId);
        const isUnverified = member.roles.cache.has(unverifiedRoleId);

        if (!isResident && !isUnverified && canRestoreRole) {
          const added = await member.roles.add(unverifiedRoleId, "Automatic member resync").then(() => true).catch(() => false);
          if (added) restored++;
        }
      }

      console.log(
        `✅ Member resync completed for ${guild.name}. Checked: ${members.size} | Roles restored: ${restored}`,
      );
    } catch (error) {
      console.error(`❌ Member resync failed for ${guild.name}:`, error);
    }
  }

  for (const guild of readyClient.guilds.cache.values()) {
    await ensureTicketPanel(guild);
    startTicketInactivityReminders(guild);
    await ensureSuggestionPanel(guild);
  }

  startGiveawayScheduler(readyClient);
  startPokemonScheduler(readyClient);
  startScheduledPromptWorker(readyClient);
  startDashboard(readyClient);
  const configuredGuildId = process.env.GUILD_ID;
  if (configuredGuildId) startRepositoryReleaseMonitor(readyClient, configuredGuildId);
});

client.on(Events.GuildMemberAdd, async (member) => {
  try {
    const config = await getOrCreateGuildConfig(member.guild.id);
    const botMember = await getBotMember(member.guild);

    if (config.unverifiedRoleId) {
      const unverifiedRole = member.guild.roles.cache.get(
        config.unverifiedRoleId,
      );

      if (botMember.permissions.has(PermissionFlagsBits.ManageRoles) && unverifiedRole && isSafeAssignableRole(unverifiedRole, botMember)) {
        await member.roles.add(unverifiedRole, "Greybox Sentinel member onboarding").catch((error) => {
          console.error(`❌ Could not assign Unverified role to ${member.id}:`, error);
        });
      } else {
        console.error(
          `❌ Configured unverified role is unavailable or unsafe in ${member.guild.name}.`,
        );
      }
    }

    if (config.welcomeChannelId) {
      const verificationConfigured = Boolean(config.unverifiedRoleId && config.welcomeRoleId);
      const findPublicTextChannel = (pattern: RegExp) => member.guild.channels.cache.find((channel) => channel.type === ChannelType.GuildText && pattern.test(channel.name));
      const rulesChannel = findPublicTextChannel(/^(rules|server-rules|start-here)$/i);
      const rolesChannel = findPublicTextChannel(/^(roles|self-roles|choose-roles)$/i);
      const generalChannel = findPublicTextChannel(/^(general|chat)$/i);
      const welcomeChannel = member.guild.channels.cache.get(
        config.welcomeChannelId,
      );

      if (
        welcomeChannel?.isTextBased() &&
        canBotWriteToChannel(welcomeChannel as TextChannel, botMember, true)
      ) {
        await (welcomeChannel as TextChannel).send({
          content: `Welcome to Greybox Studios, <@${member.id}>.`,
          embeds: [
            new EmbedBuilder()
              .setColor(0x858b96)
              .setTitle("◉ NEW SIGNAL DETECTED")
              .setDescription(
                [
                  `Welcome **${member.user.username}**.`,
                  "",
                  "You've entered **Greybox Sentinel**.",
                  "",
                  verificationConfigured
                    ? `📜 Read ${rulesChannel ? `<#${rulesChannel.id}>` : "the rules"} and click **I AGREE & ENTER** to unlock the server.`
                    : `📜 Start by reading ${rulesChannel ? `<#${rulesChannel.id}>` : "the rules"}.`,
                  `🎮 ${verificationConfigured ? "After verification, choose your interests" : "Choose your interests"}${rolesChannel ? ` in <#${rolesChannel.id}>` : " in the roles channel"}.`,
                  `💬 Then say hello${generalChannel ? ` in <#${generalChannel.id}>` : " in general"} and explore the community.`,
                ].join("\n"),
              )
              .setFooter({
                text: "Greybox Sentinel • Greybox Studios",
              }),
          ],
          allowedMentions: {
            users: [member.id],
          },
        });
      }
    }

    await sendModLog(
      member.guild,
      "👤 MEMBER JOINED",
      [`**User:** ${member.user.tag}`, `**User ID:** \`${member.id}\``].join(
        "\n",
      ),
      0x4f9d79,
    );
  } catch (error) {
    console.error(`❌ Join handler failed: ${safeErrorMessage(error)}`);
  }
});

client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
  handleMusicVoiceStateUpdate(newState.id, oldState.channelId, newState.channelId);
  await handleVoiceStateUpdate(oldState, newState);
});

client.on(Events.GuildMemberRemove, async (member) => {
  await sendModLog(
    member.guild,
    "🔴 MEMBER LEFT",
    [
      `**User:** ${member.user.tag}`,
      `**User ID:** \`${member.user.id}\``,
      `**Members:** ${member.guild.memberCount}`,
      `**Account Created:** <t:${Math.floor(
        member.user.createdTimestamp / 1000,
      )}:F>`,
    ].join("\n"),
    0xc85f6b,
  );
});

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (interaction.isButton() && interaction.customId.startsWith("music:")) {
      await handleMusicButton(interaction);
      return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("pokemon:")) {
      await pokemonCommand.handleButton(interaction);
      return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("ticket:")) {
      await handleTicketButton(interaction);
      return;
    }

    if (
      interaction.isModalSubmit() &&
      (interaction.customId.startsWith("ticket:form:") ||
        interaction.customId.startsWith("ticket:addparticipant:form:"))
    ) {
      await handleTicketModal(interaction);
      return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("voice_")) {
      await handleVoicePanelButton(interaction);
      return;
    }

    if (interaction.isButton() && interaction.customId === "suggestion:open") {
      await handleSuggestionOpenButton(interaction);
      return;
    }

    if (
      interaction.isModalSubmit() &&
      interaction.customId.startsWith("voice_modal_")
    ) {
      await handleVoicePanelModal(interaction);
      return;
    }

    if (interaction.isModalSubmit() && interaction.customId === "suggestion:create") {
      await handleSuggestionModal(interaction, client);
      return;
    }

    if (interaction.isModalSubmit() && interaction.customId === "application:submit") {
      await handleApplicationSubmit(interaction);
      return;
    }

    if (interaction.isChatInputCommand()) {
      const command = commands.get(interaction.commandName);

      if (!command) {
        await interaction.reply({
          content: "❌ That command is not available.",
          ephemeral: true,
        });
        return;
      }

      const requiredPermission = COMMAND_PERMISSIONS.get(
        interaction.commandName,
      );

      if (
        requiredPermission &&
        !interaction.memberPermissions?.has(requiredPermission)
      ) {
        await interaction.reply({
          content: "❌ You don't have permission to use this command.",
          ephemeral: true,
        });
        return;
      }

      const rateLimit = COMMAND_RATE_LIMITS[interaction.commandName];

      if (rateLimit) {
        const result = consumeRateLimit(
          `command:${interaction.guildId ?? "dm"}:${interaction.user.id}:${interaction.commandName}`,
          rateLimit.limit,
          rateLimit.windowMs,
        );

        if (!result.allowed) {
          const seconds = Math.max(1, Math.ceil(result.retryAfterMs / 1000));

          await interaction.reply({
            content: `⏳ You're using \`/${interaction.commandName}\` too quickly. Try again in **${seconds}s**.`,
            ephemeral: true,
          });
          return;
        }
      }

      await command.execute(interaction);
      return;
    }

    if (!interaction.isButton()) {
      return;
    }

    if (interaction.customId.startsWith("poll:")) {
      await pollCommand.handlePollButton(interaction);
      return;
    }

    if (interaction.customId.startsWith("trivia:")) {
      await handleTriviaButton(interaction);
      return;
    }

    if (interaction.customId.startsWith("event:rsvp:")) {
      await handleEventRSVP(interaction);
      return;
    }

    if (interaction.customId.startsWith("giveaway:enter:")) {
      await handleGiveawayEntry(interaction);
      return;
    }

    if (interaction.customId.startsWith("application:review:")) {
      await handleApplicationReview(interaction);
      return;
    }

    if (interaction.customId.startsWith("suggestion:vote:")) {
      await handleSuggestionVote(interaction);
      return;
    }

    if (interaction.customId === "agree_rules") {
      if (!interaction.guild) {
        await interaction.reply({
          content: "❌ This button can only be used inside the server.",
          ephemeral: true,
        });
        return;
      }

      const rate = consumeRateLimit(
        `button:verify:${interaction.guild.id}:${interaction.user.id}`,
        2,
        10 * 60 * 1000,
      );

      if (!rate.allowed) {
        await interaction.reply({
          content: "⏳ Verification was requested too often. Try again later.",
          ephemeral: true,
        });
        return;
      }

      const config = await getOrCreateGuildConfig(interaction.guild.id);
      const member = await interaction.guild.members.fetch(interaction.user.id);
      const botMember = await getBotMember(interaction.guild);

      if (!config.unverifiedRoleId || !config.welcomeRoleId) {
        await interaction.reply({
          content: "❌ Verification roles are not configured.",
          ephemeral: true,
        });
        return;
      }

      const unverifiedRole = interaction.guild.roles.cache.get(
        config.unverifiedRoleId,
      );
      const residentRole = interaction.guild.roles.cache.get(
        config.welcomeRoleId,
      );

      if (
        !botMember.permissions.has(PermissionFlagsBits.ManageRoles) ||
        !unverifiedRole ||
        !residentRole ||
        !isSafeAssignableRole(unverifiedRole, botMember) ||
        !isSafeAssignableRole(residentRole, botMember)
      ) {
        await interaction.reply({
          content: "❌ Greybox Sentinel needs Manage Roles, and both verification roles must be below the bot and safe to assign.",
          ephemeral: true,
        });
        return;
      }

      if (!member.roles.cache.has(unverifiedRole.id)) {
        await interaction.reply({
          content:
            "ℹ️ Your account is already verified or isn't awaiting verification.",
          ephemeral: true,
        });
        return;
      }

      await member.roles.remove(unverifiedRole, "Member accepted server rules");
      await member.roles.add(residentRole, "Member accepted server rules");

      const rolesChannel = interaction.guild.channels.cache.find((channel) => channel.type === ChannelType.GuildText && /^(roles|self-roles|choose-roles)$/i.test(channel.name));
      await interaction.reply({
        content: `**Welcome to Greybox Studios.** You're officially a Resident.${rolesChannel ? ` Choose your interests in <#${rolesChannel.id}>.` : " You can now see the server channels."}`,
        ephemeral: true,
        allowedMentions: { parse: [] },
      });

      await sendModLog(
        interaction.guild,
        "🟢 MEMBER VERIFIED",
        [
          `**User:** ${interaction.user.tag}`,
          `**User ID:** \`${interaction.user.id}\``,
        ].join("\n"),
        0x4f9d79,
      );

      return;
    }

    const roleIndex = SELF_ROLE_KEYS.indexOf(interaction.customId as typeof SELF_ROLE_KEYS[number]);
    if (roleIndex < 0) {
      return;
    }

    if (!interaction.guild) {
      await interaction.reply({
        content: "❌ This button can only be used inside the server.",
        ephemeral: true,
      });
      return;
    }

    const rate = consumeRateLimit(
      `button:self-role:${interaction.guild.id}:${interaction.user.id}`,
      15,
      60 * 1000,
    );

    if (!rate.allowed) {
      await interaction.reply({
        content: "⏳ You're changing roles too quickly. Try again in a moment.",
        ephemeral: true,
      });
      return;
    }

    const config = await getOrCreateGuildConfig(interaction.guild.id);
    const roleId = config.selfAssignableRoleIds[roleIndex];
    if (!roleId) {
      await interaction.reply({ content: "This self-select role is not configured yet. Please contact a server administrator.", ephemeral: true });
      return;
    }
    const member = await interaction.guild.members.fetch(interaction.user.id);
    const botMember = await getBotMember(interaction.guild);
    const role = interaction.guild.roles.cache.get(roleId);

    if (!role) {
      await interaction.reply({
        content: "❌ I couldn't find that role.",
        ephemeral: true,
      });
      return;
    }

    if (!isSafeAssignableRole(role, botMember)) {
      await interaction.reply({
        content:
          "❌ That role is not configured as a safe self-selectable role.",
        ephemeral: true,
      });
      return;
    }

    if (
      config.unverifiedRoleId &&
      member.roles.cache.has(config.unverifiedRoleId)
    ) {
      await interaction.reply({
        content: "❌ Please accept the server rules before choosing roles.",
        ephemeral: true,
      });
      return;
    }

    if (member.roles.cache.has(role.id)) {
      await member.roles.remove(role, "Self-select role removed by member");

      await interaction.reply({
        content: `➖ Removed **${role.name}**.`,
        ephemeral: true,
      });
    } else {
      await member.roles.add(role, "Self-select role added by member");

      await interaction.reply({
        content: `➕ Added **${role.name}**.`,
        ephemeral: true,
      });
    }

    return;
  } catch (error) {
    await handleUnexpectedInteractionError(interaction, error);
  }
});

type TrackedSpamMessage = {
  timestamp: number;
  id: string;
};

const spamTracker = new Map<string, TrackedSpamMessage[]>();

async function awardMessageXP(message: import("discord.js").Message): Promise<void> {
  if (!message.guild) return;
  try {
    const xpMember = message.member ?? await message.guild.members.fetch(message.author.id).catch(() => null);
    const levelUp = await giveXP(message.guild.id, message.author.id, message.channelId, xpMember?.roles.cache.map((role) => role.id) ?? []);
    if (levelUp) {
      const rewards = await db.orm.public.XPLevelReward.where({ guildId: message.guild.id, level: levelUp.level }).all();
      let rewardText = "";
      if (rewards[0]) {
        const role = message.guild.roles.cache.get(rewards[0].roleId);
        const member = message.member ?? await message.guild.members.fetch(message.author.id).catch(() => null);
        const botMember = await getBotMember(message.guild);
        if (role && member?.manageable && !member.roles.cache.has(role.id) && isSafeAssignableRole(role, botMember)) {
          await member.roles.add(role, `Reached XP level ${levelUp.level}`);
          rewardText = ` You also earned **${role.name}**!`;
        }
      }
      await message.reply({
        content: `⭐ **${message.author.username}** reached **Level ${levelUp.level}**!${rewardText}`,
        allowedMentions: { parse: [] },
      });
    }
  } catch (error) {
    console.error(`❌ Could not award XP to ${message.author.id}: ${safeErrorMessage(error)}`);
  }
}

const MAX_SPAM_TRACKER_ENTRIES = 10_000;

client.on(Events.MessageCreate, async (message) => {
  if (message.author.bot || !message.guild) {
    return;
  }

  try {
    const member = message.member;

    if (containsBlockedTerm(message.content, message.guild.id)) {
      const botMember = await getBotMember(message.guild);
      const canDelete = botMember
        .permissionsIn(message.channelId)
        .has(PermissionFlagsBits.ManageMessages);
      let removed = false;

      if (canDelete) {
        removed = await message.delete().then(() => true).catch(() => false);
      }

      if (removed) {
        await message.channel
          .send({
            content: `${message.author}, that message was removed because it contained prohibited language.`,
            allowedMentions: { users: [message.author.id] },
          })
          .then((notice) => {
            setTimeout(() => {
              notice.delete().catch(() => undefined);
            }, 7_000);
          })
          .catch(() => undefined);

        const filterConfig = await getOrCreateGuildConfig(message.guild.id);
        if (filterConfig.blockedTermAction === "warn" || filterConfig.blockedTermAction === "timeout") {
          await db.orm.public.Warning.create({
            guildId: message.guild.id,
            userId: message.author.id,
            moderatorId: client.user?.id ?? "Greybox Sentinel",
            reason: "Automatic action: prohibited language",
          });
          if (filterConfig.blockedTermAction === "timeout" && message.member?.moderatable) {
            await message.member.timeout(filterConfig.blockedTermTimeoutMinutes * 60_000, "Automatic action: prohibited language").catch(() => undefined);
          }
        }
      } else {
        console.error(
          `❌ Content filter could not remove a message in ${message.guild.name}; check the bot's Manage Messages permission.`,
        );
      }

      await sendModLog(
        message.guild,
        "🚫 PROHIBITED LANGUAGE REMOVED",
        [
          `**Member:** ${message.author.tag}`,
          `**Channel:** ${message.channel}`,
          `**Action:** ${removed ? "Message deleted" : "Could not delete; permission check required"}`,
        ].join("\n"),
        0xc85f6b,
      );
      return;
    }

    await handleAfkMessage(message);
    await handleMusicLinkMessage(message);

    if (
      member?.permissions.has(PermissionFlagsBits.ManageMessages) ||
      member?.permissions.has(PermissionFlagsBits.Administrator)
    ) {
      await awardMessageXP(message);
      return;
    }

    const config = await getOrCreateGuildConfig(message.guild.id);

    const botMember = await getBotMember(message.guild);

    if (config.spamProtection) {
      const now = Date.now();
      const key = `${message.guild.id}:${message.author.id}`;

      const tracked = spamTracker.get(key) ?? [];
      const recent = tracked.filter((entry) => now - entry.timestamp < 5_000);

      recent.push({
        timestamp: now,
        id: message.id,
      });

      spamTracker.set(key, recent);

      if (spamTracker.size > MAX_SPAM_TRACKER_ENTRIES) {
        const oldestKey = spamTracker.keys().next().value;

        if (oldestKey) {
          spamTracker.delete(oldestKey);
        }
      }

      if (recent.length >= 6) {
        const channel = message.channel;

        const channelPermissions = botMember.permissionsIn(message.channelId);

        const canDelete =
          channelPermissions?.has(PermissionFlagsBits.ManageMessages) ?? false;

        const canTimeout = Boolean(message.member?.moderatable && message.guild.members.me?.permissions.has(PermissionFlagsBits.ModerateMembers));

        if (canDelete) {
          for (const entry of recent) {
            const spamMessage = await channel.messages
              .fetch(entry.id)
              .catch(() => null);

            if (spamMessage) {
              await spamMessage.delete().catch(() => undefined);
            }
          }
        }

        await db.orm.public.Warning.create({ guildId: message.guild.id, userId: message.author.id, moderatorId: client.user?.id ?? "Greybox Sentinel", reason: "Automatic spam protection" });
        const spamWarnings = await db.orm.public.Warning.where({ guildId: message.guild.id, userId: message.author.id }).all();
        const warningCount = spamWarnings.length;
        let punishment = canDelete ? "Spam messages deleted" : "Messages could not be deleted";
        if (message.member?.bannable && warningCount >= config.warnBanThreshold) {
          await message.member.ban({ reason: `Automatic spam escalation at ${warningCount} warnings.` }).catch(() => undefined);
          punishment += " + automatic ban";
        } else if (message.member?.kickable && warningCount >= config.warnKickThreshold) {
          await message.member.kick(`Automatic spam escalation at ${warningCount} warnings.`).catch(() => undefined);
          punishment += " + automatic kick";
        } else if (canTimeout && message.member) {
          const timeoutMinutes = warningCount >= config.warnLongTimeout ? config.warnLongTimeoutMinutes : warningCount >= config.warnTimeoutThreshold ? config.warnTimeoutMinutes : 1;
          await message.member.timeout(timeoutMinutes * 60_000, `Automatic spam protection (${warningCount} warnings)`).catch(() => undefined);
          punishment += ` + ${timeoutMinutes}-minute timeout (${warningCount} warnings)`;
        }

        await sendModLog(
          message.guild,
          "🚨 SPAM DETECTED",
          [
            `**Member:** ${message.author.tag}`,
            `**Channel:** ${channel}`,
            `**Action:** ${punishment}`,
            "**Detection:** 6 messages within 5 seconds",
          ].join("\n"),
          0xc85f6b,
        );

        spamTracker.delete(key);
        return;
      }
    }

    let disallowedInvite = false;
    if (config.inviteProtection) {
      const inviteRegex =
        /(?:https?:\/\/)?(?:www\.)?(?:discord\.gg|discord(?:app)?\.com\/invite)\/[a-zA-Z0-9-]+/i;

      if (inviteRegex.test(message.content)) {
        disallowedInvite = true;
        const channelPermissions = botMember.permissionsIn(message.channelId);

        if (channelPermissions?.has(PermissionFlagsBits.ManageMessages)) {
          await message.delete().catch(() => undefined);

          await message.channel
            .send({
              content: "🚫 Discord invites are not allowed here.",
              allowedMentions: { parse: [] },
            })
            .then((warning) => {
              setTimeout(() => {
                warning.delete().catch(() => undefined);
              }, 5_000);
            })
            .catch(() => undefined);
        }

        await sendModLog(
          message.guild,
          "🚫 DISCORD INVITE BLOCKED",
          [
            `**Member:** ${message.author.tag}`,
            `**Channel:** ${message.channel}`,
            `**Reason:** Discord invite link`,
          ].join("\n"),
          0xc85f6b,
        );
      }
    }

    if (!disallowedInvite) await awardMessageXP(message);
  } catch (error) {
    console.error(`❌ Message protection failed: ${safeErrorMessage(error)}`);
  }
});

setInterval(() => {
  const cutoff = Date.now() - 5_000;

  for (const [key, entries] of spamTracker) {
    const recent = entries.filter((entry) => entry.timestamp >= cutoff);

    if (recent.length === 0) {
      spamTracker.delete(key);
    } else {
      spamTracker.set(key, recent);
    }
  }
}, 30_000).unref();

client.login(token).catch((error) => {
  console.error(`❌ Discord login failed: ${safeErrorMessage(error)}`);
  process.exitCode = 1;
});
