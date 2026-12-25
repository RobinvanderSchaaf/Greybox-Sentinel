import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ChatInputCommandInteraction,
  EmbedBuilder,
  Message,
  SlashCommandBuilder,
} from "discord.js";
import { db } from "../prisma/db.js";
import { consumeRateLimit } from "../utils/rate-limit.js";

type TriviaQuestion = { q: string; a: string[]; correct: number };
type TriviaGame = {
  guildId: string;
  channelId: string;
  question: TriviaQuestion;
  answered: Set<string>;
  correctAnswers: number;
  totalAnswers: number;
  expiresAt: number;
  closed: boolean;
  message: Message | null;
};

const questions: TriviaQuestion[] = [
  { q: "Which planet is known as the Red Planet?", a: ["Venus", "Mars", "Jupiter", "Mercury"], correct: 1 },
  { q: "What is the largest ocean on Earth?", a: ["Atlantic", "Indian", "Pacific", "Arctic"], correct: 2 },
  { q: "How many sides does a hexagon have?", a: ["Five", "Six", "Seven", "Eight"], correct: 1 },
  { q: "Which animal is the largest mammal?", a: ["Blue whale", "Elephant", "Giraffe", "Orca"], correct: 0 },
  { q: "What is the chemical symbol for gold?", a: ["Ag", "Au", "Gd", "Go"], correct: 1 },
  { q: "How many pieces does each player start with in chess?", a: ["12", "14", "16", "18"], correct: 2 },
  { q: "Which country is home to the city of Kyoto?", a: ["China", "Japan", "South Korea", "Thailand"], correct: 1 },
  { q: "What is the closest star to Earth?", a: ["Sirius", "Proxima Centauri", "The Sun", "Alpha Centauri A"], correct: 2 },
  { q: "Which element has the chemical symbol Fe?", a: ["Fluorine", "Iron", "Francium", "Fermium"], correct: 1 },
  { q: "How many hearts does an octopus have?", a: ["One", "Two", "Three", "Four"], correct: 2 },
  { q: "What is the capital of Canada?", a: ["Toronto", "Vancouver", "Ottawa", "Montreal"], correct: 2 },
  { q: "Which language runs in a standard web browser?", a: ["Java", "C#", "JavaScript", "Ruby"], correct: 2 },
  { q: "What is the largest planet in our solar system?", a: ["Saturn", "Jupiter", "Neptune", "Earth"], correct: 1 },
  { q: "In Minecraft, which material is needed to craft a beacon?", a: ["Netherite", "Obsidian", "Glass", "Prismarine"], correct: 1 },
  { q: "What is the square root of 144?", a: ["10", "11", "12", "14"], correct: 2 },
  { q: "Which instrument has keys, pedals, and strings?", a: ["Harp", "Piano", "Accordion", "Organ"], correct: 1 },
];

const games = new Map<string, TriviaGame>();
const ROUND_DURATION_MS = 60_000;
const GAME_TTL_MS = 30 * 60_000;
const MAX_ACTIVE_GAMES_PER_GUILD = 10;

export const data = new SlashCommandBuilder()
  .setName("trivia")
  .setDescription("Play interactive trivia and check the server leaderboard.")
  .addSubcommand((subcommand) => subcommand.setName("start").setDescription("Start a 60-second trivia round."))
  .addSubcommand((subcommand) => subcommand.setName("leaderboard").setDescription("Show the top trivia players in this server."));

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "Trivia can only be played inside a server.", ephemeral: true });
    return;
  }

  if (interaction.options.getSubcommand() === "leaderboard") {
    try {
      const records = await db.orm.public.TriviaScore.where({ guildId: interaction.guild.id }).all();
      const ranked = [...records].sort((a, b) => b.points - a.points || a.userId.localeCompare(b.userId)).slice(0, 10);
      await interaction.reply({
        content: ranked.length
          ? `🧠 **Trivia leaderboard**\n${ranked.map((record, index) => `**${index + 1}.** <@${record.userId}> — **${record.points}** point${record.points === 1 ? "" : "s"}`).join("\n")}`
          : "No trivia scores yet. Start a round with `/trivia start`!",
        allowedMentions: { parse: [] },
      });
    } catch (error) {
      console.error("Trivia leaderboard could not load:", error instanceof Error ? error.message : "Unknown error");
      await interaction.reply({ content: "The trivia leaderboard is unavailable. Apply migrations/20261128_music_trivia.sql and try again.", ephemeral: true });
    }
    return;
  }

  if (!interaction.channel?.isSendable()) {
    await interaction.reply({ content: "Use trivia in a server text channel.", ephemeral: true });
    return;
  }
  const rate = consumeRateLimit(`trivia:start:${interaction.guild.id}:${interaction.user.id}`, 3, 60_000);
  if (!rate.allowed) {
    await interaction.reply({ content: "You have started trivia rounds too quickly. Try again in a minute.", ephemeral: true });
    return;
  }
  const activeGames = [...games.values()].filter((game) => game.guildId === interaction.guild!.id && !game.closed).length;
  if (activeGames >= MAX_ACTIVE_GAMES_PER_GUILD) {
    await interaction.reply({ content: "There are already several trivia rounds running. Try again after one finishes.", ephemeral: true });
    return;
  }

  const question = questions[Math.floor(Math.random() * questions.length)]!;
  const id = crypto.randomUUID();
  const game: TriviaGame = {
    guildId: interaction.guild.id,
    channelId: interaction.channelId,
    question,
    answered: new Set(),
    correctAnswers: 0,
    totalAnswers: 0,
    expiresAt: Date.now() + ROUND_DURATION_MS,
    closed: false,
    message: null,
  };
  games.set(id, game);
  await interaction.reply({ embeds: [createTriviaEmbed(game)], components: [createTriviaButtons(id, game)], allowedMentions: { parse: [] } });
  game.message = await interaction.fetchReply();
  setTimeout(() => void closeGame(id), ROUND_DURATION_MS).unref();
  setTimeout(() => games.delete(id), GAME_TTL_MS).unref();
}

