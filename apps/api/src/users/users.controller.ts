import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ClaimUsernameSchema,
  UpdateProfileSchema,
  type ClaimUsernameDto,
  type UpdateProfileDto,
} from '@veyrith/shared';
import {
  CurrentAuth,
  SESSION_COOKIE_NAME,
  type AuthenticatedRequestContext,
  type HttpRequestLike,
} from '../auth/auth.types.js';
import { SessionAuthGuard } from '../auth/session-auth.guard.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { UsersService } from './users.service.js';

function extractMeta(req: HttpRequestLike): { ip?: string; userAgent?: string } {
  const ua = req.headers['user-agent'];
  return { ip: req.ip, userAgent: Array.isArray(ua) ? ua[0] : ua };
}

@ApiTags('users')
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  @UseGuards(SessionAuthGuard)
  @ApiBearerAuth()
  @ApiCookieAuth(SESSION_COOKIE_NAME)
  @ApiOperation({ summary: 'Retrieve authenticated user profile and reserved username history' })
  async getMe(@CurrentAuth() auth: AuthenticatedRequestContext) {
    return this.usersService.getMe(auth.userId);
  }

  @Patch('me')
  @UseGuards(SessionAuthGuard)
  @ApiBearerAuth()
  @ApiCookieAuth(SESSION_COOKIE_NAME)
  @ApiOperation({ summary: 'Update authenticated user profile fields' })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        displayName: { type: 'string', nullable: true },
        headline: { type: 'string', nullable: true },
        bio: { type: 'string', nullable: true },
        skills: { type: 'array', items: { type: 'string' } },
        location: { type: 'string', nullable: true },
        visibility: { type: 'string', enum: ['PUBLIC', 'PRIVATE'] },
      },
    },
  })
  async updateMe(
    @CurrentAuth() auth: AuthenticatedRequestContext,
    @Body(new ZodValidationPipe(UpdateProfileSchema)) dto: UpdateProfileDto,
    @Req() req: HttpRequestLike,
  ) {
    return this.usersService.updateMe(auth.userId, dto, extractMeta(req));
  }

  @Post('me/username')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard)
  @ApiBearerAuth()
  @ApiCookieAuth(SESSION_COOKIE_NAME)
  @ApiOperation({
    summary: 'Claim, change, or reclaim a username (prior usernames stay reserved indefinitely)',
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['username'],
      properties: { username: { type: 'string', minLength: 3, maxLength: 30 } },
    },
  })
  async claimUsername(
    @CurrentAuth() auth: AuthenticatedRequestContext,
    @Body(new ZodValidationPipe(ClaimUsernameSchema)) dto: ClaimUsernameDto,
    @Req() req: HttpRequestLike,
  ) {
    return this.usersService.claimUsername(auth.userId, dto, extractMeta(req));
  }

  @Get(':username')
  @ApiOperation({
    summary: 'Retrieve public Veyrith profile by active username (strictly excludes private PII)',
  })
  async getPublicProfile(@Param('username') username: string) {
    return this.usersService.getPublicProfile(username);
  }
}
