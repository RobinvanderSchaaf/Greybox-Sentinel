import {
    ChatInputCommandInteraction,
    EmbedBuilder,
    SlashCommandBuilder,
} from "discord.js";
import { consumeRateLimit } from "../utils/rate-limit.js";

export const data = new SlashCommandBuilder()
    .setName("avatar")
    .setDescription("View a user's avatar.")
    .addUserOption((option) =>
        option
            .setName("user")
            .setDescription("The user whose avatar you want to view.")
            .setRequired(false)
    );

export async function execute(
    interaction: ChatInputCommandInteraction
) {
    const rate = consumeRateLimit(
        `avatar:${interaction.user.id}`,
        1,
        5 * 60 * 1000
    );

    if (!rate.allowed) {
        const minutes = Math.max(
            1,
            Math.ceil(rate.retryAfterMs / 60_000)
        );

        await interaction.reply({
            content:
                `⏳ You can use \`/avatar\` again in **${minutes} minute${minutes === 1 ? "" : "s"}**.`,
            ephemeral: true,
        });
        return;
    }

    const user =
        interaction.options.getUser("user") ?? interaction.user;

    const avatarUrl = user.displayAvatarURL({
        size: 4096,
        extension: "png",
    });

    const embed = new EmbedBuilder()
        .setColor(0x858b96)
        .setTitle(`🖼️ ${user.username}'s Avatar`)
        .setImage(avatarUrl)
        .setFooter({
            text: "Greybox Sentinel • Avatar",
        })
        .setTimestamp();

    await interaction.reply({
        embeds: [embed],
    });
}
