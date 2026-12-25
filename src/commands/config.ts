import {
    ChannelType,
    ChatInputCommandInteraction,
    EmbedBuilder,
    PermissionFlagsBits,
    Role,
    SlashCommandBuilder,
    TextChannel,
} from "discord.js";
import { sendModLog } from "../utils/modlog.js";
import {
    getBotMember,
    canBotWriteToChannel,
    isSafeAssignableRole,
    validateWarningEscalation,
} from "../utils/security.js";
import {
    getOrCreateGuildConfig,
    updateGuildConfig,
} from "../utils/guild-config.js";
import { db } from "../prisma/db.js";

export const data = new SlashCommandBuilder()
    .setName("config")
    .setDescription("Configure Greybox Sentinel for this server.")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((subcommand) =>
        subcommand
            .setName("view")
            .setDescription("View the current Greybox Sentinel configuration.")
    )
    .addSubcommand((subcommand) =>
        subcommand
            .setName("channels")
            .setDescription("Configure Greybox Sentinel channels.")
            .addChannelOption((option) =>
                option
                    .setName("welcome")
                    .setDescription("Welcome channel.")
                    .addChannelTypes(ChannelType.GuildText)
                    .setRequired(false)
            )
            .addChannelOption((option) =>
                option
                    .setName("modlog")
                    .setDescription("Moderation log channel.")
                    .addChannelTypes(ChannelType.GuildText)
                    .setRequired(false)
            )
            .addChannelOption((option) =>
                option
                    .setName("applications")
                    .setDescription("Private staff-application review channel.")
                    .addChannelTypes(ChannelType.GuildText)
                    .setRequired(false)
            )
    )
    .addSubcommand((subcommand) =>
        subcommand
            .setName("roles")
            .setDescription("Configure Greybox Sentinel roles.")
            .addRoleOption((option) =>
                option
                    .setName("welcome")
                    .setDescription("Role given to verified members.")
                    .setRequired(false)
            )
            .addRoleOption((option) =>
                option
                    .setName("unverified")
                    .setDescription("Role given to new members.")
                    .setRequired(false)
            )
    )
    .addSubcommand((subcommand) =>
        subcommand
            .setName("protection")
            .setDescription("Configure automatic protection.")
            .addStringOption((option) =>
                option
                    .setName("spam")
                    .setDescription("Spam protection.")
                    .setRequired(false)
                    .addChoices(
                        { name: "Enabled", value: "enabled" },
                        { name: "Disabled", value: "disabled" }
                    )
            )
            .addStringOption((option) =>
                option
                    .setName("invites")
                    .setDescription("Discord invite protection.")
                    .setRequired(false)
                    .addChoices(
                        { name: "Enabled", value: "enabled" },
                        { name: "Disabled", value: "disabled" }
                    )
            )
            .addStringOption((option) =>
                option
                    .setName("links")
                    .setDescription("Link protection.")
                    .setRequired(false)
                    .addChoices(
                        { name: "Enabled", value: "enabled" },
                        { name: "Disabled", value: "disabled" }
                    )
            )
            .addStringOption((option) => option.setName("blocked-action").setDescription("Action for prohibited-language messages.").addChoices({ name: "Delete only", value: "delete" }, { name: "Delete and warn", value: "warn" }, { name: "Delete and timeout", value: "timeout" }))
            .addIntegerOption((option) => option.setName("blocked-timeout-minutes").setDescription("Timeout length when blocked-action is timeout.").setMinValue(1).setMaxValue(40320))
    )
    .addSubcommand((subcommand) =>
        subcommand
            .setName("warnings")
            .setDescription("Configure warning escalation.")
            .addIntegerOption((option) =>
                option
                    .setName("timeout")
                    .setDescription("Warnings required for the first timeout.")
                    .setMinValue(1)
                    .setMaxValue(50)
            )
            .addIntegerOption((option) =>
                option
                    .setName("timeout-minutes")
                    .setDescription("Duration of the first timeout in minutes.")
                    .setMinValue(1)
                    .setMaxValue(40320)
            )
            .addIntegerOption((option) =>
                option
                    .setName("long-timeout")
                    .setDescription("Warnings required for the longer timeout.")
                    .setMinValue(2)
                    .setMaxValue(50)
            )
            .addIntegerOption((option) =>
                option
                    .setName("long-timeout-minutes")
                    .setDescription("Duration of the longer timeout in minutes.")
                    .setMinValue(1)
                    .setMaxValue(40320)
            )
            .addIntegerOption((option) =>
                option
                    .setName("kick")
                    .setDescription("Warnings required for an automatic kick.")
                    .setMinValue(3)
                    .setMaxValue(50)
            )
            .addIntegerOption((option) =>
                option
                    .setName("ban")
                    .setDescription("Warnings required for an automatic ban.")
                    .setMinValue(4)
                    .setMaxValue(50)
            )
    )
    .addSubcommand((subcommand) =>
        subcommand
            .setName("xp")
            .setDescription("Configure XP awards and excluded channels.")
            .addBooleanOption((option) => option.setName("enabled").setDescription("Turn chat XP on or off."))
            .addIntegerOption((option) => option.setName("minimum").setDescription("Minimum XP per eligible message.").setMinValue(1).setMaxValue(100))
            .addIntegerOption((option) => option.setName("maximum").setDescription("Maximum XP per eligible message.").setMinValue(1).setMaxValue(200))
            .addIntegerOption((option) => option.setName("cooldown-seconds").setDescription("Per-member XP cooldown.").setMinValue(15).setMaxValue(3600))
            .addChannelOption((option) => option.setName("channel").setDescription("Channel to add to or remove from the XP exclusion list.").addChannelTypes(ChannelType.GuildText))
            .addStringOption((option) => option.setName("channel-action").setDescription("How to change the selected channel.").addChoices({ name: "Exclude", value: "add" }, { name: "Allow XP", value: "remove" }))
            .addRoleOption((option) => option.setName("multiplier-role").setDescription("Role that earns bonus XP."))
            .addIntegerOption((option) => option.setName("multiplier-percent").setDescription("Bonus multiplier percent (200 = double XP).").setMinValue(100).setMaxValue(500))
            .addBooleanOption((option) => option.setName("multiplier-enabled").setDescription("Disable the currently configured role bonus."))
    )
    .addSubcommand((subcommand) =>
        subcommand
            .setName("xp-reward")
            .setDescription("Assign a safe role when members reach a level.")
            .addStringOption((option) => option.setName("action").setDescription("Set or remove a level reward.").setRequired(true).addChoices({ name: "Set reward", value: "set" }, { name: "Remove reward", value: "remove" }))
            .addIntegerOption((option) => option.setName("level").setDescription("Level that earns the role.").setRequired(true).setMinValue(1).setMaxValue(100))
            .addRoleOption((option) => option.setName("role").setDescription("Safe role granted at this level."))
    );

