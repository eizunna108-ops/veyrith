# Veyrith — Development Progress Matrix

**Verified Snapshot:** December 12, 2026

## 1. Completed & Committed

- **Phase 0 (Foundation):** Monorepo, TypeScript 6, ESLint boundary enforcement, Prettier, Vitest, VS Code debug configs (`19a920f`).
- **Phase 1 (Identity & Auth):** PostgreSQL 16 + Prisma 7 Option B 9-table migration, Argon2id auth, Cookie+CSRF & Bearer sessions, `vey_<ULID>`, `@username` lifecycle, profiles, Swagger, Next.js auth/dashboard/profile/`@username` UI, unit + DB integration tests (`19a920f`).
- **Milestone 2.1 (Phase 2 Schema):** `oauth_states`, `external_accounts`, `sync_cursors`, `evidence_sources`, `evidence_items`, `evidence_verifications`, `sync_jobs` composite FK, SQL checks/triggers/partial indexes, `GITHUB_OAUTH_REST_V1` seed, PostgreSQL constraint tests (`cf91b17`).
- **Milestone 2.2 (Encryption, Env & Contracts):** AES-256-GCM token crypto with canonical AAD + versioned key ring, strict `parseEnv` validation + GitHub endpoint URL allowlisting + prod HTTPS checks, shared GitHub/Evidence Zod contracts (`f678c9e`).
- **Milestone 2.3 (GitHub OAuth Connection):** `/connect`, `/callback`, `GET /github`, `DELETE /github`, single-use state + nonce + session cross-check, `PrismaService` UTC pinning, mocked HTTP + Postgres integration tests (`ba13fa5`).

- **Milestone 2.4 (GitHub Sync Worker & Evidence Ingestion — `2b4b413`):**
  - `GitHubSyncClient` (rate-limit header parsing, ETag `304`, public-only guard)
  - `GitHubEvidenceNormalizer` (repo/PR/issue normalization, anti-gaming exclusions, provenance distinct from eligibility)
  - `GitHubSyncService` (checkpointed pagination, `304` `repoCache` pre-warming, idempotent upserts)
  - `SyncJobWorkerService` (`FOR UPDATE SKIP LOCKED`, leases, stale recovery, exponential backoff + jitter, graceful shutdown)
  - `POST /api/v1/integrations/github/sync` & `EvidenceModule` (`GET /evidence`, `GET /evidence/:id`)
  - All **11 test files (28/28 tests)**, build, typecheck, lint, and Prettier checks pass.

## 3. Partially Completed / Stubbed

- `apps/api/src/auth/email-delivery.service.ts`: Dev console / test in-memory adapter only (no SMTP provider yet).
- `apps/web`: Phase 1 auth/dashboard/profile/`@username` screens implemented; Milestone 2.5 DevProof UI (`/integrations`, `/devproof`) not built yet.
- `packages/reputation-engine` & `packages/adapter-stellar`: Phase 0 skeleton placeholders only.

## 4. Planned (Not Started)

- Milestone 2.5 (DevProof Frontend) & Milestone 2.6 (Phase 2 checkpoint + real GitHub OAuth smoke test)
- Phase 3 (Deterministic Reputation Engine)
- Phase 4 (Public Passport & Snapshots)
- Phase 5 (ProofPass Credentials & ChainProof Stellar Wallets)
- Phase 6 (Developer API Keys)
- Phase 7 (Soroban Snapshot Anchoring)
- Phase 8 (Public MVP Launch)
