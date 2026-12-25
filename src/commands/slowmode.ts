import { safeErrorMessage } from "../utils/errors.js";
import {
    ChatInputCommandInteraction,
    EmbedBuilder,
    PermissionFlagsBits,
    SlashCommandBuilder,
    TextChannel,
} from "discord.js";
import { sendModLog } from "../utils/modlog.js";

export const data = new SlashCommandBuilder()
    .setName("slowmode")
    .setDescription("Set the slowmode for the current channel.")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addIntegerOption((option) =>
        option
            .setName("seconds")
            .setDescription("Slowmode duration in seconds. Use 0 to disable.")
            .setRequired(true)
            .setMinValue(0)
            .setMaxValue(21600)
    );

export async function execute(
    interaction: ChatInputCommandInteraction
) {
    if (!interaction.guild || !interaction.channel) {
        await interaction.reply({
            content:
                "❌ This command can only be used inside a server channel.",
            ephemeral: true,
        });
        return;
    }

    if (!interaction.channel.isTextBased()) {
        await interaction.reply({
            content: "❌ This channel does not support slowmode.",
            ephemeral: true,
        });
        return;
    }

    const seconds = interaction.options.getInteger("seconds", true);

    try {
        const channel = interaction.channel as TextChannel;

        await channel.setRateLimitPerUser(
            seconds,
            `Slowmode changed by ${interaction.user.tag}`
        );

        const status =
            seconds === 0
                ? "disabled"
                : `set to **${seconds} second${seconds === 1 ? "" : "s"}**`;

        const embed = new EmbedBuilder()
            .setColor(0x858b96)
            .setTitle("🕐 SLOWMODE UPDATED")
            .setDescription(
                `Slowmode in <#${interaction.channel.id}> has been **${status}**.`
            )
            .addFields({
                name: "👮 Moderator",
                value: `<@${interaction.user.id}>`,
                inline: true,
            })
            .setFooter({
                text: "Greybox Sentinel • Moderation",
            })
            .setTimestamp();

        await interaction.reply({
            embeds: [embed],
        });

        await sendModLog(
            interaction.guild,
            "🕐 SLOWMODE CHANGED",
            [
                `**Channel:** <#${interaction.channel.id}>`,
                `**Duration:** ${
                    seconds === 0
                        ? "Disabled"
                        : `${seconds} second${seconds === 1 ? "" : "s"}`
                }`,
                `**Moderator:** <@${interaction.user.id}>`,
            ].join("\n"),
            0x858b96
        );
    } catch (error) {
        console.error(`❌ Failed to update slowmode: ${safeErrorMessage(error)}`);

        if (interaction.replied || interaction.deferred) {
            await interaction.followUp({
                content:
                    "❌ I couldn't change the slowmode in this channel.",
                ephemeral: true,
            });
        } else {
            await interaction.reply({
                content:
                    "❌ I couldn't change the slowmode in this channel.",
                ephemeral: true,
            });
        }
    }
}