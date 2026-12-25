import {
    ChatInputCommandInteraction,
    EmbedBuilder,
    SlashCommandBuilder,
} from "discord.js";

type HelpItem = {
    name: string;
    description: string;
    status: "live" | "soon";
};

const categories: {
    name: string;
    emoji: string;
    items: HelpItem[];
}[] = [
    {
        name: "Community Commands",
        emoji: "👤",
        items: [
            { name: "/help", description: "Show commands and server systems", status: "live" },
            { name: "/roles", description: "Choose your server roles", status: "live" },
            { name: "/profile", description: "View your Greybox Sentinel profile", status: "live" },
            { name: "/userinfo", description: "View information about a member", status: "live" },
            { name: "/serverinfo", description: "View server information", status: "live" },
            { name: "/avatar", description: "View a member's avatar", status: "live" },
            { name: "/gif", description: "Post a random GIF, optionally matching a search phrase", status: "live" },
            { name: "/music start/skip/stop/pause/resume/queue/remove/shuffle/clear/random/random-queue", description: "Control and manage the queue, pick a popular song, or shuffle up to 20 genre results into it", status: "live" },
            { name: "Music links and player panel", description: "Post supported links in the active music text channel; view playback on the dashboard", status: "live" },
            { name: "/poll", description: "Create a community poll with optional timed results", status: "live" },
            { name: "/trivia start and /trivia leaderboard", description: "Play button-based trivia rounds and see server points", status: "live" },
              { name: "/pokemon start, leaderboard, schedule, stop", description: "Play, track correct guesses, and schedule rounds", status: "live" },
            { name: "/prompt schedule/cancel", description: "Schedule conversation prompts in a channel", status: "live" },
            { name: "/8ball, /coinflip, /roll, /choose, /afk", description: "Small community tools and AFK notices", status: "live" },
        ],
    },
    {
        name: "Moderation",
        emoji: "🛡️",
        items: [
            { name: "/warn, /warnings, /clearwarns", description: "Record, review, and clear warnings", status: "live" },
            { name: "/vtimeout, /untimeout", description: "Add or remove a member timeout", status: "live" },
            { name: "/kick, /ban, /unban, /softban", description: "Manage server membership", status: "live" },
            { name: "/purge", description: "Delete multiple messages", status: "live" },
            { name: "/slowmode, /lock, /unlock", description: "Manage channel access and pace", status: "live" },
            { name: "/nick", description: "Change a member's nickname", status: "live" },
        ],
    },
    {
        name: "Server Management",
        emoji: "⚙️",
        items: [
            { name: "/setup", description: "Post the rules and verification panel", status: "live" },
            { name: "/config", description: "Set channels, roles, XP rewards, protections, and warning thresholds", status: "live" },
            { name: "/announce", description: "Send a server announcement", status: "live" },
            { name: "/syncmembers", description: "Repair member verification roles", status: "live" },
            { name: "/voicepanel", description: "Post the Dynamic Voice control panel", status: "live" },
            { name: "Message protection", description: "Automatic prohibited-language, invite, and spam protection", status: "live" },
            { name: "Protection rules", description: "Configure blocked-language delete, warn, or timeout actions and escalating spam penalties", status: "live" },
        ],
    },
    {
        name: "Progression",
        emoji: "⭐",
        items: [
            { name: "XP rewards", description: "Configurable chat XP, excluded channels, role multipliers, level roles, and increasing requirements", status: "live" },
            { name: "/rank and /leaderboard", description: "Check your level and XP or see the server's top members", status: "live" },
            { name: "/xpadmin add/remove", description: "Staff can adjust a member's XP", status: "live" },
        ],
    },
    {
        name: "Economy",
        emoji: "◈",
        items: [
            { name: "/balance, /daily, /work, /give", description: "Check, earn, and transfer Greybox Credits", status: "live" },
            { name: "/shop and /buy", description: "Browse role rewards and purchase them with Greybox Credits", status: "live" },
        ],
    },
    {
        name: "Giveaways and Events",
        emoji: "🎉",
        items: [
            { name: "/giveaway", description: "Create giveaways with button entry and automatic draws", status: "live" },
            { name: "/endgiveaway", description: "End an open giveaway early and draw its winners", status: "live" },
            { name: "/giveaways list, /giveaways cancel, /giveaways reroll", description: "Manage active giveaways and reroll ended winners", status: "live" },
            { name: "/event", description: "Post scheduled events with RSVP buttons", status: "live" },
            { name: "/trivia start/leaderboard and /prompt", description: "Play trivia, check points, or schedule a conversation prompt", status: "live" },
        ],
    },
    {
        name: "Community Systems",
        emoji: "💬",
        items: [
            { name: "#Tickets panel", description: "Open private support or unban-appeal tickets", status: "live" },
            { name: "#ticketslog", description: "Staff-only ticket transcripts and decisions", status: "live" },
            { name: "Ticket controls", description: "Claim, add participants, decide appeals, reopen, and close", status: "live" },
            { name: "Dynamic Voice", description: "Join to create a temporary room, then manage it with buttons", status: "live" },
            { name: "/suggest", description: "Submit and vote on community ideas", status: "live" },
            { name: "Suggestions dashboard", description: "Review suggestions and update their status (Greybox Core staff and above)", status: "live" },
            { name: "/apply", description: "Submit an application for private staff review", status: "live" },
        ],
    },
];

export const data = new SlashCommandBuilder()
    .setName("help")
    .setDescription("Show available commands and server systems.");

export async function execute(interaction: ChatInputCommandInteraction) {
    const embed = new EmbedBuilder()
        .setColor(0x858b96)
        .setTitle("🟣 GREYBOX SENTINEL")
        .setDescription(
            "A calm, clear control point for your community.\n\n" +
            "🟢 Live features are ready to use. 🔜 Planned features are not available yet. " +
            "Some live features are panels or channels rather than slash commands.",
        );

    for (const category of categories) {
        const lines = category.items.map((item) => {
            const prefix = item.status === "live" ? "🟢" : "🔜";
            return `${prefix} \`${item.name}\` — ${item.description}`;
        });
        embed.addFields({
            name: `${category.emoji} ${category.name}`,
            value: lines.join("\n"),
            inline: false,
        });
    }

    embed.setFooter({ text: "🟢 Live • 🔜 Coming soon • Greybox Sentinel" }).setTimestamp();
    await interaction.reply({ embeds: [embed], ephemeral: true });
}
