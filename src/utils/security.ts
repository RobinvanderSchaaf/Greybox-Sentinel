import {
    Guild,
    GuildMember,
    PermissionFlagsBits,
    Role,
    GuildTextBasedChannel,
    ChatInputCommandInteraction,
} from "discord.js";

const DANGEROUS_ROLE_PERMISSIONS = [
    PermissionFlagsBits.Administrator,
    PermissionFlagsBits.ManageGuild,
    PermissionFlagsBits.ManageRoles,
    PermissionFlagsBits.ManageChannels,
    PermissionFlagsBits.ManageMessages,
    PermissionFlagsBits.ManageWebhooks,
    PermissionFlagsBits.BanMembers,
    PermissionFlagsBits.KickMembers,
    PermissionFlagsBits.ModerateMembers,
    PermissionFlagsBits.MentionEveryone,
    PermissionFlagsBits.ManageNicknames,
    PermissionFlagsBits.ManageThreads,
    PermissionFlagsBits.ManageEvents,
];

export async function requirePermission(
    interaction: ChatInputCommandInteraction,
    permission: bigint
): Promise<boolean> {
    if (!interaction.guild) {
        await replyDenied(
            interaction,
            "❌ This command can only be used inside the server."
        );
        return false;
    }

    if (!interaction.memberPermissions?.has(permission)) {
        await replyDenied(
            interaction,
            "❌ You don't have permission to use this command."
        );
        return false;
    }

    return true;
}

export async function replyDenied(
    interaction: ChatInputCommandInteraction,
    content: string
): Promise<void> {
    if (interaction.replied || interaction.deferred) {
        await interaction.followUp({
            content,
            ephemeral: true,
        });
    } else {
        await interaction.reply({
            content,
            ephemeral: true,
        });
    }
}

export function canModerateMember(
    actor: GuildMember,
    target: GuildMember
): boolean {
    if (target.id === actor.id || target.guild.ownerId === target.id) {
        return false;
    }

    if (actor.id === target.guild.ownerId) {
        return true;
    }

    return actor.roles.highest.position > target.roles.highest.position;
}

export async function getBotMember(guild: Guild): Promise<GuildMember> {
    return guild.members.me ?? guild.members.fetchMe();
}

export function isSafeAssignableRole(
    role: Role,
    botMember: GuildMember
): boolean {
    if (role.id === role.guild.id || role.managed) {
        return false;
    }

    if (!role.editable || role.position >= botMember.roles.highest.position) {
        return false;
    }

    return !role.permissions.any(DANGEROUS_ROLE_PERMISSIONS);
}

export function canBotManageRole(
    role: Role,
    botMember: GuildMember
): boolean {
    return (
        role.id !== role.guild.id &&
        !role.managed &&
        role.position < botMember.roles.highest.position
    );
}

export function canBotWriteToChannel(
    channel: GuildTextBasedChannel,
    botMember: GuildMember,
    requireEmbeds = false
): boolean {
    const permissions = channel.permissionsFor(botMember);

    if (!permissions) {
        return false;
    }

    const required = [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        ...(requireEmbeds
            ? [PermissionFlagsBits.EmbedLinks]
            : []),
    ];

    return required.every((permission) => permissions.has(permission));
}

export function validateWarningEscalation(values: {
    timeout: number;
    longTimeout: number;
    kick: number;
    ban: number;
}): string | null {
    if (
        !(
            values.timeout <
            values.longTimeout &&
            values.longTimeout <
            values.kick &&
            values.kick <
            values.ban
        )
    ) {
        return "Warning thresholds must increase in this order: timeout < long-timeout < kick < ban.";
    }

    return null;
}
