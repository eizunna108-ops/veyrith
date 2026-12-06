import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';
import {
  decodeStrictBase64Key32,
  type TokenEncryptionKeyRing,
} from '../common/token-crypto.util.js';

dotenv.config({ path: fileURLToPath(new URL('../../../../.env', import.meta.url)) });

const POSITIVE_INT_REGEX = /^[1-9][0-9]*$/;

function validateTrustedGitHubBaseUrl(
  raw: string,
  kind: 'OAUTH' | 'API',
  nodeEnv: 'development' | 'test' | 'production',
): string | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.username !== '' || u.password !== '' || u.search !== '' || u.hash !== '') return null;
  if (u.pathname !== '/' && u.pathname !== '') return null;
  const trustedHost = kind === 'OAUTH' ? 'github.com' : 'api.github.com';
  if (u.protocol === 'https:' && u.hostname === trustedHost && u.port === '') {
    return u.origin;
  }
  if (
    nodeEnv === 'test' &&
    u.protocol === 'http:' &&
    (u.hostname === '127.0.0.1' || u.hostname === 'localhost')
  ) {
    return u.origin;
  }
  return null;
}

const RawEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  WEB_URL: z.string().url().optional(),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  AUTH_SESSION_SECRET: z
    .string()
    .min(32, 'AUTH_SESSION_SECRET must be at least 32 characters')
    .refine(
      (v) => v.startsWith('replace_with_') === false,
      'AUTH_SESSION_SECRET must not use placeholder value',
    ),
  COOKIE_SECURE: z.enum(['true', 'false']).optional(),
  TOKEN_ENCRYPTION_KEY: z
    .string()
    .min(1, 'TOKEN_ENCRYPTION_KEY is required')
    .refine(
      (v) => v.startsWith('replace_with_') === false,
      'TOKEN_ENCRYPTION_KEY must not use placeholder value',
    )
    .refine(
      (v) => decodeStrictBase64Key32(v) !== null,
      'TOKEN_ENCRYPTION_KEY must be strict base64 decoding to exactly 32 bytes',
    ),
  TOKEN_ENCRYPTION_KEY_VERSION: z
    .string()
    .optional()
    .default('1')
    .refine(
      (v) => POSITIVE_INT_REGEX.test(v.trim()),
      'TOKEN_ENCRYPTION_KEY_VERSION must be a positive integer',
    )
    .transform((v) => Number(v.trim())),
  TOKEN_ENCRYPTION_PREVIOUS_KEYS_JSON: z.string().optional(),
  GITHUB_CLIENT_ID: z.string().optional().default(''),
  GITHUB_CLIENT_SECRET: z.string().optional().default(''),
  GITHUB_CALLBACK_URL: z.string().url().optional(),
  GITHUB_OAUTH_BASE_URL: z.string().url().optional().default('https://github.com'),
  GITHUB_API_BASE_URL: z.string().url().optional().default('https://api.github.com'),
  SYNC_WORKER_ENABLED: z.enum(['true', 'false']).optional(),
  SYNC_WORKER_POLL_MS: z.coerce.number().int().min(500).max(60000).optional().default(3000),
});

export interface AppEnv {
  NODE_ENV: 'development' | 'test' | 'production';
  API_PORT: number;
  WEB_URL: string;
  DATABASE_URL: string;
  AUTH_SESSION_SECRET: string;
  COOKIE_SECURE: boolean;
  TOKEN_ENCRYPTION_KEY: string;
  TOKEN_ENCRYPTION_KEY_VERSION: number;
  TOKEN_KEY_RING: TokenEncryptionKeyRing;
  GITHUB_CLIENT_ID: string;
  GITHUB_CLIENT_SECRET: string;
  GITHUB_CALLBACK_URL: string;
  GITHUB_OAUTH_BASE_URL: string;
  GITHUB_API_BASE_URL: string;
  SYNC_WORKER_ENABLED: boolean;
  SYNC_WORKER_POLL_MS: number;
}

