import { ChatInputCommandInteraction, EmbedBuilder, SlashCommandBuilder } from "discord.js";
import { consumeRateLimit } from "../utils/rate-limit.js";

type GiphyRandomResponse = {
  data?: {
    title?: string;
    url?: string;
    images?: {
      fixed_height?: { url?: string };
      original?: { url?: string };
    };
  };
  meta?: { status?: number; msg?: string };
};

export const data = new SlashCommandBuilder()
  .setName("gif")
  .setDescription("Post a random GIF, or a random GIF matching a phrase.")
  .addStringOption((option) => option.setName("search").setDescription("Optional theme for the GIF.").setMaxLength(100));

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  const rate = consumeRateLimit(`gif:${interaction.guildId ?? "dm"}:${interaction.user.id}`, 1, 5 * 60_000);
  if (!rate.allowed) {
    const minutes = Math.max(1, Math.ceil(rate.retryAfterMs / 60_000));
    await interaction.reply({ content: `You can summon another GIF in **${minutes} minute${minutes === 1 ? "" : "s"}**.`, ephemeral: true });
    return;
  }

  const apiKey = process.env.GIPHY_API_KEY?.trim();
  if (!apiKey) {
    await interaction.reply({ content: "GIFs are not configured yet. Add a GIPHY_API_KEY to the bot's .env file and restart it.", ephemeral: true });
    return;
  }

  const query = interaction.options.getString("search")?.trim();
  await interaction.deferReply();
  try {
    const endpoint = new URL("https://api.giphy.com/v1/gifs/random");
    endpoint.searchParams.set("api_key", apiKey);
    endpoint.searchParams.set("rating", "g");
    if (query) endpoint.searchParams.set("tag", query);

    const response = await fetch(endpoint, { signal: AbortSignal.timeout(8_000) });
    const payload = await response.json().catch(() => null) as GiphyRandomResponse | null;
    const imageUrl = payload?.data?.images?.fixed_height?.url ?? payload?.data?.images?.original?.url;
    if (!response.ok || !payload || !imageUrl || !/^https:\/\//i.test(imageUrl)) {
      console.error(`GIPHY random GIF request failed with status ${response.status}.`);
      await interaction.editReply("GIPHY couldn't find a GIF right now. Try again in a moment.");
      return;
    }

    const embed = new EmbedBuilder()
      .setColor(0x8b5cf6)
      .setTitle(query ? `🎞️ ${query}` : "🎞️ Random GIF")
      .setURL(typeof payload.data?.url === "string" ? payload.data.url : "https://giphy.com")
      .setImage(imageUrl)
      .setFooter({ text: "Powered by GIPHY" });
    await interaction.editReply({ embeds: [embed] });
  } catch (error) {
    console.error("GIPHY request failed:", error instanceof Error ? error.message : "Unknown error");
    await interaction.editReply("I couldn't reach GIPHY right now. Try again in a moment.");
  }
}
