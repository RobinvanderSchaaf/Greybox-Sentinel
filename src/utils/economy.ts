import { Guild, GuildMember } from "discord.js";
import { db } from "../prisma/db.js";
import { getBotMember, isSafeAssignableRole } from "./security.js";

export async function getOrCreateWallet(guildId: string, userId: string) {
  let rows = await db.orm.public.VoidWallet.where({ guildId, userId }).all();
  if (!rows[0]) {
    await db.orm.public.VoidWallet.create({ guildId, userId }).catch(() => undefined);
    rows = await db.orm.public.VoidWallet.where({ guildId, userId }).all();
  }
  return rows[0] ?? null;
}

export async function claimCurrency(guildId: string, userId: string, kind: "DAILY" | "WORK", amount: number): Promise<boolean> {
  const id = crypto.randomUUID();
  const plan = db.raw.sql`
    INSERT INTO "public"."VoidWallet" ("id", "guildId", "userId", "balance", "lastDailyAt", "lastWorkAt", "createdAt", "updatedAt")
    VALUES (
      ${id}, ${guildId}, ${userId}, ${amount},
      CASE WHEN ${kind} = 'DAILY' THEN NOW() ELSE NULL END,
      CASE WHEN ${kind} = 'WORK' THEN NOW() ELSE NULL END,
      NOW(), NOW()
    )
    ON CONFLICT ("guildId", "userId") DO UPDATE
    SET "balance" = "VoidWallet"."balance" + ${amount},
        "lastDailyAt" = CASE WHEN ${kind} = 'DAILY' THEN NOW() ELSE "VoidWallet"."lastDailyAt" END,
        "lastWorkAt" = CASE WHEN ${kind} = 'WORK' THEN NOW() ELSE "VoidWallet"."lastWorkAt" END,
        "updatedAt" = NOW()
    WHERE (${kind} = 'DAILY' AND ("VoidWallet"."lastDailyAt" IS NULL OR "VoidWallet"."lastDailyAt" <= NOW() - INTERVAL '24 hours'))
       OR (${kind} = 'WORK' AND ("VoidWallet"."lastWorkAt" IS NULL OR "VoidWallet"."lastWorkAt" <= NOW() - INTERVAL '1 hour'))
  `.affectedCount().build();
  const result = await db.runtime().execute(plan);
  if (!result.affectedRows) return false;
  await db.orm.public.WalletTransaction.create({ id: crypto.randomUUID(), guildId, userId, kind, amount, reason: kind === "DAILY" ? "Daily reward" : "Work reward" });
  return true;
}

export async function transferCurrency(guildId: string, senderId: string, recipientId: string, amount: number): Promise<boolean> {
  const plan = db.raw.sql`
    WITH debit AS (
      UPDATE "public"."VoidWallet"
      SET "balance" = "balance" - ${amount}, "updatedAt" = NOW()
      WHERE "guildId" = ${guildId} AND "userId" = ${senderId} AND "balance" >= ${amount}
      RETURNING "guildId"
    )
    INSERT INTO "public"."VoidWallet" ("id", "guildId", "userId", "balance", "createdAt", "updatedAt")
    SELECT ${crypto.randomUUID()}, ${guildId}, ${recipientId}, ${amount}, NOW(), NOW() FROM debit
    ON CONFLICT ("guildId", "userId") DO UPDATE
    SET "balance" = "VoidWallet"."balance" + EXCLUDED."balance", "updatedAt" = NOW()
  `.affectedCount().build();
  const result = await db.runtime().execute(plan);
  if (!result.affectedRows) return false;
  await Promise.all([
    db.orm.public.WalletTransaction.create({ id: crypto.randomUUID(), guildId, userId: senderId, actorId: senderId, kind: "GIVE_OUT", amount: -amount, reason: `Transfer to ${recipientId}` }),
    db.orm.public.WalletTransaction.create({ id: crypto.randomUUID(), guildId, userId: recipientId, actorId: senderId, kind: "GIVE_IN", amount, reason: `Transfer from ${senderId}` }),
  ]);
  return true;
}

export async function purchaseRole(guild: Guild, member: GuildMember, itemName: string): Promise<{ message: string; balance: number }> {
  const items = await db.orm.public.ShopItem.where({ guildId: guild.id, enabled: true }).all();
  const item = items.find((entry) => entry.name.toLocaleLowerCase() === itemName.toLocaleLowerCase());
  if (!item) throw new Error("I couldn't find that shop item. Use /shop to see what is available.");
  const role = guild.roles.cache.get(item.roleId);
  const botMember = await getBotMember(guild);
  if (!role || !isSafeAssignableRole(role, botMember)) throw new Error("That reward role is unavailable or unsafe for Greybox Sentinel to assign. Ask staff to fix the shop item.");
  if (member.roles.cache.has(role.id)) throw new Error("You already have that role.");
  const debit = await db.runtime().execute(db.raw.sql`
    UPDATE "public"."VoidWallet"
    SET "balance" = "balance" - ${item.price}, "updatedAt" = NOW()
    WHERE "guildId" = ${guild.id} AND "userId" = ${member.id} AND "balance" >= ${item.price}
  `.affectedCount().build());
  if (!debit.affectedRows) throw new Error("You don't have enough Greybox Credits for that item.");
  try {
    await member.roles.add(role, `Purchased shop role: ${item.name}`);
  } catch (error) {
    await db.runtime().execute(db.raw.sql`
      UPDATE "public"."VoidWallet" SET "balance" = "balance" + ${item.price}, "updatedAt" = NOW()
      WHERE "guildId" = ${guild.id} AND "userId" = ${member.id}
    `.affectedCount().build());
    throw error;
  }
  await db.orm.public.WalletTransaction.create({ id: crypto.randomUUID(), guildId: guild.id, userId: member.id, kind: "SHOP", amount: -item.price, reason: `Purchased ${item.name}` });
  const wallet = await getOrCreateWallet(guild.id, member.id);
  return { message: `You bought **${item.name}** and received **${role.name}**.`, balance: wallet?.balance ?? 0 };
}
