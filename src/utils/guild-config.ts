import { db } from "../prisma/db.js";
import { optionalEnv } from "./env.js";

export interface GuildConfigSettings {
    guildId: string;
    welcomeChannelId: string | null;
    modLogChannelId: string | null;
    welcomeRoleId: string | null;
    unverifiedRoleId: string | null;
    applicationChannelId: string | null;
    announcementsChannelId: string | null;
    sentinelUpdatesChannelId: string | null;
    studioUpdatesChannelId: string | null;
    sentinelRepository: string;
    studioRepository: string | null;
    studioBranch: string;
    lastSentinelMajorVersion: number | null;
    lastStudioMajorVersion: number | null;
    suggestionsChannelId: string | null;
    ticketPanelChannelId: string | null;
    ticketCategoryId: string | null;
    ticketLogChannelId: string | null;
    ticketStaffRoleIds: string[];
    customBlockedTerms: string[];
    voiceCreateChannelId: string | null;
    voiceCategoryId: string | null;
    selfAssignableRoleIds: string[];
    ticketsEnabled: boolean;
    suggestionsEnabled: boolean;
    musicEnabled: boolean;
    dynamicVoiceEnabled: boolean;
    voiceDefaultUserLimit: number;
    musicMaxTrackDurationSeconds: number;
    musicDeleteLinkMessages: boolean;
    pokemonScheduleEnabled: boolean;
    pokemonChannelId: string | null;
    pokemonIntervalMinutes: number;
    ticketDeleteDelaySeconds: number;
    ticketInactivityHours: number;
    dashboardBotName: string;
    dashboardStaffRoleIds: string[];
    dashboardCommunityName: string;
    dashboardCurrencyName: string;
    dashboardTheme: string;
    dashboardAccentColor: string;
    dashboardBackgroundColor: string;
    dashboardPanelColor: string;
    dashboardTextColor: string;
    dashboardLogoUrl: string | null;
    dashboardBackgroundImageUrl: string | null;

    spamProtection: boolean;
    inviteProtection: boolean;
    linkProtection: boolean;
    xpEnabled: boolean;
    xpCooldownSeconds: number;
    xpMinReward: number;
    xpMaxReward: number;
    xpExcludedChannelIds: string[];
    xpMultiplierRoleId: string | null;
    xpMultiplierPercent: number;
    blockedTermAction: string;
    blockedTermTimeoutMinutes: number;

    warnTimeoutThreshold: number;
    warnTimeoutMinutes: number;
    warnLongTimeout: number;
    warnLongTimeoutMinutes: number;
    warnKickThreshold: number;
    warnBanThreshold: number;
}

type CachedConfig = {
    config: GuildConfigSettings;
    expiresAt: number;
};

const CONFIG_CACHE_TTL_MS = 30_000;
const configCache = new Map<string, CachedConfig>();


