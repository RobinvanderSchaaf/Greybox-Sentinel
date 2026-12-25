import { safeErrorMessage } from "../utils/errors.js";
import {
    ChatInputCommandInteraction,
    PermissionFlagsBits,
    SlashCommandBuilder,
} from "discord.js";
import { sendModLog } from "../utils/modlog.js";

export const data = new SlashCommandBuilder()
    .setName("purge")
    .setDescription("Delete multiple messages from the channel.")
    .addIntegerOption((option) =>
        option
            .setName("amount")
            .setDescription("Number of messages to delete.")
            .setRequired(true)
            .setMinValue(1)
            .setMaxValue(100)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages);

export async function execute(interaction: ChatInputCommandInteraction) {
    const amount = interaction.options.getInteger("amount", true);

    if (!interaction.channel || !interaction.channel.isTextBased()) {
        await interaction.reply({
            content: "❌ This command can only be used in a text channel.",
            ephemeral: true,
        });
        return;
    }

    if (!("bulkDelete" in interaction.channel)) {
        await interaction.reply({
            content: "❌ I can't delete messages in this channel.",
            ephemeral: true,
        });
        return;
    }

    try {
        const deleted = await interaction.channel.bulkDelete(amount, true);

        if (interaction.guild) {
            await sendModLog(
                interaction.guild,
                "🧹 MESSAGES PURGED",
                [
                    `**Messages deleted:** ${deleted.size}`,
                    `**Channel:** ${interaction.channel}`,
                    `**Moderator:** ${interaction.user}`,
                ].join("\n"),
                0x858b96
            );
        }

        await interaction.reply({
            content: `🧹 Deleted **${deleted.size}** message(s).`,
            ephemeral: true,
        });
    } catch (error) {
        console.error(`❌ Purge failed: ${safeErrorMessage(error)}`);

        if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({
                content: "❌ Something went wrong while deleting messages.",
                ephemeral: true,
            });
        }
    }
}