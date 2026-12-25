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
    .setName("unlock")
    .setDescription("Unlock the current channel.")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels);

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

    if (interaction.channel.type !== 0) {
        await interaction.reply({
            content:
                "❌ This command can only be used in a standard text channel.",
            ephemeral: true,
        });
        return;
    }

    const channel = interaction.channel as TextChannel;

    try {
        const everyoneRole = interaction.guild.roles.everyone;

        await channel.permissionOverwrites.edit(
            everyoneRole,
            {
                SendMessages: null,
            },
            {
                reason: `Channel unlocked by ${interaction.user.tag}`,
            }
        );

        const embed = new EmbedBuilder()
            .setColor(0x4f9d79)
            .setTitle("🔓 CHANNEL UNLOCKED")
            .setDescription(
                `<#${channel.id}> has been unlocked.\n\n` +
                "Members can send messages again."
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
            "🔓 CHANNEL UNLOCKED",
            [
                `**Channel:** <#${channel.id}>`,
                `**Moderator:** <@${interaction.user.id}>`,
            ].join("\n"),
            0x4f9d79
        );
    } catch (error) {
        console.error(`❌ Failed to unlock channel: ${safeErrorMessage(error)}`);

        if (interaction.replied || interaction.deferred) {
            await interaction.followUp({
                content: "❌ I couldn't unlock this channel.",
                ephemeral: true,
            });
        } else {
            await interaction.reply({
                content: "❌ I couldn't unlock this channel.",
                ephemeral: true,
            });
        }
    }
}