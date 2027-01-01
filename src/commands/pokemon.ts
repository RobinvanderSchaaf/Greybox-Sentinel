import { randomBytes } from "node:crypto";
import { PNG } from "pngjs";
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ChannelType,
  ChatInputCommandInteraction,
  EmbedBuilder,
  Message,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import { consumeRateLimit } from "../utils/rate-limit.js";
import { db } from "../prisma/db.js";
import { getOrCreateGuildConfig, updateGuildConfig } from "../utils/guild-config.js";

type PokemonEntry = { name: string; url: string };
type PokemonResponse = {
  name?: string;
  sprites?: { other?: { "official-artwork"?: { front_default?: string | null } } };
};
type PokemonSpeciesResponse = { varieties?: Array<{ is_default: boolean; pokemon: { url: string } }> };
type PokemonGame = {
  id: string;
  channelId: string;
  answer: PokemonEntry;
  options: PokemonEntry[];
  originalArtwork: Buffer;
  guesses: Set<string>;
  message: Message;
  timer: NodeJS.Timeout;
  finished: boolean;
};

const ROUND_MS = 45_000;
const MAX_ARTWORK_BYTES = 8 * 1024 * 1024;
let catalogPromise: Promise<PokemonEntry[]> | null = null;
const games = new Map<string, PokemonGame>();
const activeChannels = new Map<string, string>();
const startingChannels = new Set<string>();
const scheduleTimers = new Map<string, NodeJS.Timeout>();

export const data = new SlashCommandBuilder()
  .setName("pokemon")
  .setDescription("Play Who's That Pokémon? and view the server leaderboard.")
  .addSubcommand((subcommand) => subcommand.setName("start").setDescription("Start a guessing round."))
  .addSubcommand((subcommand) => subcommand.setName("leaderboard").setDescription("Show the top correct guessers in this server."))
  .addSubcommand((subcommand) => subcommand
    .setName("schedule")
    .setDescription("Post Pokémon rounds on a repeating schedule.")
    .addChannelOption((option) => option.setName("channel").setDescription("Text channel for automatic rounds.").addChannelTypes(ChannelType.GuildText).setRequired(true))
    .addIntegerOption((option) => option.setName("interval").setDescription("Time between rounds.").setRequired(true).addChoices(
      { name: "Every 20 minutes", value: 20 },
      { name: "Every 30 minutes", value: 30 },
    )))
  .addSubcommand((subcommand) => subcommand.setName("stop").setDescription("Stop automatic Pokémon rounds."));

function prettyName(name: string): string {
  const special: Record<string, string> = {
    "mr-mime": "Mr. Mime",
    "mime-jr": "Mime Jr.",
    "farfetchd": "Farfetch’d",
    "nidoran-f": "Nidoran♀",
    "nidoran-m": "Nidoran♂",
  };
  return special[name] ?? name.split("-").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ");
}

async function getCatalog(): Promise<PokemonEntry[]> {
  if (!catalogPromise) {
    catalogPromise = (async () => {
      const countResponse = await fetch("https://pokeapi.co/api/v2/pokemon-species?limit=1", { signal: AbortSignal.timeout(8000) });
      if (!countResponse.ok) throw new Error(`PokéAPI responded with ${countResponse.status}.`);
      const countPayload = await countResponse.json() as { count?: number };
      if (!Number.isInteger(countPayload.count) || (countPayload.count ?? 0) < 151) throw new Error("PokéAPI returned an invalid Pokémon species count.");
      const response = await fetch(`https://pokeapi.co/api/v2/pokemon-species?limit=${countPayload.count}&offset=0`, { signal: AbortSignal.timeout(12000) });
      if (!response.ok) throw new Error(`PokéAPI responded with ${response.status}.`);
      const payload = await response.json() as { results?: PokemonEntry[] };
      if (!Array.isArray(payload.results) || payload.results.length !== countPayload.count) throw new Error("PokéAPI returned an incomplete Pokémon list.");
      return payload.results;
    })().catch((error) => {
      catalogPromise = null;
      throw error;
    });
  }
  return catalogPromise;
}

