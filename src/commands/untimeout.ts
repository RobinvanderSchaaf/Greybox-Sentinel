import { safeErrorMessage } from "../utils/errors.js";
import {
    ChatInputCommandInteraction,
    PermissionFlagsBits,
    SlashCommandBuilder,
} from "discord.js";
import { sendModLog } from "../utils/modlog.js";
import { canModerateMember } from "../utils/security.js";

export const data = new SlashCommandBuilder()
    .setName("untimeout")
    .setDescription("Remove a timeout from a member.")
    .addUserOption((option) =>
        option
            .setName("user")
            .setDescription("The member whose timeout should be removed.")
            .setRequired(true)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers);

export async function execute(interaction: ChatInputCommandInteraction) {
    const user = interaction.options.getUser("user", true);

    if (!interaction.guild) {
        await interaction.reply({
            content: "❌ This command can only be used inside the server.",
            ephemeral: true,
        });
        return;
    }

    if (user.id === interaction.user.id) {
        await interaction.reply({
            content: "❌ You can't remove your own timeout.",
            ephemeral: true,
        });
        return;
    }

    const member = await interaction.guild.members.fetch(user.id);

    if (!member) {
        await interaction.reply({
            content: "❌ I couldn't find that member.",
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
                "❌ You cannot moderate a member with an equal or higher role, or the server owner.",
            ephemeral: true,
        });
        return;
    }

    if (!member.moderatable) {
        await interaction.reply({
            content:
                "❌ I can't modify this member. They may have a higher role than me.",
            ephemeral: true,
        });
        return;
    }

    if (!member.communicationDisabledUntilTimestamp) {
        await interaction.reply({
            content: `ℹ️ **${user.username}** is not currently timed out.`,
            ephemeral: true,
        });
        return;
    }

    try {
        await member.timeout(null, `Timeout removed by ${interaction.user.tag}`);

        await sendModLog(
            interaction.guild,
            "🔓 TIMEOUT REMOVED",
            [
                `**Member:** ${user}`,
                `**Moderator:** ${interaction.user}`,
            ].join("\n"),
            0x4f9d79
        );

        await interaction.reply({
            content: `🔓 Timeout removed from **${user.username}**.`,
            ephemeral: true,
        });
    } catch (error) {
        console.error(`❌ Untimeout failed: ${safeErrorMessage(error)}`);

        if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({
                content: "❌ Something went wrong while removing the timeout.",
                ephemeral: true,
            });
        }
    }
}