import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import { spawn } from "node:child_process";
import { Quality, SearchType, Ytdl, type VideoInfo, type VideoSummary } from "@distube/ytdl-core";
import ffmpegPath from "ffmpeg-static";
import {
  AudioPlayer,
  AudioPlayerStatus,
  createAudioPlayer,
  createAudioResource,
  entersState,
  joinVoiceChannel,
  NoSubscriberBehavior,
  StreamType,
  VoiceConnection,
  VoiceConnectionStatus,
} from "@discordjs/voice";
import { ActionRowBuilder, ButtonBuilder, ButtonInteraction, ButtonStyle, ChannelType, ChatInputCommandInteraction, EmbedBuilder, Guild, Message, PermissionFlagsBits, VoiceBasedChannel } from "discord.js";
import play from "play-dl";
import { db } from "../prisma/db.js";
import { getOrCreateGuildConfig } from "./guild-config.js";

type MusicTrack = {
  url: string;
  title: string;
  requesterId: string;
  source: "youtube" | "soundcloud" | "radio";
  thumbnailUrl?: string | null;
  durationSeconds?: number | null;
  videoInfo?: VideoInfo;
  playbackRetryCount?: number;
};

type MusicSession = {
  guild: Guild;
  voiceChannelId: string;
  textChannelId: string;
  djUserId: string;
  queue: MusicTrack[];
  current: MusicTrack | null;
  player: AudioPlayer;
  connection: VoiceConnection;
  panelMessage: Message | null;
  loading: boolean;
  idleTimer: NodeJS.Timeout | null;
  panelTimer: NodeJS.Timeout | null;
  skipRequested: boolean;
};

const sessions = new Map<string, MusicSession>();
const youtube = new Ytdl();
const MAX_QUEUE_SIZE = 50;
const MAX_PERSISTED_TRACKS = MAX_QUEUE_SIZE + 1;
const MAX_PLAYLIST_TRACKS = 20;
const MAX_TRACK_DURATION_SECONDS = 5 * 60;
const IDLE_DISCONNECT_MS = 3 * 60_000;
const MAX_EARLY_PLAYBACK_RETRIES = 2;
const MAX_LINKS_PER_USER_PER_MINUTE = 8;
const linkRate = new Map<string, number[]>();
const queueWrites = new Map<string, Promise<void>>();
let persistenceErrorLogged = false;

function storedTrack(track: MusicTrack) {
  return {
    url: track.url,
    title: track.title,
    requesterId: track.requesterId,
    source: track.source,
    thumbnailUrl: track.thumbnailUrl ?? null,
    durationSeconds: track.durationSeconds ?? null,
  };
}

function parseStoredTracks(value: unknown, maxDurationSeconds = MAX_TRACK_DURATION_SECONDS): MusicTrack[] {
  if (!Array.isArray(value)) return [];
  const tracks: MusicTrack[] = [];
  for (const item of value.slice(0, MAX_PERSISTED_TRACKS)) {
    if (!item || typeof item !== "object") continue;
    const track = item as Partial<MusicTrack>;
    const url = typeof track.url === "string" ? normalizeUrl(track.url) : null;
    if (!url || typeof track.title !== "string" || typeof track.requesterId !== "string") continue;
    if (track.source !== "youtube" && track.source !== "soundcloud" && track.source !== "radio") continue;
    const durationSeconds = typeof track.durationSeconds === "number" && Number.isFinite(track.durationSeconds) && track.durationSeconds > 0 ? track.durationSeconds : null;
    if (durationSeconds !== null && durationSeconds > maxDurationSeconds) continue;
    if ((track.source === "youtube" || track.source === "soundcloud") && durationSeconds === null) continue;
    tracks.push({
      url,
      title: track.title.slice(0, 200),
      requesterId: track.requesterId,
      source: track.source,
      thumbnailUrl: typeof track.thumbnailUrl === "string" && track.thumbnailUrl.startsWith("https://") ? track.thumbnailUrl : null,
      durationSeconds,
    });
  }
  return tracks;
}

async function loadSavedQueue(guildId: string): Promise<MusicTrack[]> {
  try {
    const config = await getOrCreateGuildConfig(guildId);
    const rows = await db.orm.public.MusicQueueState.where({ guildId }).all();
    return parseStoredTracks(rows[0]?.tracks, config.musicMaxTrackDurationSeconds);
  } catch (error) {
    if (!persistenceErrorLogged) {
      persistenceErrorLogged = true;
      console.error("Music queue persistence is unavailable. Apply migrations/20261128_music_trivia.sql:", error instanceof Error ? error.message : "Unknown error");
    }
    return [];
  }
}

function persistQueue(session: MusicSession): Promise<void> {
  const guildId = session.guild.id;
  const snapshot = (session.current ? [session.current, ...session.queue] : [...session.queue])
    .slice(0, MAX_PERSISTED_TRACKS)
    .map(storedTrack);
  const previous = queueWrites.get(guildId) ?? Promise.resolve();
  const operation = previous.catch(() => undefined).then(async () => {
    if (!snapshot.length) {
      await db.runtime().execute(db.raw.sql`DELETE FROM "public"."MusicQueueState" WHERE "guildId" = ${guildId}`.affectedCount().build());
      return;
    }
    await db.runtime().execute(db.raw.sql`
      INSERT INTO "public"."MusicQueueState" ("guildId", "tracks", "updatedAt")
      VALUES (${guildId}, ${JSON.stringify(snapshot)}::jsonb, NOW())
      ON CONFLICT ("guildId") DO UPDATE
      SET "tracks" = EXCLUDED."tracks", "updatedAt" = NOW()
    `.affectedCount().build());
  });
  queueWrites.set(guildId, operation);
  void operation.catch((error) => {
    if (!persistenceErrorLogged) {
      persistenceErrorLogged = true;
      console.error("Music queue could not be saved. Apply migrations/20261128_music_trivia.sql:", error instanceof Error ? error.message : "Unknown error");
    }
  }).finally(() => {
    if (queueWrites.get(guildId) === operation) queueWrites.delete(guildId);
  });
  return operation.catch(() => undefined);
}

