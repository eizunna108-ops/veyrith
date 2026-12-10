# Veyrith — Local Development & Operations Guide

## 1. Prerequisites (Linux)

- Node.js `v22.20.0` (`>= 22.12.0`)
- `pnpm` `11.9.0` (`>= 10.0.0`)
- PostgreSQL `16.15` (databases `veyrith_dev` and `veyrith_test`, roles `veyrith_migrator` and `veyrith_app`, timezone pinned to `UTC`)
- Rust `1.96.1` (already installed for Phase 7; `stellar-cli` deferred until Phase 7)

## 2. Environment Configuration (`.env`)

Copy `.env.example` to `.env` (never commit `.env`). Required variables:

- **App:** `NODE_ENV`, `API_PORT`, `WEB_URL`, `API_PUBLIC_URL`, `NEXT_PUBLIC_API_URL`
- **Databases:** `DATABASE_URL` (`veyrith_app`), `MIGRATION_DATABASE_URL` (`veyrith_migrator`), `TEST_DATABASE_URL`, `TEST_MIGRATION_DATABASE_URL`
- **Security:** `AUTH_SESSION_SECRET` (>= 32 chars random hex), `COOKIE_SECURE` (`false` for local HTTP; `true` in production), `TOKEN_ENCRYPTION_KEY` (strict 32-byte Base64 via `openssl rand -base64 32`), `TOKEN_ENCRYPTION_KEY_VERSION` (`1`), optional `TOKEN_ENCRYPTION_PREVIOUS_KEYS_JSON`
- **GitHub DevProof:** `GITHUB_OAUTH_BASE_URL` (`https://github.com`), `GITHUB_API_BASE_URL` (`https://api.github.com`), `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_CALLBACK_URL` (`http://localhost:4000/api/v1/integrations/github/callback`)
- **Worker:** `SYNC_WORKER_ENABLED` (`true`/`false`), `SYNC_WORKER_POLL_MS` (`3000`)
- **Future Stellar:** `STELLAR_NETWORK`, `STELLAR_RPC_URL`

## 3. Common Workspace Commands

~~~bash
cd ~/veyrith

# Install dependencies (network-safe flags for higher-latency connections)
NODE_OPTIONS="--network-family-autoselection-attempt-timeout=5000 --dns-result-order=ipv4first" pnpm install --network-concurrency=3

# Generate Prisma Client & apply migrations (dev & test)
pnpm --filter @veyrith/api exec prisma generate
pnpm --filter @veyrith/api exec prisma migrate deploy

# Build, Typecheck, Lint, Format & Test
pnpm build
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test

# Start API (http://localhost:4000/api/v1, Swagger /api/docs) & Web (http://localhost:3000)
pnpm dev:api
pnpm dev:web
~~~

## 4. Prisma Migration Workflow (Critical)

Because Prisma DSL cannot express PostgreSQL partial unique indexes, `CHECK` constraints, or triggers:
1. Edit `apps/api/prisma/schema.prisma` and run `prisma validate`.
2. Run `prisma migrate dev --create-only --name <name>`.
3. Append PostgreSQL constraints, partial indexes, triggers, and role `REVOKE`s to `migration.sql`.
4. Apply to `veyrith_dev` (`prisma migrate dev`) and `veyrith_test` (`MIGRATION_DATABASE_URL="$TEST_MIGRATION_DATABASE_URL" prisma migrate deploy`).
5. Run `prisma generate` and PostgreSQL constraint integration tests.
