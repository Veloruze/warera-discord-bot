import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Offline self-check: stubs the WarEra client and a Discord channel, no network.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'giveaway-check-'));
process.env.ALERT_DATA_DIR = tmpDir;

const { warera } = await import('./api/wareraClient.js');
const { buildGiveawayList, configureGiveawayChannel, runGiveawayCheckCycle } = await import(
  './features/economy/articleGiveaways.js'
);

const D = (n) => n.repeat(24).slice(0, 24); // 24 hex chars
const article = (id, title, dropId = null, category = 'news') => ({
  _id: id,
  title,
  content: `<p>hello</p>${dropId ? `<div data-giveaway-id="${dropId}"></div>` : ''}`,
  category,
  language: 'id',
  author: 'u1',
  slug: id,
  isPublished: true,
  isDeleted: false,
  isPublic: true,
  publishedAt: '2026-12-17T00:00:00.000Z',
});

const dropView = (dropId, over = {}) => ({
  dropId,
  articleId: 'x',
  prize: 'gems',
  gems: 600,
  gemsPerWinner: 600,
  count: 1,
  message: 'Happy birthday!',
  durationHours: 24,
  endsAt: new Date(Date.now() + 2 * 3600_000).toISOString(),
  entrantsCount: 398,
  isDrawn: false,
  ...over,
});

const apiError = (status, message) => Object.assign(new Error(message), { status });

let feed = []; // newest first, same as the real feed
let feedPage2 = null; // when set, the feed advertises an older page
const requests = [];
const drops = new Map();
let dropError = null; // thrown instead of the drop view when set
warera.call = async (procedure, input) => {
  requests.push({ procedure, ...input });
  if (procedure === 'article.getArticlesPaginated') {
    const limit = input.limit || 100;
    if (input.cursor) return { items: (feedPage2 || []).slice(0, limit), nextCursor: '' };
    const page = feed.slice(0, limit);
    return { items: page, nextCursor: feed.length > limit || feedPage2 ? 'cursor-1' : '' };
  }
  if (procedure === 'subGiftDrop.getView') {
    if (dropError) throw dropError;
    const d = drops.get(input.dropId);
    if (!d) throw apiError(404, 'WarEra API Error (404): not found');
    return d;
  }
  throw new Error(`unexpected procedure ${procedure}`);
};

let sendFail = false;
const sent = [];
const channel = {
  isTextBased: () => true,
  send: async (payload) => {
    if (sendFail) throw new Error('simulated 500');
    sent.push(payload);
  },
};
const client = { channels: { fetch: async () => channel } };
const lastFields = () => Object.fromEntries((sent.at(-1).embeds[0].data.fields || []).map((f) => [f.name, f.value]));
const readStore = () => JSON.parse(fs.readFileSync(path.join(tmpDir, 'articles.json'), 'utf8'));

// 1. First run only seeds: no notification, pointer set to newest article.
feed = [article('a1', 'Diskusi biasa')];
await runGiveawayCheckCycle(client);
assert.equal(sent.length, 0, 'first run must stay silent');
assert.equal(readStore().lastArticleId, 'a1', 'cold start sets the article pointer');

// 2. Plain article (no embedded drop) never notifies.
configureGiveawayChannel('g1', 'c1', '222222222222222222');
feed = [article('a2', 'Update', null, 'giveaway'), ...feed];
await runGiveawayCheckCycle(client);
assert.equal(sent.length, 0, 'article without data-giveaway-id must not notify');
assert.equal(readStore().lastArticleId, 'a2', 'pointer advances on clean cycles');

// 3. Active drop notifies with prize/entrants fields and the configured role.
const d1 = D('a');
drops.set(d1, dropView(d1));
feed = [article('a3', 'Drop Spesial', d1, 'roleplay'), ...feed];
await runGiveawayCheckCycle(client);
assert.equal(sent.length, 1, 'active drop must notify');
assert.match(sent[0].embeds[0].data.title, /Drop Spesial/);
assert.equal(lastFields().Hadiah, '**600 gems**');
assert.equal(lastFields().Peserta, '398');
assert.equal(sent[0].content, '<@&222222222222222222>', 'notification pings the configured role');

// 4. No duplicate for the same drop; incremental scan stops at the pointer.
await runGiveawayCheckCycle(client);
assert.equal(sent.length, 1, 'delivered drop must not be resent');

// 5. Ended drop and drawn drop are skipped.
const d2 = D('b');
const d3 = D('c');
drops.set(d2, dropView(d2, { endsAt: new Date(Date.now() - 60_000).toISOString() }));
drops.set(d3, dropView(d3, { isDrawn: true }));
feed = [article('a4', 'Ended drop', d2), article('a5', 'Drawn drop', d3), ...feed];
await runGiveawayCheckCycle(client);
assert.equal(sent.length, 1, 'ended/drawn drops must not notify');

