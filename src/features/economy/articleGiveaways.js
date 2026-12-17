import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EmbedBuilder } from 'discord.js';
import { warera } from '../../api/wareraClient.js';
import { getAlertRoleId } from './priceAlerts.js';
import { readJson, startIntervalMonitor, writeJsonAtomic } from '../../utils/jsonStore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.ALERT_DATA_DIR
  ? path.resolve(process.env.ALERT_DATA_DIR)
  : path.resolve(__dirname, '../../../data');
const STORE_PATH = path.join(DATA_DIR, 'articles.json');

const DEFAULT_INTERVAL_MIN = 30;
const FETCH_LIMIT = 100; // halaman sweep penuh
const FEED_PAGE = 20; // halaman siklus normal (inkremental)
const PAGES_MAX = 10;
const LOOKBACK_MS = 96 * 60 * 60_000; // durasi drop bervariasi (24-72 jam terlihat di API); ambil margin
const NULL_CAP = 500;
// Giveaway terstruktur: artikel menyimpan drop lewat atribut ini, bukan sekadar kata "giveaway".
const DROP_RE = /data-giveaway-id="([0-9a-fA-F]{24})"/g;

// Pakai knob yang sama dengan market alert: satu jadwal untuk semua monitor.
function getIntervalMinutes() {
  const val = Number(process.env.ALERT_INTERVAL_MINUTES);
  return Number.isFinite(val) && val >= 1 ? val : DEFAULT_INTERVAL_MIN;
}

function loadStore() {
  const parsed = readJson(STORE_PATH, 'data/articles.json') || {};
  return {
    seeded: !!parsed.seeded,
    guildChannels: parsed.guildChannels || {},
    sent: parsed.sent && typeof parsed.sent === 'object' ? parsed.sent : {}, // { [dropId]: record } penanda sudah dikirim
    observed: parsed.observed && typeof parsed.observed === 'object' ? parsed.observed : {}, // { [dropId]: record } snapshot untuk daftar
    lastArticleId: parsed.lastArticleId || null, // artikel terbaru yang sudah diproses
    lastScanAt: parsed.lastScanAt || null,
  };
}

let store = loadStore();

/** Hapus record yang dropnya sudah berakhir; giveaway berakhir tidak pernah dipakai lagi. */
function pruneRecords(map) {
  const now = Date.now();
  for (const [id, rec] of Object.entries(map)) {
    if (!rec || typeof rec !== 'object') continue; // null/legacy marker: dedupe saja
    const ends = Date.parse(rec.endsAt);
    if (Number.isFinite(ends) && ends < now) delete map[id];
  }
}

function saveStore({ throwOnError = false } = {}) {
  pruneRecords(store.sent);
  pruneRecords(store.observed);
  // Drop yang hilang/disemai tercatat null tanpa endsAt; batasi jumlahnya agar file tidak tumbuh terus.
  const nullIds = Object.keys(store.sent).filter((id) => store.sent[id] === null);
  for (const id of nullIds.slice(0, Math.max(0, nullIds.length - NULL_CAP))) delete store.sent[id];
  writeJsonAtomic(STORE_PATH, store, { throwOnError });
}

function recordOf(a, d) {
  return {
    articleId: a._id,
    title: a.title,
    endsAt: d.endsAt,
    prize: d.prize,
    count: d.count,
    gems: d.gems,
    gemsPerWinner: d.gemsPerWinner,
    entrantsCount: d.entrantsCount,
    notifiedAt: new Date().toISOString(),
  };
}

function activeRecords() {
  const now = Date.now();
  return Object.values(store.observed)
    .filter((r) => r && typeof r === 'object' && Date.parse(r.endsAt) > now)
    .sort((x, y) => (Number(y.gems) || 0) - (Number(x.gems) || 0));
}

/** Isi snapshot dari API tanpa mengirim notif (dipakai saat daftar kosong). */
async function refreshObserved() {
  const items = await fetchLatestArticles();
  const now = Date.now();
  for (const { article: a, dropId } of dropRefs(items)) {
    if (store.observed[dropId] !== undefined) continue;
    const d = await getDrop(dropId).catch((e) => {
      console.warn(`⚠️ Gagal ambil drop ${dropId} untuk daftar:`, e.message);
      return null;
    });
    if (isLive(d, now)) store.observed[dropId] = recordOf(a, d);
  }
  store.lastScanAt = new Date().toISOString();
  saveStore();
  return items.length;
}

