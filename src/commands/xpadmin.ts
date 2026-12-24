import { ChatInputCommandInteraction, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { db } from "../prisma/db.js";
import { xpForNextLevel } from "../utils/xp.js";

export const data = new SlashCommandBuilder()
  .setName("xpadmin")
  .setDescription("Adjust a member's XP.")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addSubcommand((sub) => sub.setName("add").setDescription("Give a member XP.").addUserOption((option) => option.setName("member").setDescription("Member to adjust").setRequired(true)).addIntegerOption((option) => option.setName("amount").setDescription("XP to give").setMinValue(1).setMaxValue(100000).setRequired(true)))
  .addSubcommand((sub) => sub.setName("remove").setDescription("Remove a member's XP.").addUserOption((option) => option.setName("member").setDescription("Member to adjust").setRequired(true)).addIntegerOption((option) => option.setName("amount").setDescription("XP to remove").setMinValue(1).setMaxValue(100000).setRequired(true)));

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ content: "Manage Server permission is required to adjust XP.", ephemeral: true });
    return;
  }
  const memberUser = interaction.options.getUser("member", true);
  const member = await interaction.guild.members.fetch(memberUser.id).catch(() => null);
  if (!member || member.user.bot) {
    await interaction.reply({ content: "Choose a current non-bot member of this server.", ephemeral: true });
    return;
  }
  const amount = interaction.options.getInteger("amount", true);
  const operation = interaction.options.getSubcommand();
  const rows = await db.orm.public.UserXP.where({ guildId: interaction.guild.id, userId: member.id }).all();
  const current = rows[0];
  let xp = current?.xp ?? 0;
  let level = current?.level ?? 0;
  if (operation === "add") {
    xp += amount;
    while (xp >= xpForNextLevel(level)) {
      xp -= xpForNextLevel(level);
      level++;
    }
  } else {
    let remaining = amount;
    while (remaining > 0 && (level > 0 || xp > 0)) {
      if (xp >= remaining) {
        xp -= remaining;
        remaining = 0;
      } else {
        remaining -= xp;
        xp = 0;
        if (level > 0) {
          level--;
          xp = xpForNextLevel(level);
        }
      }
    }
  }
  if (current) {
    await db.runtime().execute(db.raw.sql`UPDATE "public"."UserXP" SET "xp" = ${xp}, "level" = ${level}, "updatedAt" = NOW() WHERE "id" = ${current.id}`.affectedCount().build());
  } else {
    await db.orm.public.UserXP.create({ id: crypto.randomUUID(), guildId: interaction.guild.id, userId: member.id, xp, level });
  }
  await interaction.reply({ content: `${operation === "add" ? "Added" : "Removed"} **${amount.toLocaleString()} XP** for <@${member.id}>. Current progress: **Level ${level} · ${xp} XP**.`, ephemeral: true });
}
