import { describe, expect, it } from 'vitest';
import {
  ClaimUsernameSchema,
  isValidUsername,
  normalizeEmail,
  normalizeUsername,
  RegisterSchema,
  UpdateProfileSchema,
} from '../src/index.js';

describe('shared auth & profile schemas', () => {
  it('normalizes emails and usernames consistently', () => {
    expect(normalizeEmail('  Alice@Example.COM ')).toBe('alice@example.com');
    expect(normalizeUsername('  Alice_Dev ')).toBe('alice_dev');
  });

  it('rejects invalid or reserved usernames', () => {
    expect(isValidUsername('alice_dev-1')).toBe(true);
    expect(isValidUsername('ab')).toBe(false);
    expect(isValidUsername('-alice')).toBe(false);
    expect(isValidUsername('admin')).toBe(false);
    expect(isValidUsername('veyrith')).toBe(false);
    expect(ClaimUsernameSchema.safeParse({ username: 'api' }).success).toBe(false);
  });

  it('enforces password policy and safe http/https URLs', () => {
    expect(RegisterSchema.safeParse({ email: 'a@b.co', password: 'short' }).success).toBe(false);
    expect(RegisterSchema.safeParse({ email: 'a@b.co', password: 'StrongPass123' }).success).toBe(
      true,
    );
    expect(
      UpdateProfileSchema.safeParse({ links: [{ label: 'Bad', url: 'javascript:alert(1)' }] })
        .success,
    ).toBe(false);
    expect(
      UpdateProfileSchema.safeParse({
        links: [{ label: 'GitHub', url: 'https://github.com/alice' }],
      }).success,
    ).toBe(true);
  });
});
