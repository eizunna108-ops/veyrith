import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { GitHubIntegrationsController } from './github-integrations.controller.js';
import { GitHubIntegrationsService } from './github-integrations.service.js';
import { GitHubOAuthClient } from './github-oauth.client.js';
import { GitHubSyncClient } from './github-sync.client.js';
import { GitHubSyncService } from './github-sync.service.js';
import { SyncJobWorkerService } from './sync-job.worker.js';

@Module({
  imports: [AuthModule],
  controllers: [GitHubIntegrationsController],
  providers: [
    GitHubIntegrationsService,
    GitHubOAuthClient,
    GitHubSyncClient,
    GitHubSyncService,
    SyncJobWorkerService,
  ],
  exports: [
    GitHubIntegrationsService,
    GitHubOAuthClient,
    GitHubSyncClient,
    GitHubSyncService,
    SyncJobWorkerService,
  ],
})
export class IntegrationsModule {}
