import {
  AuditLogEvent,
  ChannelType,
  Client,
  Guild,
  GuildMember,
  PermissionFlagsBits,
} from "discord.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { db } from "../prisma/db.js";
import { getOrCreateGuildConfig } from "./guild-config.js";
import { sendModLog } from "./modlog.js";
import { canModerateMember } from "./security.js";
import { containsBlockedTerm } from "./content-filter.js";
import { consumeRateLimit } from "./rate-limit.js";
import { suggestionDateIso } from "./suggestions.js";
import { writeDashboardAudit } from "./dashboard-audit.js";

type DashboardUser = { id: string; username: string; avatar: string | null; expires: number };
type ActionName = "warn" | "timeout" | "remove-timeout" | "kick" | "ban" | "unban" | "clear-warnings";

class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

function json(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  response.end(JSON.stringify(value));
}

async function bodyJson(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 4096) throw new ApiError(413, "Request is too large.");
    chunks.push(buffer);
  }
  try {
    const data: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Invalid body");
    return data as Record<string, unknown>;
  } catch {
    throw new ApiError(400, "Invalid request body.");
  }
}

async function guildMember(guild: Guild, userId: string): Promise<GuildMember | null> {
  return guild.members.fetch(userId).catch(() => null);
}

async function requireActionPermission(guild: Guild, actorId: string, permission: bigint): Promise<GuildMember> {
  const actor = await guildMember(guild, actorId);
  if (!actor || !actor.permissions.has(permission)) throw new ApiError(403, "Your Discord role does not have permission for this moderation action.");
  return actor;
}

function requireTargetId(value: unknown): string {
  if (typeof value !== "string" || !/^\d{17,20}$/.test(value.trim())) throw new ApiError(400, "Enter a valid Discord user ID.");
  return value.trim();
}

function requireReason(value: unknown, guildId: string): string {
  if (typeof value !== "string" || !value.trim()) throw new ApiError(400, "Enter a reason for this action.");
  const reason = value.trim().slice(0, 500);
  if (containsBlockedTerm(reason, guildId)) throw new ApiError(400, "Remove prohibited language from the reason.");
  return reason;
}

function botHas(guild: Guild, permission: bigint): boolean {
  return Boolean(guild.members.me?.permissions.has(permission));
}

