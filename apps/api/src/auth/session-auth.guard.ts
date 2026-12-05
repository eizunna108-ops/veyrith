import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { VeyrithErrorCode } from '@veyrith/shared';
import { AuditService } from '../audit/audit.service.js';
import { hashIpAddress, sha256Hex, timingSafeEqualHex } from '../common/crypto.util.js';
import { getEnv } from '../config/env.js';
import type { SessionTransport } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CSRF_HEADER_NAME, SESSION_COOKIE_NAME, type HttpRequestLike } from './auth.types.js';

const MUTATING_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);
const LAST_SEEN_TOUCH_INTERVAL_MS = 5 * 60 * 1000;

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<HttpRequestLike>();
    const extracted = this.extractToken(req);
    if (extracted === null) {
      throw new UnauthorizedException({
        code: VeyrithErrorCode.UNAUTHORIZED,
        message: 'Authentication required',
      });
    }

    const tokenHash = sha256Hex(extracted.token);
    const session = await this.prisma.session.findUnique({
      where: { tokenHash },
      include: { user: { select: { id: true, email: true, status: true, deletedAt: true } } },
    });

    const now = Date.now();
    if (
      session === null ||
      session.revokedAt !== null ||
      session.expiresAt.getTime() <= now ||
      session.transport !== extracted.transport ||
      session.user.status !== 'ACTIVE' ||
      session.user.deletedAt !== null
    ) {
      throw new UnauthorizedException({
        code: VeyrithErrorCode.UNAUTHORIZED,
        message: 'Invalid or expired session',
      });
    }

    if (extracted.transport === 'COOKIE' && MUTATING_METHODS.has(req.method.toUpperCase())) {
      const rawCsrf = req.headers[CSRF_HEADER_NAME];
      const csrfHeader = Array.isArray(rawCsrf) ? rawCsrf[0] : rawCsrf;
      const validCsrf =
        typeof csrfHeader === 'string' &&
        csrfHeader.length >= 16 &&
        session.csrfTokenHash !== null &&
        timingSafeEqualHex(sha256Hex(csrfHeader), session.csrfTokenHash);
      if (validCsrf === false) {
        const env = getEnv();
        await this.audit.record({
          actorUserId: session.user.id,
          subjectUserId: session.user.id,
          action: 'AUTH_CSRF_REJECTED',
          resourceType: 'SESSION',
          resourceId: session.id,
          outcome: 'DENIED',
          ipHash: hashIpAddress(req.ip, env.AUTH_SESSION_SECRET),
          userAgent:
            typeof req.headers['user-agent'] === 'string'
              ? req.headers['user-agent'].slice(0, 512)
              : null,
        });
        throw new ForbiddenException({
          code: VeyrithErrorCode.FORBIDDEN,
          message: 'Invalid or missing CSRF token',
        });
      }
    }

    if (now - session.lastSeenAt.getTime() > LAST_SEEN_TOUCH_INTERVAL_MS) {
      void this.prisma.session
        .update({ where: { id: session.id }, data: { lastSeenAt: new Date(now) } })
        .catch(() => undefined);
    }

    req.auth = {
      userId: session.user.id,
      email: session.user.email,
      sessionId: session.id,
      transport: session.transport,
      csrfTokenHash: session.csrfTokenHash,
    };
    return true;
  }

  private extractToken(
    req: HttpRequestLike,
  ): { token: string; transport: SessionTransport } | null {
    const rawAuth = req.headers.authorization;
    const authHeader = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth;
    if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
      const token = authHeader.slice(7).trim();
      if (token.length >= 16) return { token, transport: 'BEARER' };
    }
    const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
    if (typeof cookieToken === 'string' && cookieToken.length >= 16) {
      return { token: cookieToken, transport: 'COOKIE' };
    }
    return null;
  }
}
