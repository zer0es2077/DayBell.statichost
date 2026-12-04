import crypto from 'node:crypto';
import type { EncryptedLibrusFeed, LibrusSyncPayload } from '../src/types.ts';

export const LIBRUS_KDF_ITERATIONS = 250_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const KEY_BYTES = 32;
const AUTH_TAG_BYTES = 16;

/**
 * Encrypts a LibrusSyncPayload with AES-256-GCM (PBKDF2-SHA256 key derivation).
 * Appends the 16-byte GCM authentication tag to the ciphertext so browser
 * SubtleCrypto (`crypto.subtle.decrypt`) can decrypt it directly with zero extra libraries.
 */
export function encryptLibrusSyncPayload(
  payload: LibrusSyncPayload,
  passphrase: string,
): EncryptedLibrusFeed {
  const cleanPass = passphrase.trim();
  if (cleanPass.length < 8) {
    throw new Error('DAYBELL_SYNC_PASSPHRASE must be at least 8 characters long.');
  }

  const salt = crypto.randomBytes(SALT_BYTES);
  const iv = crypto.randomBytes(IV_BYTES);
  const key = crypto.pbkdf2Sync(cleanPass, salt, LIBRUS_KDF_ITERATIONS, KEY_BYTES, 'sha256');

  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv, {
    authTagLength: AUTH_TAG_BYTES,
  });
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const combined = Buffer.concat([encrypted, authTag]);

  return {
    schemaVersion: 1,
    kind: 'daybell-librus-encrypted-feed',
    alg: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations: LIBRUS_KDF_ITERATIONS,
    syncedAt: payload.syncedAt,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    ciphertext: combined.toString('base64'),
  };
}

/**
 * Node-side decryptor mirroring browser SubtleCrypto decryption (useful for CLI verification).
 */
export function decryptLibrusSyncPayloadNode(
  feed: EncryptedLibrusFeed,
  passphrase: string,
): LibrusSyncPayload {
  const cleanPass = passphrase.trim();
  const salt = Buffer.from(feed.salt, 'base64');
  const iv = Buffer.from(feed.iv, 'base64');
  const combined = Buffer.from(feed.ciphertext, 'base64');
  if (combined.length <= AUTH_TAG_BYTES) {
    throw new Error('Encrypted payload is malformed.');
  }

  const ciphertext = combined.subarray(0, combined.length - AUTH_TAG_BYTES);
  const authTag = combined.subarray(combined.length - AUTH_TAG_BYTES);
  const iterations =
    typeof feed.iterations === 'number' && feed.iterations >= 100_000
      ? feed.iterations
      : LIBRUS_KDF_ITERATIONS;

  const key = crypto.pbkdf2Sync(cleanPass, salt, iterations, KEY_BYTES, 'sha256');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv, {
    authTagLength: AUTH_TAG_BYTES,
  });
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  return JSON.parse(decrypted) as LibrusSyncPayload;
}
