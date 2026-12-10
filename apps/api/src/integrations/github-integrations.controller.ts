import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import {
  GitHubConnectQuerySchema,
  TriggerGitHubSyncRequestSchema,
  type GitHubConnectQueryDto,
  type TriggerGitHubSyncRequestDto,
} from '@veyrith/shared';
import {
  CurrentAuth,
  SESSION_COOKIE_NAME,
  type AuthenticatedRequestContext,
  type HttpRequestLike,
  type HttpResponseLike,
} from '../auth/auth.types.js';
import { SessionAuthGuard } from '../auth/session-auth.guard.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { GitHubIntegrationsService } from './github-integrations.service.js';

function extractMeta(req: HttpRequestLike): { ip?: string; userAgent?: string } {
  const ua = req.headers['user-agent'];
  return { ip: req.ip, userAgent: Array.isArray(ua) ? ua[0] : ua };
}

@ApiTags('integrations')
@Controller('integrations/github')
export class GitHubIntegrationsController {
  constructor(private readonly github: GitHubIntegrationsService) {}

  @Get('connect')
  @UseGuards(SessionAuthGuard)
  @ApiBearerAuth()
  @ApiCookieAuth(SESSION_COOKIE_NAME)
  @ApiOperation({
    summary: 'Initiate GitHub OAuth flow (redirects browser or returns JSON authorize URL)',
  })
  @ApiQuery({ name: 'mode', required: false, enum: ['redirect', 'json'] })
  @ApiQuery({
    name: 'redirectPath',
    required: false,
    enum: ['/integrations', '/devproof', '/dashboard', '/profile'],
  })
  async connect(
    @CurrentAuth() auth: AuthenticatedRequestContext,
    @Query(new ZodValidationPipe(GitHubConnectQuerySchema)) query: GitHubConnectQueryDto,
    @Req() req: HttpRequestLike,
    @Res({ passthrough: true }) res: HttpResponseLike,
  ) {
    const result = await this.github.initiateConnect(auth.userId, query, extractMeta(req), res);
    if (query.mode === 'json') return result;
    res.redirect(302, result.authorizationUrl);
  }

  @Get('callback')
  @ApiOperation({
    summary:
      'Handle GitHub OAuth callback, persist AES-256-GCM encrypted token, and queue GITHUB_SYNC',
  })
  async callback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
    @Req() req: HttpRequestLike,
    @Res({ passthrough: true }) res: HttpResponseLike,
  ): Promise<void> {
    await this.github.handleCallback({ code, state, error }, req, extractMeta(req), res);
  }

  @Get()
  @UseGuards(SessionAuthGuard)
  @ApiBearerAuth()
  @ApiCookieAuth(SESSION_COOKIE_NAME)
  @ApiOperation({ summary: 'Get sanitized GitHub connection status and latest sync job summary' })
  async getStatus(@CurrentAuth() auth: AuthenticatedRequestContext) {
    return this.github.getConnectionStatus(auth.userId);
  }

  @Post('sync')
  @HttpCode(HttpStatus.ACCEPTED)
  @UseGuards(SessionAuthGuard)
  @ApiBearerAuth()
  @ApiCookieAuth(SESSION_COOKIE_NAME)
  @ApiOperation({ summary: 'Queue an idempotent GitHub DevProof synchronization job' })
  async triggerSync(
    @CurrentAuth() auth: AuthenticatedRequestContext,
    @Body(new ZodValidationPipe(TriggerGitHubSyncRequestSchema)) body: TriggerGitHubSyncRequestDto,
    @Req() req: HttpRequestLike,
  ) {
    return this.github.triggerSync(
      auth.userId,
      body ?? { forceFullResync: false },
      extractMeta(req),
    );
  }

  @Delete()
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard)
  @ApiBearerAuth()
  @ApiCookieAuth(SESSION_COOKIE_NAME)
  @ApiOperation({
    summary:
      'Disconnect GitHub, wipe stored encrypted credentials, and preserve historical evidence',
  })
  async disconnect(@CurrentAuth() auth: AuthenticatedRequestContext, @Req() req: HttpRequestLike) {
    return this.github.disconnect(auth.userId, extractMeta(req));
  }
}