export function parseEnv(rawEnv: Record<string, string | undefined>): AppEnv {
  const parsed = RawEnvSchema.safeParse(rawEnv);
  if (parsed.success === false) {
    const details = parsed.error.issues.map(
      (i) => `${i.path.length > 0 ? i.path.join('.') : 'ENV'}: ${i.message}`,
    );
    throw new Error(`Invalid environment configuration (${details.join('; ')})`);
  }
  const d = parsed.data;
  if (d.NODE_ENV === 'production') {
    if (d.WEB_URL === undefined || new URL(d.WEB_URL).protocol !== 'https:') {
      throw new Error(
        'Invalid environment configuration (WEB_URL: HTTPS WEB_URL is required in production)',
      );
    }
    if (d.COOKIE_SECURE === 'false') {
      throw new Error(
        'Invalid environment configuration (COOKIE_SECURE: COOKIE_SECURE cannot be false in production)',
      );
    }
    if (
      d.GITHUB_CALLBACK_URL === undefined ||
      new URL(d.GITHUB_CALLBACK_URL).protocol !== 'https:'
    ) {
      throw new Error(
        'Invalid environment configuration (GITHUB_CALLBACK_URL: HTTPS GITHUB_CALLBACK_URL is required in production)',
      );
    }
  }
  const oauthBase = validateTrustedGitHubBaseUrl(d.GITHUB_OAUTH_BASE_URL, 'OAUTH', d.NODE_ENV);
  if (oauthBase === null) {
    throw new Error(
      'Invalid environment configuration (GITHUB_OAUTH_BASE_URL: must be https://github.com)',
    );
  }
  const apiBase = validateTrustedGitHubBaseUrl(d.GITHUB_API_BASE_URL, 'API', d.NODE_ENV);
  if (apiBase === null) {
    throw new Error(
      'Invalid environment configuration (GITHUB_API_BASE_URL: must be https://api.github.com)',
    );
  }
  const activeKey = decodeStrictBase64Key32(d.TOKEN_ENCRYPTION_KEY);
  if (activeKey === null) {
    throw new Error(
      'Invalid environment configuration (TOKEN_ENCRYPTION_KEY: invalid 32-byte base64 key)',
    );
  }
  const keys = new Map<number, Buffer>([[d.TOKEN_ENCRYPTION_KEY_VERSION, activeKey]]);
  if (
    d.TOKEN_ENCRYPTION_PREVIOUS_KEYS_JSON !== undefined &&
    d.TOKEN_ENCRYPTION_PREVIOUS_KEYS_JSON.trim().length > 0
  ) {
    let parsedRing: unknown;
    try {
      parsedRing = JSON.parse(d.TOKEN_ENCRYPTION_PREVIOUS_KEYS_JSON);
    } catch {
      throw new Error(
        'Invalid environment configuration (TOKEN_ENCRYPTION_PREVIOUS_KEYS_JSON: must be valid JSON)',
      );
    }
    if (parsedRing === null || typeof parsedRing !== 'object' || Array.isArray(parsedRing)) {
      throw new Error(
        'Invalid environment configuration (TOKEN_ENCRYPTION_PREVIOUS_KEYS_JSON: must be a version-to-key object)',
      );
    }
    for (const [verStr, keyVal] of Object.entries(parsedRing as Record<string, unknown>)) {
      if (POSITIVE_INT_REGEX.test(verStr) === false) {
        throw new Error(
          'Invalid environment configuration (TOKEN_ENCRYPTION_PREVIOUS_KEYS_JSON: key versions must be positive integers)',
        );
      }
      const ver = Number(verStr);
      if (ver === d.TOKEN_ENCRYPTION_KEY_VERSION) {
        throw new Error(
          'Invalid environment configuration (TOKEN_ENCRYPTION_PREVIOUS_KEYS_JSON: version collides with active TOKEN_ENCRYPTION_KEY_VERSION)',
        );
      }
      const buf = typeof keyVal === 'string' ? decodeStrictBase64Key32(keyVal) : null;
      if (buf === null) {
        throw new Error(
          `Invalid environment configuration (TOKEN_ENCRYPTION_PREVIOUS_KEYS_JSON: key for version ${ver} must be strict 32-byte base64)`,
        );
      }
      keys.set(ver, buf);
    }
  }
  return {
    NODE_ENV: d.NODE_ENV,
    API_PORT: d.API_PORT,
    WEB_URL: d.WEB_URL ?? 'http://localhost:3000',
    DATABASE_URL: d.DATABASE_URL,
    AUTH_SESSION_SECRET: d.AUTH_SESSION_SECRET,
    COOKIE_SECURE: d.NODE_ENV === 'production' ? true : d.COOKIE_SECURE === 'true',
    TOKEN_ENCRYPTION_KEY: d.TOKEN_ENCRYPTION_KEY,
    TOKEN_ENCRYPTION_KEY_VERSION: d.TOKEN_ENCRYPTION_KEY_VERSION,
    TOKEN_KEY_RING: { activeVersion: d.TOKEN_ENCRYPTION_KEY_VERSION, keys },
    GITHUB_CLIENT_ID: d.GITHUB_CLIENT_ID,
    GITHUB_CLIENT_SECRET: d.GITHUB_CLIENT_SECRET,
    GITHUB_CALLBACK_URL:
      d.GITHUB_CALLBACK_URL ?? 'http://localhost:4000/api/v1/integrations/github/callback',
    GITHUB_OAUTH_BASE_URL: oauthBase,
    GITHUB_API_BASE_URL: apiBase,
    SYNC_WORKER_ENABLED:
      d.SYNC_WORKER_ENABLED !== undefined
        ? d.SYNC_WORKER_ENABLED === 'true'
        : d.NODE_ENV !== 'test',
    SYNC_WORKER_POLL_MS: d.SYNC_WORKER_POLL_MS,
  };
}

let cachedEnv: AppEnv | null = null;
export function getEnv(): AppEnv {
  if (cachedEnv) return cachedEnv;
  cachedEnv = parseEnv(process.env);
  return cachedEnv;
}
export function resetEnvCacheForTests(): void {
  cachedEnv = null;
}
