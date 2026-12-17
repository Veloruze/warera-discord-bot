import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
} from 'discord.js';
import { warera } from '../../api/wareraClient.js';
import { resolveItemCode } from '../../api/resolvers.js';
import { fmtInt, fmtItem, fmtNum, fmtPct } from '../../utils/format.js';
import { prettyItemName } from './marketIntel.js';
import { readJson, startIntervalMonitor, writeJsonAtomic } from '../../utils/jsonStore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.ALERT_DATA_DIR
  ? path.resolve(process.env.ALERT_DATA_DIR)
  : path.resolve(__dirname, '../../../data');
const STORE_PATH = path.join(DATA_DIR, 'alerts.json');

const DEFAULT_INTERVAL_MIN = 30;
const DEFAULT_THRESHOLD_PCT = 2.5;
export const DEFAULT_ALERT_ROLE_ID = '1579704098872102942';

export function getAlertRoleId() {
  return process.env.ALERT_ROLE_ID?.trim() || DEFAULT_ALERT_ROLE_ID;
}

function getIntervalMinutes() {
  const val = Number(process.env.ALERT_INTERVAL_MINUTES);
  return Number.isFinite(val) && val >= 5 ? val : DEFAULT_INTERVAL_MIN;
}

function getThresholdPct() {
  const val = Number(process.env.GLOBAL_ALERT_THRESHOLD_PCT);
  return Number.isFinite(val) && val >= 0.5 ? val : DEFAULT_THRESHOLD_PCT;
}

function loadStore() {
  const parsed = readJson(STORE_PATH, 'data/alerts.json') || {};
  return {
    nextId: parsed.nextId || 1,
    guildChannels: parsed.guildChannels || {}, // { [guildId]: { channelId, explicit: boolean } }
    anchorPrices: parsed.anchorPrices || {},   // { [itemCode]: { price, updatedAt } }
    lastSnapshot: parsed.lastSnapshot || null, // cached latest 30m snapshot
    userAlerts: Array.isArray(parsed.userAlerts) ? parsed.userAlerts : [],
  };
}

let store = loadStore();

function saveStore({ throwOnError = false } = {}) {
  writeJsonAtomic(STORE_PATH, store, { throwOnError });
}

/**
 * Auto-register fallback alert channel for a guild when commands are used,
 * unless an admin has already explicitly configured a channel (or turned it off).
 */
export function registerFallbackGuildChannel(guildId, channelId) {
  if (!guildId || !channelId) return;
  const cur = store.guildChannels[guildId];
  if (!cur) {
    store.guildChannels[guildId] = { channelId, explicit: false };
    saveStore();
  }
}

/**
 * Explicitly set or disable the global ±2.5% @🪖︲Pemain WarEra  alert channel for a guild.
 */
export function configureAlertChannel(guildId, channelIdOrOff) {
  if (!guildId) {
    throw new Error('Command ini hanya dapat dijalankan di dalam server (Guild) Discord.');
  }
  if (channelIdOrOff === 'off' || channelIdOrOff === null) {
    store.guildChannels[guildId] = { channelId: null, explicit: true, disabled: true };
    saveStore();
    const embed = new EmbedBuilder()
      .setColor(0x64748b)
      .setTitle('🔕 Notifikasi Global Market Alert Dinonaktifkan')
      .setDescription(
        `Alert otomatis <@&${getAlertRoleId()}> (±2.5%) telah dinonaktifkan untuk server ini.\nKetik \`/alertchannel\` atau \`!alertchannel\` di channel tujuan kapan saja untuk mengaktifkannya kembali.`
      );
    return { embeds: [embed] };
  }

  store.guildChannels[guildId] = {
    channelId: channelIdOrOff,
    explicit: true,
    disabled: false,
  };
  saveStore({ throwOnError: true });

  const intervalMin = getIntervalMinutes();
  const thresh = getThresholdPct();

  const embed = new EmbedBuilder()
    .setColor(0x10b981)
    .setTitle('🔔 Channel Market Alert Diatur')
    .setDescription(
      [
        `Channel <#${channelIdOrOff}> berhasil ditetapkan sebagai channel **Global Market Alert**!`,
        `• **Ambang Pergerakan:** \`±${thresh}%\` (tag <@&${getAlertRoleId()}>)`,
        `• **Interval Cek Pasar:** Setiap \`${intervalMin} menit\` (hemat request API, mengecek transaksi Buy & Sell aktual)`,
      ].join('\n')
    );
  return { embeds: [embed] };
}