function normalizeConfig(
    config: GuildConfigSettings
): GuildConfigSettings {
    return {
        ...config,
        welcomeChannelId: config.welcomeChannelId ?? optionalEnv("WELCOME_CHANNEL_ID") ?? null,
        modLogChannelId: config.modLogChannelId ?? optionalEnv("MOD_LOG_CHANNEL_ID") ?? null,
        welcomeRoleId: config.welcomeRoleId ?? optionalEnv("RESIDENT_ROLE_ID") ?? null,
        unverifiedRoleId: config.unverifiedRoleId ?? optionalEnv("UNVERIFIED_ROLE_ID") ?? null,
        applicationChannelId: config.applicationChannelId ?? optionalEnv("APPLICATIONS_CHANNEL_ID") ?? null,
        announcementsChannelId: config.announcementsChannelId ?? optionalEnv("ANNOUNCEMENTS_CHANNEL_ID") ?? null,
        sentinelUpdatesChannelId: config.sentinelUpdatesChannelId ?? null,
        studioUpdatesChannelId: config.studioUpdatesChannelId ?? null,
        sentinelRepository: config.sentinelRepository || "RobinvanderSchaaf/Greybox-Sentinel",
        studioRepository: config.studioRepository ?? "RobinvanderSchaaf/Prototyping",
        studioBranch: config.studioBranch || "main",
        lastSentinelMajorVersion: config.lastSentinelMajorVersion ?? null,
        lastStudioMajorVersion: config.lastStudioMajorVersion ?? null,
        suggestionsChannelId: config.suggestionsChannelId ?? optionalEnv("SUGGESTIONS_CHANNEL_ID") ?? null,
        ticketPanelChannelId: config.ticketPanelChannelId ?? optionalEnv("TICKET_PANEL_CHANNEL_ID") ?? null,
        ticketCategoryId: config.ticketCategoryId ?? optionalEnv("TICKET_CATEGORY_ID") ?? null,
        ticketLogChannelId: config.ticketLogChannelId ?? optionalEnv("TICKET_LOG_CHANNEL_ID") ?? null,
        ticketStaffRoleIds: config.ticketStaffRoleIds?.length ? config.ticketStaffRoleIds : (optionalEnv("TICKET_STAFF_ROLE_ID") ?? "").split(",").map((id) => id.trim()).filter(Boolean),
        customBlockedTerms: config.customBlockedTerms?.length ? config.customBlockedTerms.filter(Boolean) : (optionalEnv("BLOCKED_TERMS") ?? "").split(",").map((term) => term.trim()).filter(Boolean),
        voiceCreateChannelId: config.voiceCreateChannelId ?? optionalEnv("VOICE_CREATE_CHANNEL_ID") ?? null,
        voiceCategoryId: config.voiceCategoryId ?? optionalEnv("VOICE_CATEGORY_ID") ?? null,
        selfAssignableRoleIds: config.selfAssignableRoleIds?.length ? config.selfAssignableRoleIds : ["GAMING_ROLE_ID", "SIMRACING_ROLE_ID", "FPS_ROLE_ID", "RPG_ROLE_ID", "STREAMS_ROLE_ID", "VIDEOS_ROLE_ID", "ANNOUNCEMENTS_ROLE_ID", "GIVEAWAYS_ROLE_ID", "EVENTS_ROLE_ID"].map((name) => optionalEnv(name) ?? ""),
        ticketsEnabled: config.ticketsEnabled ?? true,
        suggestionsEnabled: config.suggestionsEnabled ?? true,
        musicEnabled: config.musicEnabled ?? true,
        dynamicVoiceEnabled: config.dynamicVoiceEnabled ?? true,
        voiceDefaultUserLimit: config.voiceDefaultUserLimit ?? 5,
        musicMaxTrackDurationSeconds: config.musicMaxTrackDurationSeconds ?? 300,
        musicDeleteLinkMessages: config.musicDeleteLinkMessages ?? true,
        pokemonScheduleEnabled: config.pokemonScheduleEnabled ?? false,
        pokemonChannelId: config.pokemonChannelId ?? null,
        pokemonIntervalMinutes: config.pokemonIntervalMinutes ?? 30,
        ticketDeleteDelaySeconds: config.ticketDeleteDelaySeconds ?? 10,
        ticketInactivityHours: config.ticketInactivityHours ?? 24,
        dashboardBotName: !config.dashboardBotName || config.dashboardBotName === "Community Bot" ? "Greybox Nexus" : config.dashboardBotName,
        dashboardStaffRoleIds: config.dashboardStaffRoleIds ?? [],
        dashboardCommunityName: !config.dashboardCommunityName || config.dashboardCommunityName === "Community" ? "Greybox Studios" : config.dashboardCommunityName,
        dashboardCurrencyName: !config.dashboardCurrencyName || config.dashboardCurrencyName === "Credits" ? "Greybox Credits" : config.dashboardCurrencyName,
        dashboardTheme: !config.dashboardTheme || config.dashboardTheme === "neutral" ? "void" : config.dashboardTheme,
        dashboardAccentColor: config.dashboardAccentColor ?? "#9b8cff",
        dashboardBackgroundColor: config.dashboardBackgroundColor ?? "#0d1014",
        dashboardPanelColor: config.dashboardPanelColor ?? "#171d24",
        dashboardTextColor: config.dashboardTextColor ?? "#f5f2fa",
        dashboardLogoUrl: config.dashboardLogoUrl ?? null,
        dashboardBackgroundImageUrl: config.dashboardBackgroundImageUrl ?? null,
        xpExcludedChannelIds: config.xpExcludedChannelIds ?? [],
        xpMultiplierRoleId: config.xpMultiplierRoleId ?? null,
        xpMultiplierPercent: config.xpMultiplierPercent ?? 200,
        blockedTermAction: config.blockedTermAction ?? "delete",
        blockedTermTimeoutMinutes: config.blockedTermTimeoutMinutes ?? 10,
    };
}

