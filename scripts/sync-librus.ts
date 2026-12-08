import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchLibrusSyncPayload } from '../server/librusConnector.ts';
import { encryptLibrusSyncPayload } from '../server/syncCrypto.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

async function main() {
  const login = process.env.LIBRUS_LOGIN?.trim() ?? '';
  const password = process.env.LIBRUS_PASSWORD ?? '';
  const passphrase = process.env.DAYBELL_SYNC_PASSPHRASE?.trim() ?? '';
  const eventName = process.env.GITHUB_EVENT_NAME ?? '';

  const missing: string[] = [];
  if (!login) missing.push('LIBRUS_LOGIN');
  if (!password) missing.push('LIBRUS_PASSWORD');
  if (!passphrase) missing.push('DAYBELL_SYNC_PASSPHRASE');

  if (missing.length > 0) {
    const msg = `[daybell-sync] Missing secrets: ${missing.join(', ')}. Make sure they are added under Repository secrets (not Environment secrets).`;
    if (eventName === 'workflow_dispatch' || eventName === 'schedule') {
      console.error(msg);
      process.exit(1);
    }
    console.log(`${msg} Skipping Librus sync for this code-push build.`);
    return;
  }

  if (passphrase.length < 8) {
    console.error('[daybell-sync] DAYBELL_SYNC_PASSPHRASE must be at least 8 characters.');
    process.exit(1);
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

  // Never log personal school text or credentials — log counts only
  console.log(
    `[daybell-sync] Encrypted feed written (${payload.lessons.length} lessons, ${payload.exemptions.length} cancellations, ${payload.tests.length} tests, ${payload.homework.length} homework, ${payload.messages.length} notices, ${payload.grades?.length ?? 0} grades, ${payload.attendance?.length ?? 0} attendance subjects, lucky #${payload.luckyNumber?.number ?? '-'}).`,
  );
}

main().catch((err) => {
  console.error('[daybell-sync] Failed:', err instanceof Error ? err.message : 'Unknown error');
  process.exit(1);
});
