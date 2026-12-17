import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  SlashCommandBuilder,
} from 'discord.js';
import {
  buildEquipmentPnl,
  buildSpyCheck,
  buildTradeSummary,
  buildUnsoldInventory,
} from '../features/economy/playerEconomy.js';
import {
  buildAllItemCodes,
  buildMarketOverview,
  buildOrderBook,
  buildOrderQueuePos,
  buildPlayerOpenOrders,
  buildPriceHistory,
  buildTopGainersLosers,
  buildTopHolders,
} from '../features/economy/marketIntel.js';
import {
  addUserPriceAlert,
  configureAlertChannel,
  getAlertRoleId,
  listUserPriceAlerts,
  removeUserPriceAlert,
} from '../features/economy/priceAlerts.js';
import {
  buildGiveawayList,
  configureGiveawayChannel,
} from '../features/economy/articleGiveaways.js';
import {
  buildAeProfitability,
  buildCountryDonations,
  buildCraftingCalculator,
  buildEmployeeMoves,
  buildFactoryIncome,
} from '../features/economy/productionAndCraft.js';
import {
  buildMuGrowth,
  buildMuLeague,
  buildPlayerIdCard,
  buildSpyMu,
} from '../features/war/playerAndMuWar.js';
import { buildPlayerBuildSimulation } from '../features/war/buildSimulatorFeature.js';
import {
  buildActiveWarsList,
  buildMercContracts,
  buildMercDamage,
  buildWarByCountry,
} from '../features/war/battlesAndContracts.js';

function parseVsCountries(args = []) {
  const joined = args.join(' ').trim();
  if (!joined) return { c1: null, c2: null };
  const parts = joined.split(/\s+vs\s+/i);
  if (parts.length >= 2) {
    return { c1: parts[0].trim(), c2: parts[1].trim() };
  }
  return { c1: joined, c2: null };
}