function defaultsForGuild(): Omit<GuildConfigSettings, "guildId"> {
    return {
        welcomeChannelId: optionalEnv("WELCOME_CHANNEL_ID") ?? null,
        modLogChannelId: optionalEnv("MOD_LOG_CHANNEL_ID") ?? null,
        welcomeRoleId: optionalEnv("RESIDENT_ROLE_ID") ?? null,
        unverifiedRoleId: optionalEnv("UNVERIFIED_ROLE_ID") ?? null,
        applicationChannelId: optionalEnv("APPLICATIONS_CHANNEL_ID") ?? null,
        announcementsChannelId: optionalEnv("ANNOUNCEMENTS_CHANNEL_ID") ?? null,
        sentinelUpdatesChannelId: null,
        studioUpdatesChannelId: null,
        sentinelRepository: "RobinvanderSchaaf/Greybox-Sentinel",
        studioRepository: "RobinvanderSchaaf/Prototyping",
        studioBranch: "main",
        lastSentinelMajorVersion: null,
        lastStudioMajorVersion: null,
        suggestionsChannelId: optionalEnv("SUGGESTIONS_CHANNEL_ID") ?? null,
        ticketPanelChannelId: optionalEnv("TICKET_PANEL_CHANNEL_ID") ?? null,
        ticketCategoryId: optionalEnv("TICKET_CATEGORY_ID") ?? null,
        ticketLogChannelId: optionalEnv("TICKET_LOG_CHANNEL_ID") ?? null,
        ticketStaffRoleIds: (optionalEnv("TICKET_STAFF_ROLE_ID") ?? "").split(",").map((id) => id.trim()).filter(Boolean),
        customBlockedTerms: (optionalEnv("BLOCKED_TERMS") ?? "").split(",").map((term) => term.trim()).filter(Boolean),
        voiceCreateChannelId: optionalEnv("VOICE_CREATE_CHANNEL_ID") ?? null,
        voiceCategoryId: optionalEnv("VOICE_CATEGORY_ID") ?? null,
        selfAssignableRoleIds: ["GAMING_ROLE_ID", "SIMRACING_ROLE_ID", "FPS_ROLE_ID", "RPG_ROLE_ID", "STREAMS_ROLE_ID", "VIDEOS_ROLE_ID", "ANNOUNCEMENTS_ROLE_ID", "GIVEAWAYS_ROLE_ID", "EVENTS_ROLE_ID"].map((name) => optionalEnv(name) ?? ""),
        ticketsEnabled: true,
        suggestionsEnabled: true,
        musicEnabled: true,
        dynamicVoiceEnabled: true,
        voiceDefaultUserLimit: 5,
        musicMaxTrackDurationSeconds: 300,
        musicDeleteLinkMessages: true,
        pokemonScheduleEnabled: false,
        pokemonChannelId: null,
        pokemonIntervalMinutes: 30,
        ticketDeleteDelaySeconds: 10,
        ticketInactivityHours: Number(optionalEnv("TICKET_INACTIVITY_HOURS") ?? 24),
        dashboardBotName: "Greybox Nexus",
        dashboardStaffRoleIds: [],
        dashboardCommunityName: "Greybox Studios",
        dashboardCurrencyName: "Greybox Credits",
        dashboardTheme: "void",
        dashboardAccentColor: "#9b8cff",
        dashboardBackgroundColor: "#0d1014",
        dashboardPanelColor: "#171d24",
        dashboardTextColor: "#f5f2fa",
        dashboardLogoUrl: null,
        dashboardBackgroundImageUrl: null,

        spamProtection: true,
        inviteProtection: true,
        linkProtection: false,
        xpEnabled: true,
        xpCooldownSeconds: 60,
        xpMinReward: 10,
        xpMaxReward: 20,
        xpExcludedChannelIds: [],
        xpMultiplierRoleId: null,
        xpMultiplierPercent: 200,
        blockedTermAction: "delete",
        blockedTermTimeoutMinutes: 10,

        warnTimeoutThreshold: 3,
        warnTimeoutMinutes: 10,
        warnLongTimeout: 5,
        warnLongTimeoutMinutes: 60,
        warnKickThreshold: 7,
        warnBanThreshold: 10,
    };
}

export async function getOrCreateGuildConfig(
    guildId: string
): Promise<GuildConfigSettings> {
    const cached = configCache.get(guildId);

    if (cached && cached.expiresAt > Date.now()) {
        return cached.config;
    }

    const configs = await db.orm.public.GuildConfig
        .where({ guildId })
        .all();

    if (configs[0]) {
        const config = normalizeConfig(configs[0] as unknown as GuildConfigSettings);

        configCache.set(guildId, {
            config,
            expiresAt: Date.now() + CONFIG_CACHE_TTL_MS,
        });

        return config;
    }

    const defaults = defaultsForGuild();

    try {
        const created = await db.orm.public.GuildConfig.create({
            guildId,
            ...defaults,
        });

        const config = normalizeConfig(created as unknown as GuildConfigSettings);

        configCache.set(guildId, {
            config,
            expiresAt: Date.now() + CONFIG_CACHE_TTL_MS,
        });

        return config;
    } catch (error) {
        const retry = await db.orm.public.GuildConfig
            .where({ guildId })
            .all();

        if (!retry[0]) {
            throw error;
        }

        const config = normalizeConfig(retry[0] as unknown as GuildConfigSettings);

        configCache.set(guildId, {
            config,
            expiresAt: Date.now() + CONFIG_CACHE_TTL_MS,
        });

        return config;
    }
}

export async function updateGuildConfig(
    guildId: string,
    updates: Partial<Omit<GuildConfigSettings, "guildId">>
): Promise<GuildConfigSettings> {
    await db.orm.public.GuildConfig
        .where({ guildId })
        .update(updates);

    invalidateGuildConfig(guildId);
    return getOrCreateGuildConfig(guildId);
}

export function invalidateGuildConfig(guildId: string): void {
    configCache.delete(guildId);
}

export function getCachedGuildConfig(guildId: string): GuildConfigSettings | null {
    return configCache.get(guildId)?.config ?? null;
}
