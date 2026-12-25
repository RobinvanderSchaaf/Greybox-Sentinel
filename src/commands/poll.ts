import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonInteraction,
    ButtonStyle,
    ChatInputCommandInteraction,
    EmbedBuilder,
    SlashCommandBuilder,
} from "discord.js";
import { consumeRateLimit } from "../utils/rate-limit.js";

type PollData = {
    guildId: string;
    channelId: string;
    question: string;
    options: string[];
    votes: Map<string, number>;
    createdAt: number;
    endsAt: number | null;
    closed: boolean;
};

export const activePolls = new Map<string, PollData>();

const emojis = ["🟣", "🔵", "🟢", "🟡"];
const POLL_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ACTIVE_POLLS = 500;

export const data = new SlashCommandBuilder()
    .setName("poll")
    .setDescription("Create a community poll.")
    .addStringOption((option) =>
        option
            .setName("question")
            .setDescription("What do you want to ask?")
            .setRequired(true)
            .setMaxLength(256)
    )
    .addStringOption((option) =>
        option
            .setName("option1")
            .setDescription("First option")
            .setRequired(true)
            .setMaxLength(80)
    )
    .addStringOption((option) =>
        option
            .setName("option2")
            .setDescription("Second option")
            .setRequired(true)
            .setMaxLength(80)
    )
    .addStringOption((option) =>
        option
            .setName("option3")
            .setDescription("Third option")
            .setRequired(false)
            .setMaxLength(80)
    )
    .addStringOption((option) =>
        option
            .setName("option4")
            .setDescription("Fourth option")
            .setRequired(false)
            .setMaxLength(80)
    )
    .addIntegerOption((option) => option.setName("duration-minutes").setDescription("Close voting and publish final results after this many minutes (optional).").setMinValue(1).setMaxValue(10080));

export async function execute(
    interaction: ChatInputCommandInteraction
) {
    if (!interaction.guild) {
        await interaction.reply({
            content: "❌ Polls can only be created inside the server.",
            ephemeral: true,
        });
        return;
    }

    const rate = consumeRateLimit(
        `poll:create:${interaction.guild.id}:${interaction.user.id}`,
        5,
        10 * 60 * 1000
    );

    if (!rate.allowed) {
        await interaction.reply({
            content: "⏳ You're creating polls too quickly. Try again later.",
            ephemeral: true,
        });
        return;
    }

    const question = interaction.options
        .getString("question", true)
        .trim();

    const options = [
        interaction.options.getString("option1", true),
        interaction.options.getString("option2", true),
        interaction.options.getString("option3"),
        interaction.options.getString("option4"),
    ]
        .filter((option): option is string => Boolean(option))
        .map((option) => option.trim());

    const normalizedOptions = options.map((option) =>
        option.toLocaleLowerCase()
    );

    if (new Set(normalizedOptions).size !== options.length) {
        await interaction.reply({
            content: "❌ Poll options must be unique.",
            ephemeral: true,
        });
        return;
    }

    if (activePolls.size >= MAX_ACTIVE_POLLS) {
        cleanupExpiredPolls();

        if (activePolls.size >= MAX_ACTIVE_POLLS) {
            await interaction.reply({
                content: "❌ Too many active polls right now. Try again later.",
                ephemeral: true,
            });
            return;
        }
    }

    const pollId = `${interaction.id}-${Date.now()}`;

    const durationMinutes = interaction.options.getInteger("duration-minutes");
    activePolls.set(pollId, {
        guildId: interaction.guild.id,
        channelId: interaction.channelId,
        question,
        options,
        votes: new Map(),
        createdAt: Date.now(),
        endsAt: durationMinutes ? Date.now() + durationMinutes * 60_000 : null,
        closed: false,
    });

    await interaction.reply({
        embeds: [createPollEmbed(pollId)],
        components: [createPollButtons(pollId)],
        allowedMentions: { parse: [] },
    });
    if (durationMinutes) {
        const message = await interaction.fetchReply();
        setTimeout(() => {
            const poll = activePolls.get(pollId);
            if (!poll || poll.closed) return;
            poll.closed = true;
            void message.edit({ embeds: [createPollEmbed(pollId)], components: [createPollButtons(pollId)] }).catch(() => undefined);
        }, durationMinutes * 60_000).unref();
    }
}

