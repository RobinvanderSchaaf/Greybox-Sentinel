import "dotenv/config";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, IncomingMessage, ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Client } from "discord.js";
import { listSuggestions, SuggestionStatus, suggestionDateIso, updateSuggestionStatus } from "./suggestions.js";
import { optionalEnv } from "./env.js";
import { containsBlockedTerm } from "./content-filter.js";
import { handleModerationApi } from "./dashboard-moderation.js";
import { db } from "../prisma/db.js";
import { handleSettingsApi } from "./dashboard-settings.js";
import { handleCommunityApi } from "./dashboard-community.js";
import { handleAuditApi, writeDashboardAudit } from "./dashboard-audit.js";
import { controlMusicSession, getMusicSessionSnapshot } from "./music.js";
import { getRepoStatus } from "./repo-updates.js";
import { handlePiCommand } from "./dashboard-pi.js";

type DashboardUser = { id: string; username: string; avatar: string | null; expires: number };
const SESSION_COOKIE = "voidbot_dashboard";
const STATE_COOKIE = "voidbot_oauth_state";
const SESSION_TTL_SECONDS = 12 * 60 * 60;
const statuses = new Set<SuggestionStatus>(["OPEN", "PLANNED", "ACCEPTED", "DECLINED"]);

function cookieValue(request: IncomingMessage, name: string): string | undefined {
  return request.headers.cookie?.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1);
}

function sign(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

function encodeSession(user: DashboardUser, secret: string): string {
  const payload = Buffer.from(JSON.stringify(user)).toString("base64url");
  return `${payload}.${sign(payload, secret)}`;
}

function decodeSession(value: string | undefined, secret: string): DashboardUser | null {
  if (!value) return null;
  const [payload, signature] = value.split(".");
  if (!payload || !signature) return null;
  const expected = Buffer.from(sign(payload, secret));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const user = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as DashboardUser;
    return user.id && user.expires > Date.now() ? user : null;
  } catch {
    return null;
  }
}