function normalizeUrl(value: string): string | null {
  try {
    const url = new URL(value.replace(/[),.!?]+$/, ""));
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function extractLink(content: string): string | null {
  const candidate = content.match(/https?:\/\/[^\s<>]+/i)?.[0];
  return candidate ? normalizeUrl(candidate) : null;
}

function youtubeVideoUrl(value: string): string | null {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (host === "youtu.be") {
      const id = url.pathname.split("/").filter(Boolean)[0];
      return id && /^[\w-]{11}$/.test(id) ? `https://www.youtube.com/watch?v=${id}` : null;
    }
    if (!["youtube.com", "m.youtube.com", "music.youtube.com"].includes(host)) return null;
    const pathMatch = url.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{11})(?:\/|$)/);
    const id = url.searchParams.get("v") ?? pathMatch?.[1] ?? null;
    return id && /^[\w-]{11}$/.test(id) ? `https://www.youtube.com/watch?v=${id}` : null;
  } catch {
    return null;
  }
}

function mediaTitle(url: string): string {
  const parsed = new URL(url);
  const lastSegment = parsed.pathname.split("/").filter(Boolean).at(-1);
  if (!lastSegment) return `${parsed.hostname} radio stream`;
  try {
    return decodeURIComponent(lastSegment).replace(/\.(mp3|m4a|aac|ogg|opus|wav|flac|webm)$/i, "").slice(0, 180);
  } catch {
    return lastSegment.slice(0, 180);
  }
}

function isPublicIp(address: string): boolean {
  const family = isIP(address);
  if (family === 4) {
    const [a = 0, b = 0] = address.split(".").map(Number);
    return !(
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 0 || b === 168)) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  if (family === 6) {
    const normalized = address.toLowerCase();
    if (normalized.startsWith("::ffff:")) return isPublicIp(normalized.slice(7));
    return !(normalized === "::" || normalized === "::1" || normalized.startsWith("fc") || normalized.startsWith("fd") || normalized.startsWith("fe8") || normalized.startsWith("fe9") || normalized.startsWith("fea") || normalized.startsWith("feb") || normalized.startsWith("ff"));
  }
  return false;
}

async function assertPublicHost(hostname: string): Promise<void> {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) throw new Error("That radio link is not allowed.");
  if (isIP(host)) {
    if (!isPublicIp(host)) throw new Error("That radio link is not allowed.");
    return;
  }
  const addresses = await lookup(host, { all: true, verbatim: true });
  if (!addresses.length || addresses.some((entry) => !isPublicIp(entry.address))) throw new Error("That radio link is not allowed.");
}

async function openRadioStream(initialUrl: string): Promise<Readable> {
  let current = initialUrl;
  for (let redirectCount = 0; redirectCount <= 4; redirectCount++) {
    const parsed = new URL(current);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("Only HTTP radio streams are supported.");
    await assertPublicHost(parsed.hostname);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);
    const response = await fetch(current, { redirect: "manual", signal: controller.signal }).finally(() => clearTimeout(timeout));
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      await response.body?.cancel().catch(() => undefined);
      if (!location || redirectCount === 4) throw new Error("The radio stream redirected too many times.");
      current = new URL(location, current).toString();
      continue;
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error("The radio server did not return an audio stream.");
    }
    const contentType = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
    if (!contentType.startsWith("audio/") && !["application/octet-stream", "binary/octet-stream"].includes(contentType)) {
      await response.body.cancel().catch(() => undefined);
      throw new Error("That link did not return a direct audio stream.");
    }
    return Readable.fromWeb(response.body as import("node:stream/web").ReadableStream);
  }
  throw new Error("The radio stream could not be opened.");
}

type ResolvedTracks = { tracks: MusicTrack[]; playlistTitle?: string };

async function resolveTracks(url: string, requesterId: string, maxDurationSeconds: number): Promise<ResolvedTracks | null> {
  const youtubeKind = play.yt_validate(url);
  const parsedUrl = new URL(url);
  const host = parsedUrl.hostname.toLowerCase().replace(/^www\./, "");
  const isYoutubeHost = ["youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"].includes(host);
  const youtubeListId = isYoutubeHost ? parsedUrl.searchParams.get("list") : null;
  const isYoutubePlaylist = youtubeKind === "playlist" || (Boolean(youtubeListId) && !youtubeListId!.startsWith("RD"));
  if (isYoutubePlaylist) {
    const playlist = await youtube.getPlaylist(url, { limit: MAX_PLAYLIST_TRACKS });
    const tracks = playlist.videos
      .filter((video) => !video.isLive && !video.isUpcoming && video.lengthSeconds !== undefined && video.lengthSeconds > 0 && video.lengthSeconds <= maxDurationSeconds)
      .map((video): MusicTrack => ({
        url: video.url,
        title: video.title || "YouTube track",
        requesterId,
        source: "youtube",
        thumbnailUrl: video.thumbnails.slice().sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]?.url ?? null,
        durationSeconds: video.lengthSeconds ?? null,
      }));
    if (!tracks.length) throw new Error(`I couldn't find any playable songs ${formatSongTime(maxDurationSeconds)} or shorter in that YouTube playlist.`);
    return { tracks, playlistTitle: playlist.title ?? "YouTube playlist" };
  }

  const singleVideoUrl = youtubeVideoUrl(url);
  if (singleVideoUrl) {
    const info = await youtube.getInfo(singleVideoUrl);
    const duration = Number(info.videoDetails.lengthSeconds);
    if (!Number.isFinite(duration) || duration <= 0 || duration > maxDurationSeconds) throw new Error(`I only queue songs that are ${formatSongTime(maxDurationSeconds)} or shorter.`);
    const thumbnailUrl = info.videoDetails.thumbnails.slice().sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]?.url ?? null;
    return { tracks: [{ url: singleVideoUrl, title: info.videoDetails.title ?? "YouTube track", requesterId, source: "youtube", thumbnailUrl, durationSeconds: Number.isFinite(duration) && duration > 0 ? duration : null, videoInfo: info }] };
  }

  if (youtubeKind === "video") throw new Error("I couldn't read that YouTube video link.");

  const parsed = new URL(url);
  if (parsed.hostname === "soundcloud.com" || parsed.hostname.endsWith(".soundcloud.com")) {
    const kind = await play.so_validate(url);
    if (kind === "playlist") throw new Error("Please send one SoundCloud track at a time; playlists are not supported yet.");
    if (kind === "track") {
      const track = await play.soundcloud(url);
      if (track.type !== "track") return null;
      if (track.durationInSec <= 0 || track.durationInSec > maxDurationSeconds) throw new Error(`I only queue songs that are ${formatSongTime(maxDurationSeconds)} or shorter.`);
      const thumbnailUrl = "thumbnail" in track ? track.thumbnail || null : null;
      return { tracks: [{ url, title: track.name, requesterId, source: "soundcloud", thumbnailUrl, durationSeconds: track.durationInSec }] };
    }
  }

  if (/\.(mp3|m4a|aac|ogg|opus|wav|flac|webm)$/i.test(parsed.pathname)) {
    await assertPublicHost(parsed.hostname);
    return { tracks: [{ url, title: mediaTitle(url), requesterId, source: "radio" }] };
  }
  return null;
}

