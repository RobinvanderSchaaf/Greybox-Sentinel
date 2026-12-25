import { Client, PermissionFlagsBits } from "discord.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { db } from "../prisma/db.js";
import { suggestionDateIso } from "./suggestions.js";

type DashboardUser = { id: string; username: string; avatar: string | null; expires: number };

/** Audit failures must never make an already-completed dashboard action appear to fail. */
export async function writeDashboardAudit(guildId: string, actorId: string, action: string, targetId?: string | null, details?: string | null): Promise<void> {
  try {
    await db.orm.public.DashboardAuditLog.create({
      id: crypto.randomUUID(), guildId, actorId,
      action: action.slice(0, 100), targetId: targetId?.slice(0, 32) ?? null,
      details: details?.slice(0, 1000) ?? null,
    });
  } catch (error) {
    console.error("Could not save dashboard audit entry:", error instanceof Error ? error.message : "Unknown error");
  }
}

function json(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  response.end(JSON.stringify(value));
}

export async function handleAuditApi(request: IncomingMessage, response: ServerResponse, client: Client, guildId: string, user: DashboardUser, pathname: string): Promise<boolean> {
  if (pathname !== "/api/audit") return false;
  if (request.method !== "GET") {
    json(response, 405, { error: "This audit endpoint is read-only." });
    return true;
  }
  const guild = client.guilds.cache.get(guildId);
  const member = guild ? await guild.members.fetch(user.id).catch(() => null) : null;
  if (!guild || !member || (!member.permissions.has(PermissionFlagsBits.ManageGuild) && !member.permissions.has(PermissionFlagsBits.ModerateMembers))) {
    json(response, 403, { error: "Manage Server or Moderate Members permission is required to view the audit log." });
    return true;
  }
  try {
    const records = await db.orm.public.DashboardAuditLog.where({ guildId }).all();
    const recent = [...records].sort((a, b) => Date.parse(suggestionDateIso(b.createdAt)) - Date.parse(suggestionDateIso(a.createdAt))).slice(0, 200);
    json(response, 200, recent.map((record) => ({
      id: record.id,
      actorId: record.actorId,
      actorName: client.users.cache.get(record.actorId)?.username ?? record.actorId,
      action: record.action,
      targetId: record.targetId,
      targetName: record.targetId ? client.users.cache.get(record.targetId)?.username ?? record.targetId : null,
      details: record.details,
      createdAt: suggestionDateIso(record.createdAt),
    })));
  } catch (error) {
    console.error("Dashboard audit log load failed:", error instanceof Error ? error.message : "Unknown error");
    json(response, 503, { error: "Could not load audit history. Apply the dashboard audit database migration and restart Greybox Sentinel." });
  }
  return true;
}
