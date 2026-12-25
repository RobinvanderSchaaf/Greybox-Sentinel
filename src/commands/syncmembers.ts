import {
  ChatInputCommandInteraction,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import { getOrCreateGuildConfig } from "../utils/guild-config.js";

let syncRunning = false;

export const data = new SlashCommandBuilder()
  .setName("syncmembers")
  .setDescription("Synchronize missing member verification roles.")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);

export async function execute(interaction: ChatInputCommandInteraction) {
  if (!interaction.guild) {
    await interaction.reply({
      content: "❌ This command can only be used inside the server.",
      ephemeral: true,
    });
    return;
  }

  if (syncRunning) {
    await interaction.reply({
      content: "⏳ A member synchronization is already running.",
      ephemeral: true,
    });
    return;
  }

  const config = await getOrCreateGuildConfig(interaction.guild.id);
  const residentRoleId = config.welcomeRoleId;
  const unverifiedRoleId = config.unverifiedRoleId;

  if (!residentRoleId || !unverifiedRoleId) {
    await interaction.reply({
      content: "❌ Choose both the Resident and Unverified roles in dashboard settings first.",
      ephemeral: true,
    });
    return;
  }

  const residentRole = interaction.guild.roles.cache.get(residentRoleId);
  const unverifiedRole = interaction.guild.roles.cache.get(unverifiedRoleId);

  if (!residentRole || !unverifiedRole) {
    await interaction.reply({
      content: "❌ Could not find the configured roles in this server.",
      ephemeral: true,
    });
    return;
  }

  const botMember = interaction.guild.members.me;

  if (!botMember?.permissions.has(PermissionFlagsBits.ManageRoles)) {
    await interaction.reply({
      content: "❌ Greybox Sentinel needs Manage Roles permission.",
      ephemeral: true,
    });
    return;
  }

  if (botMember.roles.highest.comparePositionTo(unverifiedRole) <= 0) {
    await interaction.reply({
      content: "❌ GREYBOX CORE must be positioned above UNVERIFIED.",
      ephemeral: true,
    });
    return;
  }

  syncRunning = true;

  await interaction.deferReply({ ephemeral: true });

  try {
    const members =
      interaction.guild.members.cache.size >= interaction.guild.memberCount
        ? interaction.guild.members.cache
        : await interaction.guild.members.fetch();

    let restored = 0;
    let alreadyResident = 0;
    let alreadyUnverified = 0;
    let skipped = 0;
    let failed = 0;

    for (const member of members.values()) {
      if (member.user.bot) {
        skipped++;
        continue;
      }

      if (member.roles.cache.has(residentRoleId)) {
        alreadyResident++;
        continue;
      }

      if (member.roles.cache.has(unverifiedRoleId)) {
        alreadyUnverified++;
        continue;
      }

      try {
        await member.roles.add(
          unverifiedRole,
          `Manual member resync by ${interaction.user.tag}`,
        );

        restored++;
      } catch (error) {
        failed++;
        console.error(
          `Could not restore UNVERIFIED role for ${member.user.tag}:`,
          error,
        );
      }
    }

    await interaction.editReply({
      content: [
        "🔄 **GREYBOX SENTINEL MEMBER RESYNC COMPLETED**",
        "",
        `👥 Members checked: **${members.size}**`,
        `🟢 Already RESIDENT: **${alreadyResident}**`,
        `🟡 Already UNVERIFIED: **${alreadyUnverified}**`,
        `🔧 Roles restored: **${restored}**`,
        `🤖 Bots skipped: **${skipped}**`,
        `❌ Failed: **${failed}**`,
      ].join("\n"),
    });
  } catch (error) {
    console.error("Member resync failed:", error);

    await interaction.editReply({
      content: "❌ Member synchronization failed. Check the bot console.",
    });
  } finally {
    syncRunning = false;
  }
}