export function buildHelpPayload(category = 'economy') {
  const prefix = process.env.BOT_PREFIX || '!';
  const isEco = category !== 'war';

  const ecoDescription = [
    'Panduan intelijen pasar, portofolio pemain, pabrik produksi, dan price alert otomatis.',
    `> Mendukung Slash Command (\`/\`) maupun Prefix Command (\`${prefix}\`)`,
    '',
    '🕵️  **𝙿𝙴𝙼𝙰𝙸𝙽 & 𝙿𝙾𝚁𝚃𝙾𝙵𝙾𝙻𝙸𝙾**',
    `▸ **\`/spy\`** **\`<user>\`** **\`[hari]\`** (\`${prefix}spy\`)`,
    'Cek wealth, damage, last online, & komparasi hari sebelumnya.',
    '',
    `▸ **\`/trade\`** **\`<user>\`** **\`[periode]\`** (\`${prefix}trade\`)`,
    'Ringkasan jual/beli komoditas, P/L, & Top 3 item untung/rugi.',
    '',
    `▸ **\`/stock\`** **\`<user>\`** **\`[hari]\`** (\`${prefix}stock\`)`,
    'Cek rata-rata harga beli stok komoditas yang belum terjual.',
    '',
    `▸ **\`/pnl\`** **\`<user>\`** **\`[hari]\`** **\`[choose]\`** (\`${prefix}pnl\`)`,
    'Hitung P&L harian jual & craft equipment di Item Market.',
    '',
    '📊  **𝙼𝙰𝚁𝙺𝙴𝚃 & 𝙾𝚁𝙳𝙴𝚁 𝙱𝙾𝙾𝙺**',
    `▸ **\`/market\`** (\`${prefix}market\`)`,
    'Analisis tekanan Buy/Sell (g/h), rasio pasar, & spread semua item.',
    '',
    `▸ **\`/orderbook\`** **\`<item>\`** (\`${prefix}ob\`)`,
    'Lihat kedalaman order book Buy & Sell beserta tabel visual PNG.',
    '',
    `▸ **\`/queue\`** **\`<user>\`** **\`<item>\`** **\`[side]\`** (\`${prefix}pos\`)`,
    'Cek posisi antrean order spesifik milik pemain di pasar.',
    '',
    `▸ **\`/orders\`** **\`<user>\`** **\`[item]\`** (\`${prefix}orders\`)`,
    'Daftar seluruh open order aktif milik pemain beserta antreannya.',
    '',
    `▸ **\`/holders\`** **\`<item>\`** **\`[hari]\`** (\`${prefix}holders\`)`,
    'Top 10 penimbun (stockpilers) item beserta rata-rata harga beli.',
    '',
    `▸ **\`/history\`** **\`<item>\`** **\`[hari]\`** (\`${prefix}history\`)`,
    'Grafik riwayat harga PNG & rekomendasi jam terbaik untuk jual.',
    '',
    `▸ **\`/movers\`** **\`[rentang]\`** (\`${prefix}movers\`)`,
    'Top 5 item kenaikan tertinggi & penurunan terdalam.',
    '',
    `▸ **\`/items\`** (\`${prefix}items\`)`,
    'Daftar lengkap seluruh kode item WarEra beserta harga pasar.',
    '',
    '🔔  **𝙿𝚁𝙸𝙲𝙴 𝙰𝙻𝙴𝚁𝚃 & 𝙽𝙾𝚃𝙸𝙵𝙸𝙺𝙰𝚂𝙸**',
    `▸ **\`/alert\`** **\`<item>\`** **\`<harga>\`** (\`${prefix}alert\`)`,
    'Pasang pengingat harga item (tag otomatis saat harga tersentuh).',
    `*Contoh:* \`${prefix}alert iron 0.89\``,
    '',
    `▸ **\`/alerts\`** (\`${prefix}alerts\`)`,
    'Lihat & hapus daftar custom price alert aktif milik Anda.',
    '',
    `▸ **\`/alertchannel\`** **\`[channel]\`** (\`${prefix}alertchannel\`)`,
    `Atur channel notifikasi pasar ±2.5% (tag <@&${getAlertRoleId()}> cek tiap 30 menit).`,
    '',
    `▸ **\`/giveaways\`** **\`[limit]\`** (\`${prefix}ga\`)`,
    'Daftar giveaway aktif terbaru (deteksi drop tertanam di artikel).',
    '',
    `▸ **\`/giveawaychannel\`** **\`[channel]\`** (\`${prefix}giveawaychannel\`)`,
    'Atur channel notif artikel giveaway otomatis, atau matikan.',
    '',
    '🏭  **𝙿𝙰𝙱𝚁𝙸𝙺 & 𝙿𝚁𝙾𝙳𝚄𝙺𝚂𝙸**',
    `▸ **\`/ae\`** **\`[level]\`** (\`${prefix}ae\`)`,
    'Urutan item paling profit untuk Automated Engine (AE Lv. 1–7).',
    '',
    `▸ **\`/factory\`** **\`<user>\`** **\`[item]\`** (\`${prefix}factory\`)`,
    'Estimasi pendapatan harian pabrik (AE + NPC + Self-Work).',
    '',
    `▸ **\`/moves\`** **\`<user>\`** (\`${prefix}moves\`)`,
    'Saran rotasi/tukar karyawan antar pabrik (gambar PNG).',
    '',
    `▸ **\`/craft\`** **\`[rarity]\`** **\`[choose]\`** (\`${prefix}craft\`)`,
    'Kalkulator biaya crafting & hasil dismantle equipment.',
    '',
    `▸ **\`/donation\`** **\`<negara>\`** **\`[minggu]\`** (\`${prefix}donation\`)`,
    'Ranking donasi kas negara & grafik harian (gambar PNG).',
  ].join('\n');

  const warDescription = [
    'Panduan perintah tempur, manajemen Military Unit (MU), dan kontrak mercenary.',
    `> Mendukung Slash Command (\`/\`) maupun Prefix Command (\`${prefix}\`)`,
    '',
    '👤  **𝙺𝙰𝚁𝙰𝙺𝚃𝙴𝚁 & 𝙱𝚄𝙸𝙻𝙳**',
    `▸ **\`/build\`** **\`<user>\`** **\`<role>\`** (\`${prefix}build\`)`,
    'Simulasi 3 build optimal untuk soldier atau looter.',
    `*Contoh:* \`${prefix}build macaril soldier\``,
    '',
    `▸ **\`/idcard\`** **\`<user>\`** (\`${prefix}idcard\`)`,
    'Cek kartu identitas tempur (vitals, gear, stats, & potensi damage).',
    '',
    '🛡️  **𝙼𝙸𝙻𝙸𝚃𝙰𝚁𝚈 𝚄𝙽𝙸𝚃 (𝙼𝚄) & 𝙻𝙸𝙶𝙰**',
    `▸ **\`/mu\`** **\`<nama_mu>\`** (\`${prefix}mu\`)`,
    'Spy MU: cek aktivitas, HP, hunger, build, & simulasi bonus.',
    '',
    `▸ **\`/mugrowth\`** **\`<nama_mu>\`** (\`${prefix}mugrowth\`)`,
    'Pantau pertumbuhan damage & wealth harian tiap anggota MU.',
    '',
    `▸ **\`/league\`** **\`[nama_mu]\`** (\`${prefix}league\`)`,
    'Cek klasemen liga mingguan MU, promosi/degradasi, & jatah hadiah.',
    '',
    '🔥  **𝙿𝙴𝚁𝙰𝙽𝙶 & 𝙺𝙾𝙽𝚃𝚁𝙰𝙺**',
    `▸ **\`/war\`** **\`<negara>\`** **\`[lawan]\`** (\`${prefix}war\`)`,
    'Tampilkan Live War Card interaktif (Refresh, Switch, Delete).',
    '',
    `▸ **\`/wars\`** (\`${prefix}wars\`)`,
    'Daftar semua perang aktif saat ini beserta menu Live War Card.',
    '',
    `▸ **\`/contracts\`** **\`[nama_mu]\`** (\`${prefix}contracts\`)`,
    'Cek lelang kontrak mercenary terbuka & status kelayakan bid.',
    '',
    `▸ **\`/mercdmg\`** **\`<negara>\`** **\`[lawan]\`** (\`${prefix}mercdmg\`)`,
    'Estimasi sisa damage kontrak mercenary & proyeksi ronde.',
  ].join('\n');

  const embed = new EmbedBuilder()
    .setColor(isEco ? 0x10b981 : 0xef4444)
    .setTitle(isEco ? '💰  WarEra Bot  —  Economy Guide' : '⚔️  WarEra Bot  —  War Guide')
    .setDescription(isEco ? ecoDescription : warDescription)
    .setFooter({ text: 'IDNS-Bot • <wajib> = harus diisi | [opsional] = boleh dikosongkan' });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('help_tab:economy')
      .setLabel('💰 Economy Guide')
      .setStyle(isEco ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('help_tab:war')
      .setLabel('⚔️ War Guide')
      .setStyle(!isEco ? ButtonStyle.Danger : ButtonStyle.Secondary)
  );

  return { embeds: [embed], components: [row] };
}

