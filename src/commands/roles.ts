import {
    ActionRowBuilder,
    ButtonBuilder,
    PermissionFlagsBits,
    ButtonStyle,
    ChatInputCommandInteraction,
    EmbedBuilder,
    SlashCommandBuilder,
    TextChannel,
} from "discord.js";

export const data = new SlashCommandBuilder()
    .setName("roles")
    .setDescription("Choose your Greybox Sentinel roles.")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles);

export async function execute(interaction: ChatInputCommandInteraction) {
    const embed = new EmbedBuilder()
        .setColor(0x858b96)
        .setTitle("🟣 GREYBOX SENTINEL — ROLES")
        .setDescription(
            [
                "**Choose what you're interested in.**",
                "",
                "🎮 **Gaming**",
                "🏎️ **Sim Racing**",
                "🔫 **FPS**",
                "⚔️ **RPG**",
                "",
                "**Notifications**",
                "",
                "📺 **Streams**",
                "🎬 **Videos**",
                "📢 **Announcements**",
                "🎁 **Giveaways**",
                "🏆 **Events**",
                "",
                "Click a button to **add or remove** a role.",
            ].join("\n")
        )
        .setFooter({
            text: "Greybox Sentinel • Choose your signal",
        });

    const interests = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setCustomId("role_gaming")
            .setLabel("Gaming")
            .setEmoji("🎮")
            .setStyle(ButtonStyle.Secondary),

        new ButtonBuilder()
            .setCustomId("role_simracing")
            .setLabel("Sim Racing")
            .setEmoji("🏎️")
            .setStyle(ButtonStyle.Secondary),

        new ButtonBuilder()
            .setCustomId("role_fps")
            .setLabel("FPS")
            .setEmoji("🔫")
            .setStyle(ButtonStyle.Secondary),

        new ButtonBuilder()
            .setCustomId("role_rpg")
            .setLabel("RPG")
            .setEmoji("⚔️")
            .setStyle(ButtonStyle.Secondary)
    );

    const notifications = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setCustomId("role_streams")
            .setLabel("Streams")
            .setEmoji("📺")
            .setStyle(ButtonStyle.Secondary),

        new ButtonBuilder()
            .setCustomId("role_videos")
            .setLabel("Videos")
            .setEmoji("🎬")
            .setStyle(ButtonStyle.Secondary),

        new ButtonBuilder()
            .setCustomId("role_announcements")
            .setLabel("Announcements")
            .setEmoji("📢")
            .setStyle(ButtonStyle.Secondary),

        new ButtonBuilder()
            .setCustomId("role_giveaways")
            .setLabel("Giveaways")
            .setEmoji("🎁")
            .setStyle(ButtonStyle.Secondary),

        new ButtonBuilder()
            .setCustomId("role_events")
            .setLabel("Events")
            .setEmoji("🏆")
            .setStyle(ButtonStyle.Secondary)
    );

    if (!interaction.channel || !interaction.channel.isTextBased()) {
        await interaction.reply({
            content: "❌ This command must be used in a text channel.",
            ephemeral: true,
        });
        return;
    }

    await (interaction.channel as TextChannel).send({
        embeds: [embed],
        components: [interests, notifications],
        allowedMentions: { parse: [] },
    });

    await interaction.reply({
        content: "✅ Role panel created.",
        ephemeral: true,
    });
}