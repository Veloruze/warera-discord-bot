import fs from 'node:fs';
import path from 'node:path';

/** Read a JSON store file; returns null when missing or unreadable. */
export function readJson(filePath, label = filePath) {
  try {
    if (fs.existsSync(filePath)) return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    console.warn(`⚠️ Gagal membaca ${label}, membuat store baru:`, err.message);
  }
  return null;
}

/** Write a JSON store atomically (tmp file + rename) so a crash cannot truncate it. */
export function writeJsonAtomic(filePath, value, { throwOnError = false } = {}) {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(value, null, 2), 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    console.error(`❌ Gagal menyimpan ${filePath}:`, err.message);
    if (throwOnError) {
      throw new Error(
        `Gagal menyimpan data ke \`${filePath}\`: ${err.message}. Pastikan volume \`/app/data\` writable.`
      );
    }
  }
}

/** Run `run` after a delay and then on an interval; timers never keep the process alive. */
export function startIntervalMonitor(run, { intervalMs, initialDelayMs = 0 }) {
  const initTimer = setTimeout(run, initialDelayMs);
  initTimer.unref?.();
  const timer = setInterval(run, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}