/**
 * Fetch 30-minute market snapshot across all tradable items using minimal batched API calls (~3-5 requests total).
 * Captures executed trade prices (Buy-side & Sell-side) + live Order Book Best Bid & Best Ask.
 */
export async function fetchMarketSnapshot30m() {
  const intervalMs = getIntervalMinutes() * 60_000;
  const cutoffMs = Date.now() - intervalMs;

  // 1. Fresh spot prices (1 request)
  const prices = await warera.call('itemTrading.getPrices');
  const codes = Object.keys(prices || {});
  if (!codes.length) return null;

  // 2. Top Buy/Sell order book for all 24 items in 1 request + recent trading txs in last 30m (max 4 pages)
  const [topOrdersMap, txs] = await Promise.all([
    warera.call('tradingOrder.getTopOrdersPerItemCode', { itemCodes: codes }).catch(() => ({})),
    warera
      .paginateTransactions({ transactionType: 'trading' }, { cutoffMs, maxPages: 4, limit: 100 })
      .catch(() => []),
  ]);

  const items = {};
  for (const code of codes) {
    const ob = topOrdersMap?.[code];
    const bestBid = ob?.buyOrders?.[0]?.price ?? null;
    const bestAsk = ob?.sellOrders?.[0]?.price ?? null;
    const spot = Number(prices[code] || 0);
    const mid =
      bestBid !== null && bestAsk !== null
        ? (bestBid + bestAsk) / 2
        : bestBid ?? bestAsk ?? spot;

    items[code] = {
      code,
      spot,
      bestBid,
      bestAsk,
      mid,
      lastTradePrice: null,
      lastBuyTxPrice: null,
      lastSellTxPrice: null,
      minTxPrice: null,
      maxTxPrice: null,
      txCount: 0,
      txVolume: 0,
    };
  }

  // `txs` are ordered newest -> oldest from `paginateTransactions`
  for (const tx of txs) {
    const code = tx.itemCode;
    const st = items[code];
    const qty = Number(tx.quantity || 0);
    const money = Number(tx.money || 0);
    if (!st || qty <= 0 || money <= 0) continue;

    const unitP = money / qty;
    if (st.lastTradePrice === null) {
      st.lastTradePrice = unitP;
    }
    if (st.minTxPrice === null || unitP < st.minTxPrice) st.minTxPrice = unitP;
    if (st.maxTxPrice === null || unitP > st.maxTxPrice) st.maxTxPrice = unitP;
    st.txCount += 1;
    st.txVolume += qty;

    // Classify executed trade side (Buy = taker lifted Ask / above mid; Sell = taker hit Bid / below mid)
    const isBuySide =
      st.bestAsk !== null && unitP >= st.bestAsk - 1e-7
        ? true
        : st.bestBid !== null && unitP <= st.bestBid + 1e-7
          ? false
          : unitP >= st.mid;

    if (isBuySide && st.lastBuyTxPrice === null) {
      st.lastBuyTxPrice = unitP;
    } else if (!isBuySide && st.lastSellTxPrice === null) {
      st.lastSellTxPrice = unitP;
    }
  }

  // Finalize effective current transaction price, buy price, and sell price
  for (const st of Object.values(items)) {
    st.currentPrice = st.lastTradePrice ?? st.spot ?? st.mid ?? 0;
    // Buy side (harga beli instan / transaksi buy) & Sell side (harga jual instan / transaksi sell)
    st.effectiveBuyPrice = st.lastBuyTxPrice ?? st.bestAsk ?? st.currentPrice;
    st.effectiveSellPrice = st.lastSellTxPrice ?? st.bestBid ?? st.currentPrice;
  }

  const snapshot = {
    checkedAt: new Date().toISOString(),
    items,
  };
  store.lastSnapshot = snapshot;
  saveStore();
  return snapshot;
}

