import type {
  ClaimUsernameDto,
  DisconnectGitHubResponseDto,
  EvidenceDetailResponseDto,
  ForgotPasswordDto,
  GitHubConnectionStatusResponseDto,
  GitHubConnectQueryDto,
  GitHubConnectUrlResponseDto,
  ListEvidenceQueryDto,
  ListEvidenceResponseDto,
  LoginDto,
  PrivateUserDto,
  PublicProfileDto,
  RegisterDto,
  ResetPasswordDto,
  TriggerGitHubSyncRequestDto,
  TriggerGitHubSyncResponseDto,
  UpdateProfileDto,
  VerifyEmailDto,
} from '@veyrith/shared';

export const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

let memoryCsrfToken: string | null = null;

function readCsrfCookie(): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.split('; ').find((c) => c.startsWith('veyrith_csrf='));
  return match ? decodeURIComponent(match.slice('veyrith_csrf='.length)) : null;
}

async function resolveCsrfToken(): Promise<string | null> {
  const cached = memoryCsrfToken ?? readCsrfCookie();
  if (cached) return cached;
  const res = await fetch(`${API_BASE_URL}/auth/csrf`, { credentials: 'include' });
  if (res.ok === false) return null;
  const body = (await res.json()) as { csrfToken?: string | null };
  memoryCsrfToken = body.csrfToken ?? null;
  return memoryCsrfToken;
}

async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
  opts: { requiresCsrf?: boolean } = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && headers.has('Content-Type') === false) {
    headers.set('Content-Type', 'application/json');
  }
  if (opts.requiresCsrf) {
    const csrf = await resolveCsrfToken();
    if (csrf) headers.set('x-csrf-token', csrf);
  }
  const res = await fetch(`${API_BASE_URL}${path}`, { ...init, headers, credentials: 'include' });
  const text = await res.text();
  const parsed = text.length > 0 ? (JSON.parse(text) as Record<string, unknown>) : {};
  if (res.ok === false) {
    const code = typeof parsed.code === 'string' ? parsed.code : 'REQUEST_FAILED';
    const message =
      typeof parsed.message === 'string' ? parsed.message : `Request failed (${res.status})`;
    throw new ApiError(res.status, code, message, parsed.details);
  }
  return parsed as T;
}

export interface AuthSessionResponse {
  sessionId: string;
  transport: 'COOKIE' | 'BEARER';
  expiresAt: string;
  csrfToken?: string;
  user: {
    veyrithId: string;
    email: string;
    emailVerifiedAt: string | null;
    displayName: string | null;
  };
}

export async function registerAccount(
  dto: Omit<RegisterDto, 'transport'>,
): Promise<AuthSessionResponse> {
  const res = await apiRequest<AuthSessionResponse>('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ ...dto, transport: 'COOKIE' }),
  });
  memoryCsrfToken = res.csrfToken ?? null;
  return res;
}

export async function loginAccount(dto: Omit<LoginDto, 'transport'>): Promise<AuthSessionResponse> {
  const res = await apiRequest<AuthSessionResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ ...dto, transport: 'COOKIE' }),
  });
  memoryCsrfToken = res.csrfToken ?? null;
  return res;
}

export async function logoutAccount(): Promise<void> {
  await apiRequest<{ loggedOut: true }>('/auth/logout', { method: 'POST' }, { requiresCsrf: true });
  memoryCsrfToken = null;
}