// 6. A 404 drop is treated as gone and not retried.
const d4 = D('d');
feed = [article('a6', 'Gone drop', d4), ...feed];
await runGiveawayCheckCycle(client);
assert.equal(sent.length, 1, '404 drop must not notify');

// 7. A temporary API error must NOT advance the pointer; the article is retried.
const d5 = D('e');
drops.set(d5, dropView(d5, { gems: 50, gemsPerWinner: 50, entrantsCount: 669 }));
feed = [article('a7', 'Flaky drop', d5), ...feed];
dropError = apiError(500, 'WarEra API Error (500): boom');
await runGiveawayCheckCycle(client);
assert.equal(sent.length, 1, 'transient error must not notify');
assert.notEqual(readStore().lastArticleId, 'a7', 'pointer stays put after a transient error');
dropError = null;
await runGiveawayCheckCycle(client);
assert.equal(sent.length, 2, 'transient error must be retried next tick');
assert.match(sent.at(-1).embeds[0].data.title, /Flaky drop/);

// 8. A failed send is retried on the next tick.
const d6 = D('f');
drops.set(d6, dropView(d6));
feed = [article('a8', 'Retry drop', d6), ...feed];
sendFail = true;
await runGiveawayCheckCycle(client);
assert.equal(sent.length, 2, 'failed send records nothing');
assert.notEqual(readStore().lastArticleId, 'a8', 'pointer stays put after a failed send');
sendFail = false;
await runGiveawayCheckCycle(client);
assert.equal(sent.length, 3, 'failed drop is retried next tick');
assert.match(sent.at(-1).embeds[0].data.title, /Retry drop/);

// 9. `off` disables notifications; drops found while off are marked so re-enabling does not flood old ones.
configureGiveawayChannel('g1', 'off');
const d7 = D('7');
drops.set(d7, dropView(d7));
feed = [article('a9', 'Off drop', d7), ...feed];
await runGiveawayCheckCycle(client);
assert.equal(sent.length, 3, 'off must stop notifications');

// 10. Drop state, channel settings and pointer persist.
const stored = readStore();
assert.ok(stored.sent[d1], 'delivered drop persisted');
assert.ok(stored.sent[d5], 'retried drop persisted');
assert.ok(stored.sent[d4] !== undefined, '404 drop marked, never retried');
assert.ok(stored.sent[d7] !== undefined, 'drop found while off is marked, no backlog on re-enable');
assert.equal(stored.guildChannels.g1.disabled, true, 'channel off persisted');

// 11. The list reads the snapshot, not the API.
configureGiveawayChannel('g1', 'c2'); // re-enable without role: must keep the one chosen earlier
const listEmbed = (await buildGiveawayList(20)).embeds[0].data;
assert.equal(listEmbed.fields, undefined, 'list uses description, not fields');
assert.match(listEmbed.description, /Drop Spesial/, 'notified drop is in the snapshot');
assert.match(listEmbed.description, /— \*\*600 gems\*\*/, 'prize rendered from the store');
assert.match(listEmbed.footer.text, /^IDNS-Bot Giveaway Monitor • Cek otomatis per \d+ menit$/, 'footer matches the market monitor style');
assert.match(listEmbed.description, /^1\. \[.+\]\(<https:\/\/app\.warera\.io\/article\/.+\) — \*\*(\d+ gem(s)?|\d+ × \d+ gems|supporter plan x\d+)\*\* · \d+ peserta · <t:\d+:R>$/m, 'one line per item');

// 11b. An empty snapshot triggers one API sweep (older pages included) and fills the store.
const d8 = D('8');
drops.set(d8, dropView(d8, { prize: 'supporterPlan', count: 3 }));
feed = [article('fresh1', 'No drop here')];
feedPage2 = [article('b1', 'Older drop', d8)];
fs.writeFileSync(
  path.join(tmpDir, 'articles.json'),
  JSON.stringify({
    seeded: true,
    guildChannels: { g3: { channelId: 'c9', roleId: '333333333333333333', explicit: true, disabled: false } },
    sent: {},
    observed: {},
    lastArticleId: 'x',
  })
);
const listFresh = await import('./features/economy/articleGiveaways.js?list');
const swept = (await listFresh.buildGiveawayList(20)).embeds[0].data;
assert.ok(swept.description.includes('supporter plan x3'), 'sweep fills the snapshot from older pages');
assert.match(swept.title, /artikel dipindai/, 'title says how much was scanned');

