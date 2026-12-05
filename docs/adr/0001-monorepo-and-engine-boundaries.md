# ADR 0001: Monorepo Layout and Reputation Engine Isolation

- **Status:** Accepted (Phase 0)
- **Context:** Veyrith is an API-first reputation infrastructure platform where the deterministic reputation engine is the core product.
- **Decisions:**
  1. Use a `pnpm` workspace monorepo separating `apps/api`, `apps/web`, and `packages/*`.
  2. Enforce ESLint `no-restricted-imports` boundaries so `packages/reputation-engine` stays free of database, HTTP, NestJS, and blockchain SDK dependencies.
  3. Enforce `apps/web` to consume the backend exclusively via `/api/v1` with zero direct database access.