function fmtPriceSmart(val) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '-';
  const n = Number(val);
  if (n >= 10) return fmtNum(n, 2);
  if (n >= 1) return fmtNum(n, 3);
  return fmtNum(n, 4);
}

/**
 * Add a custom target price alert for a user (`!alert <item> <harga>` / `/alert add`).
 */
export async function addUserPriceAlert({
  userId,
  username,
  guildId,
  channelId,
  itemQuery,
  priceInput,
  explicitDir = null,
}) {
  const itemCode = await resolveItemCode(itemQuery, { tradableOnly: true });
  const cleanedPrice = String(priceInput ?? '')
    .trim()
    .replace(',', '.');
  const targetPrice = Number(cleanedPrice);

  if (!Number.isFinite(targetPrice) || targetPrice <= 0) {
    throw new Error('Harga target tidak valid! Contoh penggunaan: `!alert iron 0.89`');
  }

  // Lightweight lookup using cached spot price (no heavy market scan!)
  const prices = await warera.getPrices();
  const snapItem = store.lastSnapshot?.items?.[itemCode];
  const currentPrice = snapItem?.currentPrice ?? Number(prices?.[itemCode] || 0);

  let direction = explicitDir;
  if (!direction) {
    // Default sesuai request: jika target <= harga sekarang -> alert saat turun ke harga itu (`below`).
    // Jika target > harga sekarang -> alert saat naik menyentuh harga itu (`above`).
    direction = targetPrice > currentPrice && currentPrice > 0 ? 'above' : 'below';
  }

  // Prevent exact duplicate alert by same user
  const existing = store.userAlerts.find(
    (a) =>
      a.userId === userId &&
      a.itemCode === itemCode &&
      a.direction === direction &&
      Math.abs(a.targetPrice - targetPrice) < 1e-7
  );
  if (existing) {
    throw new Error(
      `Anda sudah memiliki alert aktif **#${existing.id}** untuk ${fmtItem(itemCode)} pada target **${direction === 'below' ? '≤' : '≥'} ${fmtPriceSmart(targetPrice)} G**.`
    );
  }

  // Limit per user so store stays clean
  const userCount = store.userAlerts.filter((a) => a.userId === userId).length;
  if (userCount >= 25) {
    throw new Error('Maksimal 25 alert aktif per user. Hapus alert lama dengan `!alert hapus all` atau `!alerts`.');
  }

  const alertObj = {
    id: store.nextId++,
    userId,
    username,
    guildId: guildId || null,
    channelId,
    itemCode,
    targetPrice,
    direction, // 'below' | 'above'
    createdPrice: currentPrice,
    createdAt: new Date().toISOString(),
  };

  store.userAlerts.push(alertObj);
  if (guildId && channelId) registerFallbackGuildChannel(guildId, channelId);
  try {
    saveStore({ throwOnError: true });
  } catch (err) {
    store.userAlerts = store.userAlerts.filter((a) => a.id !== alertObj.id);
    throw err;
  }

  const condLabel =
    direction === 'below'
      ? `📉 Turun menyentuh / di bawah **≤ ${fmtPriceSmart(targetPrice)} G**`
      : `📈 Naik menyentuh / di atas **≥ ${fmtPriceSmart(targetPrice)} G**`;

  const diffPct =
    currentPrice > 0 ? ((targetPrice - currentPrice) / currentPrice) * 100 : 0;

  const embed = new EmbedBuilder()
    .setColor(direction === 'below' ? 0x0ea5e9 : 0x10b981)
    .setTitle(`🔔 Custom Price Alert Dibuat (#${alertObj.id})`)
    .setDescription(
      [
        `• **Item:** ${fmtItem(itemCode)} (**${prettyItemName(itemCode)}**)`,
        `• **Kondisi Trigger:** ${condLabel} (${fmtPct(diffPct)})`,
        `• **Harga Pasar Saat Ini:** \`${fmtPriceSmart(currentPrice)} G\``,
        `• **Notifikasi:** Tag <@${userId}> di <#${channelId}>`,
      ].join('\n')
    )
    .setFooter({
      text: `Pengecekan transaksi pasar berjalan otomatis setiap ${getIntervalMinutes()} menit • Ketik !alerts untuk melihat daftar`,
    });

  return { embeds: [embed] };
}

