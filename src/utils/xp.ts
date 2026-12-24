import { db } from "../prisma/db.js";
import { getOrCreateGuildConfig } from "./guild-config.js";

const cooldowns = new Map<string, number>();

export function xpForNextLevel(level: number) {
    return 100 + level * 50;
}

export async function getUserXP(guildId: string, userId: string) {
    const records = await db.orm.public.UserXP.where({ guildId, userId }).all();
    return records[0] ?? null;
}

export async function getGuildXPLeaderboard(guildId: string) {
    const records = await db.orm.public.UserXP.where({ guildId }).all();
    return [...records].sort((a, b) => b.level - a.level || b.xp - a.xp || a.userId.localeCompare(b.userId));
}

export async function giveXP(
    guildId: string,
    userId: string,
    channelId?: string,
    roleIds: readonly string[] = [],
) {
    const config = await getOrCreateGuildConfig(guildId);
    if (!config.xpEnabled || (channelId && config.xpExcludedChannelIds.includes(channelId))) return null;

    const cooldownKey = `${guildId}:${userId}`;
    const now = Date.now();

    const lastMessage = cooldowns.get(cooldownKey);

    if (
        lastMessage &&
        now - lastMessage < config.xpCooldownSeconds * 1000
    ) {
        return null;
    }

    cooldowns.set(cooldownKey, now);
    const multiplier = config.xpMultiplierRoleId && roleIds.includes(config.xpMultiplierRoleId)
        ? Math.max(100, config.xpMultiplierPercent) / 100
        : 1;
    const rollReward = () => Math.round((Math.floor(Math.random() * (config.xpMaxReward - config.xpMinReward + 1)) + config.xpMinReward) * multiplier);

    const users = await db.orm.public.UserXP
        .where({
            guildId,
            userId,
        })
        .all();

    const user = users[0];

    // Eerste bericht van deze gebruiker
    if (!user) {
        const xp = rollReward();

        const insertPlan = db.raw.sql`
            INSERT INTO "public"."UserXP"
                ("id", "guildId", "userId", "xp", "level", "createdAt", "updatedAt")
            VALUES
                (
                    ${crypto.randomUUID()},
                    ${guildId},
                    ${userId},
                    ${xp},
                    0,
                    NOW(),
                    NOW()
                )
        `.affectedCount().build();

        await db.runtime().execute(insertPlan);

        return null;
    }

    const gainedXP = rollReward();
    const newXP = user.xp + gainedXP;
    const requiredXP = xpForNextLevel(user.level);

    // Nog geen level-up
    if (newXP < requiredXP) {
        const updatePlan = db.raw.sql`
            UPDATE "public"."UserXP"
            SET
                "xp" = ${newXP},
                "updatedAt" = NOW()
            WHERE
                "id" = ${user.id}
        `.affectedCount().build();

        await db.runtime().execute(updatePlan);

        return null;
    }

    // Level-up
    const newLevel = user.level + 1;
    const remainingXP = newXP - requiredXP;

    const levelUpPlan = db.raw.sql`
        UPDATE "public"."UserXP"
        SET
            "xp" = ${remainingXP},
            "level" = ${newLevel},
            "updatedAt" = NOW()
        WHERE
            "id" = ${user.id}
    `.affectedCount().build();

    await db.runtime().execute(levelUpPlan);

    return {
        level: newLevel,
        xp: remainingXP,
    };
}
