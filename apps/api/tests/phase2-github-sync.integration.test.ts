import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ListEvidenceResponseSchema } from '@veyrith/shared';
import cookieParser from 'cookie-parser';
import dotenv from 'dotenv';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SyncJobWorkerService } from '../src/integrations/sync-job.worker.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
process.env.NODE_ENV = 'test';
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.GITHUB_CLIENT_ID = 'test-gh-client-id';
process.env.GITHUB_CLIENT_SECRET = 'test-gh-client-secret';
process.env.GITHUB_CALLBACK_URL = 'http://localhost:4000/api/v1/integrations/github/callback';
process.env.SYNC_WORKER_ENABLED = 'false';

function extractCookie(setCookie: string[] | string | undefined, name: string): string | null {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  for (const item of list)
    if (item.startsWith(`${name}=`)) return (item.split(';')[0] ?? '').slice(name.length + 1);
  return null;
}

describe('Phase 2.4 GitHub Sync Worker, Ingestion & Evidence API', () => {
  let app: INestApplication;
  let pool: pg.Pool;
  let worker: SyncJobWorkerService;
  let mockServer: http.Server;
  const ghIdA = 91000000 + Math.floor(Math.random() * 4000000);
  const ghIdC = ghIdA + 1;
  const tokA = 'gho_sync_token_A';
  const tokC = 'gho_sync_token_C';
  let modeC: 'NORMAL' | 'RATE_LIMIT_PAGE2' | 'REVOKED' = 'NORMAL';
  let reposPagesCalled: number[] = [];
  let seenEtagUser = false;
  let seenWatermarkPr = false;
  const runTag = `${Date.now()}_${Math.floor(Math.random() * 100000)}`;

  beforeAll(async () => {
    mockServer = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const bodyStr = Buffer.concat(chunks).toString('utf8');
        const u = new URL(req.url ?? '/', 'http://127.0.0.1');
        if (req.method === 'POST' && u.pathname === '/login/oauth/access_token') {
          const code = (JSON.parse(bodyStr) as { code?: string }).code;
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({ access_token: code === 'code_c' ? tokC : tokA, scope: 'read:user' }),
          );
          return;
        }
        const auth = (req.headers.authorization ?? '').replace('Bearer ', '');
        if (req.method === 'GET' && u.pathname === '/user') {
          if (auth === tokC && modeC === 'REVOKED') {
            res.writeHead(401);
            res.end('{}');
            return;
          }
          if (auth === tokA && req.headers['if-none-match'] === '"user-etag-1"') {
            seenEtagUser = true;
            res.writeHead(304, { etag: '"user-etag-1"' });
            res.end();
            return;
          }
          const id = auth === tokC ? ghIdC : ghIdA;
          const login = auth === tokC ? 'carol-sync' : 'alice-sync';
          res.writeHead(200, { 'Content-Type': 'application/json', etag: '"user-etag-1"' });
          res.end(JSON.stringify({ id, login, html_url: `https://github.com/${login}` }));
          return;
        }
        if (
          req.method === 'GET' &&
          u.pathname.endsWith('/repos') &&
          u.pathname.startsWith('/users/')
        ) {
          const page = Number(u.searchParams.get('page') ?? '1');
          reposPagesCalled.push(page);
          if (auth === tokA && page === 1 && req.headers['if-none-match'] === '"repos-etag-1"') {
            res.writeHead(304, { etag: '"repos-etag-1"' });
            res.end();
            return;
          }
          if (auth === tokC) {
            if (page === 1) {
              res.writeHead(200, {
                'Content-Type': 'application/json',
                link: '<http://127.0.0.1/users/carol-sync/repos?page=2>; rel="next"',
              });
              res.end(
                JSON.stringify([
                  {
                    id: 7001,
                    full_name: 'carol-sync/p1',
                    name: 'p1',
                    fork: false,
                    size: 120,
                    html_url: 'https://github.com/carol-sync/p1',
                    created_at: '2025-01-01T00:00:00Z',
                    updated_at: '2026-01-01T00:00:00Z',
                    owner: { id: ghIdC, login: 'carol-sync' },
                  },
                ]),
              );
              return;
            }
            if (modeC === 'RATE_LIMIT_PAGE2') {
              res.writeHead(429, { 'retry-after': '2', 'x-ratelimit-remaining': '0' });
              res.end('{}');
              return;
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify([
                {
                  id: 7002,
                  full_name: 'carol-sync/p2',
                  name: 'p2',
                  fork: false,
                  size: 300,
                  html_url: 'https://github.com/carol-sync/p2',
                  created_at: '2025-02-01T00:00:00Z',
                  updated_at: '2026-02-01T00:00:00Z',
                  owner: { id: ghIdC, login: 'carol-sync' },
                },
              ]),
            );
            return;
          }
          res.writeHead(200, { 'Content-Type': 'application/json', etag: '"repos-etag-1"' });
          res.end(
            JSON.stringify([
              {
                id: 6001,
                full_name: 'alice-sync/core',
                name: 'core',
                fork: false,
                size: 500,
                html_url: 'https://github.com/alice-sync/core',
                created_at: '2024-01-01T00:00:00Z',
                updated_at: '2026-01-01T00:00:00Z',
                owner: { id: ghIdA, login: 'alice-sync' },
              },
              {
                id: 6002,
                full_name: 'alice-sync/forked',
                name: 'forked',
                fork: true,
                size: 500,
                html_url: 'https://github.com/alice-sync/forked',
                created_at: '2025-01-01T00:00:00Z',
                updated_at: '2026-01-01T00:00:00Z',
                owner: { id: ghIdA, login: 'alice-sync' },
              },
              {
                id: 6003,
                full_name: 'alice-sync/secret',
                name: 'secret',
                private: true,
                fork: false,
                size: 500,
                html_url: 'https://github.com/alice-sync/secret',
                created_at: '2025-01-01T00:00:00Z',
                updated_at: '2026-01-01T00:00:00Z',
                owner: { id: ghIdA, login: 'alice-sync' },
              },
            ]),
          );
          return;
        }
        if (req.method === 'GET' && u.pathname === '/search/issues') {
          const q = u.searchParams.get('q') ?? '';
          if (q.includes('updated:>=')) seenWatermarkPr = true;
          res.writeHead(200, { 'Content-Type': 'application/json' });
          if (auth === tokC) {
            res.end(JSON.stringify({ items: [] }));
            return;
          }
          if (q.includes('type:pr')) {
            res.end(
              JSON.stringify({
                items: [
                  {
                    id: 8001,
                    number: 12,
                    title: 'Add feature',
                    state: 'closed',
                    html_url: 'https://github.com/org-ext/sdk/pull/12',
                    repository_url: 'https://api.github.com/repos/org-ext/sdk',
                    created_at: '2026-01-05T10:00:00Z',
                    updated_at: '2026-01-06T10:00:00Z',
                    user: { id: ghIdA, login: 'alice-sync' },
                    pull_request: { merged_at: '2026-01-06T10:00:00Z' },
                  },
                  {
                    id: 8002,
                    number: 2,
                    title: 'Tiny typo',
                    state: 'closed',
                    html_url: 'https://github.com/alice-sync/core/pull/2',
                    repository_url: 'https://api.github.com/repos/alice-sync/core',
                    created_at: '2026-01-07T10:00:00Z',
                    updated_at: '2026-01-07T10:00:02Z',
                    user: { id: ghIdA, login: 'alice-sync' },
                    pull_request: { merged_at: '2026-01-07T10:00:02Z' },
                  },
                ],
              }),
            );
            return;
          }
          res.end(
            JSON.stringify({
              items: [
                {
                  id: 9001,
                  number: 4,
                  title: 'Report bug',
                  state: 'open',
                  body: 'Reproducible details here',
                  html_url: 'https://github.com/org-ext/sdk/issues/4',
                  repository_url: 'https://api.github.com/repos/org-ext/sdk',
                  created_at: '2026-01-08T10:00:00Z',
                  updated_at: '2026-01-08T10:00:00Z',
                  user: { id: ghIdA, login: 'alice-sync' },
                },
              ],
            }),
          );
          return;
        }
        if (req.method === 'GET' && u.pathname === '/repos/org-ext/sdk') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              id: 5001,
              full_name: 'org-ext/sdk',
              name: 'sdk',
              fork: false,
              size: 1000,
              html_url: 'https://github.com/org-ext/sdk',
              created_at: '2022-01-01T00:00:00Z',
              updated_at: '2026-01-06T10:00:00Z',
              owner: { id: 123, login: 'org-ext' },
            }),
          );
          return;
        }
        if (req.method === 'GET' && u.pathname === '/repos/org-ext/sdk/pulls/12') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              id: 8001,
              number: 12,
              title: 'Add feature',
              state: 'closed',
              html_url: 'https://github.com/org-ext/sdk/pull/12',
              created_at: '2026-01-05T10:00:00Z',
              updated_at: '2026-01-06T10:00:00Z',
              merged_at: '2026-01-06T10:00:00Z',
              additions: 90,
              deletions: 10,
              changed_files: 3,
              commits: 2,
              user: { id: ghIdA, login: 'alice-sync' },
              merged_by: { id: 123, login: 'maintainer' },
            }),
          );
          return;
        }
        if (req.method === 'GET' && u.pathname === '/repos/alice-sync/core/pulls/2') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              id: 8002,
              number: 2,
              title: 'Tiny typo',
              state: 'closed',
              html_url: 'https://github.com/alice-sync/core/pull/2',
              created_at: '2026-01-07T10:00:00Z',
              updated_at: '2026-01-07T10:00:02Z',
              merged_at: '2026-01-07T10:00:02Z',
              additions: 1,
              deletions: 0,
              changed_files: 1,
              commits: 1,
              user: { id: ghIdA, login: 'alice-sync' },
              merged_by: { id: ghIdA, login: 'alice-sync' },
            }),
          );
          return;
        }
        if (req.method === 'DELETE' && u.pathname.startsWith('/applications/')) {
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
    const { SyncJobWorkerService: WorkerClass } =
      await import('../dist/integrations/sync-job.worker.js');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    await app.init();
    worker = moduleRef.get(WorkerClass);
    pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      connectionTimeoutMillis: 5000,
    });
    await pool.query(
      "UPDATE sync_jobs SET status = 'CANCELLED', idempotency_key = NULL WHERE status IN ('PENDING', 'RETRY_SCHEDULED', 'PROCESSING')",
    );
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
    await new Promise<void>((resolve) => mockServer.close(() => resolve()));
  });

  async function connectUser(tag: string, code: string) {
    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email: `${tag}_${runTag}@example.com`, password: 'SuperSecurePass123!' })
      .expect(201);
    const cookie = `veyrith_session=${extractCookie(reg.headers['set-cookie'], 'veyrith_session') ?? ''}`;
    const csrf = reg.body.csrfToken as string;
    const conn = await request(app.getHttpServer())
      .get('/api/v1/integrations/github/connect?mode=json')
      .set('Cookie', cookie)
      .expect(200);
    const st = new URL(conn.body.authorizationUrl as string).searchParams.get('state') ?? '';
    const nc = extractCookie(conn.headers['set-cookie'], 'veyrith_gh_nonce') ?? '';
    await request(app.getHttpServer())
      .get(`/api/v1/integrations/github/callback?code=${code}&state=${st}`)
      .set('Cookie', `veyrith_gh_nonce=${nc}; ${cookie}`)
      .expect(302);
    return { userId: reg.body.user.veyrithId as string, cookie, csrf };
  }

  it('claims jobs safely under concurrency, ingests deduplicated evidence, supports Evidence API pagination/filtering, and preserves disconnected history', async () => {
    const userA = await connectUser('syncA', 'code_a');
    const regB = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email: `syncB_${runTag}@example.com`, password: 'SuperSecurePass123!' })
      .expect(201);
    const cookieB = `veyrith_session=${extractCookie(regB.headers['set-cookie'], 'veyrith_session') ?? ''}`;

    const dupSync = await request(app.getHttpServer())
      .post('/api/v1/integrations/github/sync')
      .set('Cookie', userA.cookie)
      .set('x-csrf-token', userA.csrf)
      .send({})
      .expect(202);
    expect(dupSync.body.deduplicated).toBe(true);

    const [w1, w2] = await Promise.all([worker.processNextJob('w1'), worker.processNextJob('w2')]);
    expect([w1.claimed, w2.claimed].filter(Boolean)).toHaveLength(1);
    expect([w1.outcome, w2.outcome]).toContain('COMPLETED');

    const listRes = await request(app.getHttpServer())
      .get('/api/v1/evidence?limit=2')
      .set('Cookie', userA.cookie)
      .expect(200);
    expect(ListEvidenceResponseSchema.safeParse(listRes.body).success).toBe(true);
    expect(listRes.body.totalCount).toBe(5);
    expect(listRes.body.items).toHaveLength(2);
    expect(listRes.body.nextCursor).toBeTruthy();

    const page2 = await request(app.getHttpServer())
      .get(`/api/v1/evidence?limit=10&cursor=${listRes.body.nextCursor}`)
      .set('Cookie', userA.cookie)
      .expect(200);
    expect(page2.body.items).toHaveLength(3);

    const allRes = await request(app.getHttpServer())
      .get('/api/v1/evidence?limit=20')
      .set('Cookie', userA.cookie)
      .expect(200);
    const items = allRes.body.items as {
      id: string;
      externalRef: string;
      verificationStatus: string;
      eligibilityStatus: string;
      isEligibleForScoring: boolean;
      ineligibilityReason: string | null;
    }[];
    expect(items.some((i) => i.externalRef === 'github:repo:6003')).toBe(false);
    expect(items.every((i) => i.isEligibleForScoring === false)).toBe(true);
    expect(items.find((i) => i.externalRef === 'github:repo:6002')?.ineligibilityReason).toBe(
      'UNMODIFIED_FORK_EXCLUDED',
    );
    expect(items.find((i) => i.externalRef === 'github:pr:6001:2')?.ineligibilityReason).toBe(
      'TRIVIAL_OR_BURST_ACTIVITY',
    );

    const prOnly = await request(app.getHttpServer())
      .get('/api/v1/evidence?evidenceType=GITHUB_MERGED_PR&eligibilityStatus=UNASSESSED')
      .set('Cookie', userA.cookie)
      .expect(200);
    expect(prOnly.body.totalCount).toBe(1);
    const prId = prOnly.body.items[0].id as string;

    const detail = await request(app.getHttpServer())
      .get(`/api/v1/evidence/${prId}`)
      .set('Cookie', userA.cookie)
      .expect(200);
    expect(detail.body.verifications.length).toBeGreaterThanOrEqual(1);

    const listB = await request(app.getHttpServer())
      .get('/api/v1/evidence')
      .set('Cookie', cookieB)
      .expect(200);
    expect(listB.body.totalCount).toBe(0);
    await request(app.getHttpServer())
      .get(`/api/v1/evidence/${prId}`)
      .set('Cookie', cookieB)
      .expect(404);

    const queued2 = await request(app.getHttpServer())
      .post('/api/v1/integrations/github/sync')
      .set('Cookie', userA.cookie)
      .set('x-csrf-token', userA.csrf)
      .send({})
      .expect(202);
    expect(queued2.body.deduplicated).toBe(false);
    await worker.processNextJob('w3');
    expect(seenEtagUser).toBe(true);
    expect(seenWatermarkPr).toBe(true);
    const afterResync = await request(app.getHttpServer())
      .get('/api/v1/evidence')
      .set('Cookie', userA.cookie)
      .expect(200);
    expect(afterResync.body.totalCount).toBe(5);

    await request(app.getHttpServer())
      .delete('/api/v1/integrations/github')
      .set('Cookie', userA.cookie)
      .set('x-csrf-token', userA.csrf)
      .expect(200);
    const preserved = await request(app.getHttpServer())
      .get('/api/v1/evidence')
      .set('Cookie', userA.cookie)
      .expect(200);
    expect(preserved.body.totalCount).toBe(5);
    const accRow = await pool.query('SELECT id FROM external_accounts WHERE user_id = $1', [
      userA.userId,
    ]);
    const extId = (accRow.rows[0] as { id: string }).id;
    const discJobId = crypto.randomUUID();
    await pool.query(
      'INSERT INTO sync_jobs (id, user_id, job_type, target_type, target_id, external_account_id, status, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())',
      [discJobId, userA.userId, 'GITHUB_SYNC', 'EXTERNAL_ACCOUNT', extId, extId, 'PENDING'],
    );
    const discRun = await worker.processNextJob('w-disc');
    expect(discRun.outcome).toBe('CANCELLED');
  });

  it('handles rate-limit retries, resumes interrupted pagination, recovers stale leases, and revokes 401 tokens', async () => {
    const userC = await connectUser('syncC', 'code_c');
    modeC = 'RATE_LIMIT_PAGE2';
    reposPagesCalled = [];
    const rateRun = await worker.processNextJob('w-rate', { jitterMs: () => 0 });
    expect(rateRun.outcome).toBe('FAILED_OR_RETRY');
    expect(reposPagesCalled).toEqual([1, 2]);

    const acc1 = await pool.query(
      'SELECT id, connection_status, sync_status, encrypted_access_token, consecutive_sync_failures FROM external_accounts WHERE user_id = $1',
      [userC.userId],
    );
    const extC = acc1.rows[0] as {
      id: string;
      connection_status: string;
      sync_status: string;
      encrypted_access_token: string;
      consecutive_sync_failures: number;
    };
    expect(extC.connection_status).toBe('CONNECTED');
    expect(extC.sync_status).toBe('FAILED_TEMPORARY');
    expect(extC.encrypted_access_token).toBeTruthy();
    expect(extC.consecutive_sync_failures).toBe(1);

    const cur1 = await pool.query(
      'SELECT next_page, watermark_at FROM sync_cursors WHERE external_account_id = $1 AND resource_type = $2',
      [extC.id, 'GITHUB_REPOS'],
    );
    expect(cur1.rows[0]).toEqual({ next_page: 2, watermark_at: null });

    modeC = 'NORMAL';
    reposPagesCalled = [];
    await pool.query(
      "UPDATE sync_jobs SET run_after = NOW() - INTERVAL '1 second' WHERE external_account_id = $1",
      [extC.id],
    );
    const resumeRun = await worker.processNextJob('w-resume');
    expect(resumeRun.outcome).toBe('COMPLETED');
    expect(reposPagesCalled).toEqual([2]);

    const evC = await request(app.getHttpServer())
      .get('/api/v1/evidence')
      .set('Cookie', userC.cookie)
      .expect(200);
    expect(evC.body.totalCount).toBe(2);

    const staleId = crypto.randomUUID();
    await pool.query(
      "INSERT INTO sync_jobs (id, user_id, job_type, target_type, target_id, external_account_id, status, attempts, max_attempts, locked_at, locked_by, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, 1, 3, NOW() - INTERVAL '10 minutes', 'dead-worker', NOW())",
      [staleId, userC.userId, 'GITHUB_SYNC', 'EXTERNAL_ACCOUNT', extC.id, extC.id, 'PROCESSING'],
    );
    const recovered = await worker.recoverStaleJobs(60000);
    expect(recovered).toBe(1);
    await pool.query("UPDATE sync_jobs SET run_after = NOW() - INTERVAL '1 second' WHERE id = $1", [
      staleId,
    ]);
    const afterStale = await worker.processNextJob('w-stale-ok');
    expect(afterStale.outcome).toBe('COMPLETED');

    modeC = 'REVOKED';
    await request(app.getHttpServer())
      .post('/api/v1/integrations/github/sync')
      .set('Cookie', userC.cookie)
      .set('x-csrf-token', userC.csrf)
      .send({})
      .expect(202);
    await worker.processNextJob('w-revoked');
    const revokedAcc = await pool.query(
      'SELECT connection_status, sync_status, encrypted_access_token FROM external_accounts WHERE id = $1',
      [extC.id],
    );
    expect(revokedAcc.rows[0]).toEqual({
      connection_status: 'REVOKED',
      sync_status: 'FAILED_PERMANENT',
      encrypted_access_token: null,
    });
    const evAfterRevoke = await request(app.getHttpServer())
      .get('/api/v1/evidence')
      .set('Cookie', userC.cookie)
      .expect(200);
    expect(evAfterRevoke.body.totalCount).toBe(2);
  });
});
