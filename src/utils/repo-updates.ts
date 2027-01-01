import { EmbedBuilder, type Client, type TextChannel } from "discord.js";
import { getOrCreateGuildConfig, updateGuildConfig } from "./guild-config.js";
import { optionalEnv } from "./env.js";

const REPO_PATTERN = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
type Release = { tag_name: string; name?: string | null; html_url: string; body?: string | null; published_at?: string | null; draft?: boolean; prerelease?: boolean };
function versionParts(tag: string): number[] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/i.exec(tag.trim());
  return match ? match.slice(1, 4).map(Number) : null;
}
function compareVersions(a: string, b: string): number {
  const left = versionParts(a) ?? [0, 0, 0];
  const right = versionParts(b) ?? [0, 0, 0];
  return right[0] - left[0] || right[1] - left[1] || right[2] - left[2];
}

async function github<T>(path: string): Promise<T> {
  const token = optionalEnv("GITHUB_TOKEN");
  const response = await fetch(`https://api.github.com${path}`, {
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "Greybox-Sentinel",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    signal: AbortSignal.timeout(12_000),
  });
  if (response.status === 404) throw new Error("GitHub repository or release was not found.");
  if (!response.ok) throw new Error(`GitHub returned ${response.status}.`);
  return response.json() as Promise<T>;
}

export function validRepository(value: unknown): value is string {
  return typeof value === "string" && REPO_PATTERN.test(value.trim());
}

export async function getRepoStatus(guildId: string) {
  const config = await getOrCreateGuildConfig(guildId);
  if (!config.studioRepository) return { configured: false, message: "Add the game repository in Settings to show its update status." };
  if (!validRepository(config.studioRepository)) return { configured: true, error: "Repository must use owner/repository format." };
  try {
    const [commits, release] = await Promise.all([
      github<Array<{ sha: string; html_url: string; commit: { message: string; author?: { date?: string } } }>>(`/repos/${config.studioRepository}/commits?sha=${encodeURIComponent(config.studioBranch)}&per_page=1`),
      github<Release>(`/repos/${config.studioRepository}/releases/latest`).catch(() => null),
    ]);
    const latest = commits[0];
    return {
      configured: true,
      repository: config.studioRepository,
      branch: config.studioBranch,
      commit: latest ? { sha: latest.sha.slice(0, 7), url: latest.html_url, message: latest.commit.message.split("\n")[0].slice(0, 140), date: latest.commit.author?.date ?? null } : null,
      release: release ? { tag: release.tag_name, name: release.name || release.tag_name, url: release.html_url, date: release.published_at ?? null } : null,
    };
  } catch (error) {
    return { configured: true, repository: config.studioRepository, branch: config.studioBranch, error: error instanceof Error ? error.message : "Could not read GitHub status." };
  }
}

async function checkRelease(client: Client, guildId: string, kind: "sentinel" | "studio") {
  const config = await getOrCreateGuildConfig(guildId);
  const repository = kind === "sentinel" ? config.sentinelRepository : config.studioRepository;
  let channelId = kind === "sentinel" ? config.sentinelUpdatesChannelId : config.studioUpdatesChannelId;
  const versionField = kind === "sentinel" ? "lastSentinelVersion" : "lastStudioVersion";
  if (!repository || !validRepository(repository)) return;
  let releases: Release[];
  try {
    releases = await github<Release[]>(`/repos/${repository}/releases?per_page=100`);
  }
  catch (error) { console.error(`[updates] ${kind} check failed for ${repository}:`, error); return; }
  const saved = config[versionField];
  const published = releases
    .filter((release) => !release.draft && !release.prerelease && Boolean(release.published_at) && versionParts(release.tag_name) !== null)
    .sort((a, b) => compareVersions(b.tag_name, a.tag_name));
  if (!published.length) {
    console.info(`[updates] ${kind}: ${repository} has no published stable version releases yet.`);
    return;
  }
  // On first setup, announce only the latest release. After that, catch up each
  // stable release in order so downtime cannot silently skip intermediate versions.
  const pending = saved === null
    ? [published[0]]
    : published.filter((release) => compareVersions(release.tag_name, saved) < 0).reverse();
  if (!pending.length) {
    console.info(`[updates] ${kind}: ${repository} is current at ${published[0].tag_name.replace(/^v/i, "")}.`);
    return;
  }
  const guild = client.guilds.cache.get(guildId);
  if (!guild) { console.error(`[updates] ${kind}: configured Discord server is unavailable.`); return; }
  if (!channelId) {
    const channelName = kind === "sentinel" ? "sentinel-updates" : "studio-updates";
    const channels = await guild.channels.fetch().catch((error) => { console.error(`[updates] Could not fetch Discord channels:`, error); return null; });
    const match = channels?.find((item) => item?.isTextBased() && item.name.toLowerCase() === channelName);
    if (match) {
      channelId = match.id;
      await updateGuildConfig(guildId, { [kind === "sentinel" ? "sentinelUpdatesChannelId" : "studioUpdatesChannelId"]: channelId } as never);
    }
  }
  const channel = channelId ? guild.channels.cache.get(channelId) : null;
  if (!channel || !channel.isTextBased() || !("send" in channel)) {
    console.error(`[updates] ${kind}: no usable update channel is configured or found by its expected name.`);
    return;
  }
  for (const release of pending) {
    const version = release.tag_name.replace(/^v/i, "");
    const description = (release.body?.trim() || `Version ${release.tag_name} has been released.`).slice(0, 3800);
    const embed = new EmbedBuilder()
      .setColor(0x929aa4)
      .setTitle(`${kind === "sentinel" ? "Greybox Sentinel" : "Greybox Studios"} · Update ${release.tag_name}`)
      .setURL(release.html_url)
      .setDescription(description)
      .setFooter({ text: saved ? `${repository} · ${saved} → ${version}` : `${repository} · Initial release ${version}` });
    try {
      await (channel as TextChannel).send({ embeds: [embed], allowedMentions: { parse: [] } });
      await updateGuildConfig(guildId, { [versionField]: version } as never);
      console.info(`[updates] Posted ${repository} ${release.tag_name} to #${channel.name}.`);
    } catch (error) {
      console.error(`[updates] Could not announce ${repository} ${release.tag_name}:`, error);
      return;
    }
  }
}

export function startRepositoryReleaseMonitor(client: Client, guildId: string): void {
  let checking = false;
  const check = async () => {
    if (checking) return;
    checking = true;
    try { await checkRelease(client, guildId, "sentinel"); await checkRelease(client, guildId, "studio"); }
    finally { checking = false; }
  };
  void check();
  setInterval(() => void check(), 15 * 60 * 1000).unref();
}
