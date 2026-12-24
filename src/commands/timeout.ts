import { safeErrorMessage } from "../utils/errors.js";
import {
    ChatInputCommandInteraction,
    PermissionFlagsBits,
    SlashCommandBuilder,
} from "discord.js";
import { sendModLog } from "../utils/modlog.js";
import { canModerateMember } from "../utils/security.js";

export const data = new SlashCommandBuilder()
    .setName("vtimeout")
    .setDescription("Timeout a member.")
    .addUserOption((option) =>
        option
            .setName("user")
            .setDescription("The member to timeout.")
            .setRequired(true)
    )
    .addIntegerOption((option) =>
        option
            .setName("minutes")
            .setDescription("How long should the timeout last?")
            .setRequired(true)
            .setMinValue(1)
            .setMaxValue(40320)
    )
    .addStringOption((option) =>
        option
            .setName("reason")
            .setDescription("Why is this member being timed out?")
            .setRequired(true)
            .setMaxLength(500)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers);

export async function execute(interaction: ChatInputCommandInteraction) {
    const user = interaction.options.getUser("user", true);
    const minutes = interaction.options.getInteger("minutes", true);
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
            content: "❌ You can't timeout yourself.",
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
                "❌ I can't timeout this member. They may have a higher role than me.",
            ephemeral: true,
        });
        return;
    }

    try {
        await member.timeout(minutes * 60 * 1000, reason);

        await sendModLog(
            interaction.guild,
            "⏱️ MEMBER TIMED OUT",
            [
                `**Member:** ${user}`,
                `**Duration:** ${minutes} minute(s)`,
                `**Moderator:** ${interaction.user}`,
                `**Reason:** ${reason}`,
            ].join("\n"),
            0xef4444
        );

        await interaction.reply({
            content: `⏱️ **${user.username}** has been timed out for **${minutes} minute(s)**.`,
            ephemeral: true,
        });
    } catch (error) {
        console.error(`❌ Timeout failed: ${safeErrorMessage(error)}`);

        if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({
                content: "❌ Something went wrong while applying the timeout.",
                ephemeral: true,
            });
        }
    }
}