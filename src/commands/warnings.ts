import { db } from "../prisma/db.js";

import {
    ChatInputCommandInteraction,
    EmbedBuilder,
    PermissionFlagsBits,
    SlashCommandBuilder,
} from "discord.js";

export const data = new SlashCommandBuilder()
    .setName("warnings")
    .setDescription("View a member's warnings.")
    .addUserOption((option) =>
        option
            .setName("user")
            .setDescription("The member whose warnings you want to view.")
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

    const warnings = await db.orm.public.Warning
        .where({
            guildId: interaction.guild.id,
            userId: user.id,
        })
        .all();

    if (warnings.length === 0) {
        const embed = new EmbedBuilder()
            .setColor(0x4f9d79)
            .setTitle("✅ NO WARNINGS")
            .setDescription(
                `**${user.username}** currently has no warnings.`
            )
            .setThumbnail(user.displayAvatarURL({ size: 256 }))
            .setFooter({
                text: "Greybox Sentinel • Moderation",
            });

        await interaction.reply({
            embeds: [embed],
            ephemeral: true,
        });

        return;
    }

    const description = warnings
        .map(
            (warning, index) =>
                `### ⚠️ Warning ${index + 1}\n` +
                `> **Reason:** ${warning.reason}\n` +
                `> **Moderator:** <@${warning.moderatorId}>\n` +
                `> **Date:** ${warning.createdAt.toString()}`
        )
        .join("\n\n");

    const embed = new EmbedBuilder()
        .setColor(0xc99a50)
        .setTitle("⚠️ MEMBER WARNINGS")
        .setDescription(
            `**Member:** ${user}\n` +
            `**Total warnings:** ${warnings.length}\n\n` +
            description
        )
        .setThumbnail(user.displayAvatarURL({ size: 256 }))
        .setFooter({
            text: "Greybox Sentinel • Moderation",
        })
        .setTimestamp();

    await interaction.reply({
        embeds: [embed],
        ephemeral: true,
    });
}