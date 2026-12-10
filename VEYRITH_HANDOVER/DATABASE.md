# Veyrith — Database Architecture (PostgreSQL 16 + Prisma 7)

## 1. Setup & Roles

- **Engine:** PostgreSQL 16.15 (`veyrith_dev` & `veyrith_test`), database timezone pinned to `UTC`.
- **ORM:** Prisma `7.10.1` configured via `apps/api/prisma.config.ts` (`MIGRATION_DATABASE_URL`), generating ESM TypeScript client into `apps/api/src/generated/prisma`.
- **Role Separation:**
  - `veyrith_migrator`: Schema owner used by Prisma migrations.
  - `veyrith_app`: Least-privilege runtime role (`DATABASE_URL`); `UPDATE, DELETE, TRUNCATE` revoked on `audit_logs`.

## 2. Applied Migrations

1. `20261205002404_init_phase1` — 9 Phase 1 tables + SQL constraints/triggers.
2. `20261205135228_phase2_github_devproof` — 6 Phase 2 tables + `sync_jobs.external_account_id` composite FK + `GITHUB_OAUTH_REST_V1` seed.

## 3. Implemented Tables (15 Application Tables)

### Phase 1 Tables (9)
1. `users`: PK `id` (`vey_<26-char ULID>` regex `CHECK`), canonical `email` & unique `email_normalized`, `email_verified_at`, `status` (`ACTIVE | SUSPENDED | DELETED`), `trg_users_immutable_id` trigger.
2. `profiles`: `user_id` FK (1:1), `display_name`, `avatar_url`, `headline`, `bio`, `skills[]`, `location`, `links_json` (`links_schema_version >= 1`), `visibility` (`PUBLIC | PRIVATE`). No username column.
3. `auth_methods`: `(user_id, type)` unique, Argon2id `password_hash`, `failed_attempts >= 0`, `locked_until`. No email column.
4. `sessions`: Unique SHA-256 `token_hash`, `csrf_token_hash`, `transport` (`COOKIE | BEARER`), `ip_hash`, `expires_at > created_at`, `revoked_at`.
5. `email_verification_tokens`: Unique `token_hash`, `expires_at > created_at`, `consumed_at`.
6. `password_reset_tokens`: Unique `token_hash`, `expires_at > created_at`, `consumed_at`.
7. `username_claims`: Sole authority for usernames. Partial unique indexes `uq_username_claims_reserved_or_active` (indefinite historical reservation) and `uq_username_claims_one_active_per_user`, lowercase/regex `CHECK`, `trg_username_claims_immutable_owner`.
8. `audit_logs`: Append-only trail with `metadata_json`, `ON DELETE SET NULL` actor/subject FKs, `trg_audit_logs_append_only`, and `REVOKE` for `veyrith_app`.
9. `sync_jobs`: `job_type`, `target_type`, `target_id`, optional `external_account_id` with composite FK `(external_account_id, user_id)`, `status`, `idempotency_key` partial unique index while active, `attempts <= max_attempts` `CHECK`, and job-type-to-target `CHECK`.

### Phase 2 Tables (6)
10. `oauth_states`: Unique `state_hash`, `nonce_hash`, `redirect_path` allowlist `CHECK` (`/integrations`, `/devproof`, `/dashboard`, `/profile`), `expires_at > created_at`, `consumed_at`.
11. `external_accounts`: `@@unique([id, user_id])`, `provider`, immutable `provider_user_id`, `provider_username`, separate `connection_status` (`CONNECTED | DISCONNECTED | REVOKED`) and `sync_status`, AES-256-GCM `encrypted_access_token`/`token_iv`/`token_auth_tag`/`encryption_key_version`, partial unique indexes preventing dual active links, `chk_external_accounts_token_state_consistency`, and `trg_external_accounts_immutable_owner`.
12. `sync_cursors`: `(external_account_id, resource_type)` unique, composite FK `(external_account_id, user_id)`, `etag`, `last_modified_header`, `next_page >= 1`, `next_cursor_token`, `watermark_at`, `in_progress_watermark_at`, `checkpoint_json`.
13. `evidence_sources`: Seeded with `GITHUB_OAUTH_REST_V1` (`id = 01930000-0000-7000-8000-000000000001`).
14. `evidence_items`: `@@unique([id, user_id])`, composite FK `(external_account_id, user_id)`, partial unique index `uq_evidence_items_dedup_external_ref`, `verification_status`, `eligibility_status`, `is_eligible_for_scoring`, `ineligibility_reason`, 3 provenance/eligibility `CHECK`s, and `trg_evidence_items_immutable_owner`.
15. `evidence_verifications`: Provenance check history with composite FK `(evidence_item_id, user_id)`.

## 4. Target Schema Roadmap (Deferred Under Option B)

- **Phase 3:** `scoring_model_versions`, `reputation_scores`, `reputation_score_history`, `reputation_score_evidence`
- **Phase 4:** `passport_snapshots`
- **Phase 5:** `credential_issuers`, `credentials`, `credential_verifications`, `wallet_connections`, `wallet_challenges`
- **Phase 6:** `api_keys`, `webhook_events`
- **Phase 7:** `attestations`, `blockchain_anchors` (`snapshot XOR attestation` `CHECK`)