async function searchGenreVideos(genre: string, maxDurationSeconds: number): Promise<VideoSummary[]> {
  const results = await youtube.search(`${genre} popular songs`, { type: SearchType.Video, limit: 20 });
  return results.filter((video) => !video.isLive && !video.isUpcoming && video.lengthSeconds !== undefined && video.lengthSeconds >= 30 && video.lengthSeconds <= maxDurationSeconds);
}

function musicTrackFromVideo(video: VideoSummary, requesterId: string): MusicTrack {
  return {
    url: video.url,
    title: video.title,
    requesterId,
    source: "youtube",
    thumbnailUrl: video.thumbnails.slice().sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]?.url ?? null,
    durationSeconds: video.lengthSeconds ?? null,
  };
}

function formatSongTime(seconds: number): string {
  const totalSeconds = Math.max(0, Math.floor(seconds));
  return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, "0")}`;
}

function playbackProgress(session: MusicSession): { elapsedSeconds: number; durationSeconds: number | null } {
  const state = session.player.state;
  const elapsedMs = "resource" in state ? state.resource.playbackDuration : 0;
  return {
    elapsedSeconds: Math.max(0, Math.floor(elapsedMs / 1000)),
    durationSeconds: session.current?.durationSeconds && session.current.durationSeconds > 0 ? session.current.durationSeconds : null,
  };
}

async function findPopularGenreTrack(genre: string, requesterId: string, maxDurationSeconds: number): Promise<MusicTrack> {
  const candidates = (await searchGenreVideos(genre, maxDurationSeconds))
    .sort((a, b) => (b.viewCount ?? 0) - (a.viewCount ?? 0))
    .slice(0, 5);
  if (!candidates.length) throw new Error(`I couldn't find a playable YouTube result for “${genre}”. Try another genre.`);

  const selected = candidates[Math.floor(Math.random() * candidates.length)]!;
  return musicTrackFromVideo(selected, requesterId);
}

async function findRandomGenreQueue(genre: string, requesterId: string, maxDurationSeconds: number): Promise<MusicTrack[]> {
  const tracks = (await searchGenreVideos(genre, maxDurationSeconds)).slice(0, MAX_PLAYLIST_TRACKS).map((video) => musicTrackFromVideo(video, requesterId));
  if (!tracks.length) throw new Error(`I couldn't find playable YouTube results for “${genre}”. Try another genre.`);
  for (let index = tracks.length - 1; index > 0; index--) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [tracks[index], tracks[randomIndex]] = [tracks[randomIndex]!, tracks[index]!];
  }
  return tracks;
}

function channelFor(session: MusicSession) {
  const channel = session.guild.channels.cache.get(session.textChannelId);
  return channel?.isTextBased() ? channel : null;
}

function panelPayload(session: MusicSession, ended = false) {
  const current = session.current;
  const queue = session.queue.slice(0, 10);
  const progress = current ? playbackProgress(session) : null;
  const elapsedSeconds = progress?.durationSeconds ? Math.min(progress.elapsedSeconds, progress.durationSeconds) : progress?.elapsedSeconds ?? 0;
  const filledBlocks = progress?.durationSeconds ? Math.round((elapsedSeconds / progress.durationSeconds) * 12) : 0;
  const progressLine = progress
    ? progress.durationSeconds
      ? `\`${formatSongTime(elapsedSeconds)} ${"█".repeat(filledBlocks)}${"░".repeat(12 - filledBlocks)} ${formatSongTime(progress.durationSeconds)}\``
      : `\`${formatSongTime(progress.elapsedSeconds)} elapsed\``
    : "";
  const embed = new EmbedBuilder()
    .setColor(ended ? 0x64748b : 0x858b96)
    .setTitle(ended ? "🎵 Music session ended" : "🎵 Greybox Sentinel Music")
    .setDescription(ended
      ? "This session has stopped. Send a link while in voice to start a new one."
      : current
        ? `**Now playing**\n[${current.title}](${current.url})\n${progressLine}\nRequested by <@${current.requesterId}>`
        : "**Now playing**\nNothing right now. Send a supported link to queue the first track.")
    .addFields({
      name: `Up next · ${session.queue.length}`,
      value: queue.length
        ? queue.map((track, index) => `**${index + 1}.** [${track.title}](${track.url}) · <@${track.requesterId}>`).join("\n").slice(0, 1024)
        : "The queue is empty.",
    }, {
      name: "Session DJ",
      value: `<@${session.djUserId}> · only the DJ can control playback`,
    })
    .setFooter({ text: "Post links here · songs must be five minutes or shorter." });
  if (current?.thumbnailUrl && /^https:\/\//i.test(current.thumbnailUrl)) embed.setThumbnail(current.thumbnailUrl);

  const components = ended ? [] : [new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId("music:start").setLabel("Start / Resume").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId("music:pause").setLabel("Pause").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("music:skip").setLabel("Skip").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("music:stop").setLabel("Stop").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId("music:queue").setLabel("Refresh Queue").setStyle(ButtonStyle.Secondary),
  )];
  return { embeds: [embed], components, allowedMentions: { parse: [] as never[] } };
}

