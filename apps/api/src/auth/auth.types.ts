import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { SessionTransport } from '../generated/prisma/client.js';

export const SESSION_COOKIE_NAME = 'veyrith_session';
export const CSRF_COOKIE_NAME = 'veyrith_csrf';
export const CSRF_HEADER_NAME = 'x-csrf-token';

export interface AuthenticatedRequestContext {
  userId: string;
  email: string;
  sessionId: string;
  transport: SessionTransport;
  csrfTokenHash: string | null;
}

export interface HttpCookieOptions {
  httpOnly: boolean;
  sameSite: 'lax' | 'strict' | 'none';
  secure: boolean;
  path: string;
  maxAge?: number;
}

export interface HttpRequestLike {
  method: string;
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
  cookies?: Record<string, string | undefined>;
  auth?: AuthenticatedRequestContext;
}

export interface HttpResponseLike {
  cookie(name: string, value: string, options: HttpCookieOptions): void;
  clearCookie(name: string, options: Omit<HttpCookieOptions, 'maxAge'>): void;
  redirect(status: number, url: string): void;
}

export const CurrentAuth = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedRequestContext => {
    const req = ctx.switchToHttp().getRequest<HttpRequestLike>();
    if (req.auth === undefined) {
      throw new Error('CurrentAuth used outside SessionAuthGuard');
    }
    return req.auth;
  },
);
