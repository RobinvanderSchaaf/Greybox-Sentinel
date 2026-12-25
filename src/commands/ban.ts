import { safeErrorMessage } from "../utils/errors.js";
import {
    ChatInputCommandInteraction,
    PermissionFlagsBits,
    SlashCommandBuilder,
} from "discord.js";
import { sendModLog } from "../utils/modlog.js";
import { canModerateMember } from "../utils/security.js";

export const data = new SlashCommandBuilder()
    .setName("ban")
    .setDescription("Ban a member from the server.")
    .addUserOption((option) =>
        option
            .setName("user")
            .setDescription("The member to ban.")
            .setRequired(true)
    )
    .addStringOption((option) =>
        option
            .setName("reason")
            .setDescription("Why is this member being banned?")
            .setRequired(true)
            .setMaxLength(500)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers);

export async function execute(interaction: ChatInputCommandInteraction) {
    const user = interaction.options.getUser("user", true);
    const reason = interaction.options.getString("reason", true);

    if (!interaction.guild) {
        await interaction.reply({
            content: "❌ This command can only be used inside the server.",
            ephemeral: true,
        });
        return;
    }

    if (user.id === interaction.user.id) {
        await interaction.reply({
            content: "❌ You can't ban yourself.",
            ephemeral: true,
        });
        return;
    }

    const member = await interaction.guild.members
        .fetch(user.id)
        .catch(() => null);

    if (member) {
        const moderatorMember = await interaction.guild.members.fetch(
            interaction.user.id
        );

        if (!canModerateMember(moderatorMember, member)) {
            await interaction.reply({
                content:
                    "❌ You cannot ban a member with an equal or higher role, or the server owner.",
                ephemeral: true,
            });
            return;
        }
    }

    if (member && !member.bannable) {
        await interaction.reply({
            content:
                "❌ I can't ban this member. They may have a higher role than me.",
            ephemeral: true,
        });
        return;
    }

    try {
        await interaction.guild.members.ban(user.id, {
            reason,
        });

        await sendModLog(
            interaction.guild,
            "🔨 MEMBER BANNED",
            [
                `**Member:** ${user}`,
                `**Moderator:** ${interaction.user}`,
                `**Reason:** ${reason}`,
            ].join("\n"),
            0xa84e59
        );

        await interaction.reply({
            content: `🔨 **${user.username}** has been banned.`,
            ephemeral: true,
        });
    } catch (error) {
        console.error(`❌ Ban failed: ${safeErrorMessage(error)}`);

        if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({
                content: "❌ Something went wrong while banning this member.",
                ephemeral: true,
            });
        }
    }
}