async function updatePanel(session: MusicSession, ended = false): Promise<void> {
  const channel = channelFor(session);
  if (!channel) return;
  const payload = panelPayload(session, ended);
  if (session.panelMessage) {
    const edited = await session.panelMessage.edit(payload).catch(() => null);
    if (edited) {
      session.panelMessage = edited;
      return;
    }
  }
  if (!ended) session.panelMessage = await channel.send(payload).catch(() => null);
}

async function notice(session: MusicSession, content: string): Promise<void> {
  await channelFor(session)?.send({ content, allowedMentions: { parse: [] } }).catch(() => undefined);
}

function clearIdleTimer(session: MusicSession): void {
  if (session.idleTimer) clearTimeout(session.idleTimer);
  session.idleTimer = null;
}

function endSession(session: MusicSession, message?: string, clearSavedQueue = true): void {
  clearIdleTimer(session);
  if (session.panelTimer) clearInterval(session.panelTimer);
  session.panelTimer = null;
  if (sessions.get(session.guild.id) === session) sessions.delete(session.guild.id);
  void updatePanel(session, true);
  session.queue.length = 0;
  session.current = null;
  if (clearSavedQueue) void persistQueue(session);
  session.player.stop(true);
  session.connection.destroy();
  if (message) void notice(session, message);
}

async function createResource(track: MusicTrack) {
  if (track.source === "youtube") {
    // YouTube media URLs inside VideoInfo expire. Resolve it when playback begins,
    // since a track may sit in the queue long enough for its enqueue-time URLs to stale.
    track.videoInfo = await youtube.getInfo(track.url);
    if (!ffmpegPath) throw new Error("FFmpeg is unavailable on this platform.");
    const input = youtube.download(track.videoInfo, { quality: Quality.HighestAudio, filter: { hasAudio: true, hasVideo: false } });
    const transcoder = spawn(ffmpegPath, ["-hide_banner", "-loglevel", "error", "-i", "pipe:0", "-vn", "-c:a", "libopus", "-b:a", "128k", "-ac", "2", "-ar", "48000", "-f", "ogg", "pipe:1"], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    input.on("error", (error) => transcoder.stdin.destroy(error));
    transcoder.stdin.on("error", () => undefined);
    transcoder.stderr.on("data", (chunk: Buffer) => {
      const message = chunk.toString().trim();
      if (message) console.error(`FFmpeg music conversion failed: ${message}`);
    });
    transcoder.on("error", (error) => transcoder.stdout.destroy(error));
    transcoder.on("close", (code) => {
      if (code && code !== 0 && !transcoder.stdout.destroyed) transcoder.stdout.destroy(new Error(`FFmpeg exited with code ${code}.`));
    });
    transcoder.stdout.on("close", () => {
      input.destroy();
      if (transcoder.exitCode === null) transcoder.kill();
    });
    input.pipe(transcoder.stdin);
    return createAudioResource(transcoder.stdout, { inputType: StreamType.OggOpus, metadata: track });
  }
  if (track.source === "radio") {
    const stream = await openRadioStream(track.url);
    return createAudioResource(stream, { inputType: StreamType.Arbitrary, metadata: track });
  }
  const stream = await play.stream(track.url);
  return createAudioResource(stream.stream, {
    inputType: stream.type as StreamType,
    metadata: track,
  });
}

async function playNext(session: MusicSession): Promise<void> {
  if (sessions.get(session.guild.id) !== session || session.loading || session.current) return;
  clearIdleTimer(session);
  const next = session.queue.shift();
  if (!next) {
    session.idleTimer = setTimeout(() => {
      if (sessions.get(session.guild.id) === session && !session.current && !session.queue.length) {
        endSession(session, "Music session ended after three minutes without queued audio.");
      }
    }, IDLE_DISCONNECT_MS);
    session.idleTimer.unref();
    return;
  }

  session.current = next;
  void persistQueue(session);
  void updatePanel(session);
  session.loading = true;
  try {
    const resource = await createResource(next);
    if (sessions.get(session.guild.id) !== session) {
      resource.playStream.destroy();
      return;
    }
    session.player.play(resource);
    session.loading = false;
    void updatePanel(session);
    await notice(session, `▶️ Now playing **${next.title}** · added by <@${next.requesterId}>`);
  } catch (error) {
    session.current = null;
    void persistQueue(session);
    void updatePanel(session);
    console.error(`Music playback failed in ${session.guild.name} for ${next.source} link ${next.url}:`, error instanceof Error ? error.stack ?? error.message : "Unknown error");
    await notice(session, `⚠️ I couldn't play **${next.title}**. Skipping it.`);
  } finally {
    session.loading = false;
  }
  if (!session.current) void playNext(session);
}

async function queueTracks(session: MusicSession, tracks: MusicTrack[], restoring = false): Promise<number> {
  const queueLimit = MAX_QUEUE_SIZE + (restoring ? 1 : 0);
  if (session.queue.length + tracks.length > queueLimit) throw new Error(`The queue is full (${MAX_QUEUE_SIZE} upcoming tracks maximum).`);
  const firstPosition = session.queue.length + (session.current ? 1 : 0) + 1;
  session.queue.push(...tracks);
  clearIdleTimer(session);
  await persistQueue(session);
  void updatePanel(session);
  if (!session.current && !session.loading) void playNext(session);
  return firstPosition;
}

function isDj(session: MusicSession, userId: string): boolean {
  return session.djUserId === userId;
}

function requireDj(session: MusicSession, userId: string): boolean {
  return isDj(session, userId);
}

async function openSession(guild: Guild, voiceChannel: VoiceBasedChannel, textChannelId: string, djUserId: string): Promise<MusicSession> {
  if (voiceChannel.type !== ChannelType.GuildVoice) throw new Error("Music sessions need a regular voice channel, not a Stage channel.");
  const botMember = guild.members.me;
  const permissions = botMember ? voiceChannel.permissionsFor(botMember) : null;
  if (!permissions?.has([PermissionFlagsBits.Connect, PermissionFlagsBits.Speak])) throw new Error("I need Connect and Speak permissions in that voice channel.");

  const connection = joinVoiceChannel({ channelId: voiceChannel.id, guildId: guild.id, adapterCreator: guild.voiceAdapterCreator, selfDeaf: true });
  const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Pause } });
  const session: MusicSession = {
    guild,
    voiceChannelId: voiceChannel.id,
    textChannelId,
    djUserId,
    queue: [],
    current: null,
    player,
    connection,
    panelMessage: null,
    loading: false,
    idleTimer: null,
    panelTimer: null,
    skipRequested: false,
  };
  sessions.set(guild.id, session);
  connection.subscribe(player);
  player.on(AudioPlayerStatus.Idle, (previousState) => {
    if (session.loading || !session.current || sessions.get(guild.id) !== session) return;
    const finishedTrack = session.current;
    const playedMs = previousState.status === AudioPlayerStatus.Playing ? previousState.resource.playbackDuration : 0;
    const expectedMs = (finishedTrack.durationSeconds ?? 0) * 1000;
    if (!session.skipRequested && expectedMs > 0 && playedMs + 15_000 < expectedMs && (finishedTrack.playbackRetryCount ?? 0) < MAX_EARLY_PLAYBACK_RETRIES) {
      finishedTrack.playbackRetryCount = (finishedTrack.playbackRetryCount ?? 0) + 1;
      session.current = null;
      session.queue.unshift(finishedTrack);
      void persistQueue(session);
      void updatePanel(session);
      console.warn(`Music stream ended early in ${guild.name} after ${Math.round(playedMs / 1000)}s of ${Math.round(expectedMs / 1000)}s; retry ${finishedTrack.playbackRetryCount}/${MAX_EARLY_PLAYBACK_RETRIES}.`);
      void notice(session, `⚠️ **${finishedTrack.title}** ended early. Refreshing its audio stream and retrying (${finishedTrack.playbackRetryCount}/${MAX_EARLY_PLAYBACK_RETRIES}).`);
      void playNext(session);
      session.skipRequested = false;
      return;
    }
    session.skipRequested = false;
    session.current = null;
    void persistQueue(session);
    void updatePanel(session);
    void playNext(session);
  });
  player.on("error", (error) => {
    console.error(`Music player error in ${guild.name}:`, error.stack ?? error.message);
    void notice(session, "⚠️ Audio playback encountered an error. I’ll move to the next track.");
  });
  try {
    await entersState(connection, VoiceConnectionStatus.Ready, 20_000);
  } catch {
    endSession(session, undefined, false);
    throw new Error("I couldn't connect to that voice channel. Check my Connect and Speak permissions, then try again.");
  }
  await updatePanel(session);
  session.panelTimer = setInterval(() => {
    if (sessions.get(guild.id) === session && session.current && session.player.state.status === AudioPlayerStatus.Playing) {
      void updatePanel(session);
    }
  }, 10_000);
  session.panelTimer.unref();
  void playNext(session);
  return session;
}

