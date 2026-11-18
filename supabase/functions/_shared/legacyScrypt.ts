import { Buffer } from 'node:buffer';
import crypto from 'node:crypto';

export interface LegacyVerifyResult {
  matched: boolean;
  supported: boolean;
  reason?: string;
}

/**
 * Verifies salted scrypt hashes produced by Electron `electron/auth.cjs` & `electron/centralBackend.cjs`:
 *   crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), 64).toString('hex')
 */
export function verifyLegacyScryptPassword(
  password: string,
  saltHex: string | null | undefined,
  storedHashHex: string | null | undefined
): LegacyVerifyResult {
  if (!password || !saltHex || !storedHashHex) {
    return { matched: false, supported: false, reason: 'missing_legacy_credentials' };
  }

  const cleanSalt = String(saltHex).trim();
  const cleanHash = String(storedHashHex).trim();
  if (!/^[0-9a-f]+$/i.test(cleanSalt) || !/^[0-9a-f]+$/i.test(cleanHash)) {
    return { matched: false, supported: false, reason: 'unsupported_legacy_format' };
  }

  try {
    const saltBuf = Buffer.from(cleanSalt, 'hex');
    const storedBuf = Buffer.from(cleanHash, 'hex');
    const derived = crypto.scryptSync(password, saltBuf, storedBuf.length);
    if (derived.length !== storedBuf.length) {
      return { matched: false, supported: true };
    }
    const matched = crypto.timingSafeEqual(derived, storedBuf);
    return { matched, supported: true };
  } catch {
    return { matched: false, supported: false, reason: 'scrypt_execution_failed' };
  }
}

export function generateTemporaryPassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*';
  const all = upper + lower + digits + symbols;

  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);

  const pwd = [
    upper[bytes[0] % upper.length],
    lower[bytes[1] % lower.length],
    digits[bytes[2] % digits.length],
    symbols[bytes[3] % symbols.length],
  ];
  for (let i = 4; i < 12; i++) {
    pwd.push(all[bytes[i] % all.length]);
  }
  for (let i = pwd.length - 1; i > 0; i--) {
    const j = bytes[i] % (i + 1);
    [pwd[i], pwd[j]] = [pwd[j], pwd[i]];
  }
  return pwd.join('');
}
