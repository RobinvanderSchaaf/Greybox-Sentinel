import {
    ChannelType,
    EmbedBuilder,
    Guild,
    TextChannel,
} from "discord.js";
import { getOrCreateGuildConfig } from "./guild-config.js";
import { canBotWriteToChannel, getBotMember } from "./security.js";
import { optionalEnv } from "./env.js";

export async function sendModLog(
    guild: Guild,
    title: string,
    description: string,
    color = 0x858b96
): Promise<void> {
    try {
        const config = await getOrCreateGuildConfig(guild.id);

        const channelId =
            config.modLogChannelId ??
            optionalEnv("MOD_LOG_CHANNEL_ID");

        if (!channelId) {
            return;
        }

        const channel = await guild.channels.fetch(channelId).catch(() => null);

        if (
            !channel ||
            (channel.type !== ChannelType.GuildText &&
                channel.type !== ChannelType.GuildAnnouncement)
        ) {
            console.error(
                `❌ Configured mod-log channel is unavailable in ${guild.name}.`
            );
            return;
        }

        const textChannel = channel as TextChannel;
        const botMember = await getBotMember(guild);

        if (!canBotWriteToChannel(textChannel, botMember, true)) {
            console.error(
                `❌ Greybox Sentinel cannot write embeds in the configured mod-log channel for ${guild.name}.`
            );
            return;
        }

        const embed = new EmbedBuilder()
            .setColor(color)
            .setTitle(title.slice(0, 256))
            .setDescription(description.slice(0, 4096))
            .setTimestamp()
            .setFooter({
                text: "Greybox Sentinel • Moderation Log",
            });

        await textChannel.send({
            embeds: [embed],
            allowedMentions: { parse: [] },
        });
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Unknown error";

        console.error(
            `❌ Could not send moderation log: ${message}`
        );
    }
}