export const COMMANDS = [
  // ================= HELP =================
  {
    name: 'help',
    aliases: ['commands', 'guide', 'menu', 'spylist'],
    slash: new SlashCommandBuilder()
      .setName('help')
      .setDescription('Tampilkan panduan lengkap fitur Economy & War Bot')
      .addStringOption((o) =>
        o
          .setName('category')
          .setDescription('Pilih kategori panduan')
          .addChoices(
            { name: 'Economy Guide', value: 'economy' },
            { name: 'War Guide', value: 'war' }
          )
      ),
    runSlash: async (i) => buildHelpPayload(i.options.getString('category') || 'economy'),
    runPrefix: async (args) => buildHelpPayload(args[0]?.toLowerCase() === 'war' ? 'war' : 'economy'),
  },

  // ================= ECONOMY GUIDE =================
  {
    name: 'spy',
    aliases: ['sc', 'check'],
    slash: new SlashCommandBuilder()
      .setName('spy')
      .setDescription('Cek total wealth, damage, last online & perbandingan hari sebelumnya (1-30 hari)')
      .addStringOption((o) => o.setName('username').setDescription('Username atau User ID pemain').setRequired(true))
      .addIntegerOption((o) => o.setName('days').setDescription('Rentang hari perbandingan (default 1, maks 30)').setMinValue(1).setMaxValue(30)),
    runSlash: (i) => buildSpyCheck(i.options.getString('username', true), i.options.getInteger('days') ?? 1),
    runPrefix: (args) => {
      if (!args.length) throw new Error('Format: `spy <username> [days]`');
      const maybeDays = /^\d+$/.test(args[args.length - 1]) && args.length > 1 ? parseInt(args.pop(), 10) : 1;
      return buildSpyCheck(args.join(' '), maybeDays);
    },
  },
  {
    name: 'trade',
    aliases: ['st', 'trades', 'tradesummary'],
    slash: new SlashCommandBuilder()
      .setName('trade')
      .setDescription('Ringkasan trading pemain: jual, beli, untung/rugi & Top 3 item untung/rugi')
      .addStringOption((o) => o.setName('username').setDescription('Username atau User ID pemain').setRequired(true))
      .addStringOption((o) => o.setName('period').setDescription('Jumlah hari (misal 1, 7, 30) atau ketik alltime')),
    runSlash: (i) => buildTradeSummary(i.options.getString('username', true), i.options.getString('period') || '1'),
    runPrefix: (args) => {
      if (!args.length) throw new Error('Format: `trade <username> [days/alltime]`');
      const last = args[args.length - 1]?.toLowerCase();
      const hasPeriod = args.length > 1 && (/^\d+$/.test(last) || last === 'alltime' || last === 'all');
      const period = hasPeriod ? args.pop() : '1';
      return buildTradeSummary(args.join(' '), period);
    },
  },
  {
    name: 'stock',
    aliases: ['inv', 'unsold'],
    slash: new SlashCommandBuilder()
      .setName('stock')
      .setDescription('Rata-rata harga beli stok item yang belum terjual (1-7 hari)')
      .addStringOption((o) => o.setName('username').setDescription('Username pemain').setRequired(true))
      .addIntegerOption((o) => o.setName('days').setDescription('Rentang hari (default 1, maks 7)').setMinValue(1).setMaxValue(7)),
    runSlash: (i) => buildUnsoldInventory(i.options.getString('username', true), i.options.getInteger('days') ?? 1),
    runPrefix: (args) => {
      if (!args.length) throw new Error('Format: `stock <username> [days]`');
      const days = args.length > 1 && /^\d+$/.test(args[args.length - 1]) ? parseInt(args.pop(), 10) : 1;
      return buildUnsoldInventory(args.join(' '), days);
    },
  },
  {
    name: 'holders',
    aliases: ['holder', 'whales'],
    slash: new SlashCommandBuilder()
      .setName('holders')
      .setDescription('Top 10 penimbun (stockpilers) per item + avg buy price & P/L (1-14 hari)')
      .addStringOption((o) => o.setName('item').setDescription('Kode item (misal bread, steel, scraps)').setRequired(true))
      .addIntegerOption((o) => o.setName('days').setDescription('Rentang hari (default 3, maks 14)').setMinValue(1).setMaxValue(14)),
    runSlash: (i) => buildTopHolders(i.options.getString('item', true), i.options.getInteger('days') ?? 3),
    runPrefix: (args) => {
      if (!args.length) throw new Error('Format: `holders <item_code> [days]`');
      return buildTopHolders(args[0], args[1] || 3);
    },
  },
  {
    name: 'orderbook',
    aliases: ['ob', 'book'],
    slash: new SlashCommandBuilder()
      .setName('orderbook')
      .setDescription('Lihat order book Buy & Sell untuk sebuah item')
      .addStringOption((o) => o.setName('item').setDescription('Kode item').setRequired(true)),
    runSlash: (i) => buildOrderBook(i.options.getString('item', true)),
    runPrefix: (args) => {
      if (!args.length) throw new Error('Format: `orderbook <item_code>`');
      return buildOrderBook(args[0]);
    },
  },
  {
    name: 'queue',
    aliases: ['pos', 'position'],
    slash: new SlashCommandBuilder()
      .setName('queue')
      .setDescription('Lihat posisi antrean order pemain di order book item')
      .addStringOption((o) => o.setName('username').setDescription('Username pemain').setRequired(true))
      .addStringOption((o) => o.setName('item').setDescription('Kode item').setRequired(true))
      .addStringOption((o) =>
        o
          .setName('side')
          .setDescription('Filter sisi order')
          .addChoices({ name: 'Buy', value: 'buy' }, { name: 'Sell', value: 'sell' })
      ),
    runSlash: (i) =>
      buildOrderQueuePos(
        i.options.getString('username', true),
        i.options.getString('item', true),
        i.options.getString('side')
      ),
    runPrefix: (args) => {
      if (args.length < 2) throw new Error('Format: `queue <username> <item> [buy/sell]`');
      const last = args[args.length - 1]?.toLowerCase();
      const side = last === 'buy' || last === 'sell' ? args.pop() : null;
      const item = args.pop();
      return buildOrderQueuePos(args.join(' '), item, side);
    },
  },
  {
    name: 'orders',
    aliases: ['od', 'openorders'],
    slash: new SlashCommandBuilder()
      .setName('orders')
      .setDescription('Lihat seluruh open order pemain beserta posisi antreannya')
      .addStringOption((o) => o.setName('username').setDescription('Username pemain').setRequired(true))
      .addStringOption((o) => o.setName('item').setDescription('Opsional: filter kode item tertentu')),
    runSlash: (i) => buildPlayerOpenOrders(i.options.getString('username', true), i.options.getString('item')),
    runPrefix: (args) => {
      if (!args.length) throw new Error('Format: `orders <username> [item]`');
      if (args.length === 1) return buildPlayerOpenOrders(args[0], null);
      return buildPlayerOpenOrders(args[0], args[1]);
    },
  },
  {
    name: 'history',
    aliases: ['chart', 'pricehistory'],
    slash: new SlashCommandBuilder()
      .setName('history')
      .setDescription('Grafik riwayat harga item & rekomendasi waktu terbaik menjual (1-30 hari)')
      .addStringOption((o) => o.setName('item').setDescription('Kode item').setRequired(true))
      .addIntegerOption((o) => o.setName('days').setDescription('Rentang hari (1-30, default 14)').setMinValue(1).setMaxValue(30)),
    runSlash: (i) => buildPriceHistory(i.options.getString('item', true), i.options.getInteger('days') ?? 14),
    runPrefix: (args) => {
      if (!args.length) throw new Error('Format: `history <item_code> [days]`');
      return buildPriceHistory(args[0], args[1] || 14);
    },
  },
  {
    name: 'movers',
    aliases: ['topgl', 'tgl', 'gainers'],
    slash: new SlashCommandBuilder()
      .setName('movers')
      .setDescription('Top 5 item kenaikan tertinggi (Gainers) & penurunan terdalam (Losers)')
      .addStringOption((o) => o.setName('range').setDescription('Rentang waktu seperti 6h, 1d (default), 7d, 30d')),
    runSlash: (i) => buildTopGainersLosers(i.options.getString('range') || '1d'),
    runPrefix: (args) => buildTopGainersLosers(args[0] || '1d'),
  },
  {
    name: 'pnl',
    aliases: ['profit', 'eqpnl'],
    slash: new SlashCommandBuilder()
      .setName('pnl')
      .setDescription('Profit & Loss harian Item Market per tipe equipment (biaya craft vs penjualan)')
      .addStringOption((o) => o.setName('username').setDescription('Username pemain').setRequired(true))
      .addIntegerOption((o) => o.setName('days').setDescription('Rentang hari (1-7, default 1)').setMinValue(1).setMaxValue(7))
      .addBooleanOption((o) => o.setName('choose').setDescription('Gunakan perhitungan biaya Choose Slot (2x scraps)')),
    runSlash: (i) =>
      buildEquipmentPnl(
        i.options.getString('username', true),
        i.options.getInteger('days') ?? 1,
        i.options.getBoolean('choose') ?? false
      ),
    runPrefix: (args) => {
      if (!args.length) throw new Error('Format: `pnl <username> [days] [choose]`');
      let isChoose = false;
      if (args[args.length - 1]?.toLowerCase() === 'choose') {
        isChoose = true;
        args.pop();
      }
      const days = args.length > 1 && /^\d+$/.test(args[args.length - 1]) ? parseInt(args.pop(), 10) : 1;
      return buildEquipmentPnl(args.join(' '), days, isChoose);
    },
  },
  {
    name: 'market',
    aliases: ['mkt', 'prices'],
    slash: new SlashCommandBuilder()
      .setName('market')
      .setDescription('Tabel ringkasan pasar semua item: Best Buy, Best Sell, Spread % & Volume 24j'),
    runSlash: () => buildMarketOverview(),
    runPrefix: () => buildMarketOverview(),
  },
  {
    name: 'ae',
    aliases: ['prod', 'engine'],
    slash: new SlashCommandBuilder()
      .setName('ae')
      .setDescription('Daftar item paling menguntungkan untuk Automated Engine (AE Level 1-7)')
      .addIntegerOption((o) => o.setName('level').setDescription('Level AE (1-7, default 7)').setMinValue(1).setMaxValue(7)),
    runSlash: (i) => buildAeProfitability(i.options.getInteger('level') ?? 7),
    runPrefix: (args) => buildAeProfitability(args[0] || 7),
  },
  {
    name: 'factory',
    aliases: ['income', 'companies'],
    slash: new SlashCommandBuilder()
      .setName('factory')
      .setDescription('Estimasi pendapatan pabrik harian pemain: AE + NPC Karyawan + Selfwork')
      .addStringOption((o) => o.setName('username').setDescription('Username pemain').setRequired(true))
      .addStringOption((o) => o.setName('item').setDescription('Opsional: item target untuk perhitungan Selfwork')),
    runSlash: (i) => buildFactoryIncome(i.options.getString('username', true), i.options.getString('item')),
    runPrefix: (args) => {
      if (!args.length) throw new Error('Format: `factory <username> [item]`');
      return buildFactoryIncome(args[0], args[1] || null);
    },
  },
  {
    name: 'moves',
    aliases: ['swap', 'workforce'],
    slash: new SlashCommandBuilder()
      .setName('moves')
      .setDescription('Saran rotasi/tukar karyawan antar perusahaan pemain (dikirim sebagai gambar PNG)')
      .addStringOption((o) => o.setName('username').setDescription('Username pemain').setRequired(true)),
    runSlash: (i) => buildEmployeeMoves(i.options.getString('username', true)),
    runPrefix: (args) => {
      if (!args.length) throw new Error('Format: `moves <username>`');
      return buildEmployeeMoves(args.join(' '));
    },
  },
  {
    name: 'items',
    aliases: ['itemcodes', 'codes'],
    slash: new SlashCommandBuilder()
      .setName('items')
      .setDescription('Daftar lengkap semua kode item WarEra beserta harga pasar'),
    runSlash: () => buildAllItemCodes(),
    runPrefix: () => buildAllItemCodes(),
  },
  {
    name: 'donation',
    aliases: ['donations', 'donasi'],
    slash: new SlashCommandBuilder()
      .setName('donation')
      .setDescription('Ranking donasi kas negara & rincian harian dalam gambar PNG (1-4 minggu)')
      .addStringOption((o) => o.setName('country').setDescription('Nama negara atau kode ISO 2 huruf (misal indonesia / id)').setRequired(true))
      .addIntegerOption((o) => o.setName('weeks').setDescription('Jumlah minggu (1-4, default 1)').setMinValue(1).setMaxValue(4)),
    runSlash: (i) => buildCountryDonations(i.options.getString('country', true), i.options.getInteger('weeks') ?? 1),
    runPrefix: (args) => {
      if (!args.length) throw new Error('Format: `donation <country> [weeks]`');
      const weeks = args.length > 1 && /^\d+$/.test(args[args.length - 1]) ? parseInt(args.pop(), 10) : 1;
      return buildCountryDonations(args.join(' '), weeks);
    },
  },
  {
    name: 'craft',
    aliases: ['eq', 'dismantle'],
    slash: new SlashCommandBuilder()
      .setName('craft')
      .setDescription('Kalkulator biaya crafting & hasil dismantle equipment')
      .addStringOption((o) =>
        o
          .setName('rarity')
          .setDescription('Filter rarity tertentu')
          .addChoices(
            { name: 'Semua Rarity', value: 'all' },
            { name: 'Common (T1)', value: 'common' },
            { name: 'Uncommon (T2)', value: 'uncommon' },
            { name: 'Rare (T3)', value: 'rare' },
            { name: 'Epic (T4)', value: 'epic' },
            { name: 'Legendary (T5)', value: 'legendary' },
            { name: 'Mythic (T6)', value: 'mythic' }
          )
      )
      .addBooleanOption((o) => o.setName('choose').setDescription('Mode Choose Slot (2x scraps)')),
    runSlash: (i) =>
      buildCraftingCalculator(i.options.getString('rarity') || 'all', i.options.getBoolean('choose') ?? false),
    runPrefix: (args) => {
      const isChoose = args.some((a) => a.toLowerCase() === 'choose');
      const rarity = args.find((a) => a.toLowerCase() !== 'choose') || 'all';
      return buildCraftingCalculator(rarity, isChoose);
    },
  },
  {
    name: 'alert',
    aliases: ['pricealert', 'setalert'],
    slash: new SlashCommandBuilder()
      .setName('alert')
      .setDescription('Pasang pengingat harga item (tag otomatis saat harga menyentuh target)')
      .addStringOption((o) =>
        o.setName('item').setDescription('Kode atau nama item (contoh: iron, bread, scraps)').setRequired(true)
      )
      .addNumberOption((o) =>
        o.setName('harga').setDescription('Target harga (contoh: 0.89)').setRequired(true)
      )
      .addStringOption((o) =>
        o
          .setName('kondisi')
          .setDescription('Opsional: paksa arah kondisi harga (default otomatis dari harga sekarang)')
          .addChoices(
            { name: '📉 Saat turun ke / di bawah harga target (≤)', value: 'below' },
            { name: '📈 Saat naik ke / di atas harga target (≥)', value: 'above' }
          )
      ),
    runSlash: (i) =>
      addUserPriceAlert({
        userId: i.user.id,
        username: i.user.username,
        guildId: i.guildId,
        channelId: i.channelId,
        itemQuery: i.options.getString('item', true),
        priceInput: i.options.getNumber('harga', true),
        explicitDir: i.options.getString('kondisi') || null,
      }),
    runPrefix: (args, msg) => {
      if (!args.length || args[0].toLowerCase() === 'list') {
        return listUserPriceAlerts(msg.author.id, msg.author.username);
      }
      const first = args[0].toLowerCase();
      if (['hapus', 'del', 'delete', 'remove', 'clear'].includes(first)) {
        return removeUserPriceAlert(msg.author.id, args.slice(1).join(' ') || 'all');
      }
      if (args.length < 2) {
        throw new Error('Format: `!alert <item> <harga>` (contoh: `!alert iron 0.89` atau `!alert hapus all`)');
      }
      const tokens = [...args];
      const priceInput = tokens.pop();
      let explicitDir = null;
      const lastOp = tokens[tokens.length - 1]?.toLowerCase();
      if (['<=', '<', 'below', 'turun'].includes(lastOp) && tokens.length > 1) {
        tokens.pop();
        explicitDir = 'below';
      } else if (['>=', '>', 'above', 'naik'].includes(lastOp) && tokens.length > 1) {
        tokens.pop();
        explicitDir = 'above';
      }
      const itemQuery = tokens.join(' ');
      return addUserPriceAlert({
        userId: msg.author.id,
        username: msg.author.username,
        guildId: msg.guildId,
        channelId: msg.channelId,
        itemQuery,
        priceInput,
        explicitDir,
      });
    },
  },
  {
    name: 'alerts',
    aliases: ['myalerts'],
    slash: new SlashCommandBuilder()
      .setName('alerts')
      .setDescription('Lihat daftar atau hapus custom price alert milik Anda')
      .addStringOption((o) =>
        o.setName('hapus').setDescription('Opsional: isi ID alert, kode item, atau ketik all untuk menghapus')
      ),
    runSlash: (i) => {
      const toDel = i.options.getString('hapus');
      if (toDel) return removeUserPriceAlert(i.user.id, toDel);
      return listUserPriceAlerts(i.user.id, i.user.username);
    },
    runPrefix: (args, msg) => {
      if (!args.length) return listUserPriceAlerts(msg.author.id, msg.author.username);
      const first = args[0].toLowerCase();
      const target = ['hapus', 'del', 'delete', 'remove'].includes(first)
        ? args.slice(1).join(' ') || 'all'
        : args.join(' ');
      return removeUserPriceAlert(msg.author.id, target);
    },
  },
  {
    name: 'alertchannel',
    aliases: ['setalertchannel'],
    slash: new SlashCommandBuilder()
      .setName('alertchannel')
      .setDescription('Atur channel untuk notifikasi otomatis pergerakan harga ±2.5% (tag Role Alert)')
      .addChannelOption((o) =>
        o
          .setName('channel')
          .setDescription('Pilih channel tujuan (kosongkan untuk menggunakan channel ini)')
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
      )
      .addBooleanOption((o) =>
        o.setName('nonaktifkan').setDescription('Set true untuk mematikan alert otomatis di server ini')
      ),
    runSlash: async (i) => {
      if (i.options.getBoolean('nonaktifkan')) {
        return configureAlertChannel(i.guildId, 'off');
      }
      const targetCh = i.options.getChannel('channel')?.id || i.channelId;
      return configureAlertChannel(i.guildId, targetCh);
    },
    runPrefix: async (args, msg) => {
      const arg0 = args[0]?.trim().toLowerCase();
      if (arg0 === 'off' || arg0 === 'disable' || arg0 === 'nonaktif') {
        return configureAlertChannel(msg.guildId, 'off');
      }
      const mentionMatch = args[0]?.match(/^<#(\d+)>$|^(\d{15,22})$/);
      const targetCh = mentionMatch ? mentionMatch[1] || mentionMatch[2] : msg.channelId;
      return configureAlertChannel(msg.guildId, targetCh);
    },
  },

  {
    name: 'giveaways',
    aliases: ['giveaway', 'ga'],
    slash: new SlashCommandBuilder()
      .setName('giveaways')
      .setDescription('Daftar giveaway aktif terbaru (deteksi drop tertanam di artikel)')
      .addIntegerOption((o) =>
        o.setName('limit').setDescription('Batas jumlah tampil (1-20, default semua)').setMinValue(1).setMaxValue(20)
      ),
    runSlash: (i) => buildGiveawayList(i.options.getInteger('limit') ?? 20),
    runPrefix: (args) => buildGiveawayList(args[0] || 20),
  },
  {
    name: 'giveawaychannel',
    aliases: ['setgiveawaychannel'],
    slash: new SlashCommandBuilder()
      .setName('giveawaychannel')
      .setDescription('Atur channel notifikasi artikel giveaway, atau matikan')
      .addChannelOption((o) =>
        o
          .setName('channel')
          .setDescription('Channel tujuan (kosongkan untuk memakai channel ini)')
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
      )
      .addRoleOption((o) =>
        o.setName('role').setDescription('Role yang di-tag saat giveaway baru (default: role alert bot)')
      )
      .addBooleanOption((o) =>
        o.setName('nonaktifkan').setDescription('Set true untuk mematikan notif giveaway di server ini')
      ),
    runSlash: async (i) => {
      if (i.options.getBoolean('nonaktifkan')) {
        return configureGiveawayChannel(i.guildId, 'off');
      }
      return configureGiveawayChannel(
        i.guildId,
        i.options.getChannel('channel')?.id || i.channelId,
        i.options.getRole('role')?.id ?? null
      );
    },
    runPrefix: async (args, msg) => {
      const arg0 = args[0]?.trim().toLowerCase();
      if (arg0 === 'off' || arg0 === 'disable' || arg0 === 'nonaktif') {
        return configureGiveawayChannel(msg.guildId, 'off');
      }
      const roleArg = args.find((a) => /^<@&\d+>$/.test(a));
      const roleId = roleArg ? roleArg.replace(/[^0-9]/g, '') : null;
      const mentionMatch = args[0]?.match(/^<#(\d+)>$|^(\d{15,22})$/);
      return configureGiveawayChannel(
        msg.guildId,
        mentionMatch ? mentionMatch[1] || mentionMatch[2] : msg.channelId,
        roleId
      );
    },
  },

  // ================= WAR GUIDE =================
  {
    name: 'build',
    aliases: [],
    slash: new SlashCommandBuilder()
      .setName('build')
      .setDescription('Simulasi 3 Build Optimal pemain (Soldier Cost/1M atau Looter Cases, Battle Bonus 70%)')
      .addStringOption((o) => o.setName('username').setDescription('Username atau User ID pemain').setRequired(true))
      .addStringOption((o) =>
        o
          .setName('mode')
          .setDescription('Pilih tipe build: soldier atau looter')
          .setRequired(true)
          .addChoices(
            { name: '⚔️ soldier (Optimal Cost/1M & Damage)', value: 'soldier' },
            { name: '🎁 looter (Case Farming & Profit)', value: 'looter' }
          )
      ),
    runSlash: (i) =>
      buildPlayerBuildSimulation(
        i.options.getString('username', true),
        i.options.getString('mode', true),
        70
      ),
    runPrefix: (args) => {
      if (args.length < 2) {
        throw new Error('Format: `!build <username> <soldier/looter>` (contoh: `!build macaril soldier`)');
      }
      const modeArg = args[args.length - 1]?.toLowerCase();
      if (modeArg !== 'soldier' && modeArg !== 'looter') {
        throw new Error('Mode harus `soldier` atau `looter` (contoh: `!build macaril soldier` atau `!build macaril looter`)');
      }
      const username = args.slice(0, -1).join(' ');
      return buildPlayerBuildSimulation(username, modeArg, 70);
    },
  },
  {
    name: 'idcard',
    aliases: ['profile', 'vitals', 'card'],
    slash: new SlashCommandBuilder()
      .setName('idcard')
      .setDescription('Kartu identitas tempur pemain: vitals, equipment, stats & potensi damage')
      .addStringOption((o) => o.setName('username').setDescription('Username atau User ID pemain').setRequired(true)),
    runSlash: (i) => buildPlayerIdCard(i.options.getString('username', true)),
    runPrefix: (args) => {
      if (!args.length) throw new Error('Format: `idcard <username>`');
      return buildPlayerIdCard(args.join(' '));
    },
  },
  {
    name: 'mu',
    aliases: ['spymu'],
    slash: new SlashCommandBuilder()
      .setName('mu')
      .setDescription('Spy Military Unit: aktivitas anggota, HP, hunger, build & potensi damage')
      .addStringOption((o) => o.setName('mu_name').setDescription('Nama atau ID Military Unit').setRequired(true)),
    runSlash: (i) => buildSpyMu(i.options.getString('mu_name', true), 0),
    runPrefix: (args) => {
      if (!args.length) throw new Error('Format: `mu <mu_name>` (atau `mu growth <mu_name>`)');
      if (args[0].toLowerCase() === 'growth' && args.length > 1) {
        return buildMuGrowth(args.slice(1).join(' '));
      }
      return buildSpyMu(args.join(' '), 0);
    },
  },
  {
    name: 'mugrowth',
    aliases: ['mg'],
    slash: new SlashCommandBuilder()
      .setName('mugrowth')
      .setDescription('Pertumbuhan harian MU: total damage & wealth tiap anggota + kenaikan hari ini')
      .addStringOption((o) => o.setName('mu_name').setDescription('Nama atau ID Military Unit').setRequired(true)),
    runSlash: (i) => buildMuGrowth(i.options.getString('mu_name', true)),
    runPrefix: (args) => {
      if (!args.length) throw new Error('Format: `mugrowth <mu_name>`');
      return buildMuGrowth(args.join(' '));
    },
  },
  {
    name: 'league',
    aliases: ['liga', 'muleague'],
    slash: new SlashCommandBuilder()
      .setName('league')
      .setDescription('Liga mingguan MU: ranking, promosi/degradasi, hadiah & pembagian tiap anggota')
      .addStringOption((o) => o.setName('mu_name').setDescription('Nama MU (opsional jika MU_ID diset di .env)')),
    runSlash: (i) => buildMuLeague(i.options.getString('mu_name')),
    runPrefix: (args) => buildMuLeague(args.length ? args.join(' ') : null),
  },
  {
    name: 'war',
    aliases: ['battle'],
    slash: new SlashCommandBuilder()
      .setName('war')
      .setDescription('Buka Live War Card negara tertentu (dengan tombol Refresh, Switch & Delete)')
      .addStringOption((o) => o.setName('country').setDescription('Nama atau kode negara').setRequired(true))
      .addStringOption((o) => o.setName('opponent').setDescription('Opsional: negara lawan')),
    runSlash: (i) => buildWarByCountry(i.options.getString('country', true), i.options.getString('opponent')),
    runPrefix: (args) => {
      const { c1, c2 } = parseVsCountries(args);
      if (!c1) throw new Error('Format: `war <country>` atau `war <country1> vs <country2>`');
      return buildWarByCountry(c1, c2);
    },
  },
  {
    name: 'wars',
    aliases: ['activewars', 'battles'],
    slash: new SlashCommandBuilder()
      .setName('wars')
      .setDescription('Daftar seluruh perang/battle aktif saat ini + menu buka Live War Card'),
    runSlash: () => buildActiveWarsList(),
    runPrefix: () => buildActiveWarsList(),
  },
  {
    name: 'contracts',
    aliases: ['contract', 'ct', 'merc'],
    slash: new SlashCommandBuilder()
      .setName('contracts')
      .setDescription('Daftar lelang kontrak mercenary terbuka & cek kelayakan bid MU')
      .addStringOption((o) => o.setName('mu_name').setDescription('Opsional: nama MU untuk cek kelayakan bid')),
    runSlash: (i) => buildMercContracts(i.options.getString('mu_name')),
    runPrefix: (args) => buildMercContracts(args.length ? args.join(' ') : null),
  },
  {
    name: 'mercdmg',
    aliases: ['cdmg', 'contractdmg'],
    slash: new SlashCommandBuilder()
      .setName('mercdmg')
      .setDescription('Estimasi sisa damage kontrak mercenary pada battle berjalan & proyeksi pemenang ronde')
      .addStringOption((o) => o.setName('country').setDescription('Nama atau kode negara').setRequired(true))
      .addStringOption((o) => o.setName('opponent').setDescription('Opsional: negara lawan')),
    runSlash: (i) => buildMercDamage(i.options.getString('country', true), i.options.getString('opponent')),
    runPrefix: (args) => {
      const { c1, c2 } = parseVsCountries(args);
      if (!c1) throw new Error('Format: `mercdmg <country>` atau `mercdmg <country1> vs <country2>`');
      return buildMercDamage(c1, c2);
    },
  },
];

export const COMMAND_MAP = new Map();
for (const cmd of COMMANDS) {
  COMMAND_MAP.set(cmd.name, cmd);
  for (const al of cmd.aliases || []) {
    COMMAND_MAP.set(al, cmd);
  }
}
