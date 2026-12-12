# Veyrith — Changelog

## [7a38d63] — Project Handover Documentation
### Added
- Added 12 Markdown documentation files covering project architecture, database, APIs, development progress, technical decisions, known issues, and next steps.

## [2b4b413] — Milestone 2.4: GitHub Synchronization and Evidence Collection
### Added
- `GitHubSyncClient` with public-only filtering, ETag `304 Not Modified`, and rate-limit / `Retry-After` handling.
- `GitHubEvidenceNormalizer` with conservative anti-gaming classification keeping provenance separate from scoring eligibility.
- `GitHubSyncService` with checkpointed `sync_cursors`, `304` `repoCache` pre-warming, and atomic `ON CONFLICT` evidence upserts.
- `SyncJobWorkerService` using PostgreSQL `FOR UPDATE SKIP LOCKED`, lease renewal, stale-job recovery, and exponential backoff + jitter.
- `POST /api/v1/integrations/github/sync` and `EvidenceModule` (`GET /api/v1/evidence`, `GET /api/v1/evidence/:id`).
- Unit and PostgreSQL integration tests (`11 test files, 28/28 tests passing`).

## [ba13fa5] — Milestone 2.3: GitHub OAuth Connection
- Implemented `/api/v1/integrations/github/connect`, `/callback`, `GET /`, and `DELETE /`.
- Added single-use `oauth_states`, `HttpOnly` nonce cookie, session cross-check, encrypted token storage, and `GITHUB_SYNC` queueing.
- Pinned PostgreSQL session timezone to `UTC` in `PrismaService` (`options: '-c TimeZone=UTC'`).

## [f678c9e] — Milestone 2.2: OAuth Encryption, Env Validation & Shared Contracts
- Added AES-256-GCM OAuth token encryption with canonical AAD binding and key-ring rotation.
- Added strict startup env validation, production HTTPS enforcement, and trusted GitHub URL allowlisting.
- Added shared GitHub and Evidence Zod schemas in `packages/shared`.

## [cf91b17] — Milestone 2.1: GitHub DevProof Database Schema
- Applied `20261205135228_phase2_github_devproof` migration (`oauth_states`, `external_accounts`, `sync_cursors`, `evidence_sources`, `evidence_items`, `evidence_verifications`, `sync_jobs` composite FK, SQL checks/triggers, and `GITHUB_OAUTH_REST_V1` seed).

## [19a920f] — Phase 0 & Phase 1: Foundation, Identity, Auth, Profiles & Web UI
- Initialized `pnpm` monorepo, strict TypeScript 6, ESLint boundaries, PostgreSQL 16 + Prisma 7 (`20261205002404_init_phase1`), Argon2id auth, Cookie+CSRF & Bearer sessions, `vey_<ULID>`, `@username` reservation, Swagger `/api/docs`, and Next.js 16 auth/dashboard/profile/`@username` UI.
