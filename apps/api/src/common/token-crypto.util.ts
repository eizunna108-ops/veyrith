import crypto from 'node:crypto';

const STRICT_BASE64_REGEX = /^[A-Za-z0-9+/]+={0,2}$/;
const AES_GCM_IV_BYTES = 12;
const AES_GCM_TAG_BYTES = 16;
const AES_256_KEY_BYTES = 32;

export class TokenCryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TokenCryptoError';
  }
}

export interface TokenAadContext {
  userId: string;
  provider: string;
  keyVersion: number;
}

export interface EncryptedTokenPayload {
  encryptedAccessToken: string;
  tokenIv: string;
  tokenAuthTag: string;
  encryptionKeyVersion: number;
}

export interface TokenEncryptionKeyRing {
  activeVersion: number;
  keys: ReadonlyMap<number, Buffer>;
}

export function decodeStrictBase64Key32(raw: string): Buffer | null {
  const trimmed = raw.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length % 4 !== 0 ||
    STRICT_BASE64_REGEX.test(trimmed) === false
  ) {
    return null;
  }
  const decoded = Buffer.from(trimmed, 'base64');
  if (decoded.length !== AES_256_KEY_BYTES || decoded.toString('base64') !== trimmed) {
    return null;
  }
  return decoded;
}

function decodeStrictBase64(raw: string, expectedLength?: number): Buffer {
  const trimmed = raw.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length % 4 !== 0 ||
    STRICT_BASE64_REGEX.test(trimmed) === false
  ) {
    throw new TokenCryptoError('Malformed encrypted payload encoding');
  }
  const buf = Buffer.from(trimmed, 'base64');
  if (buf.toString('base64') !== trimmed) {
    throw new TokenCryptoError('Malformed encrypted payload encoding');
  }
  if (expectedLength !== undefined && buf.length !== expectedLength) {
    throw new TokenCryptoError('Invalid encrypted payload component length');
  }
  return buf;
}

export function buildTokenAad(ctx: TokenAadContext): Buffer {
  if (ctx.userId.trim().length === 0 || ctx.provider.trim().length === 0) {
    throw new TokenCryptoError('Invalid AAD binding context');
  }
  if (Number.isInteger(ctx.keyVersion) === false || ctx.keyVersion < 1) {
    throw new TokenCryptoError('Invalid encryption key version');
  }
  return Buffer.from(
    JSON.stringify({
      domain: 'veyrith:oauth-token',
      userId: ctx.userId,
      provider: ctx.provider,
      keyVersion: ctx.keyVersion,
    }),
    'utf8',
  );
}

function resolveKey(keyRing: TokenEncryptionKeyRing, version: number): Buffer {
  const key = keyRing.keys.get(version);
  if (key === undefined || key.length !== AES_256_KEY_BYTES) {
    throw new TokenCryptoError('Encryption key version is unavailable or invalid');
  }
  return key;
}

export function encryptOAuthToken(
  plaintext: string,
  ctx: Omit<TokenAadContext, 'keyVersion'>,
  keyRing: TokenEncryptionKeyRing,
): EncryptedTokenPayload {
  if (plaintext.length === 0) {
    throw new TokenCryptoError('Plaintext token must not be empty');
  }
  const keyVersion = keyRing.activeVersion;
  const key = resolveKey(keyRing, keyVersion);
  const iv = crypto.randomBytes(AES_GCM_IV_BYTES);
  const aad = buildTokenAad({ ...ctx, keyVersion });
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv, {
    authTagLength: AES_GCM_TAG_BYTES,
  });
  cipher.setAAD(aad);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    encryptedAccessToken: encrypted.toString('base64'),
    tokenIv: iv.toString('base64'),
    tokenAuthTag: authTag.toString('base64'),
    encryptionKeyVersion: keyVersion,
  };
}

export function decryptOAuthToken(
  payload: EncryptedTokenPayload,
  ctx: Omit<TokenAadContext, 'keyVersion'>,
  keyRing: TokenEncryptionKeyRing,
): string {
  const keyVersion = payload.encryptionKeyVersion;
  const key = resolveKey(keyRing, keyVersion);
  const iv = decodeStrictBase64(payload.tokenIv, AES_GCM_IV_BYTES);
  const authTag = decodeStrictBase64(payload.tokenAuthTag, AES_GCM_TAG_BYTES);
  const ciphertext = decodeStrictBase64(payload.encryptedAccessToken);
  if (ciphertext.length === 0) {
    throw new TokenCryptoError('Ciphertext must not be empty');
  }
  const aad = buildTokenAad({ ...ctx, keyVersion });
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv, {
      authTagLength: AES_GCM_TAG_BYTES,
    });
    decipher.setAuthTag(authTag);
    decipher.setAAD(aad);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    throw new TokenCryptoError('Failed to authenticate or decrypt token');
  }
}
