import { BadRequestException, type PipeTransform } from '@nestjs/common';
import { VeyrithErrorCode } from '@veyrith/shared';
import type { ZodTypeAny } from 'zod';

export class ZodValidationPipe<T extends ZodTypeAny> implements PipeTransform {
  constructor(private readonly schema: T) {}

  transform(value: unknown): unknown {
    const parsed = this.schema.safeParse(value);
    if (parsed.success === false) {
      throw new BadRequestException({
        code: VeyrithErrorCode.VALIDATION_ERROR,
        message: 'Validation failed',
        details: parsed.error.flatten(),
      });
    }
    return parsed.data;
  }
}
