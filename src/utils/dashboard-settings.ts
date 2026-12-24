import { ChannelType, Client, Guild, PermissionFlagsBits } from "discord.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { db } from "../prisma/db.js";
import { toDatabaseDateTime } from "./timestamps.js";
import { getOrCreateGuildConfig, updateGuildConfig } from "./guild-config.js";
import { getBotMember, isSafeAssignableRole } from "./security.js";
import { consumeRateLimit } from "./rate-limit.js";
import { writeDashboardAudit } from "./dashboard-audit.js";
import { containsBlockedTerm } from "./content-filter.js";
import { refreshPokemonSchedule } from "../commands/pokemon.js";

type DashboardUser = { id: string; username: string; avatar: string | null; expires: number };

function json(response: ServerResponse, status: number, data: unknown): void {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  response.end(JSON.stringify(data));
}

async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += part.length;
    if (size > 8192) throw new Error("Request is too large.");
    parts.push(part);
  }
  const parsed: unknown = JSON.parse(Buffer.concat(parts).toString("utf8"));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid request body.");
  return parsed as Record<string, unknown>;
}

function validTextChannel(guild: Guild, id: unknown): id is string {
  return typeof id === "string" && guild.channels.cache.get(id)?.type === ChannelType.GuildText;
}

async function requireSettingsAccess(client: Client, guildId: string, user: DashboardUser) {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return null;
  const member = await guild.members.fetch(user.id).catch(() => null);
  if (!member) return null;
  if (member.id === guild.ownerId) return { guild, member };
  const config = await getOrCreateGuildConfig(guildId);
  const isConfiguredDashboardStaff = config.dashboardStaffRoleIds.length
    ? config.dashboardStaffRoleIds.some((roleId) => member.roles.cache.has(roleId))
    : member.permissions.has(PermissionFlagsBits.ManageGuild);
  if (!isConfiguredDashboardStaff) return null;
  return { guild, member };
}

