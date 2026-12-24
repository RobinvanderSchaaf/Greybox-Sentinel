import "dotenv/config";
import { REST, Routes } from "discord.js";
import { requireSnowflakeEnv } from "./utils/env.js";
import { data as setupData } from "./commands/setup.js";
import { data as rolesData } from "./commands/roles.js";
import { data as warnData } from "./commands/warn.js";
import { data as warningsData } from "./commands/warnings.js";
import { data as clearwarnsData } from "./commands/clearwarns.js";
import { data as timeoutData } from "./commands/timeout.js";
import { data as untimeoutData } from "./commands/untimeout.js";
import { data as kickData } from "./commands/kick.js";
import { data as banData } from "./commands/ban.js";
import { data as unbanData } from "./commands/unban.js";
import { data as purgeData } from "./commands/purge.js";
import { data as helpData } from "./commands/help.js";
import { data as profileData } from "./commands/profile.js";
import { data as userinfoData } from "./commands/userinfo.js";
import { data as serverinfoData } from "./commands/serverinfo.js";
import { data as avatarData } from "./commands/avatar.js";
import { data as gifData } from "./commands/gif.js";
import { data as pollData } from "./commands/poll.js";
import { data as slowmodeData } from "./commands/slowmode.js";
import { data as lockData } from "./commands/lock.js";
import { data as unlockData } from "./commands/unlock.js";
import { data as nickData } from "./commands/nick.js";
import { data as softbanData } from "./commands/softban.js";
import { data as configData } from "./commands/config.js";
import { data as announceData } from "./commands/announce.js";
import { data as syncmembersData } from "./commands/syncmembers.js";
import { data as voicepanelData } from "./commands/voicepanel.js";
import { data as suggestData } from "./commands/suggest.js";
import { data as rankData } from "./commands/rank.js";
import { data as leaderboardData } from "./commands/leaderboard.js";
import { data as eightBallData } from "./commands/8ball.js";
import { data as afkData } from "./commands/afk.js";
import { data as coinflipData } from "./commands/coinflip.js";
import { data as rollData } from "./commands/roll.js";
import { data as chooseData } from "./commands/choose.js";
import { data as eventData } from "./commands/event.js";
import { data as giveawayData } from "./commands/giveaway.js";
import { data as endGiveawayData } from "./commands/endgiveaway.js";
import { data as giveawaysData } from "./commands/giveaways.js";
import { data as xpAdminData } from "./commands/xpadmin.js";
import { data as triviaData } from "./commands/trivia.js";
import { data as pokemonData } from "./commands/pokemon.js";
import { data as promptData } from "./commands/prompt.js";
import { data as applyData } from "./commands/apply.js";
import { data as balanceData } from "./commands/balance.js";
import { data as dailyData } from "./commands/daily.js";
import { data as workData } from "./commands/work.js";
import { data as giveData } from "./commands/give.js";
import { data as shopData } from "./commands/shop.js";
import { data as buyData } from "./commands/buy.js";
import { data as musicData } from "./commands/music.js";

const token = process.env.DISCORD_TOKEN;

if (!token) {
    throw new Error("DISCORD_TOKEN is missing from .env");
}

const clientId = requireSnowflakeEnv("CLIENT_ID");
const guildId = requireSnowflakeEnv("GUILD_ID");

const rest = new REST({ version: "10" }).setToken(token);

async function deploy() {
    try {
        console.log("🟣 Registering VoidZer0 commands...");

        await rest.put(
            Routes.applicationGuildCommands(clientId!, guildId!),
            {
                body: [
                    setupData.toJSON(),
                    rolesData.toJSON(),
                    warnData.toJSON(),
                    warningsData.toJSON(),
                    clearwarnsData.toJSON(),
                    timeoutData.toJSON(),
                    untimeoutData.toJSON(),
                    kickData.toJSON(),
                    banData.toJSON(),
                    unbanData.toJSON(),
                    purgeData.toJSON(),
                    helpData.toJSON(),
                    profileData.toJSON(),
                    userinfoData.toJSON(),
                    serverinfoData.toJSON(),
                    avatarData.toJSON(),
                    gifData.toJSON(),
                    pollData.toJSON(),
                    slowmodeData.toJSON(),
                    lockData.toJSON(),
                    unlockData.toJSON(),
                    nickData.toJSON(),
                    softbanData.toJSON(),
                    configData.toJSON(),
                    announceData.toJSON(),
                    syncmembersData.toJSON(),
                    voicepanelData.toJSON(),
                    suggestData.toJSON(),
                    rankData.toJSON(),
                    leaderboardData.toJSON(),
                    eightBallData.toJSON(),
                    afkData.toJSON(),
                    coinflipData.toJSON(),
                    rollData.toJSON(),
                    chooseData.toJSON(),
                    eventData.toJSON(),
                    giveawayData.toJSON(),
                    endGiveawayData.toJSON(),
                    giveawaysData.toJSON(),
                    xpAdminData.toJSON(),
                    triviaData.toJSON(),
                    pokemonData.toJSON(),
                    promptData.toJSON(),
                    applyData.toJSON(),
                    balanceData.toJSON(),
                    dailyData.toJSON(),
                    workData.toJSON(),
                    giveData.toJSON(),
                    shopData.toJSON(),
                    buyData.toJSON(),
                    musicData.toJSON(),
                ],
            }
        );

        console.log("✅ Commands registered successfully.");
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Unknown error";

        console.error(`❌ Command deployment failed: ${message}`);
        process.exitCode = 1;
    }
}

deploy();
