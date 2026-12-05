import { Injectable, Logger } from '@nestjs/common';
import { getEnv } from '../config/env.js';

export interface DispatchedEmailPreview {
  kind: 'VERIFY_EMAIL' | 'PASSWORD_RESET';
  toEmail: string;
  veyrithId: string;
  token: string;
  expiresAt: string;
}

@Injectable()
export class EmailDeliveryService {
  private readonly logger = new Logger(EmailDeliveryService.name);
  private readonly testOutbox: DispatchedEmailPreview[] = [];

  async sendVerificationEmail(input: Omit<DispatchedEmailPreview, 'kind'>): Promise<void> {
    this.dispatch({ kind: 'VERIFY_EMAIL', ...input });
  }

  async sendPasswordResetEmail(input: Omit<DispatchedEmailPreview, 'kind'>): Promise<void> {
    this.dispatch({ kind: 'PASSWORD_RESET', ...input });
  }

  getTestOutbox(): readonly DispatchedEmailPreview[] {
    return this.testOutbox;
  }

  clearTestOutbox(): void {
    this.testOutbox.length = 0;
  }

  private dispatch(msg: DispatchedEmailPreview): void {
    const env = getEnv();
    if (env.NODE_ENV === 'test') {
      this.testOutbox.push(msg);
      return;
    }
    if (env.NODE_ENV === 'development') {
      this.logger.log(
        `[DEV-ONLY NO-SMTP PREVIEW] ${msg.kind} for ${msg.veyrithId} (${msg.toEmail}) token=${msg.token} expires=${msg.expiresAt}`,
      );
      return;
    }
    this.logger.warn(
      `Email adapter not configured in production for ${msg.kind} (${msg.veyrithId})`,
    );
  }
}
