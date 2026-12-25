import { safeErrorMessage } from "../utils/errors.js";
import {
    ChatInputCommandInteraction,
    EmbedBuilder,
    PermissionFlagsBits,
    SlashCommandBuilder,
} from "discord.js";
import { sendModLog } from "../utils/modlog.js";
import { canModerateMember } from "../utils/security.js";

export const data = new SlashCommandBuilder()
    .setName("softban")
    .setDescription("Softban a member and remove their recent messages.")
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .addUserOption((option) =>
        option
            .setName("user")
            .setDescription("The member you want to softban.")
            .setRequired(true)
    )
    .addStringOption((option) =>
        option
            .setName("reason")
            .setDescription("Reason for the softban.")
            .setRequired(false)
            .setMaxLength(500)
    )
    .addIntegerOption((option) =>
        option
            .setName("delete-days")
            .setDescription("How many days of recent messages to delete (0-7).")
            .setRequired(false)
            .setMinValue(0)
            .setMaxValue(7)
    );

export async function execute(
    interaction: ChatInputCommandInteraction
) {
    if (!interaction.guild) {
        await interaction.reply({
            content:
                "❌ This command can only be used inside the server.",
            ephemeral: true,
        });
        return;
    }

    const user = interaction.options.getUser("user", true);
    const reason =
        interaction.options.getString("reason") ||
        "No reason provided.";

    const deleteDays =
        interaction.options.getInteger("delete-days") ?? 1;

    const member = await interaction.guild.members
        .fetch(user.id)
        .catch(() => null);

    if (!member) {
        await interaction.reply({
            content:
                "❌ That user is not currently a member of this server.",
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
                "❌ You cannot softban a member with an equal or higher role, or the server owner.",
            ephemeral: true,
        });
        return;
    }

    if (!member.bannable) {
        await interaction.reply({
            content:
                "❌ I cannot softban this member. Their role is equal to or higher than mine, or they are the server owner.",
            ephemeral: true,
        });
        return;
    }

    try {
        await interaction.guild.members.ban(user.id, {
            deleteMessageSeconds: deleteDays * 24 * 60 * 60,
            reason: `Softban by ${interaction.user.tag}: ${reason}`,
        });

        await interaction.guild.members.unban(
            user.id,
            `Softban completed by ${interaction.user.tag}: ${reason}`
        );

        const embed = new EmbedBuilder()
            .setColor(0xc07a52)
            .setTitle("⚠️ SOFTBAN EXECUTED")
            .setDescription(
                `**${user.tag}** has been softbanned.\n\n` +
                `The member was banned, recent messages were removed, ` +
                `and the ban was immediately lifted.`
            )
            .addFields(
                {
                    name: "👤 Member",
                    value: `<@${user.id}>`,
                    inline: true,
                },
                {
                    name: "🗑️ Messages Deleted",
                    value: `${deleteDays} day${deleteDays === 1 ? "" : "s"}`,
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
                }
            )
            .setFooter({
                text: "Greybox Sentinel • Moderation",
            })
            .setTimestamp();

        await interaction.reply({
            embeds: [embed],
        });

        await sendModLog(
            interaction.guild,
            "⚠️ SOFTBAN",
            [
                `**Member:** ${user.tag}`,
                `<@${user.id}>`,
                `**Moderator:** <@${interaction.user.id}>`,
                `**Messages Deleted:** ${deleteDays} day${deleteDays === 1 ? "" : "s"}`,
                `**Reason:** ${reason}`,
            ].join("\n"),
            0xc07a52
        );
    } catch (error) {
        console.error(`❌ Failed to softban member: ${safeErrorMessage(error)}`);

        if (interaction.replied || interaction.deferred) {
            await interaction.followUp({
                content:
                    "❌ I couldn't softban this member. Check my Ban Members permission and role hierarchy.",
                ephemeral: true,
            });
        } else {
            await interaction.reply({
                content:
                    "❌ I couldn't softban this member. Check my Ban Members permission and role hierarchy.",
                ephemeral: true,
            });
        }
    }
}