# Veyrith API Documentation (`/api/v1`)

**Base URL (Local):** `http://localhost:4000/api/v1`
**Swagger UI / OpenAPI JSON:** `http://localhost:4000/api/docs` and `/api/docs-json`

## Authentication & Security Conventions

- **Cookie Session (`COOKIE`):** Sets `HttpOnly; SameSite=Lax` `veyrith_session` cookie plus `veyrith_csrf` cookie + JSON `csrfToken`. Mutating endpoints (`POST`, `PATCH`, `PUT`, `DELETE`) require `x-csrf-token` header matching session `csrfTokenHash`.
- **Bearer Session (`BEARER`):** Pass `transport: "BEARER"` on register/login to receive `accessToken` in JSON; send `Authorization: Bearer <token>` on protected endpoints.
- **Error Format:** Standardized HTTP exceptions with `{ code, message, details? }` using `VeyrithErrorCode`.

## 1. Implemented Endpoints (20 Routes)

### Health
- `GET /api/v1/health` — Public — Service status, API version (`v1`), timestamp.

### Auth (`/api/v1/auth`)
- `POST /api/v1/auth/register` — Public (10 req/min) — Register user (`vey_<ULID>`), Argon2id password, create profile & session.
- `POST /api/v1/auth/login` — Public (10 req/min) — Verify password (5-attempt lockout -> 429), create session.
- `POST /api/v1/auth/logout` — Auth + CSRF — Revoke current session and clear auth cookies.
- `GET /api/v1/auth/csrf` — Auth — Rotate and return fresh CSRF token for cookie sessions.
- `POST /api/v1/auth/verify-email` — Public — Consume single-use verification token.
- `POST /api/v1/auth/verify-email/resend` — Auth + CSRF — Issue fresh verification token.
- `POST /api/v1/auth/forgot-password` — Public (10 req/min) — Non-enumerating password reset request.
- `POST /api/v1/auth/reset-password` — Public (10 req/min) — Consume reset token, update Argon2id hash, revoke all active sessions.

### Users & Profiles (`/api/v1/users`)
- `GET /api/v1/users/me` — Auth — Return `PrivateUserDto` (includes `veyrithId`, `email`, `emailVerifiedAt`, `username`, `reservedUsernames`, `profile`).
- `PATCH /api/v1/users/me` — Auth + CSRF — Update `displayName`, `avatarUrl`, `headline`, `bio`, `skills`, `location`, `links`, `visibility`.
- `POST /api/v1/users/me/username` — Auth + CSRF — Claim, change, or reclaim own reserved handle.
- `GET /api/v1/users/:username` — Public — Return `PublicProfileDto` only if active & `PUBLIC` (strictly excludes email, tokens, and reserved handles; 404 otherwise).

### GitHub Integrations (`/api/v1/integrations/github`)
- `GET /api/v1/integrations/github/connect` — Auth — Query `mode=redirect|json`, `redirectPath` allowlist. Issues single-use `oauth_states` + `HttpOnly` `veyrith_gh_nonce` cookie.
- `GET /api/v1/integrations/github/callback` — OAuth State + Nonce + Session check — Exchanges code, validates GitHub `/user`, encrypts token (AES-256-GCM), queues `GITHUB_SYNC`, redirects to `${WEB_URL}${redirectPath}?provider=github&status=...`. Returns `400`/`403`/`409`/`401`/`502` on protocol/conflict/upstream failures.
- `GET /api/v1/integrations/github` — Auth — Returns sanitized `GitHubConnectionStatusResponseDto` + latest sync job (zero token fields).
- `POST /api/v1/integrations/github/sync` — Auth + CSRF — Returns `202 Accepted` `TriggerGitHubSyncResponseDto` (`deduplicated` if job already active; supports `forceFullResync`).
- `DELETE /api/v1/integrations/github` — Auth + CSRF — Best-effort GitHub grant revocation, sets `DISCONNECTED`, wipes encrypted token fields to `NULL`, cancels queued jobs, preserves historical `evidence_items`.

### Evidence (`/api/v1/evidence`)
- `GET /api/v1/evidence` — Auth — Owner-scoped paginated list (`limit` 1..100, `cursor`, filters: `category`, `evidenceType`, `verificationStatus`, `eligibilityStatus`, `provider`). Returns `ListEvidenceResponseDto`.
- `GET /api/v1/evidence/:id` — Auth — Owner-scoped detail + provenance verification history (`EvidenceDetailResponseDto`; 404 if missing or owned by another user).

## 2. Planned Future Endpoints (Not Yet Implemented)

- **Phase 3 (Reputation):** `GET /api/v1/reputation/me`, `/reputation/:username`, `/breakdown`, `/history`
- **Phase 4 (Passports):** `GET /api/v1/passports/:username`, `POST /api/v1/passports/snapshot`
- **Phase 5 (ProofPass & ChainProof):** `/api/v1/credentials/*`, `/api/v1/wallets/*` (Stellar)
- **Phase 6 (Developer API Keys):** `/api/v1/developer/api-keys/*`