export async function verifyEmailToken(dto: VerifyEmailDto): Promise<{ verified: true }> {
  return apiRequest<{ verified: true }>('/auth/verify-email', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

export async function resendVerification(): Promise<{ status: 'PENDING' | 'ALREADY_VERIFIED' }> {
  return apiRequest<{ status: 'PENDING' | 'ALREADY_VERIFIED' }>(
    '/auth/verify-email/resend',
    { method: 'POST' },
    { requiresCsrf: true },
  );
}

export async function requestPasswordReset(dto: ForgotPasswordDto): Promise<{ message: string }> {
  return apiRequest<{ message: string }>('/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

export async function completePasswordReset(dto: ResetPasswordDto): Promise<{ reset: true }> {
  return apiRequest<{ reset: true }>('/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

export async function fetchMyProfile(): Promise<PrivateUserDto> {
  return apiRequest<PrivateUserDto>('/users/me', { method: 'GET' });
}

export async function updateMyProfile(dto: UpdateProfileDto): Promise<PrivateUserDto> {
  return apiRequest<PrivateUserDto>(
    '/users/me',
    { method: 'PATCH', body: JSON.stringify(dto) },
    { requiresCsrf: true },
  );
}

export async function claimMyUsername(dto: ClaimUsernameDto): Promise<PrivateUserDto> {
  return apiRequest<PrivateUserDto>(
    '/users/me/username',
    { method: 'POST', body: JSON.stringify(dto) },
    { requiresCsrf: true },
  );
}

export async function fetchPublicProfile(username: string): Promise<PublicProfileDto | null> {
  const res = await fetch(`${API_BASE_URL}/users/${encodeURIComponent(username)}`, {
    cache: 'no-store',
  });
  if (res.status === 404) return null;
  if (res.ok === false)
    throw new ApiError(res.status, 'PUBLIC_FETCH_FAILED', 'Unable to load profile');
  return (await res.json()) as PublicProfileDto;
}

/* ========================================================================
   GitHub DevProof Integration API
   ======================================================================== */

export async function getGitHubConnectionStatus(): Promise<GitHubConnectionStatusResponseDto> {
  return apiRequest<GitHubConnectionStatusResponseDto>('/integrations/github', {
    method: 'GET',
  });
}

export async function connectGitHub(
  query: Partial<GitHubConnectQueryDto> = {},
): Promise<GitHubConnectUrlResponseDto> {
  const params = new URLSearchParams();
  if (query.mode) params.set('mode', query.mode);
  if (query.redirectPath) params.set('redirectPath', query.redirectPath);
  return apiRequest<GitHubConnectUrlResponseDto>(
    `/integrations/github/connect?${params.toString()}`,
    { method: 'GET' },
  );
}

export async function triggerGitHubSync(
  body: Partial<TriggerGitHubSyncRequestDto> = {},
): Promise<TriggerGitHubSyncResponseDto> {
  return apiRequest<TriggerGitHubSyncResponseDto>('/integrations/github/sync', {
    method: 'POST',
    body: JSON.stringify(body),
  }, { requiresCsrf: true });
}

export async function disconnectGitHub(): Promise<DisconnectGitHubResponseDto> {
  return apiRequest<DisconnectGitHubResponseDto>('/integrations/github', {
    method: 'DELETE',
  }, { requiresCsrf: true });
}

/* ========================================================================
   Evidence API
   ======================================================================== */

export async function listEvidence(query: Partial<ListEvidenceQueryDto> = {}): Promise<ListEvidenceResponseDto> {
  const params = new URLSearchParams();
  if (query.category) params.set('category', query.category);
  if (query.evidenceType) params.set('evidenceType', query.evidenceType);
  if (query.verificationStatus) params.set('verificationStatus', query.verificationStatus);
  if (query.eligibilityStatus) params.set('eligibilityStatus', query.eligibilityStatus);
  if (query.provider) params.set('provider', query.provider);
  if (query.limit !== undefined) params.set('limit', String(query.limit));
  if (query.cursor) params.set('cursor', query.cursor);
  return apiRequest<ListEvidenceResponseDto>(`/evidence?${params.toString()}`, { method: 'GET' });
}

export async function getEvidenceDetail(id: string): Promise<EvidenceDetailResponseDto> {
  return apiRequest<EvidenceDetailResponseDto>(
    `/evidence/${encodeURIComponent(id)}`,
    { method: 'GET' },
  );
}
