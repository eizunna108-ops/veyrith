export const VEYRITH_API_VERSION = 'v1' as const;

export const VeyrithErrorCode = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type VeyrithErrorCode = (typeof VeyrithErrorCode)[keyof typeof VeyrithErrorCode];

export const VEYRITH_ID_REGEX = /^vey_[0-9A-HJKMNP-TV-Z]{26}$/;
export const USERNAME_REGEX = /^[a-z0-9](?:[a-z0-9_-]{1,28}[a-z0-9])$/;

export const RESERVED_USERNAMES = new Set<string>([
  'admin',
  'administrator',
  'api',
  'app',
  'auth',
  'chainproof',
  'credentials',
  'dashboard',
  'developer',
  'devproof',
  'docs',
  'evidence',
  'health',
  'integrations',
  'login',
  'logout',
  'me',
  'null',
  'passport',
  'passports',
  'proofpass',
  'register',
  'reputation',
  'root',
  'settings',
  'support',
  'system',
  'undefined',
  'users',
  'veyrith',
  'wallets',
]);

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidUsername(raw: string): boolean {
  const n = normalizeUsername(raw);
  return USERNAME_REGEX.test(n) && RESERVED_USERNAMES.has(n) === false;
}
