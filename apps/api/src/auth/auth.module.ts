import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { EmailDeliveryService } from './email-delivery.service.js';
import { SessionAuthGuard } from './session-auth.guard.js';
import { SessionService } from './session.service.js';

@Module({
  controllers: [AuthController],
  providers: [AuthService, SessionService, SessionAuthGuard, EmailDeliveryService],
  exports: [AuthService, SessionService, SessionAuthGuard, EmailDeliveryService],
})
export class AuthModule {}