/**
 * List all active alerts belonging to `userId`.
 */
export async function listUserPriceAlerts(userId, username = 'User') {
  const prices = await warera.getPrices().catch(() => ({}));
  const mine = store.userAlerts.filter((a) => a.userId === userId);

  if (!mine.length) {
    const embed = new EmbedBuilder()
      .setColor(0x64748b)
      .setTitle(`🔔 Daftar Price Alert — ${username}`)
      .setDescription(
        [
          '_Anda belum memiliki custom price alert aktif._',
          '',
          '💡 **Cara membuat alert:**',
          '• `!alert <item> <harga>` — contoh: `!alert iron 0.89`',
          '• `/alert` — pasang target harga lewat Slash Command',
        ].join('\n')
      );
    return { embeds: [embed] };
  }

  const lines = mine.map((a) => {
    const cur =
      store.lastSnapshot?.items?.[a.itemCode]?.currentPrice ??
      prices?.[a.itemCode] ??
      a.createdPrice;
    const op = a.direction === 'below' ? '≤' : '≥';
    const icon = a.direction === 'below' ? '📉' : '📈';
    return `\`#${a.id}\` ${icon} ${fmtItem(a.itemCode)} target **${op} ${fmtPriceSmart(a.targetPrice)} G** *(sekarang: \`${fmtPriceSmart(cur)} G\`)* • <#${a.channelId}>`;
  });

  const embed = new EmbedBuilder()
    .setColor(0x0ea5e9)
    .setTitle(`🔔 Daftar Price Alert Aktif — ${username} (${mine.length})`)
    .setDescription(lines.join('\n'))
    .setFooter({
      text: 'Hapus alert tertentu: !alert hapus <id/item> • Hapus semua: klik tombol di bawah atau !alert hapus all',
    });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`alert_clear:${userId}`)
      .setLabel('🗑️ Hapus Semua Alert Saya')
      .setStyle(ButtonStyle.Danger)
  );

  return { embeds: [embed], components: [row] };
}

/**
 * Remove one or all alerts belonging to `userId`.
 */
