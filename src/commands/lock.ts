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
    .setName("lock")
    .setDescription("Lock the current channel.")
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
                SendMessages: false,
            },
            {
                reason: `Channel locked by ${interaction.user.tag}`,
            }
        );

        const staffRoles = interaction.guild.roles.cache.filter(
            (role) =>
                role.id !== everyoneRole.id &&
                (role.permissions.has(
                    PermissionFlagsBits.ManageChannels
                ) ||
                    role.permissions.has(
                        PermissionFlagsBits.Administrator
                    ))
        );

        for (const role of staffRoles.values()) {
            await channel.permissionOverwrites.edit(
                role,
                {
                    SendMessages: true,
                },
                {
                    reason: `Staff access preserved after channel lock by ${interaction.user.tag}`,
                }
            );
        }

        const embed = new EmbedBuilder()
            .setColor(0xc85f6b)
            .setTitle("🔒 CHANNEL LOCKED")
            .setDescription(
                `<#${channel.id}> has been locked.\n\n` +
                "Members can no longer send messages."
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
            "🔒 CHANNEL LOCKED",
            [
                `**Channel:** <#${channel.id}>`,
                `**Moderator:** <@${interaction.user.id}>`,
            ].join("\n"),
            0xc85f6b
        );
    } catch (error) {
        console.error(`❌ Failed to lock channel: ${safeErrorMessage(error)}`);

        if (interaction.replied || interaction.deferred) {
            await interaction.followUp({
                content: "❌ I couldn't lock this channel.",
                ephemeral: true,
            });
        } else {
            await interaction.reply({
                content: "❌ I couldn't lock this channel.",
                ephemeral: true,
            });
        }
    }
}