async function getPokemonArtwork(entry: PokemonEntry): Promise<{ name: string; artwork: Buffer; silhouette: Buffer }> {
  const speciesUrl = new URL(entry.url);
  if (speciesUrl.protocol !== "https:" || speciesUrl.hostname !== "pokeapi.co") throw new Error("PokéAPI returned an unexpected Pokémon link.");
  const speciesResponse = await fetch(speciesUrl, { redirect: "error", signal: AbortSignal.timeout(8000) });
  if (!speciesResponse.ok) throw new Error(`PokéAPI could not load ${entry.name}.`);
  const species = await speciesResponse.json() as PokemonSpeciesResponse;
  const defaultPokemonUrl = species.varieties?.find((variety) => variety.is_default)?.pokemon.url;
  if (!defaultPokemonUrl) throw new Error(`PokéAPI did not provide the default form for ${entry.name}.`);
  const pokemonUrl = new URL(defaultPokemonUrl);
  if (pokemonUrl.protocol !== "https:" || pokemonUrl.hostname !== "pokeapi.co") throw new Error("PokéAPI returned an unexpected Pokémon link.");
  const response = await fetch(pokemonUrl, { redirect: "error", signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`PokéAPI could not load ${entry.name}.`);
  const pokemon = await response.json() as PokemonResponse;
  const imageUrl = pokemon.sprites?.other?.["official-artwork"]?.front_default;
  if (!imageUrl) throw new Error("PokéAPI did not provide official artwork for this Pokémon.");
  const artworkUrl = new URL(imageUrl);
  if (artworkUrl.protocol !== "https:" || artworkUrl.hostname !== "raw.githubusercontent.com") throw new Error("PokéAPI returned an unexpected artwork link.");
  const imageResponse = await fetch(artworkUrl, { redirect: "error", signal: AbortSignal.timeout(8000) });
  if (!imageResponse.ok) throw new Error("The Pokémon artwork could not be downloaded.");
  if (Number(imageResponse.headers.get("content-length")) > MAX_ARTWORK_BYTES) throw new Error("The Pokémon artwork file is too large.");
  if (!imageResponse.headers.get("content-type")?.toLowerCase().startsWith("image/")) throw new Error("The Pokémon artwork response was not an image.");
  const artwork = Buffer.from(await imageResponse.arrayBuffer());
  if (!artwork.length || artwork.length > MAX_ARTWORK_BYTES) throw new Error("The Pokémon artwork file was not valid.");
  const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (artwork.length < 24 || !artwork.subarray(0, 8).equals(pngSignature)) throw new Error("The Pokémon artwork was not a PNG image.");
  const width = artwork.readUInt32BE(16);
  const height = artwork.readUInt32BE(20);
  if (!width || !height || width * height > 4_000_000) throw new Error("The Pokémon artwork dimensions are not supported.");
  const decoded = PNG.sync.read(artwork);
  for (let pixel = 0; pixel < decoded.data.length; pixel += 4) {
    decoded.data[pixel] = 18;
    decoded.data[pixel + 1] = 20;
    decoded.data[pixel + 2] = 25;
  }
  const silhouette = PNG.sync.write(decoded);
  return { name: pokemon.name ?? entry.name, artwork, silhouette };
}

function chooseOptions(catalog: PokemonEntry[], answer: PokemonEntry): PokemonEntry[] {
  const pool = catalog.filter((entry) => entry.name !== answer.name);
  for (let index = pool.length - 1; index > 0; index--) {
    const target = Math.floor(Math.random() * (index + 1));
    [pool[index], pool[target]] = [pool[target]!, pool[index]!];
  }
  const options = [...pool.slice(0, 3), answer];
  for (let index = options.length - 1; index > 0; index--) {
    const target = Math.floor(Math.random() * (index + 1));
    [options[index], options[target]] = [options[target]!, options[index]!];
  }
  return options;
}

function roundEmbed(seconds = 45): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(0x273142)
    .setTitle("Who's That Pokémon?")
    .setDescription(`Pick the Pokémon shown in silhouette. Everyone gets one guess.\n\n⏱️ The round ends in **${seconds} seconds**.`)
    .setImage("attachment://pokemon-silhouette.png")
    .setFooter({ text: "Pokémon data from PokéAPI · All generations" });
}

function makeButtons(gameId: string, options: PokemonEntry[]) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    options.map((entry, index) => new ButtonBuilder()
      .setCustomId(`pokemon:${gameId}:${index}`)
      .setLabel(prettyName(entry.name))
      .setStyle(ButtonStyle.Secondary)),
  );
}

