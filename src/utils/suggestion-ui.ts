import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from "discord.js";

export function suggestionEmbed(input: {
  title: string;
  description: string;
  authorId: string;
  status: string;
  upvotes: number;
  downvotes: number;
  reviewNote?: string | null;
}): EmbedBuilder {
  const statusLabel: Record<string, string> = {
    OPEN: "🟣 Under review",
    PLANNED: "🗓️ Planned",
    ACCEPTED: "✅ Accepted",
    DECLINED: "❌ Declined",
  };
  const embed = new EmbedBuilder()
    .setColor(input.status === "ACCEPTED" ? 0x4f9d79 : input.status === "DECLINED" ? 0xc85f6b : 0x858b96)
    .setTitle(input.title.slice(0, 256))
    .setDescription(input.description.slice(0, 4000))
    .addFields(
      { name: "Status", value: statusLabel[input.status] ?? "🟣 Under review", inline: true },
      { name: "Votes", value: `👍 ${input.upvotes}  ·  👎 ${input.downvotes}`, inline: true },
    )
    .setFooter({ text: `Suggestion by ${input.authorId}` })
    .setTimestamp();
  if (input.reviewNote) embed.addFields({ name: "Staff update", value: input.reviewNote.slice(0, 1000) });
  return embed;
}

export function suggestionButtons(): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId("suggestion:vote:up").setLabel("Support").setEmoji("👍").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId("suggestion:vote:down").setLabel("Oppose").setEmoji("👎").setStyle(ButtonStyle.Secondary),
  );
}

export function suggestionPanel(): {
  embeds: EmbedBuilder[];
  components: ActionRowBuilder<ButtonBuilder>[];
  allowedMentions: { parse: [] };
} {
  return {
    embeds: [new EmbedBuilder()
      .setColor(0x858b96)
      .setTitle("✨ Share an idea")
      .setDescription("Have an idea to improve the server? Send it to the staff team here.\n\nUse the button below to submit an idea. The community can vote, and staff will post updates as it is reviewed.")
      .setFooter({ text: "Greybox Sentinel • Suggestions" })],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId("suggestion:open").setLabel("Submit a suggestion").setEmoji("💡").setStyle(ButtonStyle.Primary),
    )],
    allowedMentions: { parse: [] },
  };
}