async function overview(client: Client, guild: Guild, actor: DashboardUser): Promise<Record<string, unknown>> {
  const actorMember = await guildMember(guild, actor.id);
  if (!actorMember) throw new ApiError(403, "You are no longer a member of this server.");
  const canBan = actorMember.permissions.has(PermissionFlagsBits.BanMembers);
  const canKick = actorMember.permissions.has(PermissionFlagsBits.KickMembers);
  const canModerate = actorMember.permissions.has(PermissionFlagsBits.ModerateMembers);
  const canViewAuditLog = actorMember.permissions.has(PermissionFlagsBits.ViewAuditLog);
  const botCanBan = botHas(guild, PermissionFlagsBits.BanMembers);
  const botCanKick = botHas(guild, PermissionFlagsBits.KickMembers);
  const botCanModerate = botHas(guild, PermissionFlagsBits.ModerateMembers);
  const botCanViewAuditLog = botHas(guild, PermissionFlagsBits.ViewAuditLog);

  const config = await getOrCreateGuildConfig(guild.id);
  const modLogChannel = config.modLogChannelId ? await guild.channels.fetch(config.modLogChannelId).catch(() => null) : null;
  const canReadModLog = Boolean(
    modLogChannel &&
    guild.members.me &&
    (modLogChannel.type === ChannelType.GuildText || modLogChannel.type === ChannelType.GuildAnnouncement) &&
    modLogChannel.permissionsFor(actorMember)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory]) &&
    modLogChannel.permissionsFor(guild.members.me!)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory]),
  );

  const [bans, members, warnings, kicks, banAdds, banRemoves, memberUpdates, modLogMessages] = await Promise.all([
    canBan && botCanBan ? guild.bans.fetch().catch(() => null) : Promise.resolve(null),
    canModerate && botCanModerate ? guild.members.fetch().catch(() => null) : Promise.resolve(null),
    canModerate
      ? (async () => {
          try {
            return await db.orm.public.Warning.where({ guildId: guild.id }).all();
          } catch {
            return null;
          }
        })()
      : Promise.resolve(null),
    canViewAuditLog && botCanViewAuditLog ? guild.fetchAuditLogs({ type: AuditLogEvent.MemberKick, limit: 30 }).catch(() => null) : Promise.resolve(null),
    canViewAuditLog && botCanViewAuditLog ? guild.fetchAuditLogs({ type: AuditLogEvent.MemberBanAdd, limit: 30 }).catch(() => null) : Promise.resolve(null),
    canViewAuditLog && botCanViewAuditLog ? guild.fetchAuditLogs({ type: AuditLogEvent.MemberBanRemove, limit: 30 }).catch(() => null) : Promise.resolve(null),
    canViewAuditLog && botCanViewAuditLog ? guild.fetchAuditLogs({ type: AuditLogEvent.MemberUpdate, limit: 30 }).catch(() => null) : Promise.resolve(null),
    canReadModLog && modLogChannel && "messages" in modLogChannel ? modLogChannel.messages.fetch({ limit: 100 }).catch(() => null) : Promise.resolve(null),
  ]);

  const warningRows = (warnings ?? []) as Array<{ id: string; userId: string; moderatorId: string; reason: string; createdAt: unknown }>;
  const warningList = warningRows
    .sort((a, b) => Date.parse(suggestionDateIso(b.createdAt)) - Date.parse(suggestionDateIso(a.createdAt)))
    .map((warning) => ({
      id: warning.id,
      userId: warning.userId,
      userName: client.users.cache.get(warning.userId)?.username ?? warning.userId,
      moderatorId: warning.moderatorId,
      moderatorName: client.users.cache.get(warning.moderatorId)?.username ?? warning.moderatorId,
      reason: warning.reason,
      createdAt: suggestionDateIso(warning.createdAt),
    }));

  const banList = bans ? [...bans.values()].map((ban) => ({ userId: ban.user.id, username: ban.user.username, globalName: ban.user.globalName, reason: ban.reason })) : null;
  const timeoutList = members ? [...members.values()]
    .filter((member) => member.communicationDisabledUntilTimestamp && member.communicationDisabledUntilTimestamp > Date.now())
    .map((member) => ({ userId: member.id, username: member.user.username, globalName: member.user.globalName, until: new Date(member.communicationDisabledUntilTimestamp!).toISOString() })) : null;
  const kickList = kicks ? [...kicks.entries.values()].map((entry) => ({
    targetId: entry.targetId,
    targetName: entry.targetId ? client.users.cache.get(entry.targetId)?.username ?? entry.targetId : "Unknown user",
    executorId: entry.executorId,
    executorName: entry.executor?.username ?? entry.executorId ?? "Unknown moderator",
    reason: entry.reason ?? "No reason provided",
    createdAt: new Date(entry.createdTimestamp).toISOString(),
  })) : null;
  const auditRows = [
    ...(kicks ? [...kicks.entries.values()].map((entry) => ({ entry, action: "Kick" })) : []),
    ...(banAdds ? [...banAdds.entries.values()].map((entry) => ({ entry, action: "Ban" })) : []),
    ...(banRemoves ? [...banRemoves.entries.values()].map((entry) => ({ entry, action: "Unban" })) : []),
    ...(memberUpdates ? [...memberUpdates.entries.values()]
      .filter((entry) => entry.changes.some((change) => change.key === "communication_disabled_until"))
      .map((entry) => ({ entry, action: "Timeout changed" })) : []),
  ];
  const history = canViewAuditLog && botCanViewAuditLog
    ? auditRows.sort((a, b) => b.entry.createdTimestamp - a.entry.createdTimestamp).slice(0, 100).map(({ entry, action }) => ({
      action,
      targetId: entry.targetId,
      targetName: entry.targetId ? client.users.cache.get(entry.targetId)?.username ?? entry.targetId : "Unknown user",
      executorId: entry.executorId,
      executorName: entry.executor?.username ?? entry.executorId ?? "Unknown moderator",
      reason: entry.reason ?? "No reason provided",
      createdAt: new Date(entry.createdTimestamp).toISOString(),
    }))
    : null;

  const modLogs = modLogMessages
    ? [...modLogMessages.values()].filter((message) => message.embeds.some((embed) => embed.footer?.text === "Greybox Sentinel • Moderation Log")).map((message) => {
      const embed = message.embeds[0];
      return {
        id: message.id,
        title: embed?.title ?? "Moderation log",
        description: embed?.description ?? message.content,
        fields: embed?.fields.map((field) => ({ name: field.name, value: field.value })) ?? [],
        createdAt: message.createdAt.toISOString(),
        url: message.url,
      };
    })
    : null;
  const modLogStatus = !config.modLogChannelId
    ? "No mod-log channel is configured. Set one with /config channels or on the dashboard Settings page."
    : !modLogChannel || (modLogChannel.type !== ChannelType.GuildText && modLogChannel.type !== ChannelType.GuildAnnouncement)
      ? "The configured mod-log channel is unavailable. Check the channel selected in Settings."
      : !modLogChannel.permissionsFor(actorMember)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory])
        ? "You need View Channel and Read Message History access to the configured mod-log channel."
            : !guild.members.me || !modLogChannel.permissionsFor(guild.members.me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory])
          ? "Greybox Sentinel needs View Channel and Read Message History access to the configured mod-log channel."
          : modLogMessages === null
            ? "Greybox Sentinel could not read recent messages from the configured mod-log channel. Check its channel permissions."
            : null;

  return {
    permissions: { canBan, canKick, canModerate, canViewAuditLog },
    botPermissions: { canBan: botCanBan, canKick: botCanKick, canModerate: botCanModerate, canViewAuditLog: botCanViewAuditLog },
    bans: banList,
    timeouts: timeoutList,
    warnings: warningList,
    kicks: kickList,
    history,
    modLogs,
    modLogStatus,
  };
}