async function openSessionWithSavedQueue(guild: Guild, voiceChannel: VoiceBasedChannel, textChannelId: string, djUserId: string): Promise<{ session: MusicSession; restoredCount: number }> {
  const savedTracks = await loadSavedQueue(guild.id);
  const session = await openSession(guild, voiceChannel, textChannelId, djUserId);
  if (savedTracks.length) await queueTracks(session, savedTracks, true);
  return { session, restoredCount: savedTracks.length };
}

export async function handleMusicCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild || !interaction.inGuild()) {
    await interaction.reply({ content: "Music sessions only work inside a server.", ephemeral: true });
    return;
  }

  const guild = interaction.guild;
  const config = await getOrCreateGuildConfig(guild.id);
  if (!config.musicEnabled) {
    await interaction.reply({ content: "Music is disabled for this server in dashboard settings.", ephemeral: true });
    return;
  }
  const action = interaction.options.getSubcommand();
  let session = sessions.get(guild.id);

  if (action === "add") {
    const query = interaction.options.getString("song", true).trim();
    if (session && interaction.channelId !== session.textChannelId) {
      await interaction.reply({ content: `Use /music add in <#${session.textChannelId}> so the request goes into the active queue.`, ephemeral: true, allowedMentions: { parse: [] } });
      return;
    }
    if (session && session.queue.length >= MAX_QUEUE_SIZE) {
      await interaction.reply({ content: `The queue is full (${MAX_QUEUE_SIZE} songs).`, ephemeral: true });
      return;
    }
    const voiceChannel = !session && interaction.member && "voice" in interaction.member ? interaction.member.voice.channel : null;
    if (!session && (!voiceChannel || voiceChannel.type !== ChannelType.GuildVoice)) {
      await interaction.reply({ content: "Join a regular voice channel first, then use `/music add`.", ephemeral: true });
      return;
    }

    await interaction.deferReply({ ephemeral: true });
    try {
      let track: MusicTrack | undefined;
      if (/^https?:\/\//i.test(query)) {
        const resolved = await resolveTracks(query, interaction.user.id, config.musicMaxTrackDurationSeconds);
        if (!resolved || resolved.tracks.length !== 1) throw new Error("Use one song link at a time; playlists aren’t supported by `/music add`. ");
        track = resolved.tracks[0];
      } else {
        const matches = await youtube.search(query, { type: SearchType.Video, limit: 10 });
        const video = matches.find((item) => !item.isLive && !item.isUpcoming && (item.lengthSeconds ?? 0) > 0 && (item.lengthSeconds ?? Infinity) <= config.musicMaxTrackDurationSeconds);
        if (!video) throw new Error(`I couldn't find a playable YouTube song ${formatSongTime(config.musicMaxTrackDurationSeconds)} or shorter.`);
        track = musicTrackFromVideo(video, interaction.user.id);
      }
      if (!track) throw new Error("I couldn't find that song.");
      if (!session) {
        const resumed = await openSessionWithSavedQueue(guild, voiceChannel!, interaction.channelId, interaction.user.id);
        session = resumed.session;
      }
      if (session.queue.length >= MAX_QUEUE_SIZE) throw new Error(`The queue is full (${MAX_QUEUE_SIZE} songs).`);
      const position = await queueTracks(session, [track]);
      await interaction.editReply({ content: `🎵 Added [${track.title}](${track.url}) to the queue at position **${position}**.` });
    } catch (error) {
      await interaction.editReply({ content: error instanceof Error ? error.message : "I couldn't add that song." });
    }
    return;
  }

  if (action === "random" || action === "random-queue") {
    const genre = interaction.options.getString("genre", true).trim().replace(/\s+/g, " ");
    if (session && interaction.channelId !== session.textChannelId) {
      await interaction.reply({ content: `Use /music ${action} in <#${session.textChannelId}> so the request goes into the active queue.`, ephemeral: true, allowedMentions: { parse: [] } });
      return;
    }
    if (session && session.queue.length >= MAX_QUEUE_SIZE) {
      await interaction.reply({ content: `The queue is full (${MAX_QUEUE_SIZE} songs).`, ephemeral: true });
      return;
    }
    const voiceChannel = !session && interaction.member && "voice" in interaction.member ? interaction.member.voice.channel : null;
    if (!session && (!voiceChannel || voiceChannel.type !== ChannelType.GuildVoice)) {
      await interaction.reply({ content: "Join a regular voice channel first, then use `/music random` in the text channel where you want the music panel.", ephemeral: true });
      return;
    }

    await interaction.deferReply({ ephemeral: true });
    try {
      const tracks = action === "random-queue"
        ? await findRandomGenreQueue(genre, interaction.user.id, config.musicMaxTrackDurationSeconds)
        : [await findPopularGenreTrack(genre, interaction.user.id, config.musicMaxTrackDurationSeconds)];
      let restoredCount = 0;
      if (!session) {
        const resumed = await openSessionWithSavedQueue(guild, voiceChannel as VoiceBasedChannel, interaction.channelId, interaction.user.id);
        session = resumed.session;
        restoredCount = resumed.restoredCount;
      }
      const alreadyQueued = new Set([session.current?.url, ...session.queue.map((track) => track.url)].filter((url): url is string => Boolean(url)));
      const uniqueTracks = tracks.filter((track) => !alreadyQueued.has(track.url));
      if (!uniqueTracks.length) {
        await interaction.editReply({ content: "Those search results are already in the current queue. Try the genre again for a different pick." });
        return;
      }
      const availableSlots = MAX_QUEUE_SIZE - session.queue.length;
      const tracksToEnqueue = uniqueTracks.slice(0, availableSlots);
      if (!tracksToEnqueue.length) {
        await interaction.editReply({ content: `The queue is full (${MAX_QUEUE_SIZE} songs).` });
        return;
      }
      const firstPosition = await queueTracks(session, tracksToEnqueue);
      if (action === "random-queue") {
        const capacityNote = tracksToEnqueue.length < uniqueTracks.length ? ` Only ${tracksToEnqueue.length} fit because of the queue limit.` : "";
        await interaction.editReply({ content: `🎲 Shuffled **${tracksToEnqueue.length} songs** for **${genre}** from the first YouTube search results and added them at positions **${firstPosition}–${firstPosition + tracksToEnqueue.length - 1}**.${capacityNote}` });
      } else {
        const track = tracksToEnqueue[0]!;
        const restoredNote = restoredCount ? ` Restored **${restoredCount} saved songs** from the previous session.` : "";
        await interaction.editReply({ content: `🎲 Found a popular **${genre}** pick: [${track.title}](${track.url}). Added at queue position **${firstPosition}**.${restoredNote}` });
      }
    } catch (error) {
      await interaction.editReply({ content: error instanceof Error ? error.message : "I couldn't find a song for that genre." });
    }
    return;
  }

  if (action === "start") {
    if (session && !requireDj(session, interaction.user.id)) {
      await interaction.reply({ content: `This session is controlled by <@${session.djUserId}>. Songs can be queued by posting links in <#${session.textChannelId}>.`, ephemeral: true, allowedMentions: { parse: [] } });
      return;
    }
    if (!session) {
      const voiceChannel = interaction.member && "voice" in interaction.member ? interaction.member.voice.channel : null;
      if (!voiceChannel || voiceChannel.type !== ChannelType.GuildVoice) {
        await interaction.reply({ content: "Join a voice channel first, then use `/music start`.", ephemeral: true });
        return;
      }
      let restoredCount = 0;
      try {
        const resumed = await openSessionWithSavedQueue(guild, voiceChannel, interaction.channelId, interaction.user.id);
        session = resumed.session;
        restoredCount = resumed.restoredCount;
      } catch (error) {
        await interaction.reply({ content: error instanceof Error ? error.message : "I couldn't start a music session.", ephemeral: true });
        return;
      }
      const restoredNote = restoredCount ? ` Restored **${restoredCount} saved songs** from the previous session.` : "";
      await interaction.reply({ content: `🔊 Music session started in <#${voiceChannel.id}>. You are the session DJ; members can add links in <#${session.textChannelId}>.${restoredNote}`, ephemeral: true });
      return;
    }

    if (session.player.state.status === AudioPlayerStatus.Paused) session.player.unpause();
    else if (!session.current) void playNext(session);
    void updatePanel(session);
    await interaction.reply({ content: session.current ? `Playback is running in <#${session.voiceChannelId}>. Post music links in <#${session.textChannelId}>.` : `The music session is ready. Send a supported link in <#${session.textChannelId}> to start the queue.`, ephemeral: true });
    return;
  }

  if (!session) {
    await interaction.reply({ content: "There is no active music session. A DJ can start one with `/music start` while in a voice channel.", ephemeral: true });
    return;
  }

  if (action === "queue") {
    const lines = [session.current ? `▶️ **Now playing:** ${session.current.title}` : "Nothing is playing right now.", ...session.queue.slice(0, 10).map((track, index) => `${index + 1}. ${track.title} · <@${track.requesterId}>`)];
    if (session.queue.length > 10) lines.push(`…and ${session.queue.length - 10} more.`);
    await interaction.reply({ content: lines.join("\n"), ephemeral: true, allowedMentions: { parse: [] } });
    return;
  }

  if (action === "remove") {
    const position = interaction.options.getInteger("position", true);
    const track = session.queue[position - 1];
    if (!track) {
      await interaction.reply({ content: `There is no upcoming song at position ${position}. Check the list with /music queue.`, ephemeral: true });
      return;
    }
    if (track.requesterId !== interaction.user.id && !isDj(session, interaction.user.id)) {
      await interaction.reply({ content: "You can remove your own queued songs. Only the session DJ can remove someone else's song.", ephemeral: true });
      return;
    }
    session.queue.splice(position - 1, 1);
    await persistQueue(session);
    void updatePanel(session);
    if (!session.current && !session.loading) void playNext(session);
    await interaction.reply({ content: `Removed **${track.title}** from queue position **${position}**.`, ephemeral: true });
    return;
  }

  if (!isDj(session, interaction.user.id)) {
    await interaction.reply({ content: `Only the session DJ (<@${session.djUserId}>) can ${action} playback. Songs can be queued in <#${session.textChannelId}>.`, ephemeral: true, allowedMentions: { parse: [] } });
    return;
  }

  if (action === "shuffle") {
    if (session.queue.length < 2) {
      await interaction.reply({ content: "Add at least two upcoming songs before shuffling.", ephemeral: true });
      return;
    }
    for (let index = session.queue.length - 1; index > 0; index--) {
      const randomIndex = Math.floor(Math.random() * (index + 1));
      [session.queue[index], session.queue[randomIndex]] = [session.queue[randomIndex]!, session.queue[index]!];
    }
    await persistQueue(session);
    void updatePanel(session);
    await interaction.reply({ content: `Shuffled **${session.queue.length} upcoming songs**.`, ephemeral: true });
    return;
  }

  if (action === "clear") {
    const count = session.queue.length;
    if (!count) {
      await interaction.reply({ content: "There are no upcoming songs to clear.", ephemeral: true });
      return;
    }
    session.queue.length = 0;
    clearIdleTimer(session);
    await persistQueue(session);
    void updatePanel(session);
    if (!session.current && !session.loading) void playNext(session);
    await interaction.reply({ content: `Cleared **${count} upcoming songs**. The current song will keep playing.`, ephemeral: true });
    return;
  }

  if (action === "stop") {
    endSession(session, "⏹️ Music session stopped by the session DJ.");
    await interaction.reply({ content: "Music stopped and I left the voice channel.", ephemeral: true });
  } else if (action === "skip") {
    if (!session.current) {
      await interaction.reply({ content: "Nothing is playing to skip.", ephemeral: true });
      return;
    }
    session.skipRequested = true;
    session.player.stop(true);
    void updatePanel(session);
    await interaction.reply({ content: "⏭️ Skipped the current track.", ephemeral: true });
  } else if (action === "pause") {
    if (!session.player.pause()) {
      await interaction.reply({ content: "Nothing is playing to pause.", ephemeral: true });
      return;
    }
    await interaction.reply({ content: "⏸️ Playback paused.", ephemeral: true });
    void updatePanel(session);
  } else if (action === "resume") {
    if (!session.player.unpause()) {
      await interaction.reply({ content: "Playback isn't paused.", ephemeral: true });
      return;
    }
    await interaction.reply({ content: "▶️ Playback resumed.", ephemeral: true });
    void updatePanel(session);
  }
}