function articleUrl(a) {
  return `https://app.warera.io/article/${a._id}`; // app hanya resolve URL berbasis _id
}

// Discord tidak punya mode RTL; isolasi bidi (setara HTML `<bdi>`) membiarkan arah teks ditentukan isinya.
const RTL_RE = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const isolate = (text) => (RTL_RE.test(text) ? `\u2068${text}\u2069` : text);

function truncate(text, max) {
  const s = String(text || '');
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function timeTag(iso) {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? `<t:${Math.floor(ms / 1000)}:R>` : '-';
}

function monitorFooter() {
  return `IDNS-Bot Giveaway Monitor • Cek otomatis per ${getIntervalMinutes()} menit`;
}

function prizeLabel(d) {
  if (d.prize === 'gems') {
    const count = Number(d.count) || 1;
    const perWinner = Number(d.gemsPerWinner) || (Number(d.gems) || 0) / count;
    return count > 1 ? `${count} × ${Math.round(perWinner)} gems` : `${Math.round(perWinner)} gems`;
  }
  if (d.prize === 'supporterPlan') return `supporter plan x${d.count || 1}`;
  return `${d.prize} x${d.count || 1}`;
}

function dropIds(content) {
  return [...String(content || '').matchAll(DROP_RE)].map((m) => m[1]);
}

/** Sweep penuh: semua artikel dalam jendela lookback (dipakai saat cold start & list on-demand). */
async function fetchLatestArticles() {
  const cutoff = Date.now() - LOOKBACK_MS;
  const out = [];
  let cursor;
  for (let page = 0; page < PAGES_MAX; page += 1) {
    const input = { type: 'last', limit: FETCH_LIMIT };
    if (cursor) input.cursor = cursor;
    const res = await warera.call('article.getArticlesPaginated', input);
    // Feed sudah berisi artikel yang bisa dibaca publik; `isPublic` menandai status lain, bukan akses.
    const items = (res?.items || []).filter((a) => !a.isDeleted);
    out.push(...items);
    const oldest = Date.parse(items.at(-1)?.publishedAt);
    if (!res?.nextCursor || !Number.isFinite(oldest) || oldest < cutoff) break;
    cursor = res.nextCursor;
  }
  return out;
}

/**
 * Ambil hanya artikel yang lebih baru dari `lastArticleId`. Halaman berikutnya
 * diikuti sampai artikel penanda ketemu (atau halaman habis).
 */
async function fetchNewArticles() {
  if (!store.lastArticleId) {
    const all = await fetchLatestArticles();
    return { items: all, newestId: all[0]?._id || null };
  }

  const out = [];
  let newestId = null;
  let cursor;
  let reachedKnown = false;
  for (let page = 0; page < PAGES_MAX; page += 1) {
    const input = { type: 'last', limit: FEED_PAGE };
    if (cursor) input.cursor = cursor;
    const res = await warera.call('article.getArticlesPaginated', input);
    const items = (res?.items || []).filter((a) => !a.isDeleted);
    if (!items.length) break;
    newestId ??= items[0]._id;
    const hit = items.findIndex((a) => a._id === store.lastArticleId);
    out.push(...(hit >= 0 ? items.slice(0, hit) : items));
    if (hit >= 0) {
      reachedKnown = true;
      break;
    }
    if (!res?.nextCursor) break;
    cursor = res.nextCursor;
  }
  // Pointer tidak ketemu dalam batas halaman: jangan lompati celah, sweep penuh.
  if (!reachedKnown) {
    const all = await fetchLatestArticles();
    return { items: all, newestId: all[0]?._id || null };
  }
  return { items: out, newestId };
}

async function getDrop(dropId) {
  try {
    return await warera.call('subGiftDrop.getView', { dropId });
  } catch (err) {
    if (err?.status === 404) return null; // drop benar-benar hilang
    throw err; // error sementara: jangan dianggap selesai, biar dicoba lagi
  }
}

/** Pasangan artikel + dropId unik dari feed, urut dari artikel terbaru. */
function* dropRefs(items) {
  const seen = new Set();
  for (const a of items) {
    for (const id of dropIds(a.content)) {
      if (seen.has(id)) continue;
      seen.add(id);
      yield { article: a, dropId: id };
    }
  }
}

function isLive(drop, now) {
  return !!drop && !drop.isDrawn && Date.parse(drop.endsAt) > now;
}

function getGiveawayTargets() {
  const targets = new Map(); // channelId -> roleId
  for (const cfg of Object.values(store.guildChannels)) {
    if (!cfg || !cfg.channelId || cfg.disabled) continue;
    if (!targets.has(cfg.channelId)) targets.set(cfg.channelId, cfg.roleId || getAlertRoleId());
  }
  return [...targets.entries()].map(([channelId, roleId]) => ({ channelId, roleId }));
}

function dropEmbed(a, d) {
  return new EmbedBuilder()
    .setColor(0x8b5cf6)
    .setTitle(isolate(`🎁 ${truncate(a.title, 240)}`))
    .setURL(articleUrl(a))
    .setDescription(
      [d.message ? `>>> ${isolate(d.message)}` : '', '**Baca artikel untuk syarat & cara ikut.**']
        .filter(Boolean)
        .join('\n')
        .slice(0, 3900)
    )
    .addFields(
      { name: 'Hadiah', value: `**${prizeLabel(d)}**`, inline: true },
      { name: 'Peserta', value: String(d.entrantsCount ?? 0), inline: true },
      { name: 'Berakhir', value: timeTag(d.endsAt), inline: true }
    )
    .setFooter({ text: monitorFooter() })
    .setTimestamp();
}

export function configureGiveawayChannel(guildId, channelIdOrOff, roleId = null) {
  if (!guildId) {
    throw new Error('Command ini hanya dapat dijalankan di dalam server (Guild) Discord.');
  }
  if (channelIdOrOff === 'off' || channelIdOrOff === null) {
    store.guildChannels[guildId] = {
      channelId: null,
      roleId: store.guildChannels[guildId]?.roleId ?? null, // simpan pilihan role saat dimatikan
      explicit: true,
      disabled: true,
    };
    saveStore();
    return {
      embeds: [
        new EmbedBuilder()
          .setColor(0x64748b)
          .setTitle('🔕 Notifikasi Giveaway Dinonaktifkan')
          .setDescription(
            [
              'Server ini berhenti menerima notif giveaway baru.',
              'Aktifkan lagi kapan saja dengan `/giveawaychannel` atau `!giveawaychannel` di channel tujuan.',
            ].join('\n')
          )
          .setFooter({ text: monitorFooter() }),
      ],
    };
  }
  store.guildChannels[guildId] = {
    channelId: channelIdOrOff,
    roleId: roleId ?? store.guildChannels[guildId]?.roleId ?? null,
    explicit: true,
    disabled: false,
  };
  saveStore({ throwOnError: true });
  return {
    embeds: [
      new EmbedBuilder()
        .setColor(0x8b5cf6)
        .setTitle('🎁 Channel Giveaway Diatur')
        .setDescription(`Giveaway baru akan dikirim otomatis ke <#${channelIdOrOff}>.`)
        .addFields(
          { name: '📢 Channel', value: `<#${channelIdOrOff}>`, inline: true },
          { name: '⏱️ Interval', value: `\`${getIntervalMinutes()} menit\``, inline: true },
          { name: '🔔 Tag', value: `<@&${store.guildChannels[guildId].roleId || getAlertRoleId()}>`, inline: true }
        )
        .setFooter({ text: monitorFooter() }),
    ],
  };
}

export async function buildGiveawayList(limit = 20) {
  const max = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 20);
  // Snapshot dari store: instan dan tetap jalan saat API down. Sweep penuh hanya saat kosong.
  let scanned = null;
  // Tanpa giveaway aktif, jangan sweep tiap panggilan; cukup sekali per menit.
  const stale = !store.lastScanAt || Date.now() - Date.parse(store.lastScanAt) > 60_000;
  if (!activeRecords().length && stale) scanned = await refreshObserved();
  const found = activeRecords();
  const total = found.length;
  const shown = found.slice(0, max);

  if (!shown.length) {
    return {
      embeds: [
        new EmbedBuilder()
          .setColor(0x64748b)
          .setTitle('🎁 Tidak Ada Giveaway Aktif')
          .setDescription(
            [
              'Tidak ada drop giveaway aktif yang tercatat.',
              'Aktifkan notif otomatis dengan `/giveawaychannel` atau `!giveawaychannel`.',
            ].join('\n')
          )
          .setFooter({ text: monitorFooter() }),
      ],
    };
  }

  const parts = [`🎁 ${total} giveaway aktif`];
  if (total > shown.length) parts.push(`menampilkan ${shown.length}`);
  if (scanned !== null) parts.push(`${scanned} artikel dipindai`);

  return {
    embeds: [
      new EmbedBuilder()
        .setColor(0x8b5cf6)
        .setTitle(parts.join(' · '))
        .setDescription(
          shown
            .map(
              (r, i) =>
                `${i + 1}. [${isolate(truncate(r.title, 60))}](<${articleUrl({ _id: r.articleId })}>) — **${prizeLabel(r)}** · ${r.entrantsCount ?? 0} peserta · ${timeTag(r.endsAt)}`
            )
            .join('\n')
            .slice(0, 3900)
        )
        .setFooter({ text: monitorFooter() })
        .setTimestamp(store.lastScanAt ? new Date(store.lastScanAt) : new Date()),
    ],
  };
}

