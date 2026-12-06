import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { parseEnv } from '../src/config/env.js';

const VALID_KEY = crypto.randomBytes(32).toString('base64');
const VALID_PREV_KEY = crypto.randomBytes(32).toString('base64');
const VALID_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function baseEnv(
  overrides: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  return {
    NODE_ENV: 'development',
    DATABASE_URL: 'postgresql://veyrith_app:pw@localhost:5432/veyrith_dev',
    AUTH_SESSION_SECRET: VALID_SESSION_SECRET,
    TOKEN_ENCRYPTION_KEY: VALID_KEY,
    TOKEN_ENCRYPTION_KEY_VERSION: '1',
    ...overrides,
  };
}

describe('environment validation', () => {
  it('validates development, test, and production configs cleanly', () => {
    const dev = parseEnv(baseEnv());
    expect(dev.COOKIE_SECURE).toBe(false);
    expect(dev.SYNC_WORKER_ENABLED).toBe(true);
    expect(dev.GITHUB_OAUTH_BASE_URL).toBe('https://github.com');
    expect(dev.GITHUB_API_BASE_URL).toBe('https://api.github.com');
    expect(dev.TOKEN_KEY_RING.keys.get(1)?.length).toBe(32);

    const testEnv = parseEnv(
      baseEnv({ NODE_ENV: 'test', GITHUB_API_BASE_URL: 'http://127.0.0.1:4567' }),
    );
    expect(testEnv.SYNC_WORKER_ENABLED).toBe(false);
    expect(testEnv.GITHUB_API_BASE_URL).toBe('http://127.0.0.1:4567');

    const prod = parseEnv(
      baseEnv({
        NODE_ENV: 'production',
        WEB_URL: 'https://veyrith.example',
        GITHUB_CALLBACK_URL: 'https://api.veyrith.example/api/v1/integrations/github/callback',
        COOKIE_SECURE: 'true',
        TOKEN_ENCRYPTION_KEY_VERSION: '2',
        TOKEN_ENCRYPTION_PREVIOUS_KEYS_JSON: JSON.stringify({ 1: VALID_PREV_KEY }),
      }),
    );
    expect(prod.COOKIE_SECURE).toBe(true);
    expect(prod.TOKEN_KEY_RING.activeVersion).toBe(2);
    expect(prod.TOKEN_KEY_RING.keys.size).toBe(2);
  });

  it('rejects invalid key lengths, bad key versions, insecure prod settings, and never leaks secret values', () => {
    const badKey = crypto.randomBytes(16).toString('base64');
    expect(() => parseEnv(baseEnv({ TOKEN_ENCRYPTION_KEY: badKey }))).toThrow(
      /TOKEN_ENCRYPTION_KEY/,
    );
    try {
      parseEnv(baseEnv({ TOKEN_ENCRYPTION_KEY: badKey }));
    } catch (err) {
      expect((err as Error).message).not.toContain(badKey);
    }
    expect(() => parseEnv(baseEnv({ TOKEN_ENCRYPTION_KEY_VERSION: '0' }))).toThrow(
      /TOKEN_ENCRYPTION_KEY_VERSION/,
    );
    expect(() => parseEnv(baseEnv({ TOKEN_ENCRYPTION_KEY_VERSION: '1.5' }))).toThrow(
      /TOKEN_ENCRYPTION_KEY_VERSION/,
    );
    expect(() => parseEnv(baseEnv({ NODE_ENV: 'production' }))).toThrow(/WEB_URL/);
    expect(() =>
      parseEnv(baseEnv({ NODE_ENV: 'production', WEB_URL: 'http://veyrith.example' })),
    ).toThrow(/WEB_URL/);
    expect(() =>
      parseEnv(
        baseEnv({ NODE_ENV: 'production', WEB_URL: 'https://app.example', COOKIE_SECURE: 'false' }),
      ),
    ).toThrow(/COOKIE_SECURE/);
    expect(() =>
      parseEnv(
        baseEnv({
          NODE_ENV: 'production',
          WEB_URL: 'https://app.example',
          GITHUB_CALLBACK_URL: 'http://api.example/cb',
        }),
      ),
    ).toThrow(/GITHUB_CALLBACK_URL/);
  });

  it('rejects arbitrary external or insecure GitHub endpoint URLs', () => {
    const prodBase = {
      NODE_ENV: 'production',
      WEB_URL: 'https://app.example',
      GITHUB_CALLBACK_URL: 'https://api.example/api/v1/integrations/github/callback',
    };
    expect(() => parseEnv(baseEnv({ GITHUB_OAUTH_BASE_URL: 'https://evil.example' }))).toThrow(
      /GITHUB_OAUTH_BASE_URL/,
    );
    expect(() =>
      parseEnv(baseEnv({ GITHUB_OAUTH_BASE_URL: 'https://github.com.evil.example' })),
    ).toThrow(/GITHUB_OAUTH_BASE_URL/);
    expect(() => parseEnv(baseEnv({ GITHUB_OAUTH_BASE_URL: 'http://github.com' }))).toThrow(
      /GITHUB_OAUTH_BASE_URL/,
    );
    expect(() =>
      parseEnv(baseEnv({ GITHUB_OAUTH_BASE_URL: 'https://user:pass@github.com' })),
    ).toThrow(/GITHUB_OAUTH_BASE_URL/);
    expect(() => parseEnv(baseEnv({ GITHUB_OAUTH_BASE_URL: 'https://github.com/custom' }))).toThrow(
      /GITHUB_OAUTH_BASE_URL/,
    );
    expect(() => parseEnv(baseEnv({ GITHUB_API_BASE_URL: 'https://attacker.example' }))).toThrow(
      /GITHUB_API_BASE_URL/,
    );
    expect(() => parseEnv(baseEnv({ GITHUB_API_BASE_URL: 'http://api.github.com' }))).toThrow(
      /GITHUB_API_BASE_URL/,
    );
    expect(() => parseEnv(baseEnv({ GITHUB_API_BASE_URL: 'http://127.0.0.1:4567' }))).toThrow(
      /GITHUB_API_BASE_URL/,
    );
    expect(() =>
      parseEnv(baseEnv({ NODE_ENV: 'test', GITHUB_API_BASE_URL: 'https://evil.example' })),
    ).toThrow(/GITHUB_API_BASE_URL/);
    expect(() =>
      parseEnv(baseEnv({ ...prodBase, GITHUB_OAUTH_BASE_URL: 'http://127.0.0.1:4567' })),
    ).toThrow(/GITHUB_OAUTH_BASE_URL/);
    expect(() =>
      parseEnv(baseEnv({ ...prodBase, GITHUB_API_BASE_URL: 'http://127.0.0.1:4567' })),
    ).toThrow(/GITHUB_API_BASE_URL/);
  });
});
