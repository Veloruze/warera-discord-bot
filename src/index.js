import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import {
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
} from 'discord.js';
import { buildHelpPayload, COMMAND_MAP } from './commands/registry.js';
import { buildUnsoldInventory } from './features/economy/playerEconomy.js';
import {
  buildMarketOverview,
  buildOrderQueuePos,
  buildPlayerOpenOrders,
} from './features/economy/marketIntel.js';
import {
  buildAeProfitability,
  buildCraftingCalculator,
  buildFactoryIncome,
} from './features/economy/productionAndCraft.js';
import {
  registerFallbackGuildChannel,
  removeUserPriceAlert,
  startMarketAlertMonitor,
} from './features/economy/priceAlerts.js';
import { startGiveawayMonitor } from './features/economy/articleGiveaways.js';
import {
  buildMuGrowth,
  buildMuLeague,
  buildSpyMu,
} from './features/war/playerAndMuWar.js';
import { buildPlayerBuildSimulation } from './features/war/buildSimulatorFeature.js';
import {
  buildActiveWarsList,
  buildMercContracts,
  buildMercDamageByBattleId,
  buildWarCardByBattleId,
} from './features/war/battlesAndContracts.js';
import { splitSafeDiscordPayloads } from './utils/discordSafe.js';

const PREFIX = (process.env.BOT_PREFIX || '!').trim();
const AUTO_DELETE_MINUTES = Math.max(0, Number(process.env.AUTO_DELETE_MINUTES ?? 5));
const AUTO_DELETE_MS = AUTO_DELETE_MINUTES * 60_000;
const token = process.env.DISCORD_TOKEN?.trim();

function scheduleAutoDeletePrefix(userMsg, botMsgs = []) {
  if (AUTO_DELETE_MS <= 0) return;
  const msgList = Array.isArray(botMsgs) ? botMsgs : [botMsgs];
  const timer = setTimeout(async () => {
    await Promise.allSettled([
      ...msgList.map((m) => m?.delete().catch(() => {})),
      userMsg?.delete().catch(() => {}),
    ]);
  }, AUTO_DELETE_MS);
  timer.unref?.();
}

function scheduleAutoDeleteInteraction(interaction, followUpMsgs = []) {
  if (AUTO_DELETE_MS <= 0) return;
  const timer = setTimeout(async () => {
    await Promise.allSettled([
      ...followUpMsgs.map((m) => m?.delete?.().catch(() => {})),
      interaction.deleteReply().catch(() => {}),
    ]);
  }, AUTO_DELETE_MS);
  timer.unref?.();
}

async function sendSafePrefixReply(message, rawPayload) {
  const batches = splitSafeDiscordPayloads(rawPayload);
  const sentMessages = [];
  for (let i = 0; i < batches.length; i++) {
    if (i === 0) {
      const m = await message.reply({
        ...batches[i],
        allowedMentions: { repliedUser: false },
      });
      sentMessages.push(m);
    } else {
      const m = await message.channel.send({
        ...batches[i],
        allowedMentions: { parse: [] },
      });
      sentMessages.push(m);
    }
  }
  return sentMessages;
}

async function sendSafeSlashReply(interaction, rawPayload) {
  const batches = splitSafeDiscordPayloads(rawPayload);
  const followUps = [];
  for (let i = 0; i < batches.length; i++) {
    if (i === 0) {
      await interaction.editReply(batches[i]);
    } else {
      const m = await interaction.followUp(batches[i]);
      followUps.push(m);
    }
  }
  return followUps;
}