// 12. Split-prize drops show count × gems per winner.
feedPage2 = null;
const d9 = D('5');
drops.set(d9, dropView(d9, { gems: 600, count: 3, gemsPerWinner: 200 }));
feed = [article('b2', 'Split prize', d9), ...feed];
await runGiveawayCheckCycle(client);
assert.equal(sent.length, 4, 'split prize drop must notify');
assert.equal(lastFields().Hadiah, '**3 × 200 gems**');
assert.equal(sent.at(-1).content, '<@&222222222222222222>', 'chosen role survives off/on');

// 13. RTL titles are bidi-isolated in the list.
const d10 = D('6');
drops.set(d10, dropView(d10, { prize: 'supporterPlan', count: 1 }));
feed = [article('c1', 'تجميعة الجيفاواي لليوم', d10), ...feed];
await runGiveawayCheckCycle(client);
const rtlList = (await buildGiveawayList(20)).embeds[0].data;
assert.match(rtlList.description, /\u2068[^\u2069]*\u2069/, 'RTL titles are bidi-isolated');

// 15. A pointer sitting on a later feed page is followed (offline ~3 jam).
const d12 = D('3');
drops.set(d12, dropView(d12));
feed = [
  article('n-drop', 'Drop after gap', d12),
  ...Array.from({ length: 19 }, (_, i) => article(`n${i}`, `New ${i}`)),
];
feedPage2 = [article('p-old', 'Old pointer')];
fs.writeFileSync(
  path.join(tmpDir, 'articles.json'),
  JSON.stringify({
    seeded: true,
    guildChannels: { g3: { channelId: 'c9', roleId: '333333333333333333', explicit: true, disabled: false } },
    sent: {},
    lastArticleId: 'p-old',
  })
);
const paged = await import('./features/economy/articleGiveaways.js?paged');
sent.length = 0;
await paged.runGiveawayCheckCycle(client);
assert.equal(sent.length, 1, 'drop newer than a page-2 pointer notifies');
assert.equal(sent[0].content, '<@&333333333333333333>', 'page-2 pointer keeps its own role');

// 16. A pointer that vanished falls back to a full sweep instead of skipping articles.
const d13 = D('4');
drops.set(d13, dropView(d13));
feed = [article('g-drop', 'Drop after missing pointer', d13)];
feedPage2 = null;
fs.writeFileSync(
  path.join(tmpDir, 'articles.json'),
  JSON.stringify({
    seeded: true,
    guildChannels: { g3: { channelId: 'c9', roleId: '333333333333333333', explicit: true, disabled: false } },
    sent: {},
    lastArticleId: 'deleted-article',
  })
);
const orphan = await import('./features/economy/articleGiveaways.js?orphan');
requests.length = 0;
sent.length = 0;
await orphan.runGiveawayCheckCycle(client);
assert.ok(requests.some((r) => r.limit === 100), 'pointer miss triggers a full sweep');
assert.equal(sent.length, 1, 'drop found by the sweep notifies');

// 17. Ended records are dropped from the store on save.
fs.writeFileSync(
  path.join(tmpDir, 'articles.json'),
  JSON.stringify({
    seeded: true,
    guildChannels: {},
    sent: {},
    observed: {
      [D('9')]: { articleId: 'a1', title: 'Old', endsAt: '2026-01-01T00:00:00.000Z', gems: 50 },
    },
    lastArticleId: null,
  })
);
const expired = await import('./features/economy/articleGiveaways.js?prune-ended');
expired.configureGiveawayChannel('g9', 'c9');
const afterPrune = JSON.parse(fs.readFileSync(path.join(tmpDir, 'articles.json'), 'utf8'));
assert.deepEqual(afterPrune.observed, {}, 'ended records are pruned');

// 18. Null entries from gone/seed drops stay bounded (prune on save).
const nulls = {};
for (let i = 0; i < 600; i += 1) nulls[`0${String(i).padStart(23, '0')}`] = null;
fs.writeFileSync(
  path.join(tmpDir, 'articles.json'),
  JSON.stringify({ seeded: true, guildChannels: {}, sent: nulls })
);
const fresh = await import('./features/economy/articleGiveaways.js?prune');
fresh.configureGiveawayChannel('g2', 'c2'); // triggers a save
const pruned = JSON.parse(fs.readFileSync(path.join(tmpDir, 'articles.json'), 'utf8'));
assert.equal(Object.values(pruned.sent).filter((v) => v === null).length, 500, 'null entries capped at 500');

console.log('✅ verify-giveaway: incremental pointer, drop-ID detection, prize/entrants, ended/drawn/404 skipped, transient error retry, send retry, no dupes, off works, store persists, nulls capped');
