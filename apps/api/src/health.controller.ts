import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { VEYRITH_API_VERSION, type HealthResponse } from '@veyrith/shared';

@ApiTags('health')
@Controller('health')
export class HealthController {
  @Get()
  @ApiOkResponse({ description: 'Service health check' })
  getHealth(): HealthResponse {
    return {
      status: 'ok',
      service: 'veyrith-api',
      apiVersion: VEYRITH_API_VERSION,
      timestamp: new Date().toISOString(),
    };
  }
}
