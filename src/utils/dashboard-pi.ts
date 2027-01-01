import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { consumeRateLimit } from "./rate-limit.js";
import { writeDashboardAudit } from "./dashboard-audit.js";

type DashboardUser = { id: string; username: string; avatar: string | null; expires: number };
type PiCommand = "update" | "restart" | "status" | "logs" | "temperature";

function json(response: ServerResponse, status: number, data: unknown): void {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  response.end(JSON.stringify(data));
}

function runFixedCommand(file: string, args: string[], timeout = 12_000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout, maxBuffer: 128 * 1024, encoding: "utf8" }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error((stderr || error.message || "The Pi command failed.").trim().slice(0, 2000)));
        return;
      }
      resolve((stdout || stderr || "Command completed.").trim());
    });
  });
}

async function readCommand(request: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += part.length;
    if (size > 1024) throw new Error("Request is too large.");
    chunks.push(part);
  }
  const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const command = (parsed as Record<string, unknown>).command;
  return typeof command === "string" ? command.trim().toLowerCase() : null;
}

const validCommands = new Set<PiCommand>(["update", "restart", "status", "logs", "temperature"]);

export async function handlePiCommand(
  request: IncomingMessage,
  response: ServerResponse,
  guildId: string,
  user: DashboardUser,
  pathname: string,
  baseUrl: string,
): Promise<boolean> {
  if (pathname !== "/api/pi-command") return false;
  if (request.method !== "POST") {
    json(response, 405, { error: "Use POST to run a Pi action." });
    return true;
  }
  if (request.headers.origin !== baseUrl) {
    json(response, 403, { error: "Request origin could not be verified." });
    return true;
  }
  const rate = consumeRateLimit(`dashboard:pi:${guildId}:${user.id}`, 6, 60_000);
  if (!rate.allowed) {
    json(response, 429, { error: "Too many Pi actions. Wait a minute and try again." });
    return true;
  }

  try {
    const commandText = await readCommand(request);
    if (!commandText || !validCommands.has(commandText as PiCommand)) {
      json(response, 400, { error: "Choose update, restart, status, logs, or temperature." });
      return true;
    }
    const command = commandText as PiCommand;
    if (command === "update") {
      const output = await runFixedCommand("/usr/bin/sudo", ["-n", "/usr/bin/systemctl", "start", "--no-block", "greybox-sentinel-update.service"]);
      await writeDashboardAudit(guildId, user.id, "Pi bot update started", null, "Started the allowlisted Greybox Sentinel update service from Nexus.");
      json(response, 202, { message: "Pi update started. Check the service log for progress.", output: output || "Update job queued." });
      return true;
    }
    if (command === "restart") {
      await writeDashboardAudit(guildId, user.id, "Pi bot restart requested", null, "Requested an allowlisted Greybox Sentinel service restart from Nexus.");
      json(response, 202, { message: "Bot restart requested. Nexus may disconnect briefly.", output: "Restarting greybox-sentinel.service…" });
      const timer = setTimeout(() => {
        void runFixedCommand("/usr/bin/sudo", ["-n", "/usr/bin/systemctl", "restart", "greybox-sentinel.service"])
          .then((output) => console.info(`[Pi controls] Dashboard restart completed: ${output}`))
          .catch((error: unknown) => console.error("[Pi controls] Dashboard restart failed:", error instanceof Error ? error.message : "Unknown error"));
      }, 500);
      timer.unref();
      return true;
    }
    if (command === "status") {
      const [bot, updater] = await Promise.all([
        runFixedCommand("/usr/bin/systemctl", ["show", "--no-pager", "--property=Id", "--property=ActiveState", "--property=SubState", "--property=MainPID", "--property=Result", "greybox-sentinel.service"]),
        runFixedCommand("/usr/bin/systemctl", ["show", "--no-pager", "--property=Id", "--property=ActiveState", "--property=SubState", "--property=Result", "greybox-sentinel-update.service"]),
      ]);
      json(response, 200, { message: "Pi service status loaded.", output: `${bot}\n\n${updater}` });
      return true;
    }
    if (command === "logs") {
      const output = await runFixedCommand("/usr/bin/journalctl", ["-u", "greybox-sentinel.service", "-u", "greybox-sentinel-update.service", "-n", "80", "--no-pager", "-o", "short-iso"]);
      json(response, 200, { message: "Recent bot and update logs loaded.", output: output || "No recent log entries." });
      return true;
    }

    const rawTemperature = Number((await readFile("/sys/class/thermal/thermal_zone0/temp", "utf8")).trim());
    if (!Number.isFinite(rawTemperature) || rawTemperature <= 0) throw new Error("The Pi returned an invalid temperature reading.");
    const celsius = rawTemperature / 1000;
    json(response, 200, { message: "Pi temperature loaded.", output: `CPU temperature: ${celsius.toFixed(1)} °C (${(celsius * 9 / 5 + 32).toFixed(1)} °F)` });
  } catch (error) {
    json(response, 503, { error: error instanceof Error ? error.message : "Could not run that Pi action." });
  }
  return true;
}
