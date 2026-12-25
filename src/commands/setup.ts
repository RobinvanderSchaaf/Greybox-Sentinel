import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChatInputCommandInteraction,
    EmbedBuilder,
    PermissionFlagsBits,
    SlashCommandBuilder,
    TextChannel,
} from "discord.js";

export const data = new SlashCommandBuilder()
    .setName("setup")
    .setDescription("Set up Greybox Sentinel server features.")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);

export async function execute(interaction: ChatInputCommandInteraction) {
    if (!interaction.guild) {
        await interaction.reply({
            content: "❌ This command can only be used inside the server.",
            ephemeral: true,
        });
        return;
    }

    if (!interaction.channel || !interaction.channel.isTextBased()) {
        await interaction.reply({
            content: "❌ This command must be used in a text channel.",
            ephemeral: true,
        });
        return;
    }

    const embed = new EmbedBuilder()
        .setColor(0x858b96)
    .setTitle("⚙️ GREYBOX SENTINEL — START HERE")
        .setDescription(
            [
                "Greybox Sentinel is online and ready to help you get started.",
                "",
                "**Your first steps**",
                "1. Read and follow the rules below.",
                "2. Click **I AGREE & ENTER** to verify and receive the Resident role.",
                "3. Choose your interests in #roles, then introduce yourself in #general.",
                "",
                "**Server rules**",
                "",
                "• Respect everyone.",
                "• No NSFW content.",
                "• No spam, harassment or disruption.",
                "• No scams or malicious content.",
                "• No unauthorized advertising.",
                "• Use channels for their intended purpose.",
                "• Respect staff decisions.",
                "• No exploiting or abusing server systems.",
                "• Use common sense.",
                "",
                "By clicking **I AGREE & ENTER**, you confirm that you understand and agree to follow the rules.",
            ].join("\n")
        )
        .setFooter({
            text: "Greybox Sentinel • Greybox Studios",
        });

    const button = new ButtonBuilder()
        .setCustomId("agree_rules")
        .setLabel("I AGREE & ENTER")
        .setEmoji("🟢")
        .setStyle(ButtonStyle.Success);

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(button);

    await (interaction.channel as TextChannel).send({
        embeds: [embed],
        components: [row],
        allowedMentions: { parse: [] },
    });

    await interaction.reply({
        content: "✅ Rules panel created.",
        ephemeral: true,
    });
}
