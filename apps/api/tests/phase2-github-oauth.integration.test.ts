import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import dotenv from 'dotenv';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sha256Hex } from '../src/common/crypto.util.js';
import { decryptOAuthToken } from '../src/common/token-crypto.util.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
process.env.NODE_ENV = 'test';
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.GITHUB_CLIENT_ID = 'test-gh-client-id';
process.env.GITHUB_CLIENT_SECRET = 'test-gh-client-secret';
process.env.SYNC_WORKER_ENABLED = 'false';
process.env.GITHUB_CALLBACK_URL = 'http://localhost:4000/api/v1/integrations/github/callback';

function extractCookie(setCookie: string[] | string | undefined, name: string): string | null {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  for (const item of list) {
    if (item.startsWith(`${name}=`)) return (item.split(';')[0] ?? '').slice(name.length + 1);
  }
  return null;
}

describe('Phase 2.3 GitHub OAuth Integration', () => {
  let app: INestApplication;
  let pool: pg.Pool;
  let mockServer: http.Server;
  let githubSourceId: string;
  const revokedTokens: string[] = [];
  const ghIdA = 80000000 + Math.floor(Math.random() * 9000000);
  const ghIdB = ghIdA + 1;
  const tokenUsers = new Map<string, { id: number; login: string }>([
    ['gho_token_alice_1', { id: ghIdA, login: 'alice-gh' }],
    ['gho_token_alice_renamed', { id: ghIdA, login: 'alice-renamed' }],
    ['gho_token_other', { id: ghIdB, login: 'other-gh' }],
  ]);
  const runTag = `${Date.now()}_${Math.floor(Math.random() * 100000)}`;

  beforeAll(async () => {
    mockServer = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const bodyStr = Buffer.concat(chunks).toString('utf8');
        if (req.method === 'POST' && req.url === '/login/oauth/access_token') {
          const parsed = JSON.parse(bodyStr) as { code?: string };
          if (parsed.code === 'fail_exchange_code') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'bad_verification_code' }));
            return;
          }
          if (parsed.code === 'api_500_code') {
            res.writeHead(500);
            res.end('upstream error');
            return;
          }
          const map: Record<string, string> = {
            code_alice_1: 'gho_token_alice_1',
            code_alice_renamed: 'gho_token_alice_renamed',
            code_other: 'gho_token_other',
            bad_token_code: 'gho_rejected_token',
            user_500_code: 'gho_user_500',
          };
          const tok = map[parsed.code ?? ''] ?? 'gho_token_alice_1';
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ access_token: tok, scope: 'read:user', token_type: 'bearer' }));
          return;
        }
        if (req.method === 'GET' && req.url === '/user') {
          const bearer = (req.headers.authorization ?? '').replace('Bearer ', '');
          if (bearer === 'gho_rejected_token') {
            res.writeHead(401);
            res.end(JSON.stringify({ message: 'Bad credentials' }));
            return;
          }
          if (bearer === 'gho_user_500') {
            res.writeHead(500);
            res.end('Internal Error');
            return;
          }
          const user = tokenUsers.get(bearer);
          if (user === undefined) {
            res.writeHead(401);
            res.end('{}');
            return;
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              id: user.id,
              login: user.login,
              html_url: `https://github.com/${user.login}`,
              avatar_url: 'https://avatars.githubusercontent.com/u/1',
            }),
          );
          return;
        }
        if (req.method === 'DELETE' && req.url?.startsWith('/applications/')) {
          const parsed = JSON.parse(bodyStr) as { access_token?: string };
          if (parsed.access_token) revokedTokens.push(parsed.access_token);
          res.writeHead(204);
          res.end();
          return;
        }
        res.writeHead(404);
        res.end();
      });
    });
    await new Promise<void>((resolve) => mockServer.listen(0, '127.0.0.1', () => resolve()));
    const port = (mockServer.address() as AddressInfo).port;
    process.env.GITHUB_OAUTH_BASE_URL = `http://127.0.0.1:${port}`;
    process.env.GITHUB_API_BASE_URL = `http://127.0.0.1:${port}`;
    const { resetEnvCacheForTests } = await import('../dist/config/env.js');
    resetEnvCacheForTests();
    const { AppModule } = await import('../dist/app.module.js');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    await app.init();
    pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      connectionTimeoutMillis: 5000,
    });
    const src = await pool.query('SELECT id FROM evidence_sources WHERE code = $1', [
      'GITHUB_OAUTH_REST_V1',
    ]);
    githubSourceId = (src.rows[0] as { id: string }).id;
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
    await new Promise<void>((resolve) => mockServer.close(() => resolve()));
  });

  async function registerCookieUser(tag: string) {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email: `${tag}_${runTag}@example.com`, password: 'SuperSecurePass123!' })
      .expect(201);
    const session = extractCookie(res.headers['set-cookie'], 'veyrith_session') ?? '';
    return {
      userId: res.body.user.veyrithId as string,
      cookie: `veyrith_session=${session}`,
      csrf: res.body.csrfToken as string,
    };
  }

  it('validates OAuth state, nonce, session binding, and handles GitHub authorization denial', async () => {
    const userA = await registerCookieUser('gh1a');
    const userB = await registerCookieUser('gh1b');
    await request(app.getHttpServer()).get('/api/v1/integrations/github/connect').expect(401);
    await request(app.getHttpServer())
      .get('/api/v1/integrations/github/connect?redirectPath=https://evil.com')
      .set('Cookie', userA.cookie)
      .expect(400);

    const redirRes = await request(app.getHttpServer())
      .get('/api/v1/integrations/github/connect?redirectPath=/devproof')
      .set('Cookie', userA.cookie)
      .expect(302);
    const redirLoc = new URL(redirRes.headers.location as string);
    expect(redirLoc.pathname).toBe('/login/oauth/authorize');
    expect(redirLoc.searchParams.get('scope')).toBe('read:user');
    const state = redirLoc.searchParams.get('state') ?? '';
    const nonce = extractCookie(redirRes.headers['set-cookie'], 'veyrith_gh_nonce') ?? '';
    expect(nonce.length).toBeGreaterThanOrEqual(16);

    await request(app.getHttpServer()).get('/api/v1/integrations/github/callback').expect(400);
    await request(app.getHttpServer())
      .get(`/api/v1/integrations/github/callback?code=code_alice_1&state=${state}`)
      .expect(403);
    await request(app.getHttpServer())
      .get(`/api/v1/integrations/github/callback?code=code_alice_1&state=${state}`)
      .set('Cookie', 'veyrith_gh_nonce=wrong_nonce_value_12345')
      .expect(403);
    await request(app.getHttpServer())
      .get(`/api/v1/integrations/github/callback?code=code_alice_1&state=unknown_state_value_12345`)
      .set('Cookie', `veyrith_gh_nonce=${nonce}`)
      .expect(400);
    await request(app.getHttpServer())
      .get(`/api/v1/integrations/github/callback?code=code_alice_1&state=${state}`)
      .set('Cookie', `veyrith_gh_nonce=${nonce}; ${userB.cookie}`)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/v1/integrations/github/callback?error=access_denied&state=${state}`)
      .set('Cookie', `veyrith_gh_nonce=${nonce}; ${userA.cookie}`)
      .expect(302)
      .expect((r) => {
        expect(r.headers.location).toContain('/devproof?provider=github&status=cancelled');
      });
    await request(app.getHttpServer())
      .get(`/api/v1/integrations/github/callback?code=code_alice_1&state=${state}`)
      .set('Cookie', `veyrith_gh_nonce=${nonce}`)
      .expect(400);

    const expConn = await request(app.getHttpServer())
      .get('/api/v1/integrations/github/connect?mode=json')
      .set('Cookie', userA.cookie)
      .expect(200);
    const expState =
      new URL(expConn.body.authorizationUrl as string).searchParams.get('state') ?? '';
    const expNonce = extractCookie(expConn.headers['set-cookie'], 'veyrith_gh_nonce') ?? '';
    await pool.query(
      "UPDATE oauth_states SET created_at = NOW() - INTERVAL '15 minutes', expires_at = NOW() - INTERVAL '1 minute' WHERE state_hash = $1",
      [sha256Hex(expState)],
    );
    await request(app.getHttpServer())
      .get(`/api/v1/integrations/github/callback?code=code_alice_1&state=${expState}`)
      .set('Cookie', `veyrith_gh_nonce=${expNonce}`)
      .expect(400);
  });

  it('rejects invalid GitHub access tokens and upstream API failures cleanly', async () => {
    const user = await registerCookieUser('gh2');
    for (const [code, expectedStatus] of [
      ['bad_token_code', 401],
      ['fail_exchange_code', 502],
      ['user_500_code', 502],
    ] as const) {
      const c = await request(app.getHttpServer())
        .get('/api/v1/integrations/github/connect?mode=json')
        .set('Cookie', user.cookie)
        .expect(200);
      const st = new URL(c.body.authorizationUrl as string).searchParams.get('state') ?? '';
      const nc = extractCookie(c.headers['set-cookie'], 'veyrith_gh_nonce') ?? '';
      await request(app.getHttpServer())
        .get(`/api/v1/integrations/github/callback?code=${code}&state=${st}`)
        .set('Cookie', `veyrith_gh_nonce=${nc}; ${user.cookie}`)
        .expect(expectedStatus);
    }
    const status = await request(app.getHttpServer())
      .get('/api/v1/integrations/github')
      .set('Cookie', user.cookie)
      .expect(200);
    expect(status.body).toEqual({ connected: false, account: null, latestSyncJob: null });
  });

  it('encrypts token with AES-256-GCM, queues sync job, enforces ownership/duplicate conflicts, and preserves historical evidence on disconnect', async () => {
    const userA = await registerCookieUser('gh3a');
    const userB = await registerCookieUser('gh3b');

    const cA = await request(app.getHttpServer())
      .get('/api/v1/integrations/github/connect?mode=json')
      .set('Cookie', userA.cookie)
      .expect(200);
    const stA = new URL(cA.body.authorizationUrl as string).searchParams.get('state') ?? '';
    const ncA = extractCookie(cA.headers['set-cookie'], 'veyrith_gh_nonce') ?? '';
    await request(app.getHttpServer())
      .get(`/api/v1/integrations/github/callback?code=code_alice_1&state=${stA}`)
      .set('Cookie', `veyrith_gh_nonce=${ncA}; ${userA.cookie}`)
      .expect(302)
      .expect((r) => {
        expect(r.headers.location).toContain('/integrations?provider=github&status=connected');
      });

    const dbAcc = await pool.query(
      'SELECT * FROM external_accounts WHERE user_id = $1 AND provider = $2',
      [userA.userId, 'GITHUB'],
    );
    const row = dbAcc.rows[0] as {
      id: string;
      provider_user_id: string;
      provider_username: string;
      connection_status: string;
      sync_status: string;
      encrypted_access_token: string;
      token_iv: string;
      token_auth_tag: string;
      encryption_key_version: number;
    };
    expect(row.provider_user_id).toBe(String(ghIdA));
    expect(row.provider_username).toBe('alice-gh');
    expect(row.connection_status).toBe('CONNECTED');
    expect(row.sync_status).toBe('QUEUED');
    expect(row.encrypted_access_token).not.toContain('gho_token_alice_1');

    const { getEnv } = await import('../dist/config/env.js');
    const decrypted = decryptOAuthToken(
      {
        encryptedAccessToken: row.encrypted_access_token,
        tokenIv: row.token_iv,
        tokenAuthTag: row.token_auth_tag,
        encryptionKeyVersion: row.encryption_key_version,
      },
      { userId: userA.userId, provider: 'GITHUB' },
      getEnv().TOKEN_KEY_RING,
    );
    expect(decrypted).toBe('gho_token_alice_1');

    const jobRow = await pool.query(
      'SELECT job_type, target_type, target_id, external_account_id, status FROM sync_jobs WHERE external_account_id = $1',
      [row.id],
    );
    expect(jobRow.rows[0]).toEqual({
      job_type: 'GITHUB_SYNC',
      target_type: 'EXTERNAL_ACCOUNT',
      target_id: row.id,
      external_account_id: row.id,
      status: 'PENDING',
    });

    const statusRes = await request(app.getHttpServer())
      .get('/api/v1/integrations/github')
      .set('Cookie', userA.cookie)
      .expect(200);
    expect(statusRes.body.connected).toBe(true);
    expect(statusRes.body.account.providerUserId).toBe(String(ghIdA));
    expect(statusRes.body.latestSyncJob.status).toBe('PENDING');
    const statusText = JSON.stringify(statusRes.body);
    expect(statusText).not.toContain('gho_token_alice_1');
    expect(statusText).not.toContain(row.encrypted_access_token);
    expect(statusText).not.toContain('encryptedAccessToken');
    expect(statusText).not.toContain('test-gh-client-secret');

    const cB = await request(app.getHttpServer())
      .get('/api/v1/integrations/github/connect?mode=json')
      .set('Cookie', userB.cookie)
      .expect(200);
    const stB = new URL(cB.body.authorizationUrl as string).searchParams.get('state') ?? '';
    const ncB = extractCookie(cB.headers['set-cookie'], 'veyrith_gh_nonce') ?? '';
    await request(app.getHttpServer())
      .get(`/api/v1/integrations/github/callback?code=code_alice_1&state=${stB}`)
      .set('Cookie', `veyrith_gh_nonce=${ncB}; ${userB.cookie}`)
      .expect(409);

    const cA2 = await request(app.getHttpServer())
      .get('/api/v1/integrations/github/connect?mode=json')
      .set('Cookie', userA.cookie)
      .expect(200);
    const stA2 = new URL(cA2.body.authorizationUrl as string).searchParams.get('state') ?? '';
    const ncA2 = extractCookie(cA2.headers['set-cookie'], 'veyrith_gh_nonce') ?? '';
    await request(app.getHttpServer())
      .get(`/api/v1/integrations/github/callback?code=code_other&state=${stA2}`)
      .set('Cookie', `veyrith_gh_nonce=${ncA2}; ${userA.cookie}`)
      .expect(409);

    const cA3 = await request(app.getHttpServer())
      .get('/api/v1/integrations/github/connect?mode=json')
      .set('Cookie', userA.cookie)
      .expect(200);
    const stA3 = new URL(cA3.body.authorizationUrl as string).searchParams.get('state') ?? '';
    const ncA3 = extractCookie(cA3.headers['set-cookie'], 'veyrith_gh_nonce') ?? '';
    await request(app.getHttpServer())
      .get(`/api/v1/integrations/github/callback?code=code_alice_renamed&state=${stA3}`)
      .set('Cookie', `veyrith_gh_nonce=${ncA3}; ${userA.cookie}`)
      .expect(302);
    const renamed = await pool.query(
      'SELECT provider_username FROM external_accounts WHERE id = $1',
      [row.id],
    );
    expect((renamed.rows[0] as { provider_username: string }).provider_username).toBe(
      'alice-renamed',
    );

    const evId = crypto.randomUUID();
    await pool.query(
      'INSERT INTO evidence_items (id, user_id, evidence_source_id, external_account_id, evidence_type, category, external_ref, title, content_hash, occurred_at, verification_status, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), $10, NOW())',
      [
        evId,
        userA.userId,
        githubSourceId,
        row.id,
        'GITHUB_MERGED_PR',
        'DEVELOPMENT',
        `github:pr:1:${runTag}`,
        'Merged PR',
        sha256Hex('pr'),
        'VERIFIED',
      ],
    );

    await request(app.getHttpServer())
      .delete('/api/v1/integrations/github')
      .set('Cookie', userA.cookie)
      .expect(403);
    const discRes = await request(app.getHttpServer())
      .delete('/api/v1/integrations/github')
      .set('Cookie', userA.cookie)
      .set('x-csrf-token', userA.csrf)
      .expect(200);
    expect(discRes.body).toEqual({ disconnected: true, historicalEvidencePreserved: true });
    expect(revokedTokens).toContain('gho_token_alice_renamed');

    const afterDisc = await pool.query(
      'SELECT connection_status, encrypted_access_token, token_iv, token_auth_tag FROM external_accounts WHERE id = $1',
      [row.id],
    );
    expect(afterDisc.rows[0]).toEqual({
      connection_status: 'DISCONNECTED',
      encrypted_access_token: null,
      token_iv: null,
      token_auth_tag: null,
    });
    const preservedEv = await pool.query('SELECT id FROM evidence_items WHERE id = $1', [evId]);
    expect(preservedEv.rows[0]?.id).toBe(evId);
    const cancelledJob = await pool.query(
      'SELECT status FROM sync_jobs WHERE external_account_id = $1',
      [row.id],
    );
    expect(cancelledJob.rows[0]?.status).toBe('CANCELLED');
    await request(app.getHttpServer())
      .delete('/api/v1/integrations/github')
      .set('Cookie', userA.cookie)
      .set('x-csrf-token', userA.csrf)
      .expect(404);

    const audits = await pool.query(
      'SELECT action, metadata_json FROM audit_logs WHERE subject_user_id = $1',
      [userA.userId],
    );
    const actions = audits.rows.map((r: { action: string }) => r.action);
    expect(actions).toContain('GITHUB_OAUTH_INITIATED');
    expect(actions).toContain('GITHUB_CONNECTED');
    expect(actions).toContain('GITHUB_DISCONNECTED');
    const auditText = JSON.stringify(audits.rows);
    expect(auditText).not.toContain('gho_token_alice');
    expect(auditText).not.toContain('code_alice');
  });
});