async function revealGame(game: PokemonGame): Promise<void> {
  const embed = new EmbedBuilder()
    .setColor(0x64748b)
    .setTitle("Time's up!")
    .setDescription(`The Pokémon was **${prettyName(game.answer.name)}**.`)
    .setImage("attachment://pokemon-reveal.png")
    .setFooter({ text: "Pokémon data from PokéAPI · All generations" });
  try {
    await game.message.edit({
      content: "The round has ended.",
      embeds: [embed],
      components: [],
      attachments: [],
      files: [new AttachmentBuilder(game.originalArtwork, { name: "pokemon-reveal.png" })],
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    console.error("Could not reveal the Pokémon game answer:", error instanceof Error ? error.message : "Unknown error");
  }
}

async function finishGame(game: PokemonGame): Promise<void> {
  if (game.finished) return;
  game.finished = true;
  clearTimeout(game.timer);
  games.delete(game.id);
  if (activeChannels.get(game.channelId) === game.id) activeChannels.delete(game.channelId);
  await revealGame(game);
}

type RoundPayload = {
  embeds: EmbedBuilder[];
  components: ActionRowBuilder<ButtonBuilder>[];
  files: AttachmentBuilder[];
};

async function startRound(channelId: string, publish: (payload: RoundPayload) => Promise<Message>): Promise<boolean> {
  if (activeChannels.has(channelId) || startingChannels.has(channelId)) return false;
  startingChannels.add(channelId);
  try {
    const catalog = await getCatalog();
    const answerEntry = catalog[Math.floor(Math.random() * catalog.length)]!;
    const pokemon = await getPokemonArtwork(answerEntry);
    const gameId = randomBytes(5).toString("hex");
    const options = chooseOptions(catalog, answerEntry);
    const message = await publish({
      embeds: [roundEmbed()],
      components: [makeButtons(gameId, options)],
      files: [new AttachmentBuilder(pokemon.silhouette, { name: "pokemon-silhouette.png" })],
    });
    const game: PokemonGame = {
      id: gameId,
      channelId,
      answer: answerEntry,
      options,
      originalArtwork: pokemon.artwork,
      guesses: new Set(),
      message,
      timer: setTimeout(() => { void finishGame(game); }, ROUND_MS),
      finished: false,
    };
    game.timer.unref();
    games.set(gameId, game);
    activeChannels.set(channelId, gameId);
    return true;
  } finally {
    startingChannels.delete(channelId);
  }
}

async function postScheduledRound(client: import("discord.js").Client, guildId: string): Promise<void> {
  const guild = client.guilds.cache.get(guildId) ?? await client.guilds.fetch(guildId).catch(() => null);
  const config = await getOrCreateGuildConfig(guildId);
  if (!guild || !config.pokemonScheduleEnabled || !config.pokemonChannelId) return;
  const channel = await guild.channels.fetch(config.pokemonChannelId).catch(() => null);
  if (!channel?.isSendable()) {
    console.error(`Automatic Pokémon round skipped for ${guild.name}: configured channel is missing or not sendable.`);
    return;
  }
  const started = await startRound(channel.id, (payload) => channel.send(payload));
  if (!started) console.log(`Automatic Pokémon round skipped in ${guild.name}: a round is already active in the configured channel.`);
}

export function refreshPokemonSchedule(client: import("discord.js").Client, guildId: string): void {
  const previous = scheduleTimers.get(guildId);
  if (previous) clearTimeout(previous);
  scheduleTimers.delete(guildId);
  void (async () => {
    try {
      const config = await getOrCreateGuildConfig(guildId);
      if (!config.pokemonScheduleEnabled || !config.pokemonChannelId) return;
      const intervalMinutes = config.pokemonIntervalMinutes === 20 ? 20 : 30;
      const timer = setTimeout(async () => {
        scheduleTimers.delete(guildId);
        try {
          await postScheduledRound(client, guildId);
        } catch (error) {
          console.error(`Automatic Pokémon round failed in guild ${guildId}:`, error instanceof Error ? error.message : "Unknown error");
        } finally {
          refreshPokemonSchedule(client, guildId);
        }
      }, intervalMinutes * 60_000);
      timer.unref();
      scheduleTimers.set(guildId, timer);
    } catch (error) {
      console.error(`Could not restore Pokémon schedule for guild ${guildId}:`, error instanceof Error ? error.message : "Unknown error");
    }
  })();
}

export function startPokemonScheduler(client: import("discord.js").Client): void {
  for (const guild of client.guilds.cache.values()) refreshPokemonSchedule(client, guild.id);
}

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.inGuild() || !interaction.guildId || !interaction.channelId) {
    await interaction.reply({ content: "Start a Pokémon round inside a server channel.", ephemeral: true });
    return;
  }
  const subcommand = interaction.options.getSubcommand();
  if (subcommand === "schedule" || subcommand === "stop") {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({ content: "You need Manage Server to change the Pokémon schedule.", ephemeral: true });
      return;
    }
    await getOrCreateGuildConfig(interaction.guildId);
    if (subcommand === "stop") {
      await updateGuildConfig(interaction.guildId, { pokemonScheduleEnabled: false });
      refreshPokemonSchedule(interaction.client, interaction.guildId);
      await interaction.reply({ content: "Automatic Pokémon rounds are stopped.", ephemeral: true });
      return;
    }
    const channel = interaction.options.getChannel("channel", true);
    const intervalMinutes = interaction.options.getInteger("interval", true);
    await updateGuildConfig(interaction.guildId, {
      pokemonScheduleEnabled: true,
      pokemonChannelId: channel.id,
      pokemonIntervalMinutes: intervalMinutes,
    });
    refreshPokemonSchedule(interaction.client, interaction.guildId);
    await interaction.reply({ content: `Automatic Pokémon rounds will post in <#${channel.id}> every **${intervalMinutes} minutes**. The first round will start after that interval.`, ephemeral: true });
    return;
  }
  if (subcommand === "leaderboard") {
    try {
      const records = await db.orm.public.PokemonScore.where({ guildId: interaction.guildId }).all();
      const ranked = [...records].sort((a, b) => b.correctGuesses - a.correctGuesses || a.userId.localeCompare(b.userId)).slice(0, 10);
      await interaction.reply({
        content: ranked.length
          ? `🏆 **Who's That Pokémon? leaderboard**\n${ranked.map((record, index) => `**${index + 1}.** <@${record.userId}> — **${record.correctGuesses}** correct guess${record.correctGuesses === 1 ? "" : "es"}`).join("\n")}`
          : "No correct guesses yet. Start a round with `/pokemon start`!",
        allowedMentions: { parse: [] },
      });
    } catch (error) {
      console.error("Pokémon leaderboard could not load:", error instanceof Error ? error.message : "Unknown error");
      await interaction.reply({ content: "The Pokémon leaderboard is unavailable. Apply the database update, then try again.", ephemeral: true });
    }
    return;
  }
  if (activeChannels.has(interaction.channelId) || startingChannels.has(interaction.channelId)) {
    await interaction.reply({ content: "There’s already a Pokémon round running in this channel.", ephemeral: true });
    return;
  }
  const rate = consumeRateLimit(`pokemon:${interaction.guildId}:${interaction.channelId}`, 1, 10_000);
  if (!rate.allowed) {
    await interaction.reply({ content: "Give the last round a moment before starting another one.", ephemeral: true });
    return;
  }

  await interaction.deferReply();
  try {
    const started = await startRound(interaction.channelId, (payload) => interaction.editReply(payload));
    if (!started) await interaction.editReply("There’s already a Pokémon round running in this channel.");
  } catch (error) {
    console.error("Could not start Pokémon guessing round:", error instanceof Error ? error.message : "Unknown error");
    await interaction.editReply("I couldn't load a Pokémon round right now. Please try again in a moment.");
  }
}

