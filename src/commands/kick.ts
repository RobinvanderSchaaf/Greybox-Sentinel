import { safeErrorMessage } from "../utils/errors.js";
import {
    ChatInputCommandInteraction,
    PermissionFlagsBits,
    SlashCommandBuilder,
} from "discord.js";
import { sendModLog } from "../utils/modlog.js";
import { canModerateMember } from "../utils/security.js";

export const data = new SlashCommandBuilder()
    .setName("kick")
    .setDescription("Kick a member from the server.")
    .addUserOption((option) =>
        option
            .setName("user")
            .setDescription("The member to kick.")
            .setRequired(true)
    )
    .addStringOption((option) =>
        option
            .setName("reason")
            .setDescription("Why is this member being kicked?")
            .setRequired(true)
            .setMaxLength(500)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers);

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
            content: "❌ You can't kick yourself.",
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
                "❌ You cannot kick a member with an equal or higher role, or the server owner.",
            ephemeral: true,
        });
        return;
    }

    if (!member.kickable) {
        await interaction.reply({
            content:
                "❌ I can't kick this member. They may have a higher role than me.",
            ephemeral: true,
        });
        return;
    }

    try {
        await member.kick(reason);

        await sendModLog(
            interaction.guild,
            "👢 MEMBER KICKED",
            [
                `**Member:** ${user}`,
                `**Moderator:** ${interaction.user}`,
                `**Reason:** ${reason}`,
            ].join("\n"),
            0xc85f6b
        );

        await interaction.reply({
            content: `👢 **${user.username}** has been kicked.`,
            ephemeral: true,
        });
    } catch (error) {
        console.error(`❌ Kick failed: ${safeErrorMessage(error)}`);

        if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({
                content: "❌ Something went wrong while kicking this member.",
                ephemeral: true,
            });
        }
    }
}