import { Client, PermissionFlagsBits } from "discord.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { db } from "../prisma/db.js";
import { cancelCommunityEvent } from "./events.js";
import { getActiveGiveaways, manageGiveaway } from "./giveaways.js";
import { reviewApplicationFromDashboard } from "./applications.js";
import { suggestionDateIso } from "./suggestions.js";
import { consumeRateLimit } from "./rate-limit.js";
import { writeDashboardAudit } from "./dashboard-audit.js";

type DashboardUser = { id: string; username: string; avatar: string | null; expires: number };
function sendJson(response: ServerResponse, status: number, data: unknown): void {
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
  const value: unknown = JSON.parse(Buffer.concat(parts).toString("utf8"));
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid request body.");
  return value as Record<string, unknown>;
}

export async function handleCommunityApi(request: IncomingMessage, response: ServerResponse, client: Client, guildId: string, user: DashboardUser, pathname: string, baseUrl: string): Promise<boolean> {
  if (!pathname.startsWith("/api/community")) return false;
  const guild = client.guilds.cache.get(guildId);
  const member = guild ? await guild.members.fetch(user.id).catch(() => null) : null;
  if (!guild || !member?.permissions.has(PermissionFlagsBits.ManageGuild)) {
    sendJson(response, 403, { error: "Manage Server permission is required." });
    return true;
  }
  if (request.method === "GET" && pathname === "/api/community") {
    try {
      const [giveaways, events, applications, shop] = await Promise.all([
        getActiveGiveaways(guildId),
        db.orm.public.CommunityEvent.where({ guildId, status: "SCHEDULED" }).all(),
        db.orm.public.StaffApplication.where({ guildId, status: "PENDING" }).all(),
        db.orm.public.ShopItem.where({ guildId }).all(),
      ]);
      sendJson(response, 200, {
        giveaways: giveaways.map(({ endAt, ...item }) => ({ ...item, endAt })),
        events: await Promise.all([...events].sort((a, b) => Date.parse(suggestionDateIso(a.startAt)) - Date.parse(suggestionDateIso(b.startAt))).map(async (event) => ({ id: event.id, title: event.title, description: event.description, channelId: event.channelId, startAt: suggestionDateIso(event.startAt), rsvps: (await db.orm.public.EventRSVP.where({ eventId: event.id }).all()).length }))),
        applications: [...applications].map((app) => ({ id: app.id, applicantId: app.applicantId, experience: app.experience, motivation: app.motivation, availability: app.availability, createdAt: suggestionDateIso(app.createdAt) })),
        shopItems: [...shop].sort((a, b) => a.name.localeCompare(b.name)).map((item) => ({ id: item.id, name: item.name, price: item.price, enabled: item.enabled })),
      });
    } catch {
      sendJson(response, 500, { error: "Could not load community management data." });
    }
    return true;
  }
  if (request.method !== "POST" || pathname !== "/api/community/action") {
    sendJson(response, 404, { error: "Not found." });
    return true;
  }
  if (request.headers.origin !== baseUrl) {
    sendJson(response, 403, { error: "Request origin could not be verified." });
    return true;
  }
  const rate = consumeRateLimit(`dashboard:community:${guildId}:${user.id}`, 20, 60_000);
  if (!rate.allowed) {
    sendJson(response, 429, { error: "Too many changes. Wait a minute and try again." });
    return true;
  }
  try {
    const body = await readBody(request);
    const action = body.action;
    const id = typeof body.id === "string" ? body.id : "";
    if (!id || id.length > 64) {
      sendJson(response, 400, { error: "Choose a valid item." });
      return true;
    }
    if ((action === "giveaway-end" || action === "giveaway-cancel" || action === "giveaway-reroll") && id) {
      const status = await manageGiveaway(guildId, id, action === "giveaway-end" ? "end" : action === "giveaway-cancel" ? "cancel" : "reroll", client);
      await writeDashboardAudit(guildId, user.id, `Giveaway ${String(action).replace("giveaway-", "")}`, null, status);
      sendJson(response, 200, { message: status });
      return true;
    }
    if (action === "event-cancel") {
      await cancelCommunityEvent(client, guildId, id);
      await writeDashboardAudit(guildId, user.id, "Event canceled", null, `Event ${id} canceled.`);
      sendJson(response, 200, { message: "Event canceled." });
      return true;
    }
    if (action === "application-accept" || action === "application-decline") {
      await reviewApplicationFromDashboard(client, guildId, id, user.id, action === "application-accept" ? "accept" : "decline");
      sendJson(response, 200, { message: "Application review saved." });
      return true;
    }
    sendJson(response, 400, { error: "Choose a valid community action." });
  } catch (error) {
    sendJson(response, 400, { error: error instanceof Error ? error.message : "That action could not be completed." });
  }
  return true;
}