export async function handleMusicLinkMessage(message: Message): Promise<void> {
  if (!message.guild || message.author.bot) return;
  const config = await getOrCreateGuildConfig(message.guild.id);
  if (!config.musicEnabled) return;
  const url = extractLink(message.content);
  if (!url) return;

  const parsed = new URL(url);
  const youtubeKind = play.yt_validate(url);
  const isYoutubeVideo = Boolean(youtubeVideoUrl(url));
  const isSoundCloud = parsed.hostname === "soundcloud.com" || parsed.hostname.endsWith(".soundcloud.com");
  const isDirectAudio = /\.(mp3|m4a|aac|ogg|opus|wav|flac|webm)$/i.test(parsed.pathname);
  if (!youtubeKind && !isYoutubeVideo && !isSoundCloud && !isDirectAudio) return;

  let session = sessions.get(message.guild.id);
  if (session && message.channelId !== session.textChannelId) {
    await message.reply({
      content: `Music links for the active session only work in <#${session.textChannelId}>.`,
      allowedMentions: { parse: [] },
    }).catch(() => undefined);
    return;
  }

  const key = `${message.guild.id}:${message.author.id}`;
  const now = Date.now();
  const recent = (linkRate.get(key) ?? []).filter((time) => now - time < 60_000);
  linkRate.set(key, recent);
  if (recent.length >= MAX_LINKS_PER_USER_PER_MINUTE) return;
  recent.push(now);
  if (linkRate.size > 10_000) {
    for (const [entryKey, timestamps] of linkRate) {
      if (!timestamps.some((timestamp) => now - timestamp < 60_000)) linkRate.delete(entryKey);
    }
  }

  let resolved: ResolvedTracks | null;
  try {
    resolved = await resolveTracks(url, message.author.id, config.musicMaxTrackDurationSeconds);
  } catch (error) {
    if (play.yt_validate(url) || url.includes("soundcloud.com")) {
      await message.reply({ content: error instanceof Error ? error.message : "I couldn't read that track link.", allowedMentions: { repliedUser: false } }).catch(() => undefined);
    }
    return;
  }
  if (!resolved?.tracks.length) return;
  if (!session) {
    const voiceChannel = message.member?.voice.channel;
    if (!voiceChannel || voiceChannel.type !== ChannelType.GuildVoice) {
      await message.reply({ content: "Join a regular voice channel and post the link again; the first link starts the music session and makes you its DJ.", allowedMentions: { repliedUser: false } }).catch(() => undefined);
      return;
    }
    try {
      const resumed = await openSessionWithSavedQueue(message.guild, voiceChannel, message.channelId, message.author.id);
      session = resumed.session;
      await message.reply({ content: `🔊 Music session started in <#${voiceChannel.id}>. You are the session DJ.`, allowedMentions: { repliedUser: false } }).catch(() => undefined);
    } catch (error) {
      await message.reply({ content: error instanceof Error ? error.message : "I couldn't start a music session.", allowedMentions: { repliedUser: false } }).catch(() => undefined);
      return;
    }
  }

  try {
    if (session.queue.length + resolved.tracks.length > MAX_QUEUE_SIZE) throw new Error(`That would exceed the ${MAX_QUEUE_SIZE}-track queue limit. There are ${MAX_QUEUE_SIZE - session.queue.length} queue spots left.`);
    const firstPosition = session.queue.length + (session.current ? 1 : 0) + 1;
    await queueTracks(session, resolved.tracks);
    const content = resolved.playlistTitle
      ? `🎶 Added **${resolved.tracks.length} songs** from **${resolved.playlistTitle}** to the queue (positions **${firstPosition}–${firstPosition + resolved.tracks.length - 1}**).`
      : `🎶 Added **${resolved.tracks[0]!.title}** to the queue at position **${firstPosition}**.`;
    const confirmation = await message.reply({ content, allowedMentions: { repliedUser: false } }).catch(() => null);
    if (confirmation && config.musicDeleteLinkMessages) {
      await message.delete().catch((error) => console.error(`Could not delete queued music link in ${message.guild!.name}:`, error instanceof Error ? error.message : "Unknown error"));
    }
  } catch (error) {
    await message.reply({ content: error instanceof Error ? error.message : "The track couldn't be added.", allowedMentions: { repliedUser: false } }).catch(() => undefined);
  }
}

