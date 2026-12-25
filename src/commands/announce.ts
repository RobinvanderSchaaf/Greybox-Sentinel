import {
    ChatInputCommandInteraction,
    EmbedBuilder,
    PermissionFlagsBits,
    SlashCommandBuilder,
} from "discord.js";
import { sendModLog } from "../utils/modlog.js";
import { getOrCreateGuildConfig } from "../utils/guild-config.js";

export const data = new SlashCommandBuilder()
    .setName("announce")
    .setDescription("Send an announcement to the announcement channel.")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption((option) =>
        option
            .setName("title")
            .setDescription("Announcement title.")
            .setRequired(true)
            .setMaxLength(100)
    )
    .addStringOption((option) =>
        option
            .setName("message")
            .setDescription("Announcement message.")
            .setRequired(true)
            .setMaxLength(4000)
    )
    .addStringOption((option) =>
        option
            .setName("ping")
            .setDescription("Who should be notified?")
            .setRequired(false)
            .addChoices(
                {
                    name: "No ping",
                    value: "none",
                },
                {
                    name: "@everyone",
                    value: "everyone",
                },
                {
                    name: "@here",
                    value: "here",
                }
            )
    );

export async function execute(
    interaction: ChatInputCommandInteraction
) {
    if (!interaction.guild) {
        await interaction.reply({
            content:
                "❌ This command can only be used inside the server.",
            ephemeral: true,
        });
        return;
    }

    const title = interaction.options.getString("title", true);
    const message = interaction.options.getString("message", true);
    const ping = interaction.options.getString("ping") ?? "none";

    const config = await getOrCreateGuildConfig(interaction.guild.id);
    const announcementChannelId = config.announcementsChannelId;

    if (!announcementChannelId) {
        await interaction.reply({
            content:
                "❌ The announcement channel is not configured.",
            ephemeral: true,
        });
        return;
    }

    const channel = interaction.guild.channels.cache.get(
        announcementChannelId
    );

    if (!channel || !channel.isTextBased()) {
        await interaction.reply({
            content:
                "❌ The configured announcement channel could not be found.",
            ephemeral: true,
        });
        return;
    }

    if (!channel.isSendable()) {
        await interaction.reply({
            content:
                "❌ Greybox Sentinel cannot send messages in the announcement channel.",
            ephemeral: true,
        });
        return;
    }

    const announcementEmbed = new EmbedBuilder()
        .setColor(0x858b96)
        .setTitle(`📢 ${title}`)
        .setDescription(message)
        .setTimestamp()
        .setFooter({
            text: `Greybox Sentinel • Announcement • ${interaction.user.tag}`,
        });

    let content: string | undefined;

    if (ping === "everyone") {
        content = "@everyone";
    }

    if (ping === "here") {
        content = "@here";
    }

    try {
        await channel.send({
            content,
            embeds: [announcementEmbed],
            allowedMentions: {
                parse: ping === "none" ? [] : ["everyone"],
            },
        });

        await sendModLog(
            interaction.guild,
            "📢 ANNOUNCEMENT SENT",
            [
                `**Channel:** <#${channel.id}>`,
                `**Title:** ${title}`,
                `**Ping:** ${ping}`,
                `**Author:** <@${interaction.user.id}>`,
            ].join("\n"),
            0x858b96
        );

        await interaction.reply({
            content:
                `✅ Announcement sent to <#${channel.id}>.`,
            ephemeral: true,
        });
    } catch (error) {
        console.error("❌ Announcement failed:", error);

        if (interaction.replied || interaction.deferred) {
            await interaction.followUp({
                content:
                    "❌ I couldn't send the announcement.",
                ephemeral: true,
            });
        } else {
            await interaction.reply({
                content:
                    "❌ I couldn't send the announcement.",
                ephemeral: true,
            });
        }
    }
}