function setCookie(response: ServerResponse, name: string, value: string, maxAge: number, secure: boolean): void {
  const cookie = `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
  const existing = response.getHeader("Set-Cookie");
  const cookies = Array.isArray(existing) ? existing : typeof existing === "string" ? [existing] : [];
  response.setHeader("Set-Cookie", [...cookies, cookie]);
}

function sendJson(response: ServerResponse, statusCode: number, data: unknown): void {
  response.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  response.end(JSON.stringify(data));
}

function sendText(response: ServerResponse, statusCode: number, text: string): void {
  response.writeHead(statusCode, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  response.end(text);
}

async function readJson(request: IncomingMessage, maxBytes = 4096): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > maxBytes) throw new Error("Request body is too large.");
    chunks.push(buffer);
  }
  const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid request body.");
  return parsed as Record<string, unknown>;
}

async function hasStaffAccess(client: Client, userId: string, guildId: string): Promise<boolean> {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return false;
  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) return false;
  if (member.id === guild.ownerId) return true;
  return member.permissions.has("ManageGuild") || member.permissions.has("Administrator");
}

async function requireUser(
  request: IncomingMessage,
  response: ServerResponse,
  client: Client,
  guildId: string,
  secret: string,
  secure: boolean,
): Promise<DashboardUser | null> {
  const user = decodeSession(cookieValue(request, SESSION_COOKIE), secret);
  if (!user || !(await hasStaffAccess(client, user.id, guildId))) {
    setCookie(response, SESSION_COOKIE, "", 0, secure);
    sendJson(response, 401, { error: "Sign in with an authorized dashboard staff account to continue." });
    return null;
  }
  return user;
}

export function startDashboard(client: Client): void {
  const clientId = optionalEnv("CLIENT_ID");
  const clientSecret = optionalEnv("DISCORD_CLIENT_SECRET");
  const guildId = optionalEnv("GUILD_ID");
  const baseUrl = optionalEnv("DASHBOARD_BASE_URL")?.replace(/\/$/, "");
  const secret = optionalEnv("DASHBOARD_SESSION_SECRET");
  if (!clientId || !clientSecret || !guildId || !baseUrl || !secret || secret.length < 32) {
    console.warn("⚠️ Dashboard is disabled. Configure CLIENT_ID, DISCORD_CLIENT_SECRET, GUILD_ID, DASHBOARD_BASE_URL, and a 32+ character DASHBOARD_SESSION_SECRET.");
    return;
  }
  const callbackUrl = `${baseUrl}/auth/callback`;
  const secure = baseUrl.startsWith("https://");
  const host = optionalEnv("DASHBOARD_HOST") ?? "127.0.0.1";
  const port = Number(optionalEnv("DASHBOARD_PORT") ?? "8787");
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error("❌ Dashboard is disabled: DASHBOARD_PORT must be a valid TCP port.");
    return;
  }

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
    const method = request.method ?? "GET";
    try {
      if (method === "GET" && url.pathname === "/auth/login") {
        const state = randomBytes(24).toString("base64url");
        setCookie(response, STATE_COOKIE, state, 600, secure);
        const authorize = new URL("https://discord.com/oauth2/authorize");
        authorize.search = new URLSearchParams({ client_id: clientId, response_type: "code", redirect_uri: callbackUrl, scope: "identify", state }).toString();
        response.writeHead(302, { Location: authorize.toString(), "Cache-Control": "no-store" }).end();
        return;
      }

      if (method === "GET" && url.pathname === "/auth/callback") {
        const state = url.searchParams.get("state");
        const cookieState = cookieValue(request, STATE_COOKIE);
        const code = url.searchParams.get("code");
        setCookie(response, STATE_COOKIE, "", 0, secure);
        if (!code || !state || !cookieState || state !== cookieState) {
          sendText(response, 400, "Discord sign-in expired or could not be verified. Please start again.");
          return;
        }
        const tokenResponse = await fetch("https://discord.com/api/v10/oauth2/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, grant_type: "authorization_code", code, redirect_uri: callbackUrl }),
        });
        if (!tokenResponse.ok) throw new Error("Discord token exchange failed.");
        const tokenData = await tokenResponse.json() as { access_token?: string; token_type?: string };
        if (!tokenData.access_token || !tokenData.token_type) throw new Error("Discord did not return a sign-in token.");
        const profileResponse = await fetch("https://discord.com/api/v10/users/@me", { headers: { Authorization: `${tokenData.token_type} ${tokenData.access_token}` } });
        if (!profileResponse.ok) throw new Error("Discord profile lookup failed.");
        const profile = await profileResponse.json() as { id: string; username: string; global_name?: string | null; avatar?: string | null };
        if (!(await hasStaffAccess(client, profile.id, guildId))) {
          sendText(response, 403, "This account does not have a role authorized for dashboard access.");
          return;
        }
        const user: DashboardUser = { id: profile.id, username: profile.global_name || profile.username, avatar: profile.avatar ?? null, expires: Date.now() + SESSION_TTL_SECONDS * 1000 };
        setCookie(response, SESSION_COOKIE, encodeSession(user, secret), SESSION_TTL_SECONDS, secure);
        response.writeHead(302, { Location: `${baseUrl}/`, "Cache-Control": "no-store" }).end();
        return;
      }

      if (method === "POST" && url.pathname === "/auth/logout") {
        setCookie(response, SESSION_COOKIE, "", 0, secure);
        response.writeHead(204, { "Cache-Control": "no-store" }).end();
        return;
      }

      if (method === "GET" && url.pathname === "/dashboard.css") {
        const stylesheet = await readFile(resolve(__dirname, "../../dashboard/dashboard.css"));
        response.writeHead(200, { "Content-Type": "text/css; charset=utf-8", "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" });
        response.end(stylesheet);
        return;
      }

      if (method === "GET" && url.pathname === "/settings-save.js") {
        const script = await readFile(resolve(__dirname, "../../dashboard/settings-save.js"));
        response.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" });
        response.end(script);
        return;
      }

      if (method === "GET" && url.pathname === "/settings-repo.js") {
        const script = await readFile(resolve(__dirname, "../../dashboard/settings-repo.js"));
        response.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" });
        response.end(script);
        return;
      }

      if (method === "GET" && url.pathname === "/dashboard-app.js") {
        const script = await readFile(resolve(__dirname, "../../dashboard/dashboard-app.js"));
        response.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" });
        response.end(script);
        return;
      }

      if (method === "GET" && url.pathname === "/greybox-logo.png") {
        const logo = await readFile(resolve(__dirname, "../../dashboard/greybox-logo.png"));
        response.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff" });
        response.end(logo);
        return;
      }

      if (method === "GET" && url.pathname === "/music-app.css") {
        const stylesheet = await readFile(resolve(__dirname, "../../dashboard/music-app.css"));
        response.writeHead(200, { "Content-Type": "text/css; charset=utf-8", "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" });
        response.end(stylesheet);
        return;
      }

      if (method === "GET" && (["/", "/suggestions", "/moderation", "/members", "/settings", "/community", "/audit", "/music"].includes(url.pathname) || /^\/members\/\d{17,20}$/.test(url.pathname))) {
        const page = url.pathname === "/" ? "overview.html" : url.pathname === "/suggestions" ? "index.html" : url.pathname === "/moderation" ? "moderation.html" : url.pathname === "/members" ? "members.html" : url.pathname === "/settings" ? "settings.html" : url.pathname === "/community" ? "community.html" : url.pathname === "/audit" ? "audit.html" : url.pathname === "/music" ? "music.html" : /^\/members\/\d{17,20}$/.test(url.pathname) ? "member-profile.html" : "index.html";
        const html = await readFile(resolve(__dirname, `../../dashboard/${page}`));
        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache", "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' https:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self' https://discord.com" });
        response.end(html);
        return;
      }

      if (url.pathname.startsWith("/api/")) {
        const user = await requireUser(request, response, client, guildId, secret, secure);
        if (!user) return;
        if (await handlePiCommand(request, response, guildId, user, url.pathname, baseUrl)) return;
        if (method === "GET" && url.pathname === "/api/me") {
          sendJson(response, 200, { id: user.id, username: user.username, avatar: user.avatar });
          return;
        }
        if (method === "GET" && url.pathname === "/api/repo-status") {
          sendJson(response, 200, await getRepoStatus(guildId));
          return;
        }
        if (method === "GET" && url.pathname === "/api/service-logs") {
          const { execFile } = await import("node:child_process");
          execFile("journalctl", ["-u", "greybox-sentinel.service", "-u", "greybox-sentinel-update.service", "-n", "100", "--no-pager", "-o", "short-iso"], { timeout: 8000, maxBuffer: 256 * 1024 }, (error, stdout) => {
            if (error) sendJson(response, 503, { error: "Pi service logs are unavailable. Check that the dashboard user can read the system journal." });
            else sendJson(response, 200, { lines: stdout });
          });
          return;
        }
        if (method === "GET" && url.pathname === "/api/music") {
          const guild = client.guilds.cache.get(guildId);
          const snapshot = getMusicSessionSnapshot(guildId);
          if (!snapshot || !guild) {
            sendJson(response, 200, { active: false });
            return;
          }
          const voiceChannel = guild.channels.cache.get(snapshot.voiceChannelId);
          const nameFor = (id: string) => guild.members.cache.get(id)?.displayName ?? client.users.cache.get(id)?.username ?? id;
          sendJson(response, 200, {
            active: true,
            canControl: snapshot.djUserId === user.id,
            djName: nameFor(snapshot.djUserId),
            voiceChannelName: voiceChannel?.name ?? "Unknown voice channel",
            status: snapshot.status,
            current: snapshot.current ? { ...snapshot.current, requesterName: nameFor(snapshot.current.requesterId) } : null,
            queue: snapshot.queue.map((track) => ({ ...track, requesterName: nameFor(track.requesterId) })),
            queueLength: snapshot.queueLength,
          });
          return;
        }
        if (method === "POST" && url.pathname === "/api/music/control") {
          const body = await readJson(request);
          const action = typeof body.action === "string" ? body.action : "";
          const result = controlMusicSession(guildId, user.id, action);
          sendJson(response, result.status, { ok: result.ok, message: result.message });
          return;
        }
        if (await handleModerationApi(request, response, client, guildId, user, url.pathname, baseUrl)) return;
        if (await handleSettingsApi(request, response, client, guildId, user, url.pathname, baseUrl)) return;
        if (await handleCommunityApi(request, response, client, guildId, user, url.pathname, baseUrl)) return;
        if (await handleAuditApi(request, response, client, guildId, user, url.pathname)) return;
        if (method === "GET" && /^\/api\/members\/\d{17,20}$/.test(url.pathname)) {
          const guild = client.guilds.cache.get(guildId);
          if (!guild) {
            sendJson(response, 503, { error: "The configured Discord server is unavailable." });
            return;
          }
          const memberId = url.pathname.slice("/api/members/".length);
          const member = guild.members.cache.get(memberId) ?? await guild.members.fetch(memberId).catch(() => null);
          if (!member) {
            sendJson(response, 404, { error: "That user is not currently in this server." });
            return;
          }
          const [xpRows, warningRows] = await Promise.all([
            db.orm.public.UserXP.where({ guildId, userId: memberId }).all(),
            db.orm.public.Warning.where({ guildId, userId: memberId }).all(),
          ]);
          const xp = xpRows[0] ?? null;
          const warnings = [...warningRows].sort((a, b) => Date.parse(suggestionDateIso(b.createdAt)) - Date.parse(suggestionDateIso(a.createdAt)));
          sendJson(response, 200, {
            id: member.id,
            username: member.user.username,
            displayName: member.displayName,
            nickname: member.nickname,
            bot: member.user.bot,
            joinedAt: member.joinedAt?.toISOString() ?? null,
            createdAt: member.user.createdAt.toISOString(),
            roles: member.roles.cache.filter((role) => role.id !== guild.id).map((role) => role.name).sort((a, b) => a.localeCompare(b)),
            timeoutUntil: member.communicationDisabledUntil?.toISOString() ?? null,
            xp: xp?.xp ?? 0,
            level: xp?.level ?? 0,
            warnings: warnings.slice(0, 25).map((warning) => ({
              id: warning.id,
              moderatorId: warning.moderatorId,
              moderatorName: client.users.cache.get(warning.moderatorId)?.username ?? warning.moderatorId,
              reason: warning.reason,
              createdAt: suggestionDateIso(warning.createdAt),
            })),
            warningCount: warnings.length,
          });
          return;
        }
        if (method === "GET" && url.pathname === "/api/members") {
          const guild = client.guilds.cache.get(guildId);
          if (!guild) {
            sendJson(response, 503, { error: "The configured Discord server is unavailable." });
            return;
          }
          try {
            let members = guild.members.cache;
            let warning: string | null = null;
            try {
              members = await guild.members.fetch();
            } catch (error) {
              // Startup member resync already fills this cache in normal runs.
              // Use it as a fallback if Discord's all-members request is unavailable.
              members = guild.members.cache;
              warning = members.size > 0
                ? `Discord's full member refresh failed; showing ${members.size} cached of ${guild.memberCount} server members. Restart the bot to retry the full sync.`
                : null;
              if (members.size === 0) throw error;
              console.error("❌ Dashboard member refresh failed; using cached members:", error instanceof Error ? error.message : "Unknown error");
            }
            const list = [...members.values()].map((member) => ({
              id: member.id,
              username: member.user.username,
              displayName: member.displayName,
              nickname: member.nickname,
              bot: member.user.bot,
              joinedAt: member.joinedAt?.toISOString() ?? null,
              createdAt: member.user.createdAt.toISOString(),
              roles: member.roles.cache.filter((role) => role.id !== guild.id).map((role) => role.name).sort((a, b) => a.localeCompare(b)),
            })).sort((a, b) => a.displayName.localeCompare(b.displayName));
            sendJson(response, 200, { members: list, warning, fetchedAt: new Date().toISOString() });
          } catch (error) {
            const details = error && typeof error === "object" ? error as { message?: string; code?: unknown; status?: unknown } : {};
            console.error("❌ Dashboard member list failed:", { message: details.message ?? "Unknown error", code: details.code, status: details.status });
            sendJson(response, 503, { error: "Discord could not return the server member list. Check the bot console for the Discord error code and message, then restart the bot after confirming the intent is enabled." });
          }
          return;
        }
        if (method === "GET" && url.pathname === "/api/suggestions") {
          const suggestions = await listSuggestions(guildId);
          sendJson(response, 200, suggestions.map((suggestion) => ({ ...suggestion, authorName: client.users.cache.get(suggestion.authorId)?.username ?? suggestion.authorId, createdAt: suggestionDateIso(suggestion.createdAt), updatedAt: suggestionDateIso(suggestion.updatedAt) })));
          return;
        }
        if (method === "POST" && url.pathname.startsWith("/api/suggestions/")) {
          if (request.headers.origin !== baseUrl) {
            sendJson(response, 403, { error: "Request origin could not be verified." });
            return;
          }
          const suggestionId = decodeURIComponent(url.pathname.slice("/api/suggestions/".length));
          const body = await readJson(request);
          const status = body.status;
          const reviewNote = typeof body.reviewNote === "string" ? body.reviewNote.trim().slice(0, 1000) || null : null;
          if (!suggestionId || typeof status !== "string" || !statuses.has(status as SuggestionStatus)) {
            sendJson(response, 400, { error: "Choose a valid suggestion status." });
            return;
          }
          if (reviewNote && containsBlockedTerm(reviewNote, guildId)) {
            sendJson(response, 400, { error: "Remove prohibited language from the staff update." });
            return;
          }
          const updated = await updateSuggestionStatus(client, guildId, suggestionId, status as SuggestionStatus, user.id, reviewNote);
          await writeDashboardAudit(guildId, user.id, `Suggestion marked ${updated.status.toLowerCase()}`, updated.authorId, reviewNote ?? `Suggestion ${suggestionId} status changed.`);
          sendJson(response, 200, { id: updated.id, status: updated.status, reviewNote: updated.reviewNote, updatedAt: suggestionDateIso(updated.updatedAt) });
          return;
        }
        sendJson(response, 404, { error: "Not found." });
        return;
      }

      sendJson(response, 404, { error: "Not found." });
    } catch (error) {
      console.error("❌ Dashboard request failed:", error instanceof Error ? error.message : "Unknown error");
      if (!response.headersSent) sendJson(response, 500, { error: "The dashboard could not complete that request." });
      else response.end();
    }
  });

  server.listen(port, host, () => console.log(`🖥️ Greybox Nexus dashboard listening at ${baseUrl} (${host}:${port})`));
  server.on("error", (error) => console.error("❌ Dashboard server failed:", error.message));
}