export function getMusicSessionSnapshot(guildId: string) {
  const session = sessions.get(guildId);
  if (!session) return null;
  const summarize = (track: MusicTrack) => ({
    title: track.title,
    url: track.url,
    requesterId: track.requesterId,
    thumbnailUrl: track.thumbnailUrl ?? null,
    source: track.source,
    durationSeconds: track.durationSeconds ?? null,
  });
  const progress = session.current ? playbackProgress(session) : null;
  return {
    djUserId: session.djUserId,
    voiceChannelId: session.voiceChannelId,
    textChannelId: session.textChannelId,
    status: session.player.state.status,
    current: session.current && progress ? { ...summarize(session.current), elapsedSeconds: progress.elapsedSeconds, durationSeconds: progress.durationSeconds } : null,
    queue: session.queue.map(summarize),
    queueLength: session.queue.length,
  };
}

export function controlMusicSession(guildId: string, userId: string, action: string): { ok: boolean; message: string; status: number } {
  const session = sessions.get(guildId);
  if (!session) return { ok: false, message: "There is no active music session.", status: 404 };
  if (!isDj(session, userId)) return { ok: false, message: "Only the session DJ can control playback.", status: 403 };

  if (action === "start") {
    if (session.player.state.status === AudioPlayerStatus.Paused) session.player.unpause();
    else if (!session.current && session.queue.length) void playNext(session);
    else if (session.player.state.status === AudioPlayerStatus.Playing) return { ok: true, message: "Playback is already running.", status: 200 };
    else return { ok: false, message: "There is no queued song to start.", status: 409 };
  } else if (action === "pause") {
    if (!session.player.pause()) return { ok: false, message: "Nothing is playing to pause.", status: 409 };
  } else if (action === "skip") {
    if (!session.current) return { ok: false, message: "Nothing is playing to skip.", status: 409 };
    session.skipRequested = true;
    session.player.stop(true);
  } else if (action === "stop") {
    endSession(session, "⏹️ Music session stopped by the session DJ.");
    return { ok: true, message: "Music stopped and the bot left the voice channel.", status: 200 };
  } else {
    return { ok: false, message: "Unknown music control.", status: 400 };
  }

  void updatePanel(session);
  return { ok: true, message: action === "skip" ? "Skipped the current track." : action === "pause" ? "Playback paused." : "Playback started or resumed.", status: 200 };
}

