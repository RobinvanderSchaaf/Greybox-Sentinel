import { safeErrorMessage } from "../utils/errors.js";
import {
    ChatInputCommandInteraction,
    PermissionFlagsBits,
    SlashCommandBuilder,
} from "discord.js";
import { sendModLog } from "../utils/modlog.js";

export const data = new SlashCommandBuilder()
    .setName("unban")
    .setDescription("Unban a user from the server.")
    .addStringOption((option) =>
        option
            .setName("user")
            .setDescription("Discord ID, username or username#1234.")
            .setRequired(true)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers);

export async function execute(interaction: ChatInputCommandInteraction) {
    const search = interaction.options.getString("user", true).trim();

    if (!interaction.guild) {
        await interaction.reply({
            content: "❌ This command can only be used inside the server.",
            ephemeral: true,
        });
        return;
    }

    try {
        const bans = await interaction.guild.bans.fetch();

        const normalizedSearch = search
            .replace(/^@/, "")
            .toLowerCase();

        const ban = bans.find((banEntry) => {
            const user = banEntry.user;

            return (
                user.id === search ||
                user.username.toLowerCase() === normalizedSearch ||
                user.tag.toLowerCase() === normalizedSearch
            );
        });

        if (!ban) {
            await interaction.reply({
                content:
                    `❌ No banned user found matching **${search}**.\n\n` +
                    `You can use their Discord ID, username or username#1234.`,
                ephemeral: true,
            });
            return;
        }

        const user = ban.user;

        await interaction.guild.members.unban(
            user.id,
            `Unbanned by ${interaction.user.tag}`
        );

        await sendModLog(
            interaction.guild,
            "🔓 MEMBER UNBANNED",
            [
                `**Member:** ${user}`,
                `**Username:** ${user.username}`,
                `**ID:** \`${user.id}\``,
                `**Moderator:** ${interaction.user}`,
            ].join("\n"),
            0x4f9d79
        );

        await interaction.reply({
            content: `🔓 **${user.username}** has been unbanned.`,
            ephemeral: true,
        });
    } catch (error) {
        console.error(`❌ Unban failed: ${safeErrorMessage(error)}`);

        if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({
                content: "❌ Something went wrong while unbanning this user.",
                ephemeral: true,
            });
        }
    }
}