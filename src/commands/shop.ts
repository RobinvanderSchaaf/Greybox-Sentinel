import { ChatInputCommandInteraction, EmbedBuilder, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { db } from "../prisma/db.js";
import { toDatabaseDateTime } from "../utils/timestamps.js";
import { getBotMember, isSafeAssignableRole } from "../utils/security.js";

export const data = new SlashCommandBuilder()
  .setName("shop")
  .setDescription("Browse the Greybox Credits shop or manage role rewards.")
  .addSubcommand((subcommand) => subcommand.setName("list").setDescription("Browse available role rewards."))
  .addSubcommand((subcommand) => subcommand
    .setName("add")
    .setDescription("Add a role reward to the shop (Manage Server required).")
    .addStringOption((option) => option.setName("name").setDescription("Short item name used with /buy.").setRequired(true).setMinLength(2).setMaxLength(40))
    .addIntegerOption((option) => option.setName("price").setDescription("Price in Greybox Credits.").setRequired(true).setMinValue(1).setMaxValue(1000000))
    .addRoleOption((option) => option.setName("role").setDescription("The role granted on purchase.").setRequired(true))
    .addStringOption((option) => option.setName("description").setDescription("What the member gets.").setRequired(true).setMaxLength(100)))
  .addSubcommand((subcommand) => subcommand
    .setName("remove")
    .setDescription("Remove a role reward from the shop (Manage Server required).")
    .addStringOption((option) => option.setName("name").setDescription("The item name.").setRequired(true).setMaxLength(40)));

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  const guild = interaction.guild;
  if (!guild) {
    await interaction.reply({ content: "The shop is only available in the server.", ephemeral: true });
    return;
  }
  const subcommand = interaction.options.getSubcommand();
  if (subcommand === "list") {
    const items = await db.orm.public.ShopItem.where({ guildId: guild.id, enabled: true }).all();
    const validItems = items.filter((item) => guild.roles.cache.has(item.roleId));
    const embed = new EmbedBuilder().setColor(0x858b96).setTitle("◈ Greybox Credits");
    if (!validItems.length) embed.setDescription("The shop is empty right now.");
    else embed.setDescription(validItems.slice(0, 20).map((item) => `**${item.name}** — ${item.price.toLocaleString()} Greybox Credits\n${item.description}`).join("\n\n"));
    embed.setFooter({ text: "Use /buy item:<name> to purchase a role reward." });
    await interaction.reply({ embeds: [embed] });
    return;
  }
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ content: "Manage Server permission is required to manage shop items.", ephemeral: true });
    return;
  }
  const name = interaction.options.getString("name", true).trim();
  const existing = await db.orm.public.ShopItem.where({ guildId: guild.id }).all();
  if (subcommand === "remove") {
    const item = existing.find((entry) => entry.name.toLowerCase() === name.toLowerCase() && entry.enabled);
    if (!item) {
      await interaction.reply({ content: "No active shop item has that name.", ephemeral: true });
      return;
    }
    await db.orm.public.ShopItem.where({ id: item.id }).update({ enabled: false, updatedAt: toDatabaseDateTime(new Date()) });
    await interaction.reply({ content: `Removed **${item.name}** from the shop.`, ephemeral: true });
    return;
  }
  if (existing.some((entry) => entry.name.toLowerCase() === name.toLowerCase())) {
    await interaction.reply({ content: "An item with that name already exists. Remove it first or choose another name.", ephemeral: true });
    return;
  }
  const selectedRole = interaction.options.getRole("role", true);
  const role = guild.roles.cache.get(selectedRole.id);
  if (!role) {
    await interaction.reply({ content: "That role is unavailable in the server.", ephemeral: true });
    return;
  }
  const botMember = await getBotMember(guild);
  if (!isSafeAssignableRole(role, botMember)) {
    await interaction.reply({ content: "Greybox Sentinel cannot safely grant that role. Move the bot above it and ensure it has no sensitive permissions.", ephemeral: true });
    return;
  }
  const price = interaction.options.getInteger("price", true);
  const description = interaction.options.getString("description", true).trim();
  await db.orm.public.ShopItem.create({ id: crypto.randomUUID(), guildId: guild.id, name, price, roleId: role.id, description });
  await interaction.reply({ content: `Added **${name}** to the Greybox Credits shop for **${price.toLocaleString()} Greybox Credits**.`, ephemeral: true });
}
