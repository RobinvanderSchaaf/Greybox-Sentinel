import { db } from "../prisma/db.js";
import {
    ChatInputCommandInteraction,
    PermissionFlagsBits,
    SlashCommandBuilder,
} from "discord.js";
import { sendModLog } from "../utils/modlog.js";
import { canModerateMember } from "../utils/security.js";

export const data = new SlashCommandBuilder()
    .setName("clearwarns")
    .setDescription("Clear all warnings from a member.")
    .addUserOption((option) =>
        option
            .setName("user")
            .setDescription("The member whose warnings should be cleared.")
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
                "❌ You cannot clear warnings for a member with an equal or higher role, or the server owner.",
            ephemeral: true,
        });
        return;
    }

    const warnings = await db.orm.public.Warning
        .where({
            guildId: interaction.guild.id,
            userId: user.id,
        })
        .all();

    if (warnings.length === 0) {
        await interaction.reply({
            content: `ℹ️ **${user.username}** has no warnings to clear.`,
            ephemeral: true,
        });
        return;
    }

    try {
        const deletePlan = db.raw.sql`
            DELETE FROM "public"."Warning"
            WHERE "guildId" = ${interaction.guild.id}
            AND "userId" = ${user.id}
        `
            .affectedCount()
            .build();

        const { affectedRows } = await db.runtime().execute(deletePlan);
        const removedCount = affectedRows;

        await sendModLog(
            interaction.guild,
            "🧹 WARNINGS CLEARED",
            [
                `**Member:** ${user}`,
                `**Warnings removed:** ${removedCount}`,
                `**Moderator:** ${interaction.user}`,
            ].join("\n"),
            0x4f9d79
        );

        await interaction.reply({
            content: `🧹 Cleared **${removedCount}** warning(s) from **${user.username}**.`,
            ephemeral: true,
        });
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Unknown error";

        console.error(`❌ Clear warnings failed: ${message}`);

        await interaction.reply({
            content: "❌ I couldn't clear this member's warnings.",
            ephemeral: true,
        });
    }
}
