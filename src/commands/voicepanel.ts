import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChatInputCommandInteraction,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";

export const data = new SlashCommandBuilder()
  .setName("voicepanel")
  .setDescription("Post the Dynamic Voice Control Panel")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);

export function buildVoicePanelPayload(ownerId?: string) {
  const embed = new EmbedBuilder()
    .setColor(0x858b96)
    .setTitle("🎛️ Dynamic Voice Control")
    .setDescription(
      [
        "Manage your temporary voice room using the controls below.",
        "",
        "✏️ **Rename** – Change your room name",
        "👥 **User Limit** – Set a limit between 2 and 99",
        "🔒 **Lock / Unlock** – Control who can join",
        "👁️ **Public / Private** – Change room visibility",
        "➕ **Invite** – Invite another member",
        "👑 **Transfer** – Transfer room ownership",
        "",
        "Only the owner can use these controls while in their temporary room.",
      ].join("\n"),
    )
    .setFooter({ text: "GREYBOX CORE • Dynamic Voice System" });

  const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("voice_rename")
      .setLabel("Rename")
      .setEmoji("✏️")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId("voice_limit")
      .setLabel("User Limit")
      .setEmoji("👥")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId("voice_lock")
      .setLabel("Lock / Unlock")
      .setEmoji("🔒")
      .setStyle(ButtonStyle.Secondary),
  );

  const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("voice_visibility")
      .setLabel("Public / Private")
      .setEmoji("👁️")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId("voice_invite")
      .setLabel("Invite")
      .setEmoji("➕")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId("voice_transfer")
      .setLabel("Transfer")
      .setEmoji("👑")
      .setStyle(ButtonStyle.Danger),
  );

  return {
    ...(ownerId ? { content: `<@${ownerId}>` } : {}),
    embeds: [embed],
    components: [row1, row2],
    allowedMentions: {
      parse: [] as never[],
      users: ownerId ? [ownerId] : [],
    },
  };
}

export async function execute(interaction: ChatInputCommandInteraction) {
  if (!interaction.channel || !interaction.channel.isSendable()) {
    await interaction.reply({
      content: "❌ This channel cannot receive messages.",
      ephemeral: true,
    });
    return;
  }

  await interaction.channel.send(buildVoicePanelPayload());
  await interaction.reply({
    content: "✅ Voice Control Panel has been posted!",
    ephemeral: true,
  });
}