export async function removeUserPriceAlert(userId, targetArg = 'all') {
  const raw = String(targetArg || '').trim().replace(/^#/, '');
  const low = raw.toLowerCase();
  if (!low) {
    throw new Error('Sebutkan ID alert, nama item, atau `all` (contoh: `!alert hapus 1` atau `!alert hapus all`).');
  }

  const before = store.userAlerts.length;
  if (low === 'all' || low === 'semua') {
    store.userAlerts = store.userAlerts.filter((a) => a.userId !== userId);
  } else if (/^\d+$/.test(low)) {
    const idNum = parseInt(low, 10);
    store.userAlerts = store.userAlerts.filter((a) => !(a.userId === userId && a.id === idNum));
  } else {
    const resolved = await resolveItemCode(raw, { tradableOnly: true }).catch(() => raw);
    store.userAlerts = store.userAlerts.filter(
      (a) =>
        !(
          a.userId === userId &&
          (a.itemCode.toLowerCase() === low || a.itemCode.toLowerCase() === String(resolved).toLowerCase())
        )
    );
  }

  const removedCount = before - store.userAlerts.length;
  saveStore({ throwOnError: true });

  const embed = new EmbedBuilder()
    .setColor(removedCount > 0 ? 0x10b981 : 0xf59e0b)
    .setTitle(removedCount > 0 ? '🗑️ Alert Berhasil Dihapus' : 'ℹ️ Alert Tidak Ditemukan')
    .setDescription(
      removedCount > 0
        ? `Berhasil menghapus **${removedCount}** custom price alert Anda.`
        : `Tidak ditemukan alert aktif milik Anda dengan kriteria \`${targetArg}\`.`
    );

  return { embeds: [embed], components: [] };
}

/**
 * Resolve list of target Discord channel IDs for global @🪖︲Pemain WarEra  ±2.5% alerts.
 */
function getGlobalAlertChannelIds() {
  const channelSet = new Set();
  const envCh = process.env.ALERT_CHANNEL_ID?.trim();
  if (envCh) {
    for (const id of envCh.split(',').map((s) => s.trim()).filter(Boolean)) {
      channelSet.add(id);
    }
  }
  for (const cfg of Object.values(store.guildChannels)) {
    if (cfg && !cfg.disabled && cfg.channelId) {
      channelSet.add(cfg.channelId);
    }
  }
  return [...channelSet];
}

/**
 * Execute one 30-minute check cycle:
 * 1. Fetch 30m executed transactions (Buy & Sell) + orderbook snapshot.
 * 2. Check global ±2.5% movers -> notify @🪖︲Pemain WarEra  in configured alert channels.
 * 3. Check custom per-user target alerts -> notify & tag <@userId> when triggered.
 */
export async function runMarketAlertCheckCycle(client) {
  try {
    const snapshot = await fetchMarketSnapshot30m();
    if (!snapshot || !snapshot.items) return;

    const nowIso = snapshot.checkedAt;
    const thresholdPct = getThresholdPct();
    const intervalMin = getIntervalMinutes();

    // ================= 1. GLOBAL ±2.5% MOVERS (@🪖︲Pemain WarEra ) =================
    const gainers = [];
    const losers = [];
    let storeChanged = false;

    for (const [code, st] of Object.entries(snapshot.items)) {
      if (!st.currentPrice || st.currentPrice <= 0) continue;

      const prevAnchor = store.anchorPrices[code];
      if (!prevAnchor || !prevAnchor.price || prevAnchor.price <= 0) {
        // First initialization: record baseline without firing false alerts
        store.anchorPrices[code] = { price: st.currentPrice, updatedAt: nowIso };
        storeChanged = true;
        continue;
      }

      const pct = ((st.currentPrice - prevAnchor.price) / prevAnchor.price) * 100;
      if (Math.abs(pct) >= thresholdPct) {
        const entry = {
          ...st,
          prevPrice: prevAnchor.price,
          pct,
        };
        if (pct > 0) gainers.push(entry);
        else losers.push(entry);

        // Reset anchor to currentPrice so we don't spam the same move again
        store.anchorPrices[code] = { price: st.currentPrice, updatedAt: nowIso };
        storeChanged = true;
      }
    }

    if (gainers.length > 0 || losers.length > 0) {
      gainers.sort((a, b) => b.pct - a.pct);
      losers.sort((a, b) => a.pct - b.pct);

      const fmtMoverLine = (m) => {
        const arrow = m.pct > 0 ? '🚀' : '🩸';
        const txInfo =
          m.txCount > 0
            ? ` · Vol ${intervalMin}m: \`${fmtInt(m.txVolume)}\` (${m.txCount} tx)`
            : '';
        return [
          `▸ ${arrow} ${fmtItem(m.code)} (**${prettyItemName(m.code)}**) — **${fmtPct(m.pct)}** (\`${fmtPriceSmart(m.prevPrice)} G\` ➔ **\`${fmtPriceSmart(m.currentPrice)} G\`**)`,
          `   └ Buy (Ask): \`${fmtPriceSmart(m.effectiveBuyPrice)} G\` · Sell (Bid): \`${fmtPriceSmart(m.effectiveSellPrice)} G\`${txInfo}`,
        ].join('\n');
      };

      const descParts = [
        `Terdeteksi pergerakan harga item **≥ ${thresholdPct}%** berdasarkan transaksi pasar (${intervalMin} menit terakhir):`,
      ];

      if (gainers.length > 0) {
        descParts.push('');
        descParts.push('📈  **𝙽𝙰𝙸𝙺 𝚃𝙸𝙽𝙶𝙶𝙸 (𝙿𝚄𝙼𝙿)**');
        descParts.push(...gainers.map(fmtMoverLine));
      }

      if (losers.length > 0) {
        descParts.push('');
        descParts.push('📉  **𝚃𝚄𝚁𝚄𝙽 𝙳𝙰𝙻𝙰𝙼 (𝙳𝙸𝙿 / 𝙲𝚁𝙰𝚂𝙷)**');
        descParts.push(...losers.map(fmtMoverLine));
      }

      const globalEmbed = new EmbedBuilder()
        .setColor(losers.length >= gainers.length ? 0xef4444 : 0x10b981)
        .setTitle(`🚨 WarEra Market Alert — Pergerakan Harga ±${thresholdPct}%`)
        .setDescription(descParts.join('\n').slice(0, 3950))
        .setFooter({ text: `IDNS-Bot Market Monitor • Cek otomatis per ${intervalMin} menit` })
        .setTimestamp();

      const roleId = getAlertRoleId();
      const mentionTag = `<@&${roleId}>`;
      const allowedMentions = { roles: [roleId] };

      const targetChannels = getGlobalAlertChannelIds();
      for (const chId of targetChannels) {
        const ch = await client.channels.fetch(chId).catch(() => null);
        if (ch?.isTextBased?.()) {
          await ch
            .send({
              content: `🚨 ${mentionTag} **Market Price Alert (±${thresholdPct}%)!**`,
              embeds: [globalEmbed],
              allowedMentions,
            })
            .catch((e) => console.warn(`⚠️ Gagal kirim global alert ke channel ${chId}:`, e.message));
        }
      }
    }

    // ================= 2. CUSTOM PER-USER TARGET ALERTS =================
    if (store.userAlerts.length > 0) {
      const remainingAlerts = [];
      const triggeredByChannel = new Map();

      for (const al of store.userAlerts) {
        const st = snapshot.items[al.itemCode];
        if (!st || !st.currentPrice) {
          remainingAlerts.push(al);
          continue;
        }

        let isHit = false;
        let hitPrice = st.currentPrice;

        if (al.direction === 'below') {
          // Trigger if current trade price, 30m lowest executed trade, or live Ask price touched <= targetPrice
          const candidates = [st.currentPrice, st.minTxPrice, st.bestAsk].filter(
            (x) => x !== null && Number.isFinite(x) && x > 0
          );
          const lowestObserved = Math.min(...candidates);
          if (lowestObserved <= al.targetPrice + 1e-9) {
            isHit = true;
            hitPrice = lowestObserved;
          }
        } else {
          // Trigger if current trade price, 30m highest executed trade, or live Bid price touched >= targetPrice
          const candidates = [st.currentPrice, st.maxTxPrice, st.bestBid].filter(
            (x) => x !== null && Number.isFinite(x) && x > 0
          );
          const highestObserved = Math.max(...candidates);
          if (highestObserved >= al.targetPrice - 1e-9) {
            isHit = true;
            hitPrice = highestObserved;
          }
        }

        if (isHit) {
          storeChanged = true;
          const fallbackCh =
            (al.guildId && store.guildChannels[al.guildId]?.channelId) ||
            process.env.ALERT_CHANNEL_ID?.trim() ||
            null;
          const destCh = al.channelId || fallbackCh;
          if (destCh) {
            if (!triggeredByChannel.has(destCh)) triggeredByChannel.set(destCh, []);
            triggeredByChannel.get(destCh).push({ alert: al, st, hitPrice });
          }
        } else {
          remainingAlerts.push(al);
        }
      }

      store.userAlerts = remainingAlerts;

      for (const [chId, hits] of triggeredByChannel.entries()) {
        const ch = await client.channels.fetch(chId).catch(() => null);
        if (!ch?.isTextBased?.()) continue;

        for (const { alert, st, hitPrice } of hits) {
          const op = alert.direction === 'below' ? '≤' : '≥';
          const dirWord = alert.direction === 'below' ? 'turun menyentuh' : 'naik menyentuh';
          const userEmbed = new EmbedBuilder()
            .setColor(alert.direction === 'below' ? 0x0ea5e9 : 0x10b981)
            .setTitle(`🎯 Target Harga Tercapai — ${prettyItemName(alert.itemCode)}`)
            .setDescription(
              [
                `Halo <@${alert.userId}>! Harga ${fmtItem(alert.itemCode)} telah **${dirWord} \`${fmtPriceSmart(hitPrice)} G\`** (Target Anda: **${op} ${fmtPriceSmart(alert.targetPrice)} G**).`,
                '',
                `• **Transaksi Terakhir:** \`${fmtPriceSmart(st.currentPrice)} G\``,
                `• **Harga Buy (Ask):** \`${fmtPriceSmart(st.effectiveBuyPrice)} G\` · **Harga Sell (Bid):** \`${fmtPriceSmart(st.effectiveSellPrice)} G\``,
                st.txCount > 0
                  ? `• **Rentang Transaksi ${intervalMin}m:** \`${fmtPriceSmart(st.minTxPrice)} – ${fmtPriceSmart(st.maxTxPrice)} G\` (${st.txCount} tx)`
                  : '',
              ]
                .filter(Boolean)
                .join('\n')
            )
            .setFooter({ text: `Alert #${alert.id} selesai & otomatis dinonaktifkan • Pasang lagi dengan !alert ${alert.itemCode} <harga>` })
            .setTimestamp();

          await ch
            .send({
              content: `🔔 <@${alert.userId}> **Alert Harga ${prettyItemName(alert.itemCode)} (${op} ${fmtPriceSmart(alert.targetPrice)} G) Tercapai!**`,
              embeds: [userEmbed],
              allowedMentions: { users: [alert.userId] },
            })
            .catch((e) => console.warn(`⚠️ Gagal kirim user alert ke channel ${chId}:`, e.message));
        }
      }
    }

    if (storeChanged) {
      saveStore();
    }
  } catch (err) {
    console.error('⚠️ Error pada pengecekan berkala Market Alert:', err.message);
  }
}

let _stopMonitor = null;

/**
 * Start background 30-minute market transaction & alert monitor.
 */
export function startMarketAlertMonitor(client) {
  _stopMonitor?.();
  const intervalMin = getIntervalMinutes();
  const intervalMs = intervalMin * 60_000;

  console.log(
    `💾 Alert Store: ${STORE_PATH} (${store.userAlerts.length} custom alert aktif dimuat)`
  );
  console.log(
    `🔔 Market Alert Monitor aktif: cek transaksi Buy/Sell setiap ${intervalMin} menit (Global ±${getThresholdPct()}% Role <@&${getAlertRoleId()}> & Custom User Alert)`
  );

  _stopMonitor = startIntervalMonitor(() => runMarketAlertCheckCycle(client), {
    intervalMs,
    initialDelayMs: 8_000,
  });
}
