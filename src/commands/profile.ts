import {
    ChatInputCommandInteraction,
    EmbedBuilder,
    SlashCommandBuilder,
} from "discord.js";

export const data = new SlashCommandBuilder()
    .setName("profile")
    .setDescription("View your Greybox Sentinel profile.");

export async function execute(
    interaction: ChatInputCommandInteraction
) {
    if (!interaction.guild || !interaction.member) {
        await interaction.reply({
            content: "❌ This command can only be used inside the server.",
            ephemeral: true,
        });
        return;
    }

    const member = await interaction.guild.members.fetch(
        interaction.user.id
    );

    const roles = member.roles.cache
        .filter((role) => role.id !== interaction.guild!.id)
        .map((role) => role.toString())
        .join(" ") || "No roles";

    const embed = new EmbedBuilder()
        .setColor(0x858b96)
        .setAuthor({
            name: member.user.tag,
            iconURL: member.user.displayAvatarURL(),
        })
        .setTitle("🟣 GREYBOX PROFILE")
        .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
        .addFields(
            {
                name: "👤 User",
                value: `<@${member.id}>`,
                inline: true,
            },
            {
                name: "🆔 User ID",
                value: `\`${member.id}\``,
                inline: true,
            },
            {
                name: "📅 Joined Greybox Sentinel",
                value: `<t:${Math.floor(
                    member.joinedTimestamp! / 1000
                )}:F>`,
                inline: false,
            },
            {
                name: "🌐 Discord Account",
                value: `<t:${Math.floor(
                    member.user.createdTimestamp / 1000
                )}:F>`,
                inline: false,
            },
            {
                name: "🎭 Roles",
                value: roles,
                inline: false,
            }
        )
        .setFooter({
            text: "Greybox Sentinel • Member Profile",
        })
        .setTimestamp();

    await interaction.reply({
        embeds: [embed],
        ephemeral: true,
    });
}
