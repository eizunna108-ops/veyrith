import { describe, expect, it } from 'vitest';
import { VEYRITH_ID_REGEX } from '@veyrith/shared';
import {
  generateVeyrithId,
  hashPasswordArgon2id,
  sha256Hex,
  timingSafeEqualHex,
  verifyPasswordArgon2id,
} from '../src/common/crypto.util.js';

describe('crypto & vey_ ID utilities', () => {
  it('generates unique vey_<ULID> identifiers', () => {
    const a = generateVeyrithId();
    const b = generateVeyrithId();
    expect(a).toMatch(VEYRITH_ID_REGEX);
    expect(b).toMatch(VEYRITH_ID_REGEX);
    expect(a).not.toBe(b);
  });

  it('hashes passwords with Argon2id and verifies them', async () => {
    const hash = await hashPasswordArgon2id('CorrectHorseBatteryStaple!');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPasswordArgon2id(hash, 'CorrectHorseBatteryStaple!')).toBe(true);
    expect(await verifyPasswordArgon2id(hash, 'WrongPassword123')).toBe(false);
  });

  it('produces deterministic SHA-256 hex digests and compares timing-safely', () => {
    const digest = sha256Hex('sample-token');
    expect(digest).toHaveLength(64);
    expect(timingSafeEqualHex(digest, sha256Hex('sample-token'))).toBe(true);
    expect(timingSafeEqualHex(digest, sha256Hex('other-token'))).toBe(false);
  });
});
