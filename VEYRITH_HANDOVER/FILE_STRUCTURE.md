# Veyrith — Repository File Structure Reference

## Root
- `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `eslint.config.mjs`, `vitest.config.ts`, `.prettierrc`, `.prettierignore`, `.gitignore`, `.env.example`, `README.md`
- `.vscode/`: `extensions.json`, `launch.json`, `settings.json`, `tasks.json`
- `docs/adr/0001-monorepo-and-engine-boundaries.md`: ADR for workspace & engine isolation

## Backend (`apps/api`)
- `prisma.config.ts`, `prisma/schema.prisma`, `prisma/migrations/20261205002404_init_phase1/`, `prisma/migrations/20261205135228_phase2_github_devproof/`
- `src/main.ts`, `src/app.module.ts`, `src/health.controller.ts`
- `src/config/env.ts`: Startup env & trusted GitHub URL validation
- `src/prisma/prisma.service.ts`, `prisma.module.ts`: Prisma 7 `PrismaPg` UTC-pinned connection
- `src/audit/audit.service.ts`, `audit.module.ts`: Append-only security auditing
- `src/common/crypto.util.ts`: `vey_<ULID>`, Argon2id, SHA-256, timing-safe comparisons
- `src/common/token-crypto.util.ts`: AES-256-GCM OAuth token encryption + AAD + key ring
- `src/common/zod-validation.pipe.ts`: Standardized validation pipe
- `src/auth/`: `auth.controller.ts`, `auth.service.ts`, `session.service.ts`, `session-auth.guard.ts`, `email-delivery.service.ts`, `auth.types.ts`, `auth.module.ts`
- `src/users/`: `users.controller.ts`, `users.service.ts`, `users.module.ts`
- `src/integrations/`: `github-oauth.client.ts`, `github-integrations.service.ts`, `github-integrations.controller.ts`, `github-sync.client.ts`, `github-evidence.normalizer.ts`, `github-sync.service.ts`, `sync-job.worker.ts`, `integrations.module.ts`
- `src/evidence/`: `evidence.controller.ts`, `evidence.service.ts`, `evidence.module.ts`
- `tests/`: `crypto.unit.test.ts`, `token-crypto.unit.test.ts`, `env.unit.test.ts`, `github-evidence-normalizer.unit.test.ts`, `phase1.integration.test.ts`, `phase2-schema.integration.test.ts`, `phase2-github-oauth.integration.test.ts`, `phase2-github-sync.integration.test.ts`

## Frontend (`apps/web`)
- `next.config.ts`, `postcss.config.mjs`, `src/lib/api-client.ts`, `src/components/Navbar.tsx`
- `src/app/`: `layout.tsx`, `globals.css`, `page.tsx`, `register/page.tsx`, `login/page.tsx`, `forgot-password/page.tsx`, `reset-password/page.tsx`, `verify-email/page.tsx`, `dashboard/page.tsx`, `profile/page.tsx`, `[handle]/page.tsx`

## Shared & Domain Packages
- `packages/shared/`: `constants.ts`, `auth.schemas.ts`, `profile.schemas.ts`, `github.schemas.ts`, `evidence.schemas.ts`, `index.ts`, `tests/schemas.test.ts`, `tests/github-evidence.schemas.test.ts`
- `packages/reputation-engine/`: `src/index.ts` (Phase 0 placeholder), `tests/smoke.test.ts`
- `packages/chain-adapter/`: `src/index.ts` (chain-agnostic interfaces)
- `packages/adapter-stellar/`: `src/index.ts` (Stellar stub)
- `contracts/attestation-registry/README.md` (deferred to Phase 7)
