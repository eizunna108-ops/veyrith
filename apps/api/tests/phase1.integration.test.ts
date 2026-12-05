import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { VEYRITH_ID_REGEX } from '@veyrith/shared';
import cookieParser from 'cookie-parser';
import dotenv from 'dotenv';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sha256Hex } from '../src/common/crypto.util.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
process.env.NODE_ENV = 'test';
if (process.env.TEST_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
}

function extractCookieValue(setCookie: string[] | string | undefined, name: string): string | null {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  for (const item of list) {
    if (item.startsWith(`${name}=`)) {
      const part = item.split(';')[0] ?? '';
      return part.slice(name.length + 1);
    }
  }
  return null;
}

describe('Phase 1 API + PostgreSQL Integration', () => {
  let app: INestApplication;
  let pool: pg.Pool;
  let emailDelivery: {
    getTestOutbox: () => readonly {
      kind: string;
      toEmail: string;
      veyrithId: string;
      token: string;
    }[];
  };
  const runTag = `${Date.now()}_${Math.floor(Math.random() * 100000)}`;

  beforeAll(async () => {
    const { resetEnvCacheForTests } = await import('../dist/config/env.js');
    resetEnvCacheForTests();
    const { AppModule } = await import('../dist/app.module.js');
    const { EmailDeliveryService } = await import('../dist/auth/email-delivery.service.js');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    await app.init();
    emailDelivery = moduleRef.get(EmailDeliveryService);
    pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      connectionTimeoutMillis: 5000,
    });
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('registers with vey_<ULID>, enforces Cookie+CSRF, and stores only hashed tokens', async () => {
    const email = `Alice.${runTag}@Example.COM`;
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: 'SuperSecurePass123!', displayName: 'Alice' })
      .expect(201);

    expect(res.body.user.veyrithId).toMatch(VEYRITH_ID_REGEX);
    expect(res.body.accessToken).toBeUndefined();
    expect(res.body.csrfToken).toBeTypeOf('string');

    const setCookie = res.headers['set-cookie'];
    const sessionCookie = extractCookieValue(setCookie, 'veyrith_session');
    expect(sessionCookie).toBeTruthy();
    const cookieHeader = `veyrith_session=${sessionCookie}`;

    const dbSession = await pool.query('SELECT token_hash FROM sessions WHERE user_id = $1', [
      res.body.user.veyrithId,
    ]);
    expect(dbSession.rows[0]?.token_hash).toBe(sha256Hex(sessionCookie ?? ''));

    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email: email.toLowerCase(), password: 'SuperSecurePass123!' })
      .expect(409);

    await request(app.getHttpServer())
      .patch('/api/v1/users/me')
      .set('Cookie', cookieHeader)
      .send({ bio: 'Blocked' })
      .expect(403);

    const csrfRes = await request(app.getHttpServer())
      .get('/api/v1/auth/csrf')
      .set('Cookie', cookieHeader)
      .expect(200);
    const freshCsrf = csrfRes.body.csrfToken as string;

    const patched = await request(app.getHttpServer())
      .patch('/api/v1/users/me')
      .set('Cookie', cookieHeader)
      .set('x-csrf-token', freshCsrf)
      .send({ headline: 'Protocol Engineer', skills: ['Rust', 'TypeScript', 'Rust'] })
      .expect(200);
    expect(patched.body.profile.skills).toEqual(['Rust', 'TypeScript']);

    const verifyMsg = emailDelivery
      .getTestOutbox()
      .find((m) => m.kind === 'VERIFY_EMAIL' && m.veyrithId === res.body.user.veyrithId);
    expect(verifyMsg).toBeDefined();
    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ token: verifyMsg?.token })
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ token: verifyMsg?.token })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Cookie', cookieHeader)
      .set('x-csrf-token', freshCsrf)
      .expect(200);
    await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Cookie', cookieHeader)
      .expect(401);
  });

  it('supports Bearer tokens, username reservation/reclaim, and public PII isolation', async () => {
    const emailA = `bob_${runTag}@example.com`;
    const emailB = `carol_${runTag}@example.com`;
    const regA = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email: emailA, password: 'SuperSecurePass123!', transport: 'BEARER' })
      .expect(201);
    const regB = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email: emailB, password: 'SuperSecurePass123!', transport: 'BEARER' })
      .expect(201);
    const tokenA = regA.body.accessToken as string;
    const tokenB = regB.body.accessToken as string;
    const uname1 = `bob_${runTag}`.slice(0, 24);
    const uname2 = `bob2_${runTag}`.slice(0, 24);

    await request(app.getHttpServer())
      .post('/api/v1/users/me/username')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ username: uname1 })
      .expect(200);
    const pub = await request(app.getHttpServer())
      .get(`/api/v1/users/${uname1.toUpperCase()}`)
      .expect(200);
    expect(pub.body.veyrithId).toBe(regA.body.user.veyrithId);
    expect(pub.body.email).toBeUndefined();
    expect(pub.body.reservedUsernames).toBeUndefined();

    const changed = await request(app.getHttpServer())
      .post('/api/v1/users/me/username')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ username: uname2 })
      .expect(200);
    expect(changed.body.reservedUsernames).toContain(uname1);
    await request(app.getHttpServer()).get(`/api/v1/users/${uname1}`).expect(404);
    await request(app.getHttpServer())
      .post('/api/v1/users/me/username')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ username: uname1 })
      .expect(409);
    const reclaimed = await request(app.getHttpServer())
      .post('/api/v1/users/me/username')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ username: uname1 })
      .expect(200);
    expect(reclaimed.body.username).toBe(uname1);

    await expect(
      pool.query('UPDATE username_claims SET user_id = $1 WHERE username_normalized = $2', [
        regB.body.user.veyrithId,
        uname1,
      ]),
    ).rejects.toThrow(/username_claims\.user_id cannot be transferred/);

    await request(app.getHttpServer())
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ visibility: 'PRIVATE' })
      .expect(200);
    await request(app.getHttpServer()).get(`/api/v1/users/${uname1}`).expect(404);
  });

  it('locks on repeated failed logins, resets password, revokes sessions, and enforces DB triggers', async () => {
    const email = `dave_${runTag}@example.com`;
    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: 'InitialPassword123!', transport: 'BEARER' })
      .expect(201);
    const oldToken = reg.body.accessToken as string;
    const userId = reg.body.user.veyrithId as string;

    for (let i = 0; i < 5; i++) {
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email, password: 'WrongPass123', transport: 'BEARER' })
        .expect(401);
    }
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'InitialPassword123!', transport: 'BEARER' })
      .expect(429);

    await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email })
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email: `nobody_${runTag}@example.com` })
      .expect(200);
    const resetMsg = emailDelivery
      .getTestOutbox()
      .find((m) => m.kind === 'PASSWORD_RESET' && m.veyrithId === userId);
    expect(resetMsg).toBeDefined();

    await request(app.getHttpServer())
      .post('/api/v1/auth/reset-password')
      .send({ token: resetMsg?.token, newPassword: 'UpdatedPassword123!' })
      .expect(200);
    await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${oldToken}`)
      .expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'UpdatedPassword123!', transport: 'BEARER' })
      .expect(200);

    await expect(
      pool.query('UPDATE users SET id = $1 WHERE id = $2', [
        'vey_01ARZ3NDEKTSV4RRFFQ69G5FAV',
        userId,
      ]),
    ).rejects.toThrow();
    await expect(
      pool.query('UPDATE audit_logs SET action = $1 WHERE actor_user_id = $2', [
        'TAMPERED',
        userId,
      ]),
    ).rejects.toThrow();
    await expect(
      pool.query('DELETE FROM audit_logs WHERE actor_user_id = $1', [userId]),
    ).rejects.toThrow();

    const audits = await pool.query('SELECT action FROM audit_logs WHERE subject_user_id = $1', [
      userId,
    ]);
    const actions = audits.rows.map((r: { action: string }) => r.action);
    expect(actions).toContain('USER_REGISTERED');
    expect(actions).toContain('AUTH_LOGIN_LOCKED');
    expect(actions).toContain('PASSWORD_RESET_COMPLETED');
  });
});