async function performAction(client: Client, guild: Guild, actor: DashboardUser, data: Record<string, unknown>): Promise<Record<string, unknown>> {
  const allowedActions = new Set<ActionName>(["warn", "timeout", "remove-timeout", "kick", "ban", "unban", "clear-warnings"]);
  if (typeof data.action !== "string" || !allowedActions.has(data.action as ActionName)) throw new ApiError(400, "Choose a valid moderation action.");
  const action = data.action as ActionName;
  const targetId = requireTargetId(data.targetId);
  const reason = requireReason(data.reason, guild.id);
  const rate = consumeRateLimit(`dashboard:moderation:${guild.id}:${actor.id}:${action}`, 8, 60_000);
  if (!rate.allowed) throw new ApiError(429, "Too many moderation actions. Wait a minute and try again.");

  if (action === "warn" || action === "clear-warnings") {
    const actorMember = await requireActionPermission(guild, actor.id, PermissionFlagsBits.ModerateMembers);
    const target = await guildMember(guild, targetId);
    if (action === "warn" && !target) throw new ApiError(404, "That user is not a current member of the server.");
    if (target && !canModerateMember(actorMember, target)) throw new ApiError(403, "You cannot moderate a member with an equal or higher role, or the server owner.");

    if (action === "warn") {
      const warningTarget = target;
      if (!warningTarget) throw new ApiError(404, "That user is not a current member of the server.");
      await db.orm.public.Warning.create({ guildId: guild.id, userId: warningTarget.id, moderatorId: actor.id, reason });
      const warnings = await db.orm.public.Warning.where({ guildId: guild.id, userId: warningTarget.id }).all();
      const config = await getOrCreateGuildConfig(guild.id);
      let escalation = "No automatic punishment.";
      try {
        if (warnings.length >= config.warnBanThreshold && warningTarget.bannable) {
          await warningTarget.ban({ reason: `Automatic ban after ${warnings.length} warnings.` });
          escalation = `Automatically banned after ${warnings.length} warnings.`;
        } else if (warnings.length >= config.warnKickThreshold && warningTarget.kickable) {
          await warningTarget.kick(`Automatic kick after ${warnings.length} warnings.`);
          escalation = `Automatically kicked after ${warnings.length} warnings.`;
        } else if (warnings.length >= config.warnLongTimeout && warningTarget.moderatable) {
          await warningTarget.timeout(config.warnLongTimeoutMinutes * 60_000, `Automatic timeout after ${warnings.length} warnings.`);
          escalation = `Timed out for ${config.warnLongTimeoutMinutes} minutes after ${warnings.length} warnings.`;
        } else if (warnings.length >= config.warnTimeoutThreshold && warningTarget.moderatable) {
          await warningTarget.timeout(config.warnTimeoutMinutes * 60_000, `Automatic timeout after ${warnings.length} warnings.`);
          escalation = `Timed out for ${config.warnTimeoutMinutes} minutes after ${warnings.length} warnings.`;
        } else if (warnings.length >= config.warnBanThreshold) {
          escalation = "Ban threshold reached, but Greybox Sentinel cannot ban this member.";
        } else if (warnings.length >= config.warnKickThreshold) {
          escalation = "Kick threshold reached, but Greybox Sentinel cannot kick this member.";
        } else if (warnings.length >= config.warnLongTimeout || warnings.length >= config.warnTimeoutThreshold) {
          escalation = "Timeout threshold reached, but Greybox Sentinel cannot timeout this member.";
        }
      } catch (error) {
        console.error("❌ Dashboard automatic warning escalation failed:", error instanceof Error ? error.message : "Unknown error");
        escalation = "Warning saved, but automatic escalation failed.";
      }
      await sendModLog(guild, "⚠️ WARNING ISSUED", [`**Member:** ${warningTarget.user.tag}`, `**Moderator:** <@${actor.id}>`, `**Total warnings:** ${warnings.length}`, `**Reason:** ${reason}`, `**Escalation:** ${escalation}`].join("\n"), 0xc99a50);
      return { message: `Warning recorded for ${warningTarget.user.username}.`, warningCount: warnings.length, escalation };
    }

    const deletePlan = db.raw.sql`
      DELETE FROM "public"."Warning"
      WHERE "guildId" = ${guild.id} AND "userId" = ${targetId}
    `.affectedCount().build();
    const { affectedRows } = await db.runtime().execute(deletePlan);
    const targetName = target?.user.username ?? client.users.cache.get(targetId)?.username ?? targetId;
    await sendModLog(guild, "🧹 WARNINGS CLEARED", [`**Member:** ${targetName} (${targetId})`, `**Warnings removed:** ${affectedRows}`, `**Moderator:** <@${actor.id}>`, `**Reason:** ${reason}`].join("\n"), 0x4f9d79);
    return { message: `Cleared ${affectedRows} warning(s) from ${targetName}.` };
  }

  if (action === "unban") {
    await requireActionPermission(guild, actor.id, PermissionFlagsBits.BanMembers);
    if (!botHas(guild, PermissionFlagsBits.BanMembers)) throw new ApiError(503, "Greybox Sentinel needs the Ban Members permission.");
    const ban = await guild.bans.fetch(targetId).catch(() => null);
    if (!ban) throw new ApiError(404, "That user is not banned.");
    await guild.members.unban(targetId, reason);
    await sendModLog(guild, "🔓 MEMBER UNBANNED", [`**Member:** ${ban.user.username} (${targetId})`, `**Moderator:** <@${actor.id}>`, `**Reason:** ${reason}`].join("\n"), 0x4f9d79);
    return { message: `Unbanned ${ban.user.username}.` };
  }

  const actorPermission = action === "ban" ? PermissionFlagsBits.BanMembers : action === "kick" ? PermissionFlagsBits.KickMembers : PermissionFlagsBits.ModerateMembers;
  const actorMember = await requireActionPermission(guild, actor.id, actorPermission);
  if (action === "ban" && !botHas(guild, PermissionFlagsBits.BanMembers)) throw new ApiError(503, "Greybox Sentinel needs the Ban Members permission.");
  if (action === "kick" && !botHas(guild, PermissionFlagsBits.KickMembers)) throw new ApiError(503, "Greybox Sentinel needs the Kick Members permission.");
  if ((action === "timeout" || action === "remove-timeout") && !botHas(guild, PermissionFlagsBits.ModerateMembers)) throw new ApiError(503, "Greybox Sentinel needs the Moderate Members permission.");
  if (targetId === actor.id || targetId === guild.ownerId) throw new ApiError(403, "You cannot take this action against yourself or the server owner.");

  const target = await guildMember(guild, targetId);
  if (action !== "ban" && !target) throw new ApiError(404, "That user is not a current member of the server.");
  if (target && !canModerateMember(actorMember, target)) throw new ApiError(403, "You cannot moderate a member with an equal or higher role, or the server owner.");

  if (action === "ban") {
    if (target && !target.bannable) throw new ApiError(403, "Greybox Sentinel cannot ban that member because of role hierarchy.");
    await guild.members.ban(targetId, { reason });
    await sendModLog(guild, "🔨 MEMBER BANNED", [`**User ID:** ${targetId}`, `**Moderator:** <@${actor.id}>`, `**Reason:** ${reason}`].join("\n"), 0xa84e59);
    return { message: `Banned ${target?.user.username ?? targetId}.` };
  }

  if (action === "kick") {
    if (!target?.kickable) throw new ApiError(403, "Greybox Sentinel cannot kick that member because of role hierarchy.");
    await target.kick(reason);
    await sendModLog(guild, "👢 MEMBER KICKED", [`**Member:** ${target.user.tag}`, `**Moderator:** <@${actor.id}>`, `**Reason:** ${reason}`].join("\n"), 0xc85f6b);
    return { message: `Kicked ${target.user.username}.` };
  }

  if (action === "timeout") {
    const minutes = Number(data.minutes);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 40320) throw new ApiError(400, "Timeout length must be between 1 minute and 28 days.");
    if (!target?.moderatable) throw new ApiError(403, "Greybox Sentinel cannot timeout that member because of role hierarchy.");
    await target.timeout(minutes * 60_000, reason);
    await sendModLog(guild, "⏱️ MEMBER TIMED OUT", [`**Member:** ${target.user.tag}`, `**Duration:** ${minutes} minute(s)`, `**Moderator:** <@${actor.id}>`, `**Reason:** ${reason}`].join("\n"), 0xc85f6b);
    return { message: `Timed out ${target.user.username} for ${minutes} minute(s).` };
  }

  if (action === "remove-timeout") {
    if (!target?.moderatable) throw new ApiError(403, "Greybox Sentinel cannot change that member because of role hierarchy.");
    await target.timeout(null, reason);
    await sendModLog(guild, "🔓 TIMEOUT REMOVED", [`**Member:** ${target.user.tag}`, `**Moderator:** <@${actor.id}>`, `**Reason:** ${reason}`].join("\n"), 0x4f9d79);
    return { message: `Removed the timeout for ${target.user.username}.` };
  }
  throw new ApiError(400, "Unknown moderation action.");
}