export async function handleButton(interaction: ButtonInteraction): Promise<void> {
  const guildId = interaction.guildId;
  const [, gameId, choiceText] = interaction.customId.split(":");
  const game = gameId ? games.get(gameId) : undefined;
  if (!game || game.finished) {
    await interaction.deferUpdate();
    return;
  }
  if (interaction.channelId !== game.channelId) {
    await interaction.deferUpdate();
    return;
  }
  if (game.guesses.has(interaction.user.id)) {
    await interaction.reply({ content: "You’ve already used your guess for this round.", ephemeral: true });
    return;
  }
  game.guesses.add(interaction.user.id);
  const choice = Number(choiceText);
  const selected = Number.isInteger(choice) ? game.options[choice] : undefined;
  if (selected?.name === game.answer.name) {
    if (!guildId || game.finished) {
      await interaction.deferUpdate();
      return;
    }
    await interaction.deferReply({ ephemeral: true });
    let scoreText = "Your score was not saved this time.";
    try {
      const updated = await db.runtime().execute(db.raw.sql`
        INSERT INTO "public"."PokemonScore" ("id", "guildId", "userId", "correctGuesses", "createdAt", "updatedAt")
        VALUES (${randomBytes(16).toString("hex")}, ${guildId}, ${interaction.user.id}, 1, NOW(), NOW())
        ON CONFLICT ("guildId", "userId") DO UPDATE
        SET "correctGuesses" = "PokemonScore"."correctGuesses" + 1, "updatedAt" = NOW()
      `.affectedCount().build());
      scoreText = updated.affectedRows ? "Your score was added to the leaderboard." : "Your score was not saved this time.";
    } catch (error) {
      console.error("Pokémon score could not be saved:", error instanceof Error ? error.message : "Unknown error");
    }
    await interaction.editReply(`✅ Correct! It was **${prettyName(game.answer.name)}**. ${scoreText}`);
    return;
  }
  await interaction.reply({ content: "❌ Wrong guess. That was your one guess for this round.", ephemeral: true });
}
