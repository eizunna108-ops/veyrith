import { Injectable } from '@nestjs/common';
import { generateOpaqueToken, hashIpAddress, sha256Hex } from '../common/crypto.util.js';
import { getEnv } from '../config/env.js';
import type { SessionTransport } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CSRF_COOKIE_NAME, SESSION_COOKIE_NAME, type HttpResponseLike } from './auth.types.js';

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface CreatedSessionResult {
  sessionId: string;
  transport: SessionTransport;
  expiresAt: string;
  csrfToken?: string;
  accessToken?: string;
}

@Injectable()
export class SessionService {
  constructor(private readonly prisma: PrismaService) {}

  async createSession(input: {
    userId: string;
    transport: SessionTransport;
    ip?: string;
    userAgent?: string;
    res?: HttpResponseLike;
  }): Promise<CreatedSessionResult> {
    const env = getEnv();
    const rawSessionToken = generateOpaqueToken(32);
    const tokenHash = sha256Hex(rawSessionToken);
    const csrfToken = input.transport === 'COOKIE' ? generateOpaqueToken(32) : undefined;
    const csrfTokenHash = csrfToken !== undefined ? sha256Hex(csrfToken) : null;
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

    const session = await this.prisma.session.create({
      data: {
        userId: input.userId,
        tokenHash,
        csrfTokenHash,
        transport: input.transport,
        ipHash: hashIpAddress(input.ip, env.AUTH_SESSION_SECRET),
        userAgent: input.userAgent?.slice(0, 512) ?? null,
        expiresAt,
      },
    });

    if (input.transport === 'COOKIE' && input.res !== undefined && csrfToken !== undefined) {
      this.setAuthCookies(input.res, rawSessionToken, csrfToken);
      return {
        sessionId: session.id,
        transport: 'COOKIE',
        expiresAt: expiresAt.toISOString(),
        csrfToken,
      };
    }

    return {
      sessionId: session.id,
      transport: 'BEARER',
      expiresAt: expiresAt.toISOString(),
      accessToken: rawSessionToken,
    };
  }

  async rotateCsrfToken(sessionId: string, userId: string, res: HttpResponseLike): Promise<string> {
    const env = getEnv();
    const csrfToken = generateOpaqueToken(32);
    await this.prisma.session.updateMany({
      where: { id: sessionId, userId, revokedAt: null, transport: 'COOKIE' },
      data: { csrfTokenHash: sha256Hex(csrfToken) },
    });
    res.cookie(CSRF_COOKIE_NAME, csrfToken, {
      httpOnly: false,
      sameSite: 'lax',
      secure: env.COOKIE_SECURE,
      path: '/',
      maxAge: SESSION_TTL_MS,
    });
    return csrfToken;
  }

  async revokeSession(sessionId: string, userId: string, res?: HttpResponseLike): Promise<void> {
    await this.prisma.session.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (res !== undefined) this.clearAuthCookies(res);
  }

  setAuthCookies(res: HttpResponseLike, rawSessionToken: string, csrfToken: string): void {
    const env = getEnv();
    res.cookie(SESSION_COOKIE_NAME, rawSessionToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.COOKIE_SECURE,
      path: '/',
      maxAge: SESSION_TTL_MS,
    });
    res.cookie(CSRF_COOKIE_NAME, csrfToken, {
      httpOnly: false,
      sameSite: 'lax',
      secure: env.COOKIE_SECURE,
      path: '/',
      maxAge: SESSION_TTL_MS,
    });
  }

  clearAuthCookies(res: HttpResponseLike): void {
    const env = getEnv();
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.COOKIE_SECURE,
      path: '/',
    });
    res.clearCookie(CSRF_COOKIE_NAME, {
      httpOnly: false,
      sameSite: 'lax',
      secure: env.COOKIE_SECURE,
      path: '/',
    });
  }
}