export async function handleSettingsApi(
  request: IncomingMessage,
  response: ServerResponse,
  client: Client,
  guildId: string,
  user: DashboardUser,
  pathname: string,
  baseUrl: string,
): Promise<boolean> {
  if (!pathname.startsWith("/api/settings")) return false;
  const access = await requireSettingsAccess(client, guildId, user);
  if (!access) {
    json(response, 403, { error: "An authorized dashboard staff role is required to configure these settings." });
    return true;
  }
  const { guild, member } = access;
  if (request.method === "GET" && pathname === "/api/settings") {
    try {
      const [config, rewards, shopItems] = await Promise.all([
        getOrCreateGuildConfig(guild.id),
        db.orm.public.XPLevelReward.where({ guildId }).all(),
        db.orm.public.ShopItem.where({ guildId }).all(),
      ]);
      const botMember = await getBotMember(guild);
      const configuredTicketStaffRoles = config.ticketStaffRoleIds.filter(Boolean);
      const ticketStaffRoleIds = configuredTicketStaffRoles.length
        ? configuredTicketStaffRoles
        : [...guild.roles.cache.values()].filter((role) => role.id !== guild.id && !role.managed && role.permissions.has(PermissionFlagsBits.ManageGuild)).map((role) => role.id);
      json(response, 200, {
        xp: {
          enabled: config.xpEnabled,
          minimum: config.xpMinReward,
          maximum: config.xpMaxReward,
          cooldownSeconds: config.xpCooldownSeconds,
          multiplierRoleId: config.xpMultiplierRoleId,
          multiplierPercent: config.xpMultiplierPercent,
          excludedChannelIds: config.xpExcludedChannelIds,
        },
        features: {
          ticketsEnabled: config.ticketsEnabled,
          suggestionsEnabled: config.suggestionsEnabled,
          musicEnabled: config.musicEnabled,
          dynamicVoiceEnabled: config.dynamicVoiceEnabled,
          voiceDefaultUserLimit: config.voiceDefaultUserLimit,
          musicMaxTrackDurationSeconds: config.musicMaxTrackDurationSeconds,
          musicDeleteLinkMessages: config.musicDeleteLinkMessages,
          pokemonScheduleEnabled: config.pokemonScheduleEnabled,
          pokemonChannelId: config.pokemonChannelId,
          pokemonIntervalMinutes: config.pokemonIntervalMinutes,
          ticketDeleteDelaySeconds: config.ticketDeleteDelaySeconds,
          ticketInactivityHours: config.ticketInactivityHours,
        },
        automod: { blockedTermAction: config.blockedTermAction, blockedTermTimeoutMinutes: config.blockedTermTimeoutMinutes, blockedTerms: config.customBlockedTerms.filter(Boolean) },
        protection: { spamProtection: config.spamProtection, inviteProtection: config.inviteProtection, linkProtection: config.linkProtection },
        warningEscalation: {
          timeoutThreshold: config.warnTimeoutThreshold,
          timeoutMinutes: config.warnTimeoutMinutes,
          longTimeoutThreshold: config.warnLongTimeout,
          longTimeoutMinutes: config.warnLongTimeoutMinutes,
          kickThreshold: config.warnKickThreshold,
          banThreshold: config.warnBanThreshold,
        },
        branding: {
          botName: config.dashboardBotName,
          staffRoleIds: config.dashboardStaffRoleIds,
          communityName: config.dashboardCommunityName,
          currencyName: config.dashboardCurrencyName,
          theme: config.dashboardTheme,
          accentColor: config.dashboardAccentColor,
          backgroundColor: config.dashboardBackgroundColor,
          panelColor: config.dashboardPanelColor,
          textColor: config.dashboardTextColor,
          logoUrl: config.dashboardLogoUrl,
          backgroundImageUrl: config.dashboardBackgroundImageUrl,
        },
        applicationChannelId: config.applicationChannelId,
        onboarding: {
          welcomeChannelId: config.welcomeChannelId,
          welcomeRoleId: config.welcomeRoleId,
          unverifiedRoleId: config.unverifiedRoleId,
        },
        channelsConfig: {
          modLogChannelId: config.modLogChannelId,
          announcementsChannelId: config.announcementsChannelId,
          suggestionsChannelId: config.suggestionsChannelId,
          ticketPanelChannelId: config.ticketPanelChannelId,
          ticketCategoryId: config.ticketCategoryId,
          ticketLogChannelId: config.ticketLogChannelId,
          ticketStaffRoleIds,
          voiceCreateChannelId: config.voiceCreateChannelId,
          voiceCategoryId: config.voiceCategoryId,
          selfAssignableRoleIds: config.selfAssignableRoleIds,
        },
        channels: [...guild.channels.cache.values()].filter((channel) => channel.type === ChannelType.GuildText).map((channel) => ({ id: channel.id, name: channel.name })).sort((a, b) => a.name.localeCompare(b.name)),
        categories: [...guild.channels.cache.values()].filter((channel) => channel.type === ChannelType.GuildCategory).map((channel) => ({ id: channel.id, name: channel.name })).sort((a, b) => a.name.localeCompare(b.name)),
        voiceChannels: [...guild.channels.cache.values()].filter((channel) => channel.type === ChannelType.GuildVoice || channel.type === ChannelType.GuildStageVoice).map((channel) => ({ id: channel.id, name: channel.name })).sort((a, b) => a.name.localeCompare(b.name)),
        roles: [...guild.roles.cache.values()].filter((role) => role.id !== guild.id && isSafeAssignableRole(role, botMember)).map((role) => ({ id: role.id, name: role.name })).sort((a, b) => a.name.localeCompare(b.name)),
        allRoles: [...guild.roles.cache.values()].filter((role) => role.id !== guild.id).map((role) => ({ id: role.id, name: role.name })).sort((a, b) => a.name.localeCompare(b.name)),
        rewards: [...rewards].sort((a, b) => a.level - b.level),
        shopItems: shopItems.sort((a, b) => a.name.localeCompare(b.name)),
      });
    } catch (error) {
      console.error("❌ Dashboard settings load failed:", error instanceof Error ? error.message : "Unknown error");
      json(response, 500, { error: "Could not load server settings." });
    }
    return true;
  }
  if (request.method !== "POST" || pathname !== "/api/settings") {
    json(response, 404, { error: "Not found." });
    return true;
  }
  if (request.headers.origin !== baseUrl) {
    json(response, 403, { error: "Request origin could not be verified." });
    return true;
  }
  const rate = consumeRateLimit(`dashboard:settings:${guildId}:${user.id}`, 25, 60_000);
  if (!rate.allowed) {
    json(response, 429, { error: "Too many settings changes. Wait a minute and try again." });
    return true;
  }
  try {
    const body = await readBody(request);
    const action = body.action;
    if (action === "branding") {
      const botName = typeof body.botName === "string" ? body.botName.trim() : "";
      const communityName = typeof body.communityName === "string" ? body.communityName.trim() : "";
      const currencyName = typeof body.currencyName === "string" ? body.currencyName.trim() : "";
      const theme = body.theme;
      const staffRoleIds = Array.isArray(body.staffRoleIds) ? body.staffRoleIds.filter((id): id is string => typeof id === "string") : [];
      const colorFields = ["accentColor", "backgroundColor", "panelColor", "textColor"] as const;
      if (botName.length < 2 || botName.length > 48 || communityName.length < 2 || communityName.length > 48 || currencyName.length < 2 || currencyName.length > 24 || !["neutral", "void", "custom"].includes(String(theme))) {
        json(response, 400, { error: "Enter valid names and choose a supported dashboard theme." });
        return true;
      }
      if ([botName, communityName, currencyName].some((value) => containsBlockedTerm(value, guildId))) {
        json(response, 400, { error: "Remove prohibited language from dashboard names." });
        return true;
      }
      if (staffRoleIds.length > 25 || staffRoleIds.some((id) => !guild.roles.cache.has(id) || id === guild.id)) {
        json(response, 400, { error: "Choose up to 25 roles from this server for dashboard access." });
        return true;
      }
      const currentConfig = await getOrCreateGuildConfig(guildId);
      const currentStaffRoles = [...currentConfig.dashboardStaffRoleIds].sort();
      const requestedStaffRoles = [...new Set(staffRoleIds)].sort();
      const changesStaffAccess = currentStaffRoles.join(",") !== requestedStaffRoles.join(",");
      if (changesStaffAccess && member.id !== guild.ownerId && !member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        json(response, 403, { error: "Only the server owner or a member with Manage Server can change dashboard staff roles." });
        return true;
      }
      const colors: Record<string, string> = {};
      for (const field of colorFields) {
        const value = body[field];
        if (typeof value !== "string" || !/^#[0-9a-fA-F]{6}$/.test(value)) {
          json(response, 400, { error: "Choose valid six-digit colors." });
          return true;
        }
        colors[field] = value.toLowerCase();
      }
      const imageUrl = (value: unknown): string => {
        if (value === "" || value === null || value === undefined) return "";
        if (typeof value !== "string" || value.length > 500) throw new Error("Image URLs must be under 500 characters.");
        const parsed = new URL(value);
        if (parsed.protocol !== "https:" || parsed.username || parsed.password) throw new Error("Use a public HTTPS image URL.");
        return parsed.toString();
      };
      let logoUrl: string;
      let backgroundImageUrl: string;
      try {
        logoUrl = imageUrl(body.logoUrl);
        backgroundImageUrl = imageUrl(body.backgroundImageUrl);
      } catch (error) {
        json(response, 400, { error: error instanceof Error ? error.message : "Use public HTTPS image links." });
        return true;
      }
      await updateGuildConfig(guildId, {
        dashboardBotName: botName,
        dashboardStaffRoleIds: [...new Set(staffRoleIds)],
        dashboardCommunityName: communityName,
        dashboardCurrencyName: currencyName,
        dashboardTheme: String(theme),
        dashboardAccentColor: colors.accentColor!,
        dashboardBackgroundColor: colors.backgroundColor!,
        dashboardPanelColor: colors.panelColor!,
        dashboardTextColor: colors.textColor!,
        dashboardLogoUrl: logoUrl,
        dashboardBackgroundImageUrl: backgroundImageUrl,
      });
      await writeDashboardAudit(guildId, user.id, "Dashboard appearance changed", null, `Theme set to ${theme}; dashboard names and appearance updated.`);
      json(response, 200, { message: "Dashboard appearance saved." });
      return true;
    }
    if (action === "features") {
      const channelFields = ["modLogChannelId", "announcementsChannelId", "suggestionsChannelId", "ticketPanelChannelId", "ticketLogChannelId"] as const;
      const updates: Record<string, unknown> = {};
      for (const field of channelFields) {
        const value = body[field];
        if (value === undefined) continue;
        if (value !== "" && !validTextChannel(guild, value)) {
          json(response, 400, { error: "Choose a valid text channel for each channel setting." });
          return true;
        }
        updates[field] = value;
      }
      if (typeof body.ticketLogChannelId === "string" && body.ticketLogChannelId) {
        const transcriptChannel = guild.channels.cache.get(body.ticketLogChannelId);
        const botMember = await getBotMember(guild);
        const everyoneCanView = transcriptChannel?.permissionsFor(guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel);
        if (!transcriptChannel || everyoneCanView !== false) {
          json(response, 400, { error: "The ticket transcript channel must be hidden from @everyone. Put it in your private Staff category." });
          return true;
        }
        if (!transcriptChannel.permissionsFor(botMember)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks])) {
          json(response, 400, { error: "The bot needs View Channel, Send Messages, Attach Files, and Embed Links in the transcript channel." });
          return true;
        }
      }
      for (const field of ["ticketCategoryId", "voiceCategoryId"] as const) {
        const value = body[field];
        if (value === undefined) continue;
        if (value !== "" && (typeof value !== "string" || guild.channels.cache.get(value)?.type !== ChannelType.GuildCategory)) {
          json(response, 400, { error: "Choose a valid server category." });
          return true;
        }
        updates[field] = value;
      }
      const voiceCreateChannelId = body.voiceCreateChannelId;
      if (voiceCreateChannelId !== undefined) {
        if (voiceCreateChannelId !== "" && (typeof voiceCreateChannelId !== "string" || guild.channels.cache.get(voiceCreateChannelId)?.type !== ChannelType.GuildVoice)) {
          json(response, 400, { error: "Choose a valid voice channel for Create a Room." });
          return true;
        }
        updates.voiceCreateChannelId = voiceCreateChannelId;
      }
      const ticketStaffRoleIds = body.ticketStaffRoleIds;
      const selfAssignableRoleIds = body.selfAssignableRoleIds;
      if (ticketStaffRoleIds !== undefined) {
        if (!Array.isArray(ticketStaffRoleIds) || ticketStaffRoleIds.length > 30 || !ticketStaffRoleIds.every((id) => typeof id === "string" && guild.roles.cache.has(id) && id !== guild.id)) {
          json(response, 400, { error: "Choose up to 30 existing staff roles for tickets." });
          return true;
        }
        const unique = [...new Set(ticketStaffRoleIds as string[])];
        updates.ticketStaffRoleIds = unique.length ? unique : [""];
      }
      if (selfAssignableRoleIds !== undefined) {
        if (!Array.isArray(selfAssignableRoleIds) || selfAssignableRoleIds.length > 30 || !selfAssignableRoleIds.every((id) => typeof id === "string" && (id === "" || (guild.roles.cache.has(id) && id !== guild.id)))) {
          json(response, 400, { error: "Choose up to 30 existing self-select roles." });
          return true;
        }
        const botMember = await getBotMember(guild);
        const selectedSelfRoles = (selfAssignableRoleIds as string[]).filter(Boolean);
        if (selectedSelfRoles.some((id) => !isSafeAssignableRole(guild.roles.cache.get(id)!, botMember))) {
          json(response, 400, { error: "The bot cannot safely assign one of those roles. Move the roles below the bot role and remove sensitive permissions." });
          return true;
        }
        const normalized = [...new Set(selfAssignableRoleIds as string[])];
        updates.selfAssignableRoleIds = normalized.some(Boolean) ? normalized : [""];
      }
      for (const field of ["ticketsEnabled", "suggestionsEnabled", "musicEnabled", "dynamicVoiceEnabled", "musicDeleteLinkMessages"] as const) {
        if (body[field] !== undefined) {
          if (typeof body[field] !== "boolean") {
            json(response, 400, { error: "Feature switches must be enabled or disabled." });
            return true;
          }
          updates[field] = body[field];
        }
      }
      if (body.pokemonScheduleEnabled !== undefined || body.pokemonChannelId !== undefined || body.pokemonIntervalMinutes !== undefined) {
        if (typeof body.pokemonScheduleEnabled !== "boolean") {
          json(response, 400, { error: "Choose whether automatic Pokémon rounds are enabled." });
          return true;
        }
        const pokemonChannelId = body.pokemonChannelId === "" || body.pokemonChannelId === null ? null : body.pokemonChannelId;
        if (pokemonChannelId !== null && (typeof pokemonChannelId !== "string" || !validTextChannel(guild, pokemonChannelId))) {
          json(response, 400, { error: "Choose a valid text channel for Pokémon rounds." });
          return true;
        }
        const pokemonIntervalMinutes = Number(body.pokemonIntervalMinutes);
        if (![20, 30].includes(pokemonIntervalMinutes)) {
          json(response, 400, { error: "Choose a Pokémon round interval of 20 or 30 minutes." });
          return true;
        }
        if (body.pokemonScheduleEnabled && !pokemonChannelId) {
          json(response, 400, { error: "Choose a channel before enabling automatic Pokémon rounds." });
          return true;
        }
        if (body.pokemonScheduleEnabled && pokemonChannelId) {
          const channel = guild.channels.cache.get(pokemonChannelId);
          const botMember = await getBotMember(guild);
          if (!channel?.permissionsFor(botMember)?.has([
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.EmbedLinks,
            PermissionFlagsBits.AttachFiles,
          ])) {
            json(response, 400, { error: "The bot needs View Channel, Send Messages, Embed Links, and Attach Files in the Pokémon channel." });
            return true;
          }
        }
        updates.pokemonScheduleEnabled = body.pokemonScheduleEnabled;
        updates.pokemonChannelId = pokemonChannelId;
        updates.pokemonIntervalMinutes = pokemonIntervalMinutes;
      }
      const boundedNumbers = [
        ["musicMaxTrackDurationSeconds", 60, 1800],
        ["ticketDeleteDelaySeconds", 0, 300],
        ["ticketInactivityHours", 1, 720],
        ["voiceDefaultUserLimit", 0, 99],
      ] as const;
      for (const [field, minimum, maximum] of boundedNumbers) {
        if (body[field] === undefined) continue;
        const value = Number(body[field]);
        if (!Number.isInteger(value) || value < minimum || value > maximum) {
          json(response, 400, { error: `Choose a value from ${minimum} to ${maximum} for ${field}.` });
          return true;
        }
        updates[field] = value;
      }
      if (Object.keys(updates).length === 0) {
        json(response, 400, { error: "Choose at least one setting to save." });
        return true;
      }
      const currentConfig = await getOrCreateGuildConfig(guildId);
      const pokemonScheduleChanged = "pokemonScheduleEnabled" in updates && (
        updates.pokemonScheduleEnabled !== currentConfig.pokemonScheduleEnabled
        || updates.pokemonChannelId !== currentConfig.pokemonChannelId
        || updates.pokemonIntervalMinutes !== currentConfig.pokemonIntervalMinutes
      );
      await updateGuildConfig(guildId, updates as never);
      if (pokemonScheduleChanged) refreshPokemonSchedule(client, guildId);
      await writeDashboardAudit(guildId, user.id, "Feature settings changed", null, "Feature switches, channels, roles, and music/ticket limits updated.");
      json(response, 200, { message: "Feature settings saved." });
      return true;
    }
    if (action === "protection") {
      const booleans = ["spamProtection", "inviteProtection", "linkProtection"] as const;
      const updates: Record<string, unknown> = {};
      for (const field of booleans) {
        if (body[field] === undefined) continue;
        if (typeof body[field] !== "boolean") {
          json(response, 400, { error: "Protection switches must be enabled or disabled." });
          return true;
        }
        updates[field] = body[field];
      }
      const fields = [
        ["warnTimeoutThreshold", 1, 50],
        ["warnTimeoutMinutes", 1, 40320],
        ["warnLongTimeout", 2, 50],
        ["warnLongTimeoutMinutes", 1, 40320],
        ["warnKickThreshold", 3, 50],
        ["warnBanThreshold", 4, 50],
      ] as const;
      for (const [field, minimum, maximum] of fields) {
        if (body[field] === undefined) continue;
        const value = Number(body[field]);
        if (!Number.isInteger(value) || value < minimum || value > maximum) {
          json(response, 400, { error: `Choose a whole number from ${minimum} to ${maximum} for ${field}.` });
          return true;
        }
        updates[field] = value;
      }
      const current = await getOrCreateGuildConfig(guildId);
      const timeout = Number(updates.warnTimeoutThreshold ?? current.warnTimeoutThreshold);
      const longTimeout = Number(updates.warnLongTimeout ?? current.warnLongTimeout);
      const kick = Number(updates.warnKickThreshold ?? current.warnKickThreshold);
      const ban = Number(updates.warnBanThreshold ?? current.warnBanThreshold);
      if (longTimeout <= timeout || kick <= longTimeout || ban <= kick) {
        json(response, 400, { error: "Warning steps must increase: timeout, longer timeout, kick, then ban." });
        return true;
      }
      if (!Object.keys(updates).length) {
        json(response, 400, { error: "Choose at least one protection or warning setting." });
        return true;
      }
      await updateGuildConfig(guildId, updates as never);
      await writeDashboardAudit(guildId, user.id, "Protection settings changed", null, "Automatic protection and warning escalation settings updated.");
      json(response, 200, { message: "Protection settings saved." });
      return true;
    }
    if (action === "blocked-terms") {
      if (typeof body.terms !== "string" || body.terms.length > 8000) {
        json(response, 400, { error: "Enter a list of blocked words or phrases under 8,000 characters." });
        return true;
      }
      const terms = [...new Set(body.terms.split(/[\n,]/).map((term) => term.trim()).filter(Boolean))];
      if (terms.length > 100 || terms.some((term) => term.length < 2 || term.length > 64)) {
        json(response, 400, { error: "Use up to 100 words or phrases, each between 2 and 64 characters." });
        return true;
      }
      await updateGuildConfig(guildId, { customBlockedTerms: terms.length ? terms : [""] });
      await writeDashboardAudit(guildId, user.id, "Blocked terms changed", null, `${terms.length} additional prohibited-language terms configured.`);
      json(response, 200, { message: "Blocked words and phrases saved." });
      return true;
    }
    if (action === "onboarding") {
      const welcomeChannelId = body.welcomeChannelId === "" ? "" : body.welcomeChannelId;
      const welcomeRoleId = body.welcomeRoleId === "" ? "" : body.welcomeRoleId;
      const unverifiedRoleId = body.unverifiedRoleId === "" ? "" : body.unverifiedRoleId;
      if (welcomeChannelId !== "" && (typeof welcomeChannelId !== "string" || !validTextChannel(guild, welcomeChannelId))) {
        json(response, 400, { error: "Choose a valid text channel for welcome messages." });
        return true;
      }
      if (welcomeRoleId !== "" && (typeof welcomeRoleId !== "string" || !guild.roles.cache.has(welcomeRoleId))) {
        json(response, 400, { error: "Choose a valid Resident role." });
        return true;
      }
      if (unverifiedRoleId !== "" && (typeof unverifiedRoleId !== "string" || !guild.roles.cache.has(unverifiedRoleId))) {
        json(response, 400, { error: "Choose a valid Unverified role." });
        return true;
      }
      const botMember = await getBotMember(guild);
      if ((welcomeRoleId !== "" || unverifiedRoleId !== "") && !botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
        json(response, 400, { error: "Give the bot Manage Roles before configuring verification roles." });
        return true;
      }
      for (const roleId of [welcomeRoleId, unverifiedRoleId]) {
        if (typeof roleId === "string" && roleId) {
          const role = guild.roles.cache.get(roleId);
          if (!role || !isSafeAssignableRole(role, botMember)) {
            json(response, 400, { error: "The bot must be able to safely manage both verification roles. Move them below the bot role and remove sensitive permissions." });
            return true;
          }
        }
      }
      if (typeof welcomeChannelId === "string" && welcomeChannelId) {
        const channel = guild.channels.cache.get(welcomeChannelId);
        if (!channel || !validTextChannel(guild, welcomeChannelId) || !channel.permissionsFor(botMember)?.has(PermissionFlagsBits.ViewChannel | PermissionFlagsBits.SendMessages | PermissionFlagsBits.EmbedLinks)) {
          json(response, 400, { error: "The bot needs View Channel, Send Messages, and Embed Links in the selected welcome channel." });
          return true;
        }
      }
      await updateGuildConfig(guildId, {
        welcomeChannelId: welcomeChannelId as string,
        welcomeRoleId: welcomeRoleId as string,
        unverifiedRoleId: unverifiedRoleId as string,
      });
      await writeDashboardAudit(guildId, user.id, "Onboarding settings changed", null, "Welcome channel and verification roles updated.");
      json(response, 200, { message: "Onboarding settings saved." });
      return true;
    }
    if (action === "update") {
      const minimum = Number(body.minimum);
      const maximum = Number(body.maximum);
      const cooldownSeconds = Number(body.cooldownSeconds);
      const multiplierPercent = Number(body.multiplierPercent ?? 200);
      const multiplierRoleId = body.multiplierRoleId === "" || body.multiplierRoleId === undefined ? null : body.multiplierRoleId;
      const blockedTermAction = body.blockedTermAction ?? "delete";
      const blockedTermTimeoutMinutes = Number(body.blockedTermTimeoutMinutes ?? 10);
      if (typeof body.enabled !== "boolean" || !Number.isInteger(minimum) || minimum < 1 || minimum > 100 || !Number.isInteger(maximum) || maximum < minimum || maximum > 200 || !Number.isInteger(cooldownSeconds) || cooldownSeconds < 15 || cooldownSeconds > 3600) {
        json(response, 400, { error: "XP must use valid enabled, reward, and cooldown settings." });
        return true;
      }
      if (!Array.isArray(body.excludedChannelIds) || body.excludedChannelIds.length > 50 || !body.excludedChannelIds.every((id) => validTextChannel(guild, id))) {
        json(response, 400, { error: "Choose up to 50 text channels for XP exclusions." });
        return true;
      }
      const applicationChannelId = body.applicationChannelId === "" ? "" : body.applicationChannelId;
      if (applicationChannelId !== "" && !validTextChannel(guild, applicationChannelId)) {
        json(response, 400, { error: "Choose a valid text channel for staff applications." });
        return true;
      }
      if (multiplierRoleId !== null && (typeof multiplierRoleId !== "string" || !guild.roles.cache.has(multiplierRoleId) || multiplierRoleId === guild.id)) {
        json(response, 400, { error: "Choose a valid role for the XP bonus." });
        return true;
      }
      if (!Number.isInteger(multiplierPercent) || multiplierPercent < 100 || multiplierPercent > 500 || !["delete", "warn", "timeout"].includes(String(blockedTermAction)) || !Number.isInteger(blockedTermTimeoutMinutes) || blockedTermTimeoutMinutes < 1 || blockedTermTimeoutMinutes > 40320) {
        json(response, 400, { error: "Choose valid XP bonus and prohibited-language action settings." });
        return true;
      }
      await updateGuildConfig(guildId, {
        xpEnabled: body.enabled,
        xpMinReward: minimum,
        xpMaxReward: maximum,
        xpCooldownSeconds: cooldownSeconds,
        xpExcludedChannelIds: [...new Set(body.excludedChannelIds as string[])],
        applicationChannelId: applicationChannelId as string,
        xpMultiplierRoleId: multiplierRoleId as string | null,
        xpMultiplierPercent: multiplierPercent,
        blockedTermAction: String(blockedTermAction),
        blockedTermTimeoutMinutes,
      });
      await writeDashboardAudit(guildId, user.id, "Server settings changed", null, "XP, automod, applications, and excluded channels settings updated.");
      json(response, 200, { message: "Settings saved." });
      return true;
    }
    if (action === "save-reward" || action === "remove-reward") {
      const level = Number(body.level);
      if (!Number.isInteger(level) || level < 1 || level > 100) {
        json(response, 400, { error: "Choose a reward level from 1 to 100." });
        return true;
      }
      const existing = await db.orm.public.XPLevelReward.where({ guildId, level }).all();
      if (action === "remove-reward") {
        if (existing[0]) await db.runtime().execute(db.raw.sql`DELETE FROM "public"."XPLevelReward" WHERE "id" = ${existing[0].id}`.affectedCount().build());
        await writeDashboardAudit(guildId, user.id, "XP level reward removed", null, `Level ${level} reward removed.`);
        json(response, 200, { message: `Removed the role reward for level ${level}.` });
        return true;
      }
      if (typeof body.roleId !== "string") {
        json(response, 400, { error: "Choose a role for this level reward." });
        return true;
      }
      const role = guild.roles.cache.get(body.roleId);
      const botMember = await getBotMember(guild);
      if (!role || !isSafeAssignableRole(role, botMember)) {
        json(response, 400, { error: "The bot cannot safely assign that role." });
        return true;
      }
      if (existing[0]) await db.orm.public.XPLevelReward.where({ id: existing[0].id }).update({ roleId: role.id });
      else await db.orm.public.XPLevelReward.create({ id: crypto.randomUUID(), guildId, level, roleId: role.id });
      await writeDashboardAudit(guildId, user.id, "XP level reward changed", null, `Level ${level} reward set to ${role.name}.`);
      json(response, 200, { message: `Level ${level} role reward saved.` });
      return true;
    }
    if (action === "save-shop-item") {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const description = typeof body.description === "string" ? body.description.trim() : "";
      const price = Number(body.price);
      if (name.length < 2 || name.length > 40 || !description || description.length > 100 || !Number.isInteger(price) || price < 1 || price > 1_000_000 || typeof body.roleId !== "string") {
        json(response, 400, { error: "Enter a name, description, valid price, and reward role." });
        return true;
      }
      const role = guild.roles.cache.get(body.roleId);
      const botMember = await getBotMember(guild);
      if (!role || !isSafeAssignableRole(role, botMember)) {
        json(response, 400, { error: "The bot cannot safely grant that role." });
        return true;
      }
      const existing = await db.orm.public.ShopItem.where({ guildId }).all();
      const match = existing.find((item) => item.name.toLocaleLowerCase() === name.toLocaleLowerCase());
      if (match) await db.orm.public.ShopItem.where({ id: match.id }).update({ name, description, price, roleId: role.id, enabled: true, updatedAt: toDatabaseDateTime(new Date()) });
      else await db.orm.public.ShopItem.create({ id: crypto.randomUUID(), guildId, name, description, price, roleId: role.id });
      await writeDashboardAudit(guildId, user.id, "Shop item changed", null, `Shop item ${name} ${match ? "updated" : "added"}.`);
      json(response, 200, { message: `Shop item ${match ? "updated" : "added"}.` });
      return true;
    }
    if (action === "remove-shop-item" && typeof body.id === "string") {
      const item = (await db.orm.public.ShopItem.where({ id: body.id, guildId }).all())[0];
      await db.orm.public.ShopItem.where({ id: body.id, guildId }).update({ enabled: false, updatedAt: toDatabaseDateTime(new Date()) });
      if (item) await writeDashboardAudit(guildId, user.id, "Shop item removed", null, `Shop item ${item.name} disabled.`);
      json(response, 200, { message: "Shop item removed." });
      return true;
    }
    json(response, 400, { error: "Choose a valid settings action." });
  } catch (error) {
    console.error("❌ Dashboard settings update failed:", error instanceof Error ? error.message : "Unknown error");
    json(response, 500, { error: "Could not save the setting." });
  }
  return true;
}