export async function runGiveawayCheckCycle(client) {
  try {
    const { items, newestId } = await fetchNewArticles();
    if (!items.length) {
      if (!store.seeded) {
        store.seeded = true;
        saveStore();
      }
      return;
    }

    const refs = [];
    for (const ref of dropRefs(items)) {
      if (store.sent[ref.dropId] !== undefined) continue;
      refs.push(ref);
    }
    if (!refs.length) {
      store.seeded = true;
      if (newestId) store.lastArticleId = newestId;
      saveStore();
      return;
    }

    // Run pertama: tandai saja, jangan kirim backlog lama.
    if (!store.seeded) {
      for (const ref of refs) store.sent[ref.dropId] = null;
      store.seeded = true;
      if (newestId) store.lastArticleId = newestId;
      saveStore();
      return;
    }

    const now = Date.now();
    const posts = [];
    let hadError = false;
    for (const ref of refs) {
      let d;
      try {
        d = await getDrop(ref.dropId);
      } catch (e) {
        hadError = true;
        console.warn(`⚠️ Gagal ambil drop ${ref.dropId}, dicoba lagi nanti:`, e.message);
        continue; // jangan ditandai sent, retry tick berikutnya
      }
      if (!isLive(d, now)) {
        store.sent[ref.dropId] = null; // 404/ended/drawn: jangan diulang
        continue;
      }
      posts.push({ article: ref.article, drop: d, failed: false });
    }

    for (const { channelId, roleId } of getGiveawayTargets()) {
      const ch = await client.channels.fetch(channelId).catch(() => null);
      const canSend = ch?.isTextBased?.();
      for (const p of posts) {
        if (!canSend) {
          p.failed = true;
          hadError = true;
          continue;
        }
        try {
          await ch.send({
            content: `<@&${roleId}>`,
            embeds: [dropEmbed(p.article, p.drop)],
            allowedMentions: { roles: [roleId] },
          });
        } catch (e) {
          p.failed = true;
          hadError = true;
          console.warn(`⚠️ Gagal kirim giveaway ke channel ${channelId}:`, e.message);
        }
      }
    }

    // Gagal terkirim tidak ditandai sent, jadi dicoba lagi pada tick berikutnya.
    for (const p of posts) {
      const rec = recordOf(p.article, p.drop);
      store.observed[p.drop.dropId] = rec; // snapshot daftar, terlepas dari hasil kirim
      if (!p.failed) store.sent[p.drop.dropId] = rec;
    }
    // Pointer hanya maju kalau semua artikel terbaru selesai diproses.
    if (!hadError && newestId) store.lastArticleId = newestId;
    store.lastScanAt = new Date().toISOString();
    saveStore();
  } catch (err) {
    console.error('⚠️ Error pada pengecekan Giveaway:', err.message);
  }
}

let _stopMonitor = null;

export function startGiveawayMonitor(client) {
  _stopMonitor?.();
  const intervalMin = getIntervalMinutes();
  console.log(
    `🎁 Giveaway Monitor aktif: cek drop artikel baru setiap ${intervalMin} menit (${getGiveawayTargets().length} channel terdaftar)`
  );
  _stopMonitor = startIntervalMonitor(() => runGiveawayCheckCycle(client), {
    intervalMs: intervalMin * 60_000,
    initialDelayMs: 12_000,
  });
}
