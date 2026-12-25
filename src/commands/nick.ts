import { safeErrorMessage } from "../utils/errors.js";
import {
    ChatInputCommandInteraction,
    EmbedBuilder,
    PermissionFlagsBits,
    SlashCommandBuilder,
} from "discord.js";
import { sendModLog } from "../utils/modlog.js";
import { canModerateMember } from "../utils/security.js";

export const data = new SlashCommandBuilder()
    .setName("nick")
    .setDescription("Change or remove a member's nickname.")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageNicknames)
    .addUserOption((option) =>
        option
            .setName("user")
            .setDescription("The member whose nickname you want to change.")
            .setRequired(true)
    )
    .addStringOption((option) =>
        option
            .setName("nickname")
            .setDescription(
                "New nickname. Leave empty to remove the current nickname."
            )
            .setRequired(false)
            .setMaxLength(32)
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

    const user = interaction.options.getUser("user", true);
    const nickname = interaction.options.getString("nickname");

    const member = await interaction.guild.members
        .fetch(user.id)
        .catch(() => null);

    if (!member) {
        await interaction.reply({
            content: "❌ That user is not a member of this server.",
            ephemeral: true,
        });
        return;
    }

    const moderatorMember = await interaction.guild.members.fetch(
        interaction.user.id
    );

    if (!canModerateMember(moderatorMember, member)) {
        await interaction.reply({
            content:
                "❌ You cannot change the nickname of a member with an equal or higher role, or the server owner.",
            ephemeral: true,
        });
        return;
    }

    if (!member.manageable) {
        await interaction.reply({
            content:
                "❌ I cannot change this member's nickname. Their highest role is equal to or higher than mine.",
            ephemeral: true,
        });
        return;
    }

    const newNickname = nickname?.trim() || null;
    const oldNickname = member.nickname || member.user.username;

    try {
        await member.setNickname(
            newNickname,
            `Nickname changed by ${interaction.user.tag}`
        );

        const actionText = newNickname
            ? `Nickname changed from **${oldNickname}** to **${newNickname}**.`
            : `Nickname removed from **${oldNickname}**.`;

        const embed = new EmbedBuilder()
            .setColor(0x858b96)
            .setTitle("✏️ NICKNAME UPDATED")
            .setDescription(actionText)
            .addFields(
                {
                    name: "👤 Member",
                    value: `<@${member.id}>`,
                    inline: true,
                },
                {
                    name: "👮 Moderator",
                    value: `<@${interaction.user.id}>`,
                    inline: true,
                }
            )
            .setFooter({
                text: "Greybox Sentinel • Moderation",
            })
            .setTimestamp();

        await interaction.reply({
            embeds: [embed],
        });

        await sendModLog(
            interaction.guild,
            "✏️ NICKNAME UPDATED",
            [
                `**Member:** ${member.user.tag}`,
                `<@${member.id}>`,
                `**Moderator:** <@${interaction.user.id}>`,
                `**Previous:** ${oldNickname}`,
                `**New:** ${newNickname ?? "Removed"}`,
            ].join("\n"),
            0x858b96
        );
    } catch (error) {
        console.error(`❌ Failed to change nickname: ${safeErrorMessage(error)}`);

        if (interaction.replied || interaction.deferred) {
            await interaction.followUp({
                content:
                    "❌ I couldn't change this member's nickname.",
                ephemeral: true,
            });
        } else {
            await interaction.reply({
                content:
                    "❌ I couldn't change this member's nickname.",
                ephemeral: true,
            });
        }
    }
}