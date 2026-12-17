import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { warera } from './api/wareraClient.js';
import { getCountriesMap } from './api/resolvers.js';
import { COMMAND_MAP, COMMANDS } from './commands/registry.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

/**
 * Automated live smoke test against `api2.warera.io` using the configured WARERA_API_TOKEN.
 * Verifies every Economy & War Guide feature + PNG chart/card rendering!
 */
const tests = [
  ['help', []],
  ['spy', ['macaril', '1']],
  ['trade', ['macaril', '7']],
  ['stock', ['macaril', '7']],
  ['holders', ['bread', '2']],
  ['orderbook', ['bread']],
  ['queue', ['macaril', 'scraps']],
  ['orders', ['macaril']],
  ['history', ['bread', '14']],
  ['movers', ['1d']],
  ['pnl', ['macaril', '7']],
  ['market', []],
  ['ae', ['7']],
  ['factory', ['macaril']],
  ['moves', ['macaril']],
  ['items', []],
  ['donation', ['indonesia', '1']],
  ['craft', ['all']],
  ['idcard', ['macaril']],
  ['mu', ['IDNS']],
  ['mugrowth', ['IDNS']],
  ['league', ['IDNS']],
  ['wars', []],
  ['war', ['indonesia']],
  ['contracts', ['IDNS']],
  ['giveaways', ['5']],
];

// Dynamically pick an active battle's attacker country to also verify `mercdmg` live!
const activeRes = await warera.call('battle.getBattles', { isActive: true, limit: 1 }).catch(() => null);
const cMap = await getCountriesMap().catch(() => new Map());
const firstBattle = activeRes?.items?.[0];
if (firstBattle?.attacker?.country && cMap.get(firstBattle.attacker.country)) {
  const activeCountryName = cMap.get(firstBattle.attacker.country).name;
  tests.push(['war', [activeCountryName]]);
  tests.push(['mercdmg', [activeCountryName]]);
}

console.log(`🧪 Menguji ${tests.length} fitur dari total ${COMMANDS.length} command terdaftar ke live API WarEra...\n`);

let passed = 0;
let failed = 0;

for (const [cmdName, args] of tests) {
  const cmd = COMMAND_MAP.get(cmdName);
  const t0 = Date.now();
  try {
    const res = await cmd.runPrefix([...args]);
    const ms = Date.now() - t0;
    const title = res?.embeds?.[0]?.data?.title || 'OK';
    const hasImg = res?.files?.length ? ` [🖼️ PNG ${(res.files[0].attachment.length / 1024).toFixed(1)} KB]` : '';
    const hasComp = res?.components?.length ? ` [🎛️ ${res.components.length} UI row]` : '';
    console.log(`✅ [${cmdName.padEnd(10)}] (${String(ms).padStart(4)}ms) -> ${title}${hasImg}${hasComp}`);
    passed++;
  } catch (err) {
    console.error(`❌ [${cmdName.padEnd(10)}] ERROR:`, err.message);
    failed++;
  }
}

console.log(`\n📊 Hasil Verifikasi: ${passed} BERHASIL, ${failed} GAGAL.`);
if (failed > 0) process.exit(1);
