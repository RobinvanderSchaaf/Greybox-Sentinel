import {
    ChatInputCommandInteraction,
    EmbedBuilder,
    PermissionFlagsBits,
    SlashCommandBuilder,
} from "discord.js";
import { db } from "../prisma/db.js";
import { sendModLog } from "../utils/modlog.js";
import {
    canModerateMember,
} from "../utils/security.js";
import { getOrCreateGuildConfig } from "../utils/guild-config.js";

export const data = new SlashCommandBuilder()
    .setName("warn")
    .setDescription("Warn a member.")
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption((option) =>
        option
            .setName("user")
            .setDescription("The member you want to warn.")
            .setRequired(true)
    )
    .addStringOption((option) =>
        option
            .setName("reason")
            .setDescription("Reason for the warning.")
            .setRequired(true)
            .setMaxLength(500)
    );

export async function execute(
    interaction: ChatInputCommandInteraction
) {
    if (!interaction.guild) {
        await interaction.reply({
            content: "❌ This command can only be used inside the server.",
            ephemeral: true,
        });
        return;
    }

    const user = interaction.options.getUser("user", true);
    const reason = interaction.options.getString("reason", true);

    const member = await interaction.guild.members
        .fetch(user.id)
        .catch(() => null);

    if (!member) {
        await interaction.reply({
            content: "❌ That user is not a member of this server.",
            ephemeral: true,
        });
        return;
    }

    const moderatorMember = await interaction.guild.members.fetch(
        interaction.user.id
    );

    if (!canModerateMember(moderatorMember, member)) {
        await interaction.reply({
            content:
                "❌ You cannot warn a member with an equal or higher role, or the server owner.",
            ephemeral: true,
        });
        return;
    }

    try {
        const config = await getOrCreateGuildConfig(interaction.guild.id);

        await db.orm.public.Warning.create({
            guildId: interaction.guild.id,
            userId: member.id,
            moderatorId: interaction.user.id,
            reason,
        });

        const warnings = await db.orm.public.Warning
            .where({
                guildId: interaction.guild.id,
                userId: member.id,
            })
            .all();

        const warningCount = warnings.length;
        let escalation = "No automatic punishment.";

        try {
            if (
                warningCount >= config.warnBanThreshold &&
                member.bannable
            ) {
                await member.ban({
                    reason: `Automatic ban after ${warningCount} warnings.`,
                });
                escalation =
                    `🔨 Automatically banned after **${warningCount} warnings**.`;
            } else if (
                warningCount >= config.warnKickThreshold &&
                member.kickable
            ) {
                await member.kick(
                    `Automatic kick after ${warningCount} warnings.`
                );
                escalation =
                    `👢 Automatically kicked after **${warningCount} warnings**.`;
            } else if (
                warningCount >= config.warnLongTimeout &&
                member.moderatable
            ) {
                await member.timeout(
                    config.warnLongTimeoutMinutes * 60 * 1000,
                    `Automatic timeout after ${warningCount} warnings.`
                );
                escalation =
                    `⏱️ Automatically timed out for **${config.warnLongTimeoutMinutes} minutes** after ${warningCount} warnings.`;
            } else if (
                warningCount >= config.warnTimeoutThreshold &&
                member.moderatable
            ) {
                await member.timeout(
                    config.warnTimeoutMinutes * 60 * 1000,
                    `Automatic timeout after ${warningCount} warnings.`
                );
                escalation =
                    `⏱️ Automatically timed out for **${config.warnTimeoutMinutes} minutes** after ${warningCount} warnings.`;
            } else if (warningCount >= config.warnBanThreshold) {
                escalation =
                    "⚠️ Ban threshold reached, but Greybox Sentinel cannot ban this member.";
            } else if (warningCount >= config.warnKickThreshold) {
                escalation =
                    "⚠️ Kick threshold reached, but Greybox Sentinel cannot kick this member.";
            } else if (warningCount >= config.warnLongTimeout) {
                escalation =
                    "⚠️ Timeout threshold reached, but Greybox Sentinel cannot timeout this member.";
            } else if (warningCount >= config.warnTimeoutThreshold) {
                escalation =
                    "⚠️ Timeout threshold reached, but Greybox Sentinel cannot timeout this member.";
            }
        } catch (punishmentError) {
            const message =
                punishmentError instanceof Error
                    ? punishmentError.message
                    : "Unknown error";

            console.error(
                `❌ Automatic warning escalation failed: ${message}`
            );

            escalation =
                "⚠️ Warning recorded, but automatic escalation failed.";
        }

        const embed = new EmbedBuilder()
            .setColor(0xc99a50)
            .setTitle("⚠️ MEMBER WARNED")
            .setDescription(
                `**${member.user.tag}** has received a warning.`
            )
            .addFields(
                {
                    name: "👤 Member",
                    value: `<@${member.id}>`,
                    inline: true,
                },
                {
                    name: "📊 Total Warnings",
                    value: `${warningCount}`,
                    inline: true,
                },
                {
                    name: "👮 Moderator",
                    value: `<@${interaction.user.id}>`,
                    inline: true,
                },
                {
                    name: "📋 Reason",
                    value: reason,
                    inline: false,
                },
                {
                    name: "🛡️ Escalation",
                    value: escalation,
                    inline: false,
                }
            )
            .setFooter({
                text: "Greybox Sentinel • Moderation",
            })
            .setTimestamp();

        await interaction.reply({
            embeds: [embed],
            allowedMentions: { parse: [] },
        });

        await sendModLog(
            interaction.guild,
            "⚠️ WARNING ISSUED",
            [
                `**Member:** ${member.user.tag}`,
                `<@${member.id}>`,
                `**Moderator:** <@${interaction.user.id}>`,
                `**Total Warnings:** ${warningCount}`,
                `**Reason:** ${reason}`,
                `**Escalation:** ${escalation}`,
            ].join("\n"),
            0xc99a50
        );
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Unknown error";

        console.error(`❌ Failed to warn member: ${message}`);

        if (interaction.replied || interaction.deferred) {
            await interaction.followUp({
                content: "❌ I couldn't process this warning.",
                ephemeral: true,
            });
        } else {
            await interaction.reply({
                content: "❌ I couldn't process this warning.",
                ephemeral: true,
            });
        }
    }
}
