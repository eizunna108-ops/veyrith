# Veyrith — Known Issues, Limitations & Technical Debt

## 1. Current Repository State
- **Milestone 2.4 Committed (`2b4b413`):** Implementation is committed; the recorded test results are 28/28 passing.
- **Repository HEAD:** `7a38d63` — handover documentation committed.
- **Working tree:** Clean at the time of the December 12, 2026 verification.

## 2. Functional & Integration Gaps (Expected at Milestone 2.4)
- **No Real GitHub OAuth Smoke Test Yet:** OAuth and sync tests use a local `node:http` mock server against real `veyrith_test` Postgres. Live end-to-end testing with a real GitHub OAuth App (`GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`) is pending.
- **DevProof Frontend Missing (Milestone 2.5):** `apps/web` does not yet have `/integrations` or `/devproof` UI screens to trigger GitHub connect/sync/disconnect or view `evidence_items`.
- **Public Passport Does Not Yet Display Evidence (Phase 4):** `GET /api/v1/users/:username` and `/@username` only show Phase 1 self-submitted profile fields.
- **Email Delivery Adapter (Dev/Test Only):** `EmailDeliveryService` logs verification/reset tokens to API stdout in `development` and stores them in memory in `test`; production SMTP/transactional email is not wired.
- **Reputation Engine Stub Only (Phase 3):** `packages/reputation-engine` only contains a Phase 0 placeholder; all synced GitHub evidence remains `isEligibleForScoring = false` (`UNASSESSED` or `INELIGIBLE`).

## 3. Infrastructure & Security Notes for Production
- **Single-Instance Throttler:** `@nestjs/throttler` uses default in-memory storage (sufficient for single-node MVP; back with shared storage when scaling horizontally).
- **Local Dev Credentials:** `.env` uses local dev DB passwords and `COOKIE_SECURE=false` for `http://localhost`. Production requires strong unique credentials, PostgreSQL TLS, `COOKIE_SECURE=true`, HTTPS `WEB_URL`/`GITHUB_CALLBACK_URL`, and explicit reverse-proxy `trust proxy` config.
- **Sequential Vitest File Execution:** `vitest.config.ts` sets `fileParallelism: false` so integration tests share `veyrith_test` cleanly without cross-file worker races on `sync_jobs`.
- **`next-env.d.ts` Modification on Build:** Running `next build` updates `apps/web/next-env.d.ts` formatting (already ignored in ESLint and Prettier).