export async function handleModerationApi(
  request: IncomingMessage,
  response: ServerResponse,
  client: Client,
  guildId: string,
  actor: DashboardUser,
  pathname: string,
  baseUrl: string,
): Promise<boolean> {
  if (request.method === "GET" && pathname === "/api/moderation") {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) { json(response, 503, { error: "The configured server is not available." }); return true; }
    try {
      json(response, 200, await overview(client, guild, actor));
    } catch (error) {
      if (error instanceof ApiError) json(response, error.status, { error: error.message });
      else {
        console.error("❌ Could not load dashboard moderation data:", error instanceof Error ? error.message : "Unknown error");
        json(response, 500, { error: "Could not load moderation data." });
      }
    }
    return true;
  }
  if (request.method === "POST" && pathname === "/api/moderation/action") {
    if (request.headers.origin !== baseUrl) { json(response, 403, { error: "Request origin could not be verified." }); return true; }
    try {
      const data = await bodyJson(request);
      const guild = client.guilds.cache.get(guildId);
      if (!guild) throw new ApiError(503, "The configured server is not available.");
      const result = await performAction(client, guild, actor, data);
      await writeDashboardAudit(guildId, actor.id, `Moderation: ${String(data.action)}`, typeof data.targetId === "string" ? data.targetId : null, typeof data.reason === "string" ? data.reason : null);
      json(response, 200, result);
    } catch (error) {
      if (error instanceof ApiError) json(response, error.status, { error: error.message });
      else {
        console.error("❌ Dashboard moderation action failed:", error instanceof Error ? error.message : "Unknown error");
        json(response, 500, { error: "Moderation action failed." });
      }
    }
    return true;
  }
  return false;
}