export async function handleMusicButton(interaction: ButtonInteraction): Promise<void> {
  const session = interaction.guildId ? sessions.get(interaction.guildId) : null;
  if (!session) {
    await interaction.reply({ content: "That music session has ended.", ephemeral: true });
    return;
  }
  const action = interaction.customId.slice("music:".length);
  if (action === "queue") {
    const lines = [session.current ? `▶️ **Now playing:** ${session.current.title}` : "Nothing is playing right now.", ...session.queue.slice(0, 10).map((track, index) => `${index + 1}. ${track.title} · <@${track.requesterId}>`)];
    if (session.queue.length > 10) lines.push(`…and ${session.queue.length - 10} more.`);
    await interaction.reply({ content: lines.join("\n"), ephemeral: true, allowedMentions: { parse: [] } });
    return;
  }
  const result = controlMusicSession(interaction.guildId!, interaction.user.id, action);
  await interaction.reply({ content: result.message, ephemeral: true, allowedMentions: { parse: [] } });
}

export function handleMusicVoiceStateUpdate(userId: string, oldChannelId: string | null, newChannelId: string | null): void {
  if (!oldChannelId || oldChannelId === newChannelId) return;
  for (const session of sessions.values()) {
    if (session.guild.members.me?.id === userId && session.voiceChannelId === oldChannelId) {
      endSession(session, "Music session ended because I was disconnected from the voice channel.");
    }
  }
}
