import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
  type OnModuleInit,
} from '@nestjs/common';
import {
  normalizeEmail,
  VeyrithErrorCode,
  type ForgotPasswordDto,
  type LoginDto,
  type RegisterDto,
  type ResetPasswordDto,
  type VerifyEmailDto,
} from '@veyrith/shared';
import { AuditService } from '../audit/audit.service.js';
import {
  generateOpaqueToken,
  generateVeyrithId,
  hashIpAddress,
  hashPasswordArgon2id,
  sha256Hex,
  verifyPasswordArgon2id,
} from '../common/crypto.util.js';
import { getEnv } from '../config/env.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthenticatedRequestContext, HttpResponseLike } from './auth.types.js';
import { EmailDeliveryService } from './email-delivery.service.js';
import { SessionService, type CreatedSessionResult } from './session.service.js';

export interface RequestMeta {
  ip?: string;
  userAgent?: string;
}

export interface AuthSuccessResponse extends CreatedSessionResult {
  user: {
    veyrithId: string;
    email: string;
    emailVerifiedAt: string | null;
    displayName: string | null;
  };
}

@Injectable()
export class AuthService implements OnModuleInit {
  private dummyHash = '';

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sessions: SessionService,
    private readonly emailDelivery: EmailDeliveryService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.dummyHash = await hashPasswordArgon2id('veyrith-constant-time-dummy-secret');
  }

  async register(
    dto: RegisterDto,
    meta: RequestMeta,
    res?: HttpResponseLike,
  ): Promise<AuthSuccessResponse> {
    const env = getEnv();
    const email = dto.email.trim();
    const emailNormalized = normalizeEmail(email);
    const existing = await this.prisma.user.findUnique({
      where: { emailNormalized },
      select: { id: true },
    });
    if (existing !== null) {
      throw new ConflictException({
        code: VeyrithErrorCode.CONFLICT,
        message: 'An account with this email already exists',
      });
    }
    const userId = generateVeyrithId();
    const passwordHash = await hashPasswordArgon2id(dto.password);
    const verifyToken = generateOpaqueToken(32);
    const verifyExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const now = new Date();
    const ipHash = hashIpAddress(meta.ip, env.AUTH_SESSION_SECRET);
    const userAgent = meta.userAgent?.slice(0, 512) ?? null;
    const displayName = dto.displayName?.trim() ?? null;

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.user.create({ data: { id: userId, email, emailNormalized, status: 'ACTIVE' } });
        await tx.profile.create({
          data: {
            userId,
            displayName,
            linksSchemaVersion: 1,
            linksJson: { schemaVersion: 1, items: [] },
            visibility: 'PUBLIC',
          },
        });
        await tx.authMethod.create({
          data: { userId, type: 'EMAIL_PASSWORD', passwordHash, passwordUpdatedAt: now },
        });
        await tx.emailVerificationToken.create({
          data: {
            userId,
            emailNormalized,
            tokenHash: sha256Hex(verifyToken),
            expiresAt: verifyExpiresAt,
          },
        });
        await this.audit.record(
          {
            actorUserId: userId,
            subjectUserId: userId,
            action: 'USER_REGISTERED',
            resourceType: 'USER',
            resourceId: userId,
            outcome: 'SUCCESS',
            ipHash,
            userAgent,
          },
          tx,
        );
      });
    } catch (err: unknown) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException({
          code: VeyrithErrorCode.CONFLICT,
          message: 'An account with this email already exists',
        });
      }
      throw err;
    }

    await this.emailDelivery.sendVerificationEmail({
      toEmail: email,
      veyrithId: userId,
      token: verifyToken,
      expiresAt: verifyExpiresAt.toISOString(),
    });
    const session = await this.sessions.createSession({
      userId,
      transport: dto.transport ?? 'COOKIE',
      ip: meta.ip,
      userAgent: meta.userAgent,
      res,
    });
    return { ...session, user: { veyrithId: userId, email, emailVerifiedAt: null, displayName } };
  }

  async login(
    dto: LoginDto,
    meta: RequestMeta,
    res?: HttpResponseLike,
  ): Promise<AuthSuccessResponse> {
    const env = getEnv();
    const emailNormalized = normalizeEmail(dto.email);
    const ipHash = hashIpAddress(meta.ip, env.AUTH_SESSION_SECRET);
    const userAgent = meta.userAgent?.slice(0, 512) ?? null;
    const user = await this.prisma.user.findUnique({
      where: { emailNormalized },
      include: {
        authMethods: { where: { type: 'EMAIL_PASSWORD' } },
        profile: { select: { displayName: true } },
      },
    });
    const authMethod = user?.authMethods[0];

    if (
      user === null ||
      user.status !== 'ACTIVE' ||
      user.deletedAt !== null ||
      authMethod === undefined ||
      authMethod.passwordHash === null
    ) {
      if (this.dummyHash.length > 0)
        await verifyPasswordArgon2id(this.dummyHash, dto.password).catch(() => false);
      await this.audit.record({
        actorUserId: user?.id ?? null,
        subjectUserId: user?.id ?? null,
        action: 'AUTH_LOGIN_FAILED',
        resourceType: 'SESSION',
        outcome: 'FAILURE',
        ipHash,
        userAgent,
        metadata: { reason: 'INVALID_CREDENTIALS' },
      });
      throw new UnauthorizedException({
        code: VeyrithErrorCode.UNAUTHORIZED,
        message: 'Invalid email or password',
      });
    }

    if (authMethod.lockedUntil !== null && authMethod.lockedUntil.getTime() > Date.now()) {
      await this.audit.record({
        actorUserId: user.id,
        subjectUserId: user.id,
        action: 'AUTH_LOGIN_LOCKED',
        resourceType: 'SESSION',
        outcome: 'DENIED',
        ipHash,
        userAgent,
      });
      throw new HttpException(
        {
          code: VeyrithErrorCode.RATE_LIMITED,
          message: 'Account temporarily locked due to repeated failed attempts',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const valid = await verifyPasswordArgon2id(authMethod.passwordHash, dto.password);
    if (valid === false) {
      const nextAttempts = authMethod.failedAttempts + 1;
      const lock = nextAttempts >= 5;
      await this.prisma.authMethod.update({
        where: { id: authMethod.id },
        data: {
          failedAttempts: nextAttempts,
          lockedUntil: lock ? new Date(Date.now() + 15 * 60 * 1000) : null,
        },
      });
      await this.audit.record({
        actorUserId: user.id,
        subjectUserId: user.id,
        action: 'AUTH_LOGIN_FAILED',
        resourceType: 'SESSION',
        outcome: 'FAILURE',
        ipHash,
        userAgent,
        metadata: { failedAttempts: nextAttempts, locked: lock },
      });
      throw new UnauthorizedException({
        code: VeyrithErrorCode.UNAUTHORIZED,
        message: 'Invalid email or password',
      });
    }

    if (authMethod.failedAttempts > 0 || authMethod.lockedUntil !== null) {
      await this.prisma.authMethod.update({
        where: { id: authMethod.id },
        data: { failedAttempts: 0, lockedUntil: null },
      });
    }
    const session = await this.sessions.createSession({
      userId: user.id,
      transport: dto.transport ?? 'COOKIE',
      ip: meta.ip,
      userAgent: meta.userAgent,
      res,
    });
    await this.audit.record({
      actorUserId: user.id,
      subjectUserId: user.id,
      action: 'AUTH_LOGIN_SUCCESS',
      resourceType: 'SESSION',
      resourceId: session.sessionId,
      outcome: 'SUCCESS',
      ipHash,
      userAgent,
      metadata: { transport: session.transport },
    });
    return {
      ...session,
      user: {
        veyrithId: user.id,
        email: user.email,
        emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
        displayName: user.profile?.displayName ?? null,
      },
    };
  }

  async logout(
    auth: AuthenticatedRequestContext,
    meta: RequestMeta,
    res: HttpResponseLike,
  ): Promise<{ loggedOut: true }> {
    const env = getEnv();
    await this.sessions.revokeSession(
      auth.sessionId,
      auth.userId,
      auth.transport === 'COOKIE' ? res : undefined,
    );
    await this.audit.record({
      actorUserId: auth.userId,
      subjectUserId: auth.userId,
      action: 'AUTH_LOGOUT',
      resourceType: 'SESSION',
      resourceId: auth.sessionId,
      outcome: 'SUCCESS',
      ipHash: hashIpAddress(meta.ip, env.AUTH_SESSION_SECRET),
      userAgent: meta.userAgent?.slice(0, 512) ?? null,
    });
    return { loggedOut: true };
  }

  async verifyEmail(dto: VerifyEmailDto, meta: RequestMeta): Promise<{ verified: true }> {
    const env = getEnv();
    const tokenHash = sha256Hex(dto.token);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const record = await tx.emailVerificationToken.findUnique({ where: { tokenHash } });
      if (
        record === null ||
        record.consumedAt !== null ||
        record.expiresAt.getTime() <= now.getTime()
      ) {
        throw new BadRequestException({
          code: VeyrithErrorCode.VALIDATION_ERROR,
          message: 'Invalid or expired verification token',
        });
      }
      const claimed = await tx.emailVerificationToken.updateMany({
        where: { id: record.id, consumedAt: null },
        data: { consumedAt: now },
      });
      if (claimed.count !== 1) {
        throw new BadRequestException({
          code: VeyrithErrorCode.VALIDATION_ERROR,
          message: 'Verification token already used',
        });
      }
      await tx.user.updateMany({
        where: { id: record.userId, emailNormalized: record.emailNormalized },
        data: { emailVerifiedAt: now },
      });
      await this.audit.record(
        {
          actorUserId: record.userId,
          subjectUserId: record.userId,
          action: 'EMAIL_VERIFIED',
          resourceType: 'USER',
          resourceId: record.userId,
          outcome: 'SUCCESS',
          ipHash: hashIpAddress(meta.ip, env.AUTH_SESSION_SECRET),
          userAgent: meta.userAgent?.slice(0, 512) ?? null,
        },
        tx,
      );
    });
    return { verified: true };
  }

  async resendVerificationEmail(
    userId: string,
    meta: RequestMeta,
  ): Promise<{ status: 'PENDING' | 'ALREADY_VERIFIED' }> {
    const env = getEnv();
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        emailNormalized: true,
        emailVerifiedAt: true,
        status: true,
        deletedAt: true,
      },
    });
    if (user === null || user.status !== 'ACTIVE' || user.deletedAt !== null) {
      throw new UnauthorizedException({
        code: VeyrithErrorCode.UNAUTHORIZED,
        message: 'Account not active',
      });
    }
    if (user.emailVerifiedAt !== null) return { status: 'ALREADY_VERIFIED' };
    const token = generateOpaqueToken(32);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    await this.prisma.$transaction(async (tx) => {
      await tx.emailVerificationToken.updateMany({
        where: { userId, consumedAt: null },
        data: { consumedAt: now },
      });
      await tx.emailVerificationToken.create({
        data: {
          userId,
          emailNormalized: user.emailNormalized,
          tokenHash: sha256Hex(token),
          expiresAt,
        },
      });
      await this.audit.record(
        {
          actorUserId: userId,
          subjectUserId: userId,
          action: 'EMAIL_VERIFICATION_RESENT',
          resourceType: 'USER',
          resourceId: userId,
          outcome: 'SUCCESS',
          ipHash: hashIpAddress(meta.ip, env.AUTH_SESSION_SECRET),
          userAgent: meta.userAgent?.slice(0, 512) ?? null,
        },
        tx,
      );
    });
    await this.emailDelivery.sendVerificationEmail({
      toEmail: user.email,
      veyrithId: userId,
      token,
      expiresAt: expiresAt.toISOString(),
    });
    return { status: 'PENDING' };
  }

  async forgotPassword(dto: ForgotPasswordDto, meta: RequestMeta): Promise<{ message: string }> {
    const env = getEnv();
    const emailNormalized = normalizeEmail(dto.email);
    const user = await this.prisma.user.findUnique({
      where: { emailNormalized },
      include: { authMethods: { where: { type: 'EMAIL_PASSWORD' }, select: { id: true } } },
    });
    if (
      user !== null &&
      user.status === 'ACTIVE' &&
      user.deletedAt === null &&
      user.authMethods.length > 0
    ) {
      const token = generateOpaqueToken(32);
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 30 * 60 * 1000);
      await this.prisma.$transaction(async (tx) => {
        await tx.passwordResetToken.updateMany({
          where: { userId: user.id, consumedAt: null },
          data: { consumedAt: now },
        });
        await tx.passwordResetToken.create({
          data: { userId: user.id, tokenHash: sha256Hex(token), expiresAt },
        });
        await this.audit.record(
          {
            actorUserId: user.id,
            subjectUserId: user.id,
            action: 'PASSWORD_RESET_REQUESTED',
            resourceType: 'USER',
            resourceId: user.id,
            outcome: 'SUCCESS',
            ipHash: hashIpAddress(meta.ip, env.AUTH_SESSION_SECRET),
            userAgent: meta.userAgent?.slice(0, 512) ?? null,
          },
          tx,
        );
      });
      await this.emailDelivery.sendPasswordResetEmail({
        toEmail: user.email,
        veyrithId: user.id,
        token,
        expiresAt: expiresAt.toISOString(),
      });
    }
    return {
      message: 'If an account exists for that email, recovery instructions have been issued.',
    };
  }

  async resetPassword(dto: ResetPasswordDto, meta: RequestMeta): Promise<{ reset: true }> {
    const env = getEnv();
    const tokenHash = sha256Hex(dto.token);
    const passwordHash = await hashPasswordArgon2id(dto.newPassword);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const record = await tx.passwordResetToken.findUnique({ where: { tokenHash } });
      if (
        record === null ||
        record.consumedAt !== null ||
        record.expiresAt.getTime() <= now.getTime()
      ) {
        throw new BadRequestException({
          code: VeyrithErrorCode.VALIDATION_ERROR,
          message: 'Invalid or expired reset token',
        });
      }
      const claimed = await tx.passwordResetToken.updateMany({
        where: { id: record.id, consumedAt: null },
        data: { consumedAt: now },
      });
      if (claimed.count !== 1) {
        throw new BadRequestException({
          code: VeyrithErrorCode.VALIDATION_ERROR,
          message: 'Reset token already used',
        });
      }
      await tx.authMethod.update({
        where: { userId_type: { userId: record.userId, type: 'EMAIL_PASSWORD' } },
        data: { passwordHash, passwordUpdatedAt: now, failedAttempts: 0, lockedUntil: null },
      });
      await tx.session.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: now },
      });
      await this.audit.record(
        {
          actorUserId: record.userId,
          subjectUserId: record.userId,
          action: 'PASSWORD_RESET_COMPLETED',
          resourceType: 'USER',
          resourceId: record.userId,
          outcome: 'SUCCESS',
          ipHash: hashIpAddress(meta.ip, env.AUTH_SESSION_SECRET),
          userAgent: meta.userAgent?.slice(0, 512) ?? null,
        },
        tx,
      );
    });
    return { reset: true };
  }
}