function cleanupExpiredPolls(): void {
    const cutoff = Date.now() - POLL_TTL_MS;

    for (const [pollId, poll] of activePolls) {
        if (poll.createdAt < cutoff) {
            activePolls.delete(pollId);
        }
    }
}

function createPollEmbed(pollId: string): EmbedBuilder {
    const poll = activePolls.get(pollId);

    if (!poll) {
        return new EmbedBuilder()
            .setColor(0xc85f6b)
            .setTitle("❌ Poll unavailable")
            .setDescription("This poll is no longer available.");
    }

    const counts = poll.options.map((_, index) => {
        let count = 0;

        for (const vote of poll.votes.values()) {
            if (vote === index) {
                count++;
            }
        }

        return count;
    });

    const totalVotes = counts.reduce((sum, count) => sum + count, 0);

    const description = poll.options
        .map(
            (option, index) =>
                `${emojis[index]} **${option}** — **${counts[index]}**`
        )
        .join("\n");

    return new EmbedBuilder()
        .setColor(0x858b96)
        .setTitle("📊 GREYBOX POLL")
        .setDescription(
            `**${poll.question}**\n\n${description}\n\n` +
            `🗳️ **${totalVotes}** total vote${totalVotes === 1 ? "" : "s"}${poll.endsAt ? `\n${poll.closed ? "🔒 Poll closed" : `⏳ Closes <t:${Math.floor(poll.endsAt / 1000)}:R>`}` : ""}`
        )
        .setFooter({
            text: poll.closed ? "Greybox Sentinel • Poll closed; results are final" : "Greybox Sentinel • Click a button to vote",
        })
        .setTimestamp();
}

function createPollButtons(
    pollId: string
): ActionRowBuilder<ButtonBuilder> {
    const row = new ActionRowBuilder<ButtonBuilder>();
    const poll = activePolls.get(pollId);

    if (!poll) {
        return row;
    }

    poll.options.forEach((option, index) => {
        row.addComponents(
            new ButtonBuilder()
                .setCustomId(`poll:${pollId}:${index}`)
                .setLabel(option.slice(0, 80))
                .setEmoji(emojis[index])
                .setStyle(ButtonStyle.Secondary)
                .setDisabled(poll.closed)
        );
    });

    return row;
}

export async function handlePollButton(
    interaction: ButtonInteraction
): Promise<void> {
    const rate = consumeRateLimit(
        `poll:vote:${interaction.user.id}`,
        30,
        60 * 1000
    );

    if (!rate.allowed) {
        await interaction.reply({
            content: "⏳ You're voting too quickly. Try again in a moment.",
            ephemeral: true,
        });
        return;
    }

    const parts = interaction.customId.split(":");

    if (parts.length !== 3 || parts[0] !== "poll") {
        return;
    }

    const pollId = parts[1];
    const optionIndex = Number(parts[2]);
    const poll = activePolls.get(pollId);

    if (
        !poll ||
        !Number.isInteger(optionIndex) ||
        optionIndex < 0 ||
        optionIndex >= poll.options.length
    ) {
        await interaction.reply({
            content: "❌ This poll is no longer available.",
            ephemeral: true,
        });
        return;
    }
    if (poll.closed) {
        await interaction.reply({ content: "This poll is closed. The final results are shown on the post.", ephemeral: true });
        return;
    }

    if (
        interaction.guildId !== poll.guildId ||
        interaction.channelId !== poll.channelId
    ) {
        await interaction.reply({
            content: "❌ This poll cannot be used here.",
            ephemeral: true,
        });
        return;
    }

    const currentVote = poll.votes.get(interaction.user.id);

    if (currentVote === optionIndex) {
        poll.votes.delete(interaction.user.id);
    } else {
        poll.votes.set(interaction.user.id, optionIndex);
    }

    await interaction.update({
        embeds: [createPollEmbed(pollId)],
        components: [createPollButtons(pollId)],
        allowedMentions: { parse: [] },
    });

    cleanupExpiredPolls();
}

setInterval(cleanupExpiredPolls, 10 * 60 * 1000).unref();
