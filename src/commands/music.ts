import { ChatInputCommandInteraction, SlashCommandBuilder } from "discord.js";
import { handleMusicCommand } from "../utils/music.js";

export const data = new SlashCommandBuilder()
  .setName("music")
  .setDescription("Start and control music in a voice channel.")
  .addSubcommand((command) => command.setName("start").setDescription("Start or resume a music session in your voice channel."))
  .addSubcommand((command) => command.setName("skip").setDescription("Skip the current track (session DJ only)."))
  .addSubcommand((command) => command.setName("stop").setDescription("Stop music and disconnect (session DJ only)."))
  .addSubcommand((command) => command.setName("pause").setDescription("Pause playback (session DJ only)."))
  .addSubcommand((command) => command.setName("resume").setDescription("Resume playback (session DJ only)."))
  .addSubcommand((command) => command.setName("queue").setDescription("Show the current track and queue."))
  .addSubcommand((command) => command.setName("add").setDescription("Add one song by name or supported link.")
    .addStringOption((option) => option.setName("song").setDescription("Song name or YouTube, SoundCloud, or direct audio link").setMinLength(2).setMaxLength(500).setRequired(true)))
  .addSubcommand((command) => command.setName("remove").setDescription("Remove your upcoming song (or any song as the DJ).")
    .addIntegerOption((option) => option.setName("position").setDescription("Position shown by /music queue").setMinValue(1).setMaxValue(50).setRequired(true)))
  .addSubcommand((command) => command.setName("shuffle").setDescription("Shuffle upcoming songs (session DJ only)."))
  .addSubcommand((command) => command.setName("clear").setDescription("Clear upcoming songs while the current song keeps playing (session DJ only)."))
  .addSubcommand((command) => command
    .setName("random")
    .setDescription("Find a popular song by genre and add it to the queue.")
    .addStringOption((option) => option.setName("genre").setDescription("Genre, like rock, jazz, phonk, or lofi").setMinLength(2).setMaxLength(40).setRequired(true)))
  .addSubcommand((command) => command
    .setName("random-queue")
    .setDescription("Shuffle and queue up to 20 songs found for a genre.")
    .addStringOption((option) => option.setName("genre").setDescription("Genre, like rock, jazz, phonk, or lofi").setMinLength(2).setMaxLength(40).setRequired(true)));

export async function execute(_interaction: ChatInputCommandInteraction): Promise<void> {
  await handleMusicCommand(_interaction);
}
