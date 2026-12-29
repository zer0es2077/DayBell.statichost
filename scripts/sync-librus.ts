import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchLibrusSyncPayload } from '../server/librusConnector.ts';
import { encryptLibrusSyncPayload } from '../server/syncCrypto.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function writeGithubOutput(key: string, value: string): void {
  const outputPath = process.env.GITHUB_OUTPUT;
  if (!outputPath) return;
  try {
    fs.appendFileSync(outputPath, `${key}=${value}\n`, 'utf8');
  } catch {
    // Ignore if GITHUB_OUTPUT is not writable locally
  }
}

async function main() {
  const login = process.env.LIBRUS_LOGIN?.trim() ?? '';
  const password = (process.env.LIBRUS_PASSWORD ?? '').replace(/[\r\n]+$/, '');
  const passphrase = process.env.DAYBELL_SYNC_PASSPHRASE?.trim() ?? '';

  const missing: string[] = [];
  if (!login) missing.push('LIBRUS_LOGIN');
  if (!password) missing.push('LIBRUS_PASSWORD');
  if (!passphrase) missing.push('DAYBELL_SYNC_PASSPHRASE');

  if (missing.length > 0) {
    const msg = `[daybell-sync] Missing secrets: ${missing.join(', ')}. Add them under Settings -> Secrets and variables -> Actions -> Repository secrets to enable automatic Librus sync.`;
    console.log(`::warning::${msg} Skipping Librus sync.`);
    writeGithubOutput('synced', 'false');
    return;
  }

  if (passphrase.length < 8) {
    const msg = '[daybell-sync] DAYBELL_SYNC_PASSPHRASE must be at least 8 characters.';
    console.log(`::warning::${msg} Skipping Librus sync.`);
    writeGithubOutput('synced', 'false');
    return;
  }

  console.log('[daybell-sync] Connecting to Librus Synergia...');
  const payload = await fetchLibrusSyncPayload({
    login,
    password,
    source: 'github-actions',
  });

  const encrypted = encryptLibrusSyncPayload(payload, passphrase);
  const publicDir = path.join(ROOT_DIR, 'public');
  fs.mkdirSync(publicDir, { recursive: true });
  const outPath = path.join(publicDir, 'librus-sync.enc.json');
  fs.writeFileSync(outPath, `${JSON.stringify(encrypted, null, 2)}\n`, 'utf8');
  writeGithubOutput('synced', 'true');

  // Never log personal school text or credentials — log counts only
  console.log(
    `[daybell-sync] Encrypted feed written (${payload.lessons.length} lessons, ${payload.exemptions.length} cancellations, ${payload.tests.length} tests, ${payload.homework.length} homework, ${payload.messages.length} notices, ${payload.grades?.length ?? 0} grades, ${payload.attendance?.length ?? 0} attendance subjects, lucky #${payload.luckyNumber?.number ?? '-'}).`,
  );
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : 'Unknown error';
  writeGithubOutput('synced', 'false');
  console.log(
    `::warning::[daybell-sync] Librus sync skipped (${message}). Continuing without failing deployment.`,
  );
});
