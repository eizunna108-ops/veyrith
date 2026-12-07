import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { GitHubIntegrationsController } from './github-integrations.controller.js';
import { GitHubIntegrationsService } from './github-integrations.service.js';
import { GitHubOAuthClient } from './github-oauth.client.js';

@Module({
  imports: [AuthModule],
  controllers: [GitHubIntegrationsController],
  providers: [GitHubIntegrationsService, GitHubOAuthClient],
  exports: [GitHubIntegrationsService, GitHubOAuthClient],
})
export class IntegrationsModule {}
