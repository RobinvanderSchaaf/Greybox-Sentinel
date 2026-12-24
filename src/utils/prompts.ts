import { Client } from "discord.js";
import { db } from "../prisma/db.js";
import { safeErrorMessage } from "./errors.js";
import { toJsDate } from "./timestamps.js";

let started = false;
let working = false;

export function startScheduledPromptWorker(client: Client): void {
  if (started) return;
  started = true;
  const recovery = db.runtime().execute(db.raw.sql`UPDATE "public"."ScheduledPrompt" SET "status" = 'PENDING' WHERE "status" = 'SENDING'`.affectedCount().build()).catch((error) => { console.error(`Could not recover scheduled prompts: ${safeErrorMessage(error)}`); });
  const deliver = async () => {
    if (working) return;
    working = true;
    try {
      await recovery;
      const due = await db.orm.public.ScheduledPrompt.where({ status: "PENDING" }).all();
      for (const prompt of due) {
        if (toJsDate(prompt.sendAt).getTime() > Date.now()) continue;
        const claimed = await db.runtime().execute(db.raw.sql`UPDATE "public"."ScheduledPrompt" SET "status" = 'SENDING' WHERE "id" = ${prompt.id} AND "status" = 'PENDING'`.affectedCount().build());
        if (!claimed.affectedRows) continue;
        const guild = client.guilds.cache.get(prompt.guildId) ?? await client.guilds.fetch(prompt.guildId).catch(() => null);
        const channel = guild?.channels.cache.get(prompt.channelId) ?? await guild?.channels.fetch(prompt.channelId).catch(() => null);
        if (!channel?.isSendable()) {
          await db.runtime().execute(db.raw.sql`UPDATE "public"."ScheduledPrompt" SET "status" = 'PENDING' WHERE "id" = ${prompt.id} AND "status" = 'SENDING'`.affectedCount().build());
          continue;
        }
        try {
          await channel.send({ content: `💬 **Community prompt**\n${prompt.message}`, allowedMentions: { parse: [] } });
          await db.runtime().execute(db.raw.sql`UPDATE "public"."ScheduledPrompt" SET "status" = 'SENT' WHERE "id" = ${prompt.id} AND "status" = 'SENDING'`.affectedCount().build());
        } catch (error) {
          await db.runtime().execute(db.raw.sql`UPDATE "public"."ScheduledPrompt" SET "status" = 'PENDING' WHERE "id" = ${prompt.id} AND "status" = 'SENDING'`.affectedCount().build());
          console.error(`Could not send scheduled prompt ${prompt.id}: ${safeErrorMessage(error)}`);
        }
      }
    } catch (error) {
      console.error(`Scheduled prompt worker failed: ${safeErrorMessage(error)}`);
    } finally {
      working = false;
    }
  };
  void deliver();
  setInterval(() => void deliver(), 30_000).unref();
}