if (!token || token.startsWith('ISI_')) {
  console.error('❌ DISCORD_TOKEN belum diisi di file .env! Silakan masukkan token bot Discord Anda.');
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

function errorEmbed(err) {
  return new EmbedBuilder()
    .setColor(0xef4444)
    .setTitle('⚠️ Permintaan Gagal')
    .setDescription(String(err?.message || 'Terjadi kesalahan saat menghubungi API WarEra.').slice(0, 3900));
}

client.once(Events.ClientReady, (readyClient) => {
  console.log(`✅ Bot aktif sebagai ${readyClient.user.tag}!`);
  console.log(`💡 Prefix aktif: "${PREFIX}" | Auto-delete: ${AUTO_DELETE_MINUTES > 0 ? `${AUTO_DELETE_MINUTES} menit` : 'nonaktif'}`);
  startMarketAlertMonitor(readyClient);
  startGiveawayMonitor(readyClient);
});

// ================= PREFIX COMMAND HANDLER =================
client.on(Events.MessageCreate, async (message) => {
  if (message.author.bot || !message.content) return;

  const content = message.content.trim();
  if (!content.toLowerCase().startsWith(PREFIX.toLowerCase())) return;

  const withoutPrefix = content.slice(PREFIX.length).trim();
  if (!withoutPrefix) return;

  const parts = withoutPrefix.split(/\s+/);
  const cmdName = parts.shift().toLowerCase();
  const cmd = COMMAND_MAP.get(cmdName);
  if (!cmd) return;

  if (message.guildId && message.channelId) {
    registerFallbackGuildChannel(message.guildId, message.channelId);
  }

  try {
    await message.channel.sendTyping();
    const payload = await cmd.runPrefix(parts, message);
    const botMsgs = await sendSafePrefixReply(message, payload);
    scheduleAutoDeletePrefix(message, botMsgs);
  } catch (err) {
    const errMsg = await message.reply({
      embeds: [errorEmbed(err)],
      allowedMentions: { repliedUser: false },
    });
    scheduleAutoDeletePrefix(message, [errMsg]);
  }
});

// ================= SLASH & INTERACTIVE COMPONENT HANDLER =================
client.on(Events.InteractionCreate, async (interaction) => {
  try {
    // 1. Slash Commands
    if (interaction.isChatInputCommand()) {
      const cmd = COMMAND_MAP.get(interaction.commandName);
      if (!cmd) return;
      if (interaction.guildId && interaction.channelId) {
        registerFallbackGuildChannel(interaction.guildId, interaction.channelId);
      }
      await interaction.deferReply();
      const payload = await cmd.runSlash(interaction);
      const followUps = await sendSafeSlashReply(interaction, payload);
      scheduleAutoDeleteInteraction(interaction, followUps);
      return;
    }

    // 2. Interactive Buttons
    if (interaction.isButton()) {
      const id = interaction.customId;

      if (id === 'war_delete') {
        const refId = interaction.message.reference?.messageId;
        if (refId && interaction.channel?.messages) {
          interaction.channel.messages.delete(refId).catch(() => {});
        }
        await interaction.message.delete().catch(async () => {
          await interaction.update({ content: '🗑️ Kartu perang ditutup.', embeds: [], components: [] });
        });
        return;
      }

      if (id.startsWith('war_refresh:')) {
        const battleId = id.split(':')[1];
        await interaction.deferUpdate();
        const payload = await buildWarCardByBattleId(battleId);
        await interaction.editReply(splitSafeDiscordPayloads(payload)[0]);
        return;
      }

      if (id.startsWith('war_mercdmg:')) {
        const battleId = id.split(':')[1];
        await interaction.deferReply({ ephemeral: true });
        const payload = await buildMercDamageByBattleId(battleId);
        await interaction.editReply(splitSafeDiscordPayloads(payload)[0]);
        return;
      }

      if (id.startsWith('mu_bonus:') || id.startsWith('mu_page:')) {
        const [, muId, bonusStr, pageStr] = id.split(':');
        await interaction.deferUpdate();
        const payload = await buildSpyMu(
          muId,
          parseInt(bonusStr, 10) || 0,
          parseInt(pageStr, 10) || 1
        );
        await interaction.editReply(splitSafeDiscordPayloads(payload)[0]);
        return;
      }

      if (id.startsWith('mugrowth_page:')) {
        const [, muId, pageStr] = id.split(':');
        await interaction.deferUpdate();
        const payload = await buildMuGrowth(muId, parseInt(pageStr, 10) || 1);
        await interaction.editReply(splitSafeDiscordPayloads(payload)[0]);
        return;
      }

      if (id.startsWith('league_page:')) {
        const [, muId, pageStr] = id.split(':');
        await interaction.deferUpdate();
        const payload = await buildMuLeague(muId, parseInt(pageStr, 10) || 1);
        await interaction.editReply(splitSafeDiscordPayloads(payload)[0]);
        return;
      }

      if (id.startsWith('wars_page:')) {
        const pageNum = parseInt(id.split(':')[1], 10) || 1;
        await interaction.deferUpdate();
        const payload = await buildActiveWarsList(pageNum);
        await interaction.editReply(splitSafeDiscordPayloads(payload)[0]);
        return;
      }

      if (id.startsWith('contracts_page:')) {
        const [, muIdOrNone, pageStr] = id.split(':');
        await interaction.deferUpdate();
        const payload = await buildMercContracts(
          muIdOrNone === 'none' ? null : muIdOrNone,
          parseInt(pageStr, 10) || 1
        );
        await interaction.editReply(splitSafeDiscordPayloads(payload)[0]);
        return;
      }

      if (id.startsWith('stock_page:')) {
        const [, userId, daysStr, pageStr] = id.split(':');
        await interaction.deferUpdate();
        const payload = await buildUnsoldInventory(
          userId,
          parseInt(daysStr, 10) || 1,
          parseInt(pageStr, 10) || 1
        );
        await interaction.editReply(splitSafeDiscordPayloads(payload)[0]);
        return;
      }

      if (id.startsWith('queue_page:')) {
        const [, userId, itemCode, sideStr, pageStr] = id.split(':');
        await interaction.deferUpdate();
        const payload = await buildOrderQueuePos(
          userId,
          itemCode,
          sideStr === 'all' ? null : sideStr,
          parseInt(pageStr, 10) || 1
        );
        await interaction.editReply(splitSafeDiscordPayloads(payload)[0]);
        return;
      }

      if (id.startsWith('orders_page:')) {
        const [, userId, itemStr, pageStr] = id.split(':');
        await interaction.deferUpdate();
        const payload = await buildPlayerOpenOrders(
          userId,
          itemStr === 'all' ? null : itemStr,
          parseInt(pageStr, 10) || 1
        );
        await interaction.editReply(splitSafeDiscordPayloads(payload)[0]);
        return;
      }

      if (id.startsWith('ae_page:')) {
        const [, aeStr, pageStr] = id.split(':');
        await interaction.deferUpdate();
        const payload = await buildAeProfitability(
          parseInt(aeStr, 10) || 7,
          parseInt(pageStr, 10) || 1
        );
        await interaction.editReply(splitSafeDiscordPayloads(payload)[0]);
        return;
      }

      if (id.startsWith('factory_page:')) {
        const [, userId, itemStr, pageStr] = id.split(':');
        await interaction.deferUpdate();
        const payload = await buildFactoryIncome(
          userId,
          itemStr === 'auto' ? null : itemStr,
          parseInt(pageStr, 10) || 1
        );
        await interaction.editReply(splitSafeDiscordPayloads(payload)[0]);
        return;
      }

      if (id.startsWith('market_page:')) {
        const nextPage = parseInt(id.split(':')[1], 10) || 1;
        await interaction.deferUpdate();
        const payload = await buildMarketOverview(nextPage);
        await interaction.editReply(splitSafeDiscordPayloads(payload)[0]);
        return;
      }

      if (id.startsWith('build_role:')) {
        const [, userId, role, bonusStr] = id.split(':');
        await interaction.deferUpdate();
        const payload = await buildPlayerBuildSimulation(
          userId,
          role || 'soldier',
          parseInt(bonusStr, 10) || 70
        );
        await interaction.editReply(splitSafeDiscordPayloads(payload)[0]);
        return;
      }

      if (id.startsWith('alert_clear:')) {
        const ownerId = id.split(':')[1];
        if (interaction.user.id !== ownerId) {
          await interaction.reply({
            content: '⚠️ Anda hanya dapat menghapus daftar alert milik Anda sendiri.',
            ephemeral: true,
          });
          return;
        }
        const payload = await removeUserPriceAlert(ownerId, 'all');
        await interaction.update(payload);
        return;
      }

      if (id.startsWith('help_tab:')) {
        const tab = id.split(':')[1];
        const payload = buildHelpPayload(tab);
        await interaction.update(payload);
        return;
      }
    }

    // 3. Interactive Select Menus
    if (interaction.isStringSelectMenu()) {
      if (interaction.customId === 'war_switch') {
        const battleId = interaction.values[0];
        await interaction.deferUpdate();
        const payload = await buildWarCardByBattleId(battleId);
        await interaction.editReply(splitSafeDiscordPayloads(payload)[0]);
        return;
      }

      if (interaction.customId === 'craft_mode') {
        const isChoose = interaction.values[0] === 'choose';
        await interaction.deferUpdate();
        const payload = await buildCraftingCalculator('all', isChoose);
        await interaction.editReply(splitSafeDiscordPayloads(payload)[0]);
        return;
      }
    }
  } catch (err) {
    console.error(
      `⚠️ Interaction gagal (${interaction.commandName || interaction.customId || interaction.type}):`,
      err
    );
    const replyPayload = { embeds: [errorEmbed(err)], ephemeral: true };
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply({ embeds: [errorEmbed(err)] }).catch(() => {});
    } else {
      await interaction.reply(replyPayload).catch(() => {});
    }
    if (interaction.isChatInputCommand()) {
      scheduleAutoDeleteInteraction(interaction);
    }
  }
});

// Graceful shutdown for Docker SIGTERM / SIGINT
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    console.log(`🛑 Menerima sinyal ${sig}, menutup koneksi Discord...`);
    client.destroy();
    process.exit(0);
  });
}

client.login(token);