function createTriviaEmbed(game: TriviaGame): EmbedBuilder {
  const description = game.closed
    ? `${game.question.q}\n\n**Answer:** ${game.question.a[game.question.correct]}\n\n✅ **${game.correctAnswers}** correct · 👥 **${game.totalAnswers}** answered`
    : `${game.question.q}\n\n✅ **${game.correctAnswers}** correct · 👥 **${game.totalAnswers}** answered\n⏳ Closes <t:${Math.floor(game.expiresAt / 1000)}:R>`;
  return new EmbedBuilder()
    .setColor(game.closed ? 0x64748b : 0x858b96)
    .setTitle(game.closed ? "🧠 Trivia round finished" : "🧠 Greybox Sentinel Trivia")
    .setDescription(description)
    .setFooter({ text: game.closed ? "Correct answers earn one Trivia Point." : "Choose one answer · one attempt per round · correct answers earn one point." });
}

function createTriviaButtons(id: string, game: TriviaGame): ActionRowBuilder<ButtonBuilder> {
  const row = new ActionRowBuilder<ButtonBuilder>();
  game.question.a.forEach((answer, index) => row.addComponents(
    new ButtonBuilder()
      .setCustomId(`trivia:${id}:${index}`)
      .setLabel(answer)
      .setStyle(index === game.question.correct && game.closed ? ButtonStyle.Success : ButtonStyle.Secondary)
      .setDisabled(game.closed),
  ));
  return row;
}

async function addTriviaPoint(guildId: string, userId: string): Promise<void> {
  await db.runtime().execute(db.raw.sql`
    INSERT INTO "public"."TriviaScore" ("id", "guildId", "userId", "points", "createdAt", "updatedAt")
    VALUES (${crypto.randomUUID()}, ${guildId}, ${userId}, 1, NOW(), NOW())
    ON CONFLICT ("guildId", "userId") DO UPDATE
    SET "points" = "TriviaScore"."points" + 1, "updatedAt" = NOW()
  `.affectedCount().build());
}

async function closeGame(id: string): Promise<void> {
  const game = games.get(id);
  if (!game || game.closed) return;
  game.closed = true;
  if (game.message) {
    await game.message.edit({ embeds: [createTriviaEmbed(game)], components: [createTriviaButtons(id, game)], allowedMentions: { parse: [] } }).catch(() => undefined);
  }
}

export async function handleTriviaButton(interaction: ButtonInteraction): Promise<void> {
  const [, id, rawIndex] = interaction.customId.split(":");
  const game = games.get(id);
  const choice = Number(rawIndex);
  if (!game || game.expiresAt <= Date.now() || game.closed || !Number.isInteger(choice) || choice < 0 || choice >= game.question.a.length) {
    await interaction.reply({ content: "This trivia round has ended.", ephemeral: true });
    return;
  }
  if (interaction.guildId !== game.guildId || interaction.channelId !== game.channelId) {
    await interaction.reply({ content: "This trivia round can only be answered where it was posted.", ephemeral: true });
    return;
  }
  if (game.answered.has(interaction.user.id)) {
    await interaction.reply({ content: "You already answered this round.", ephemeral: true });
    return;
  }

  game.answered.add(interaction.user.id);
  game.totalAnswers++;
  const correct = choice === game.question.correct;
  if (correct) {
    try {
      await addTriviaPoint(game.guildId, interaction.user.id);
      game.correctAnswers++;
    } catch (error) {
      game.answered.delete(interaction.user.id);
      game.totalAnswers--;
      console.error("Trivia point could not be saved:", error instanceof Error ? error.message : "Unknown error");
      await interaction.reply({ content: "I couldn't save your trivia point. Please try your answer again.", ephemeral: true });
      return;
    }
  }

  await interaction.reply({ content: correct ? "✅ Correct! You earned one Trivia Point." : "❌ Not quite. You can try another trivia round soon.", ephemeral: true });
  await interaction.message.edit({ embeds: [createTriviaEmbed(game)], components: [createTriviaButtons(id, game)], allowedMentions: { parse: [] } }).catch(() => undefined);
}
