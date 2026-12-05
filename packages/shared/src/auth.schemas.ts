import { z } from 'zod';

export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.string(),
  apiVersion: z.string(),
  timestamp: z.string(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

const passwordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(128)
  .refine((v) => v.trim().length >= 10, 'Password cannot be mostly spaces');

export const SessionTransportSchema = z.enum(['COOKIE', 'BEARER']);
export type SessionTransportDto = z.infer<typeof SessionTransportSchema>;

export const RegisterSchema = z.object({
  email: z.string().trim().email().max(320),
  password: passwordSchema,
  displayName: z.string().trim().min(1).max(80).optional(),
  transport: SessionTransportSchema.optional().default('COOKIE'),
});
export type RegisterDto = z.infer<typeof RegisterSchema>;

export const LoginSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(1).max(128),
  transport: SessionTransportSchema.optional().default('COOKIE'),
});
export type LoginDto = z.infer<typeof LoginSchema>;

export const VerifyEmailSchema = z.object({
  token: z.string().trim().min(20).max(256),
});
export type VerifyEmailDto = z.infer<typeof VerifyEmailSchema>;

export const ForgotPasswordSchema = z.object({
  email: z.string().trim().email().max(320),
});
export type ForgotPasswordDto = z.infer<typeof ForgotPasswordSchema>;

export const ResetPasswordSchema = z.object({
  token: z.string().trim().min(20).max(256),
  newPassword: passwordSchema,
});
export type ResetPasswordDto = z.infer<typeof ResetPasswordSchema>;
