import crypto from 'node:crypto';
import { config } from '../config.js';

const MAGIC = Buffer.from('RCMSBK01');

/**
 * AES-256-GCM encryption for database backups.
 *
 * File layout: MAGIC(8) | salt(16) | iv(12) | authTag(16) | ciphertext
 * The key is derived from RCMS_BACKUP_ENCRYPTION_KEY with scrypt, so operators can supply a
 * high-entropy passphrase instead of a raw 32-byte key. In production the variable is
 * mandatory (see security/envValidation.ts) and the development fallback is rejected.
 */
function deriveKey(salt: Buffer): Buffer {
  return crypto.scryptSync(config.backup.encryptionKey, salt, 32, { N: 16384, r: 8, p: 1 });
}

export function encryptBackup(plaintext: Buffer): Buffer {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(salt), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([MAGIC, salt, iv, tag, ciphertext]);
}

export function isEncryptedBackup(buf: Buffer): boolean {
  return buf.length > MAGIC.length + 44 && buf.subarray(0, MAGIC.length).equals(MAGIC);
}

export function decryptBackup(payload: Buffer): Buffer {
  if (!isEncryptedBackup(payload)) throw new Error('Not an RCMS encrypted backup file.');
  const salt = payload.subarray(8, 24);
  const iv = payload.subarray(24, 36);
  const tag = payload.subarray(36, 52);
  const ciphertext = payload.subarray(52);
  const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey(salt), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}
