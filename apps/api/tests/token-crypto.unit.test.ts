import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  decryptOAuthToken,
  encryptOAuthToken,
  TokenCryptoError,
  type TokenEncryptionKeyRing,
} from '../src/common/token-crypto.util.js';

const keyV1 = crypto.randomBytes(32);
const keyV2 = crypto.randomBytes(32);
const ring: TokenEncryptionKeyRing = {
  activeVersion: 2,
  keys: new Map([
    [1, keyV1],
    [2, keyV2],
  ]),
};

describe('AES-256-GCM OAuth token encryption', () => {
  it('encrypts with fresh 12-byte IVs, AAD binding, and decrypts cleanly', () => {
    const ctx = { userId: 'vey_01ARZ3NDEKTSV4RRFFQ69G5FAV', provider: 'GITHUB' };
    const a = encryptOAuthToken('gho_secret_token_abc', ctx, ring);
    const b = encryptOAuthToken('gho_secret_token_abc', ctx, ring);
    expect(a.encryptionKeyVersion).toBe(2);
    expect(Buffer.from(a.tokenIv, 'base64')).toHaveLength(12);
    expect(Buffer.from(a.tokenAuthTag, 'base64')).toHaveLength(16);
    expect(a.tokenIv).not.toBe(b.tokenIv);
    expect(a.encryptedAccessToken).not.toBe(b.encryptedAccessToken);
    expect(decryptOAuthToken(a, ctx, ring)).toBe('gho_secret_token_abc');
  });

  it('supports decrypting tokens encrypted under older rotated key versions', () => {
    const ctx = { userId: 'vey_01ARZ3NDEKTSV4RRFFQ69G5FAV', provider: 'GITHUB' };
    const ringV1: TokenEncryptionKeyRing = { activeVersion: 1, keys: new Map([[1, keyV1]]) };
    const legacyPayload = encryptOAuthToken('gho_legacy_token', ctx, ringV1);
    expect(legacyPayload.encryptionKeyVersion).toBe(1);
    expect(decryptOAuthToken(legacyPayload, ctx, ring)).toBe('gho_legacy_token');
  });

  it('rejects tampered ciphertext, wrong AAD (userId/provider/keyVersion), invalid keys, and malformed payloads', () => {
    const ctx = { userId: 'vey_01ARZ3NDEKTSV4RRFFQ69G5FAV', provider: 'GITHUB' };
    const payload = encryptOAuthToken('gho_sensitive_token', ctx, ring);
    const tamperedBuf = Buffer.from(payload.encryptedAccessToken, 'base64');
    tamperedBuf[0] = (tamperedBuf[0] ?? 0) ^ 0xff;

    expect(() =>
      decryptOAuthToken(
        { ...payload, encryptedAccessToken: tamperedBuf.toString('base64') },
        ctx,
        ring,
      ),
    ).toThrow(TokenCryptoError);
    expect(() =>
      decryptOAuthToken(
        payload,
        { userId: 'vey_01ARZ3NDEKTSV4RRFFQ69G5FAW', provider: 'GITHUB' },
        ring,
      ),
    ).toThrow(TokenCryptoError);
    expect(() =>
      decryptOAuthToken(payload, { userId: ctx.userId, provider: 'STELLAR' }, ring),
    ).toThrow(TokenCryptoError);
    expect(() => decryptOAuthToken({ ...payload, encryptionKeyVersion: 1 }, ctx, ring)).toThrow(
      TokenCryptoError,
    );
    expect(() => decryptOAuthToken({ ...payload, encryptionKeyVersion: 99 }, ctx, ring)).toThrow(
      TokenCryptoError,
    );
    expect(() => decryptOAuthToken({ ...payload, tokenIv: 'not-valid-b64!' }, ctx, ring)).toThrow(
      TokenCryptoError,
    );
    expect(() =>
      decryptOAuthToken(
        { ...payload, tokenAuthTag: Buffer.alloc(8).toString('base64') },
        ctx,
        ring,
      ),
    ).toThrow(TokenCryptoError);
    const badKeyRing: TokenEncryptionKeyRing = {
      activeVersion: 1,
      keys: new Map([[1, Buffer.alloc(16)]]),
    };
    expect(() => encryptOAuthToken('gho_test', ctx, badKeyRing)).toThrow(TokenCryptoError);
  });
});
