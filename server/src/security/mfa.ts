import crypto from 'node:crypto';
import { config } from '../config.js';

/**
 * MFA readiness (TOTP / RFC 6238).
 *
 * Secrets are stored AES-256-GCM encrypted with a key derived from the session secret, so a
 * database-only leak does not expose second factors. Enrollment flows are exposed by
 * /api/v1/auth/mfa/*; recovery codes are a documented follow-up (docs/security-audit.md).
 */
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateTotpSecret(bytes = 20): string {
  const buf = crypto.randomBytes(bytes);
  let bits = '';
  for (const byte of buf) bits += byte.toString(2).padStart(8, '0');
  let out = '';
  for (let i = 0; i + 5 <= bits.length; i += 5) out += BASE32[parseInt(bits.slice(i, i + 5), 2)];
  return out;
}

function base32Decode(secret: string): Buffer {
  const clean = secret.replace(/=+$/, '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const ch of clean) {
    const idx = BASE32.indexOf(ch);
    if (idx === -1) continue;
    bits += idx.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

export function totpCode(secret: string, timestamp = Date.now(), stepSeconds = 30): string {
  const counter = Math.floor(timestamp / 1000 / stepSeconds);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', base32Decode(secret)).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) | ((hmac[offset + 1] & 0xff) << 16) | ((hmac[offset + 2] & 0xff) << 8) | (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, '0');
}

/** Verify a TOTP code with a ±1 step window and constant-time comparison. */
export function verifyTotp(secret: string, code: string, timestamp = Date.now(), stepSeconds = 30): boolean {
  const candidate = String(code ?? '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(candidate)) return false;
  for (const drift of [-1, 0, 1]) {
    const expected = totpCode(secret, timestamp + drift * stepSeconds * 1000, stepSeconds);
    if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(candidate))) return true;
  }
  return false;
}

function secretKey(): Buffer {
  return crypto.scryptSync(config.jwtSecret, 'rcms-mfa-secret-v1', 32, { N: 16384, r: 8, p: 1 });
}

export function encryptMfaSecret(secret: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', secretKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return `v1.${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${ciphertext.toString('base64url')}`;
}

export function decryptMfaSecret(stored: string): string {
  const [version, ivB64, tagB64, dataB64] = stored.split('.');
  if (version !== 'v1') throw new Error('Unsupported MFA secret format.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', secretKey(), Buffer.from(ivB64, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64url')), decipher.final()]).toString('utf8');
}

export function otpauthUrl(secret: string, username: string): string {
  const label = encodeURIComponent(`RCMS Sool:${username}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=RCMS%20Sool&algorithm=SHA1&digits=6&period=30`;
}
