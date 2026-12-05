import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  normalizeUsername,
  ProfileLinkItemSchema,
  VeyrithErrorCode,
  type ClaimUsernameDto,
  type PrivateUserDto,
  type ProfileLinkItem,
  type PublicProfileDto,
  type UpdateProfileDto,
} from '@veyrith/shared';
import { AuditService } from '../audit/audit.service.js';
import { hashIpAddress } from '../common/crypto.util.js';
import { getEnv } from '../config/env.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

function parseLinksJson(raw: unknown): ProfileLinkItem[] {
  if (raw === null || typeof raw !== 'object') return [];
  const maybe = raw as { items?: unknown };
  const parsed = ProfileLinkItemSchema.array().safeParse(maybe.items ?? []);
  return parsed.success ? parsed.data : [];
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async getMe(userId: string): Promise<PrivateUserDto> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { profile: true, usernameClaims: { orderBy: { claimedAt: 'desc' } } },
    });
    if (
      user === null ||
      user.profile === null ||
      user.status !== 'ACTIVE' ||
      user.deletedAt !== null
    ) {
      throw new NotFoundException({ code: VeyrithErrorCode.NOT_FOUND, message: 'User not found' });
    }
    const activeClaim = user.usernameClaims.find((c) => c.status === 'ACTIVE');
    const reservedUsernames = user.usernameClaims
      .filter((c) => c.status === 'RESERVED_HISTORICAL')
      .map((c) => c.usernameDisplay);
    return {
      veyrithId: user.id,
      email: user.email,
      emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
      status: user.status,
      username: activeClaim?.usernameDisplay ?? null,
      reservedUsernames,
      profile: {
        displayName: user.profile.displayName,
        avatarUrl: user.profile.avatarUrl,
        headline: user.profile.headline,
        bio: user.profile.bio,
        skills: user.profile.skills,
        location: user.profile.location,
        links: parseLinksJson(user.profile.linksJson),
        visibility: user.profile.visibility,
      },
      createdAt: user.createdAt.toISOString(),
    };
  }

  async updateMe(
    userId: string,
    dto: UpdateProfileDto,
    meta: { ip?: string; userAgent?: string },
  ): Promise<PrivateUserDto> {
    const env = getEnv();
    const data: Prisma.ProfileUpdateInput = {};
    if (dto.displayName !== undefined) data.displayName = dto.displayName;
    if (dto.avatarUrl !== undefined) data.avatarUrl = dto.avatarUrl;
    if (dto.headline !== undefined) data.headline = dto.headline;
    if (dto.bio !== undefined) data.bio = dto.bio;
    if (dto.skills !== undefined)
      data.skills = Array.from(
        new Set(dto.skills.map((s) => s.trim()).filter((s) => s.length > 0)),
      );
    if (dto.location !== undefined) data.location = dto.location;
    if (dto.links !== undefined) {
      data.linksSchemaVersion = 1;
      data.linksJson = { schemaVersion: 1, items: dto.links } as unknown as Prisma.InputJsonValue;
    }
    if (dto.visibility !== undefined) data.visibility = dto.visibility;

    await this.prisma.$transaction(async (tx) => {
      await tx.profile.update({ where: { userId }, data });
      await this.audit.record(
        {
          actorUserId: userId,
          subjectUserId: userId,
          action: 'PROFILE_UPDATED',
          resourceType: 'PROFILE',
          resourceId: userId,
          outcome: 'SUCCESS',
          ipHash: hashIpAddress(meta.ip, env.AUTH_SESSION_SECRET),
          userAgent: meta.userAgent?.slice(0, 512) ?? null,
          metadata: { updatedFields: Object.keys(dto) },
        },
        tx,
      );
    });
    return this.getMe(userId);
  }

  async claimUsername(
    userId: string,
    dto: ClaimUsernameDto,
    meta: { ip?: string; userAgent?: string },
  ): Promise<PrivateUserDto> {
    const env = getEnv();
    const display = dto.username.trim();
    const normalized = normalizeUsername(display);
    const now = new Date();
    try {
      await this.prisma.$transaction(async (tx) => {
        const existing = await tx.usernameClaim.findFirst({
          where: { usernameNormalized: normalized },
        });
        if (existing !== null && existing.userId !== userId) {
          throw new ConflictException({
            code: VeyrithErrorCode.CONFLICT,
            message: 'Username is unavailable or reserved',
          });
        }
        const currentActive = await tx.usernameClaim.findFirst({
          where: { userId, status: 'ACTIVE' },
        });
        if (currentActive !== null && currentActive.usernameNormalized === normalized) {
          if (currentActive.usernameDisplay !== display) {
            await tx.usernameClaim.update({
              where: { id: currentActive.id },
              data: { usernameDisplay: display },
            });
          }
          return;
        }
        if (currentActive !== null) {
          await tx.usernameClaim.update({
            where: { id: currentActive.id },
            data: { status: 'RESERVED_HISTORICAL', releasedAt: now },
          });
        }
        let action = 'USERNAME_CLAIMED';
        if (existing !== null) {
          await tx.usernameClaim.update({
            where: { id: existing.id },
            data: { status: 'ACTIVE', usernameDisplay: display, claimedAt: now, releasedAt: null },
          });
          action = 'USERNAME_RECLAIMED';
        } else {
          await tx.usernameClaim.create({
            data: {
              userId,
              usernameDisplay: display,
              usernameNormalized: normalized,
              status: 'ACTIVE',
              claimedAt: now,
            },
          });
          if (currentActive !== null) action = 'USERNAME_CHANGED';
        }
        await this.audit.record(
          {
            actorUserId: userId,
            subjectUserId: userId,
            action,
            resourceType: 'USERNAME_CLAIM',
            resourceId: normalized,
            outcome: 'SUCCESS',
            ipHash: hashIpAddress(meta.ip, env.AUTH_SESSION_SECRET),
            userAgent: meta.userAgent?.slice(0, 512) ?? null,
            metadata: {
              usernameNormalized: normalized,
              previousUsername: currentActive?.usernameNormalized ?? null,
            },
          },
          tx,
        );
      });
    } catch (err: unknown) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException({
          code: VeyrithErrorCode.CONFLICT,
          message: 'Username is unavailable or reserved',
        });
      }
      throw err;
    }
    return this.getMe(userId);
  }

  async getPublicProfile(rawUsername: string): Promise<PublicProfileDto> {
    const usernameNormalized = normalizeUsername(rawUsername);
    const claim = await this.prisma.usernameClaim.findFirst({
      where: { usernameNormalized, status: 'ACTIVE' },
      include: { user: { include: { profile: true } } },
    });
    if (
      claim === null ||
      claim.user.status !== 'ACTIVE' ||
      claim.user.deletedAt !== null ||
      claim.user.profile === null ||
      claim.user.profile.visibility !== 'PUBLIC'
    ) {
      throw new NotFoundException({
        code: VeyrithErrorCode.NOT_FOUND,
        message: 'Profile not found',
      });
    }
    const p = claim.user.profile;
    return {
      veyrithId: claim.user.id,
      username: claim.usernameDisplay,
      displayName: p.displayName,
      avatarUrl: p.avatarUrl,
      headline: p.headline,
      bio: p.bio,
      skills: p.skills,
      location: p.location,
      links: parseLinksJson(p.linksJson),
      visibility: 'PUBLIC',
      createdAt: claim.user.createdAt.toISOString(),
    };
  }
}