export async function execute(interaction: ChatInputCommandInteraction) {
    if (!interaction.guild) {
        await interaction.reply({
            content: "❌ This command can only be used inside the server.",
            ephemeral: true,
        });
        return;
    }

    try {
        const config = await getOrCreateGuildConfig(interaction.guild.id);
        const subcommand = interaction.options.getSubcommand();

        if (subcommand === "view") {
            const xpRewards = await db.orm.public.XPLevelReward.where({ guildId: interaction.guild.id }).all();
            const embed = new EmbedBuilder()
                .setColor(0x858b96)
                .setTitle("⚙️ GREYBOX SENTINEL CONFIGURATION")
                .setDescription(
                    `Current configuration for **${interaction.guild.name}**.`
                )
                .addFields(
                    {
                        name: "📡 Channels",
                        value: [
                            `Welcome: ${config.welcomeChannelId ? `<#${config.welcomeChannelId}>` : "Not configured"}`,
                            `Mod Log: ${config.modLogChannelId ? `<#${config.modLogChannelId}>` : "Not configured"}`,
                            `Applications: ${config.applicationChannelId ? `<#${config.applicationChannelId}>` : "Not configured"}`,
                        ].join("\n"),
                    },
                    {
                        name: "🎭 Roles",
                        value: [
                            `Welcome Role: ${config.welcomeRoleId ? `<@&${config.welcomeRoleId}>` : "Not configured"}`,
                            `Unverified Role: ${config.unverifiedRoleId ? `<@&${config.unverifiedRoleId}>` : "Not configured"}`,
                        ].join("\n"),
                    },
                    {
                        name: "🛡️ Protection",
                        value: [
                            `Spam: ${config.spamProtection ? "🟢 Enabled" : "🔴 Disabled"}`,
                            `Invites: ${config.inviteProtection ? "🟢 Enabled" : "🔴 Disabled"}`,
                            `Links: ${config.linkProtection ? "🟢 Enabled" : "🔴 Disabled"}`,
                            `Blocked terms: ${config.blockedTermAction}${config.blockedTermAction === "timeout" ? ` (${config.blockedTermTimeoutMinutes} min)` : ""}`,
                        ].join("\n"),
                    },
                    {
                        name: "⭐ Progression",
                        value: [
                            `XP: ${config.xpEnabled ? "Enabled" : "Disabled"}`,
                            `Reward: ${config.xpMinReward}–${config.xpMaxReward} XP every ${config.xpCooldownSeconds}s`,
                            `Role bonus: ${config.xpMultiplierRoleId ? `<@&${config.xpMultiplierRoleId}> at ${config.xpMultiplierPercent}%` : "None"}`,
                            `Excluded channels: ${config.xpExcludedChannelIds.length ? config.xpExcludedChannelIds.map((id) => `<#${id}>`).join(", ") : "None"}`,
                            `Level roles: ${xpRewards.length ? xpRewards.map((reward) => `Level ${reward.level} → <@&${reward.roleId}>`).join(", ") : "None"}`,
                        ].join("\n"),
                    },
                    {
                        name: "⚠️ Warning Escalation",
                        value: [
                            `${config.warnTimeoutThreshold} warnings → ${config.warnTimeoutMinutes} min timeout`,
                            `${config.warnLongTimeout} warnings → ${config.warnLongTimeoutMinutes} min timeout`,
                            `${config.warnKickThreshold} warnings → kick`,
                            `${config.warnBanThreshold} warnings → ban`,
                        ].join("\n"),
                    }
                )
                .setFooter({
                    text: "Greybox Sentinel • Server Configuration",
                })
                .setTimestamp();

            await interaction.reply({
                embeds: [embed],
                ephemeral: true,
            });
            return;
        }

        if (subcommand === "xp") {
            const enabled = interaction.options.getBoolean("enabled");
            const minimum = interaction.options.getInteger("minimum");
            const maximum = interaction.options.getInteger("maximum");
            const cooldownSeconds = interaction.options.getInteger("cooldown-seconds");
            const channel = interaction.options.getChannel("channel");
            const channelAction = interaction.options.getString("channel-action");
            const multiplierRole = interaction.options.getRole("multiplier-role");
            const multiplierPercent = interaction.options.getInteger("multiplier-percent");
            const multiplierEnabled = interaction.options.getBoolean("multiplier-enabled");
            const nextMinimum = minimum ?? config.xpMinReward;
            const nextMaximum = maximum ?? config.xpMaxReward;
            if (nextMinimum > nextMaximum) {
                await interaction.reply({ content: "Minimum XP must be less than or equal to maximum XP.", ephemeral: true });
                return;
            }
            if (Boolean(channel) !== Boolean(channelAction)) {
                await interaction.reply({ content: "Choose both a channel and whether to exclude or allow it.", ephemeral: true });
                return;
            }
            if (enabled === null && minimum === null && maximum === null && cooldownSeconds === null && !channel && !multiplierRole && multiplierPercent === null && multiplierEnabled === null) {
                await interaction.reply({ content: "Change at least one XP setting.", ephemeral: true });
                return;
            }
            const excluded = new Set(config.xpExcludedChannelIds);
            if (channel && channelAction === "add") excluded.add(channel.id);
            if (channel && channelAction === "remove") excluded.delete(channel.id);
            await updateGuildConfig(interaction.guild.id, {
                ...(enabled !== null ? { xpEnabled: enabled } : {}),
                ...(minimum !== null ? { xpMinReward: minimum } : {}),
                ...(maximum !== null ? { xpMaxReward: maximum } : {}),
                ...(cooldownSeconds !== null ? { xpCooldownSeconds: cooldownSeconds } : {}),
                ...(channel ? { xpExcludedChannelIds: [...excluded] } : {}),
                ...(multiplierRole ? { xpMultiplierRoleId: multiplierRole.id } : {}),
                ...(multiplierPercent !== null ? { xpMultiplierPercent: multiplierPercent } : {}),
                ...(multiplierEnabled === false ? { xpMultiplierRoleId: null } : {}),
            });
            await interaction.reply({ content: "XP settings updated.", ephemeral: true });
            return;
        }

        if (subcommand === "xp-reward") {
            const action = interaction.options.getString("action", true);
            const level = interaction.options.getInteger("level", true);
            const selectedRole = interaction.options.getRole("role");
            const role = selectedRole ? interaction.guild.roles.cache.get(selectedRole.id) ?? null : null;
            if (action === "set") {
                if (!role) {
                    await interaction.reply({ content: "Choose a role for the level reward.", ephemeral: true });
                    return;
                }
                const botMember = await getBotMember(interaction.guild);
                if (!isSafeAssignableRole(role, botMember)) {
                    await interaction.reply({ content: "Greybox Sentinel cannot safely grant that role. Move it below the bot and remove sensitive permissions.", ephemeral: true });
                    return;
                }
                const existing = await db.orm.public.XPLevelReward.where({ guildId: interaction.guild.id, level }).all();
                if (existing[0]) await db.orm.public.XPLevelReward.where({ id: existing[0].id }).update({ roleId: role.id });
                else await db.orm.public.XPLevelReward.create({ id: crypto.randomUUID(), guildId: interaction.guild.id, level, roleId: role.id });
                await interaction.reply({ content: `Members reaching level ${level} will receive **${role.name}**.`, ephemeral: true });
                return;
            }
            await db.runtime().execute(db.raw.sql`DELETE FROM "public"."XPLevelReward" WHERE "guildId" = ${interaction.guild.id} AND "level" = ${level}`.affectedCount().build());
            await interaction.reply({ content: `Removed the role reward for level ${level}.`, ephemeral: true });
            return;
        }

        if (subcommand === "channels") {
            const welcome = interaction.options.getChannel("welcome");
            const modLog = interaction.options.getChannel("modlog");
            const applications = interaction.options.getChannel("applications");

            if (!welcome && !modLog && !applications) {
                await interaction.reply({
                    content: "❌ Provide at least one channel to configure.",
                    ephemeral: true,
                });
                return;
            }

            const botMember = await getBotMember(interaction.guild);
            const updates: {
                welcomeChannelId?: string;
                modLogChannelId?: string;
                applicationChannelId?: string;
            } = {};

            if (welcome) {
                const welcomeChannel = welcome as unknown as TextChannel;

                if (
                    welcomeChannel.type !== ChannelType.GuildText ||
                    !canBotWriteToChannel(welcomeChannel, botMember, true)
                ) {
                    await interaction.reply({
                        content:
                            "❌ I can't use the selected welcome channel. Ensure it is a text channel where Greybox Sentinel can view and send messages.",
                        ephemeral: true,
                    });
                    return;
                }

                updates.welcomeChannelId = welcome.id;
            }

            if (modLog) {
                const modLogChannel = modLog as unknown as TextChannel;

                if (
                    modLogChannel.type !== ChannelType.GuildText ||
                    !canBotWriteToChannel(modLogChannel, botMember, true)
                ) {
                    await interaction.reply({
                        content:
                            "❌ I can't use the selected mod-log channel. Greybox Sentinel needs View Channel, Send Messages and Embed Links.",
                        ephemeral: true,
                    });
                    return;
                }

                updates.modLogChannelId = modLog.id;
            }

            if (applications) {
                const applicationChannel = applications as unknown as TextChannel;
                if (applicationChannel.type !== ChannelType.GuildText || !canBotWriteToChannel(applicationChannel, botMember, true)) {
                    await interaction.reply({ content: "❌ I can't use the selected applications channel. Greybox Sentinel needs View Channel, Send Messages and Embed Links.", ephemeral: true });
                    return;
                }
                updates.applicationChannelId = applications.id;
            }

            await updateGuildConfig(interaction.guild.id, updates);

            await interaction.reply({
                content: "✅ Channel configuration updated.",
                ephemeral: true,
            });

            await sendModLog(
                interaction.guild,
                "⚙️ CHANNEL CONFIGURATION UPDATED",
                [
                    `**Moderator:** <@${interaction.user.id}>`,
                    welcome ? `**Welcome:** <#${welcome.id}>` : null,
                    modLog ? `**Mod Log:** <#${modLog.id}>` : null,
                    applications ? `**Applications:** <#${applications.id}>` : null,
                ]
                    .filter(Boolean)
                    .join("\n"),
                0x4f9d79
            );
            return;
        }

        if (subcommand === "roles") {
            const welcomeRole = interaction.options.getRole("welcome");
            const unverifiedRole = interaction.options.getRole("unverified");

            if (!welcomeRole && !unverifiedRole) {
                await interaction.reply({
                    content: "❌ Provide at least one role to configure.",
                    ephemeral: true,
                });
                return;
            }

            const botMember = await getBotMember(interaction.guild);
            if ((welcomeRole || unverifiedRole) && !botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
                await interaction.reply({ content: "Greybox Sentinel needs Manage Roles before verification roles can be configured.", ephemeral: true });
                return;
            }
            const updates: {
                welcomeRoleId?: string;
                unverifiedRoleId?: string;
            } = {};

            for (const selectedRole of [welcomeRole, unverifiedRole]) {
                if (!selectedRole) continue;

                const role = selectedRole as Role;

                if (!isSafeAssignableRole(role, botMember)) {
                    await interaction.reply({
                        content:
                            `❌ **${role.name}** cannot be used by Greybox Sentinel. The role must be unmanaged, below Greybox Sentinel's highest role, and have no dangerous moderation permissions.`,
                        ephemeral: true,
                    });
                    return;
                }
            }

            if (welcomeRole) {
                updates.welcomeRoleId = welcomeRole.id;
            }

            if (unverifiedRole) {
                updates.unverifiedRoleId = unverifiedRole.id;
            }

            await updateGuildConfig(interaction.guild.id, updates);

            await interaction.reply({
                content: "✅ Role configuration updated.",
                ephemeral: true,
            });

            await sendModLog(
                interaction.guild,
                "⚙️ ROLE CONFIGURATION UPDATED",
                [
                    `**Moderator:** <@${interaction.user.id}>`,
                    welcomeRole ? `**Welcome Role:** <@&${welcomeRole.id}>` : null,
                    unverifiedRole
                        ? `**Unverified Role:** <@&${unverifiedRole.id}>`
                        : null,
                ]
                    .filter(Boolean)
                    .join("\n"),
                0x4f9d79
            );
            return;
        }

        if (subcommand === "protection") {
            const spam = interaction.options.getString("spam");
            const invites = interaction.options.getString("invites");
            const links = interaction.options.getString("links");
            const blockedAction = interaction.options.getString("blocked-action");
            const blockedTimeoutMinutes = interaction.options.getInteger("blocked-timeout-minutes");

            if (!spam && !invites && !links && !blockedAction && blockedTimeoutMinutes === null) {
                await interaction.reply({
                    content: "❌ Provide at least one protection setting.",
                    ephemeral: true,
                });
                return;
            }

            const updates = {
                ...(spam !== null
                    ? { spamProtection: spam === "enabled" }
                    : {}),
                ...(invites !== null
                    ? { inviteProtection: invites === "enabled" }
                    : {}),
                ...(links !== null
                    ? { linkProtection: links === "enabled" }
                    : {}),
                ...(blockedAction !== null ? { blockedTermAction: blockedAction } : {}),
                ...(blockedTimeoutMinutes !== null ? { blockedTermTimeoutMinutes: blockedTimeoutMinutes } : {}),
            };

            await updateGuildConfig(interaction.guild.id, updates);

            await interaction.reply({
                content: "✅ Protection settings updated.",
                ephemeral: true,
            });

            await sendModLog(
                interaction.guild,
                "⚙️ PROTECTION CONFIGURATION UPDATED",
                [
                    `**Moderator:** <@${interaction.user.id}>`,
                    spam ? `**Spam:** ${spam}` : null,
                    invites ? `**Invites:** ${invites}` : null,
                    links ? `**Links:** ${links}` : null,
                    blockedAction ? `**Blocked terms:** ${blockedAction}` : null,
                ]
                    .filter(Boolean)
                    .join("\n"),
                0x4f9d79
            );
            return;
        }

        if (subcommand === "warnings") {
            const values = {
                timeout:
                    interaction.options.getInteger("timeout") ??
                    config.warnTimeoutThreshold,
                longTimeout:
                    interaction.options.getInteger("long-timeout") ??
                    config.warnLongTimeout,
                kick:
                    interaction.options.getInteger("kick") ??
                    config.warnKickThreshold,
                ban:
                    interaction.options.getInteger("ban") ??
                    config.warnBanThreshold,
            };

            const validationError = validateWarningEscalation(values);

            if (validationError) {
                await interaction.reply({
                    content: `❌ ${validationError}`,
                    ephemeral: true,
                });
                return;
            }

            const updates: {
                warnTimeoutThreshold?: number;
                warnTimeoutMinutes?: number;
                warnLongTimeout?: number;
                warnLongTimeoutMinutes?: number;
                warnKickThreshold?: number;
                warnBanThreshold?: number;
            } = {};

            const timeoutMinutes =
                interaction.options.getInteger("timeout-minutes");
            const longTimeoutMinutes =
                interaction.options.getInteger("long-timeout-minutes");

            if (interaction.options.getInteger("timeout") !== null) {
                updates.warnTimeoutThreshold = values.timeout;
            }
            if (timeoutMinutes !== null) {
                updates.warnTimeoutMinutes = timeoutMinutes;
            }
            if (interaction.options.getInteger("long-timeout") !== null) {
                updates.warnLongTimeout = values.longTimeout;
            }
            if (longTimeoutMinutes !== null) {
                updates.warnLongTimeoutMinutes = longTimeoutMinutes;
            }
            if (interaction.options.getInteger("kick") !== null) {
                updates.warnKickThreshold = values.kick;
            }
            if (interaction.options.getInteger("ban") !== null) {
                updates.warnBanThreshold = values.ban;
            }

            if (Object.keys(updates).length === 0) {
                await interaction.reply({
                    content: "❌ Provide at least one warning setting.",
                    ephemeral: true,
                });
                return;
            }

            const updated = await updateGuildConfig(
                interaction.guild.id,
                updates
            );

            await interaction.reply({
                content:
                    `✅ Warning configuration updated.\n` +
                    `${updated.warnTimeoutThreshold} → ${updated.warnLongTimeout} → ${updated.warnKickThreshold} → ${updated.warnBanThreshold} warnings.`,
                ephemeral: true,
            });

            await sendModLog(
                interaction.guild,
                "⚙️ WARNING CONFIGURATION UPDATED",
                [
                    `**Moderator:** <@${interaction.user.id}>`,
                    `**Timeout:** ${updated.warnTimeoutThreshold} warnings / ${updated.warnTimeoutMinutes} min`,
                    `**Long Timeout:** ${updated.warnLongTimeout} warnings / ${updated.warnLongTimeoutMinutes} min`,
                    `**Kick:** ${updated.warnKickThreshold} warnings`,
                    `**Ban:** ${updated.warnBanThreshold} warnings`,
                ].join("\n"),
                0x4f9d79
            );
            return;
        }

        await interaction.reply({
            content: "❌ Unknown configuration option.",
            ephemeral: true,
        });
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Unknown error";

        console.error(`❌ Config command failed: ${message}`);

        if (interaction.replied || interaction.deferred) {
            await interaction.followUp({
                content: "❌ I couldn't update the server configuration.",
                ephemeral: true,
            });
        } else {
            await interaction.reply({
                content: "❌ I couldn't update the server configuration.",
                ephemeral: true,
            });
        }
    }
}
