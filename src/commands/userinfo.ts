import {
    ChatInputCommandInteraction,
    EmbedBuilder,
    SlashCommandBuilder,
    User,
} from "discord.js";

export const data = new SlashCommandBuilder()
    .setName("userinfo")
    .setDescription("View information about a Discord user.")
    .addUserOption((option) =>
        option
            .setName("user")
            .setDescription("The user you want to inspect.")
            .setRequired(true)
    );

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

    const user = interaction.options.getUser("user", true);

    const member = await interaction.guild.members
        .fetch(user.id)
        .catch(() => null);

    const roles = member
        ? member.roles.cache
            .filter((role) => role.id !== interaction.guild!.id)
            .map((role) => role.toString())
            .join(" ") || "No roles"
        : "Not a member";

    const embed = new EmbedBuilder()
        .setColor(0x858b96)
        .setAuthor({
            name: user.tag,
            iconURL: user.displayAvatarURL(),
        })
        .setTitle("🟣 USER INFO")
        .setThumbnail(user.displayAvatarURL({ size: 256 }))
        .addFields(
            {
                name: "👤 User",
                value: `<@${user.id}>`,
                inline: true,
            },
            {
                name: "🆔 User ID",
                value: `\`${user.id}\``,
                inline: true,
            },
            {
                name: "🤖 Bot",
                value: user.bot ? "Yes" : "No",
                inline: true,
            },
            {
                name: "🌐 Discord Account",
                value: `<t:${Math.floor(
                    user.createdTimestamp / 1000
                )}:F>`,
                inline: false,
            },
            {
                name: "📥 Joined Greybox Sentinel",
                value: member?.joinedTimestamp
                    ? `<t:${Math.floor(
                        member.joinedTimestamp / 1000
                    )}:F>`
                    : "Not a member",
                inline: false,
            },
            {
                name: "🎭 Roles",
                value: roles,
                inline: false,
            }
        )
        .setFooter({
            text: "Greybox Sentinel • User Information",
        })
        .setTimestamp();

    await interaction.reply({
        embeds: [embed],
        ephemeral: true,
    });
}