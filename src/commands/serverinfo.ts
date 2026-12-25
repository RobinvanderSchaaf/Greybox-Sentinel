import {
    ChatInputCommandInteraction,
    EmbedBuilder,
    SlashCommandBuilder,
} from "discord.js";

export const data = new SlashCommandBuilder()
    .setName("serverinfo")
    .setDescription("View information about Greybox Sentinel.");

export async function execute(
    interaction: ChatInputCommandInteraction
) {
    if (!interaction.guild) {
        await interaction.reply({
            content: "❌ This command can only be used inside the server.",
            ephemeral: true,
        });
        return;
    }

    const guild = interaction.guild;

    const owner = await guild.fetchOwner();

    const bots = guild.members.cache.filter(
        (member) => member.user.bot
    ).size;

    const embed = new EmbedBuilder()
        .setColor(0x858b96)
        .setAuthor({
            name: guild.name,
            iconURL: guild.iconURL() ?? undefined,
        })
        .setTitle("🟣 GREYBOX SENTINEL SERVER INFO")
        .setThumbnail(guild.iconURL({ size: 256 }) ?? null)
        .addFields(
            {
                name: "🏠 Server",
                value: guild.name,
                inline: true,
            },
            {
                name: "🆔 Server ID",
                value: `\`${guild.id}\``,
                inline: true,
            },
            {
                name: "👑 Owner",
                value: `<@${owner.id}>`,
                inline: true,
            },
            {
                name: "👥 Members",
                value: `${guild.memberCount}`,
                inline: true,
            },
            {
                name: "🤖 Bots",
                value: `${bots}`,
                inline: true,
            },
            {
                name: "💬 Channels",
                value: `${guild.channels.cache.size}`,
                inline: true,
            },
            {
                name: "🎭 Roles",
                value: `${guild.roles.cache.size}`,
                inline: true,
            },
            {
                name: "🚀 Boosts",
                value: `${guild.premiumSubscriptionCount ?? 0}`,
                inline: true,
            },
            {
                name: "⚡ Boost Level",
                value: `Level ${guild.premiumTier}`,
                inline: true,
            },
            {
                name: "📅 Created",
                value: `<t:${Math.floor(
                    guild.createdTimestamp / 1000
                )}:F>`,
                inline: false,
            }
        )
        .setFooter({
            text: "Greybox Sentinel • Server Information",
        })
        .setTimestamp();

    await interaction.reply({
        embeds: [embed],
        ephemeral: true,
    });
}