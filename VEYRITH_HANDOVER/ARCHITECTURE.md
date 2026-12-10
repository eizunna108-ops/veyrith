# Veyrith — System Architecture

## 1. Monorepo Layout & Isolation Boundaries

Veyrith uses `pnpm` workspaces with strict ESLint `no-restricted-imports` rules (`eslint.config.mjs`):

- `apps/api` (NestJS 12, TypeScript 6 `NodeNext` ESM, port `4000`, global prefix `/api/v1`, Swagger `/api/docs`): Backend source of truth.
- `apps/web` (Next.js 16 App Router, React 19, Tailwind CSS v4, port `3000`): Consumes `apps/api` strictly over HTTP (`NEXT_PUBLIC_API_URL`). Forbidden from importing `@prisma/*`, `@nestjs/*`, `pg`, or `@veyrith/adapter-stellar`.
- `packages/shared` (`@veyrith/shared`): Shared Zod validation schemas, normalizers, error codes, and DTO contracts.
- `packages/reputation-engine` (`@veyrith/reputation-engine`): Pure TypeScript deterministic engine. Forbidden from importing Prisma, NestJS, Stellar SDK, `axios`, `pg`, or `node:http`/`node:https`.
- `packages/chain-adapter` (`@veyrith/chain-adapter`): Chain-agnostic wallet, evidence, and snapshot commitment interfaces.
- `packages/adapter-stellar` (`@veyrith/adapter-stellar`): Stellar implementation stub (Phase 0).
- `contracts/attestation-registry`: Soroban placeholder (deferred to Phase 7).

## 2. Backend Module Architecture (`apps/api/src/`)

- `config/env.ts`: Fail-fast Zod env parser validating DB URLs, session secret, 32-byte Base64 `TOKEN_ENCRYPTION_KEY`, versioned key ring, production HTTPS rules, and trusted GitHub URL allowlisting.
- `prisma/prisma.module.ts` (`@Global`): Prisma 7 `PrismaPg` adapter over `pg.Pool` with explicit `options: '-c TimeZone=UTC'` and `5000ms` connection timeout.
- `audit/audit.module.ts` (`@Global`): Append-only `AuditService` supporting transaction-scoped writes.
- `auth/auth.module.ts`: Argon2id auth, constant-time dummy verification, 5-attempt lockout, `SessionService`, `SessionAuthGuard` (Cookie+CSRF & Bearer), and `EmailDeliveryService` (dev/test adapter).
- `users/users.module.ts`: `UsersService` & `UsersController` managing private profile, transactional username claims/reclaims, and public allowlisted profile lookup.
- `integrations/integrations.module.ts`: `GitHubOAuthClient`, `GitHubIntegrationsService` & controller, `GitHubSyncClient`, `GitHubEvidenceNormalizer`, `GitHubSyncService`, and `SyncJobWorkerService`.
- `evidence/evidence.module.ts`: Owner-scoped `EvidenceService` & `EvidenceController` (`GET /evidence`, `GET /evidence/:id`).
- `app.module.ts`: Wires modules + global `ThrottlerGuard` (100 req/min default; 10 req/min on sensitive auth routes; skipped when `NODE_ENV=test`).

## 3. Background Synchronization Pipeline

~~~text
POST /api/v1/integrations/github/sync (or OAuth callback)
  └─► INSERT sync_jobs (PENDING, idempotency_key="github_sync:<extAccountId>")
        │
        ▼
SyncJobWorkerService (poll SYNC_WORKER_POLL_MS if SYNC_WORKER_ENABLED=true)
  1. recoverStaleJobs()   ──► reset expired PROCESSING leases
  2. claimNextJob()       ──► WITH next_job AS (... FOR UPDATE SKIP LOCKED LIMIT 1)
  3. GitHubSyncService    ──► verify CONNECTED, decrypt AES-256-GCM token
       ├─ GET /user (ETag)
       ├─ GET /users/:login/repos (ETag + 304 repoCache pre-warm + page cursor)
       ├─ GET /search/issues type:pr + /pulls/:num + /repos/:owner/:repo
       ├─ GET /search/issues type:issue
       ├─ GitHubEvidenceNormalizer (VERIFIED/REJECTED + UNASSESSED/INELIGIBLE)
       └─ ON CONFLICT upsert evidence_items + append evidence_verifications
~~~
