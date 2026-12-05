-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'DELETED');

-- CreateEnum
CREATE TYPE "ProfileVisibility" AS ENUM ('PUBLIC', 'PRIVATE');

-- CreateEnum
CREATE TYPE "AuthMethodType" AS ENUM ('EMAIL_PASSWORD');

-- CreateEnum
CREATE TYPE "SessionTransport" AS ENUM ('COOKIE', 'BEARER');

-- CreateEnum
CREATE TYPE "UsernameClaimStatus" AS ENUM ('ACTIVE', 'RESERVED_HISTORICAL');

-- CreateEnum
CREATE TYPE "AuditOutcome" AS ENUM ('SUCCESS', 'FAILURE', 'DENIED');

-- CreateEnum
CREATE TYPE "SyncJobType" AS ENUM ('GITHUB_SYNC', 'STELLAR_SYNC', 'REPUTATION_RECALC', 'PASSPORT_SNAPSHOT', 'CREDENTIAL_VERIFY', 'SOROBAN_ANCHOR');

-- CreateEnum
CREATE TYPE "SyncJobStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'RETRY_SCHEDULED', 'CANCELLED');

-- CreateTable
CREATE TABLE "users" (
    "id" VARCHAR(30) NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "email_normalized" VARCHAR(320) NOT NULL,
    "email_verified_at" TIMESTAMPTZ(6),
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "profiles" (
    "id" UUID NOT NULL,
    "user_id" VARCHAR(30) NOT NULL,
    "display_name" VARCHAR(80),
    "avatar_url" VARCHAR(512),
    "headline" VARCHAR(160),
    "bio" VARCHAR(1000),
    "skills" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "location" VARCHAR(120),
    "links_json" JSONB NOT NULL DEFAULT '{"schemaVersion":1,"items":[]}',
    "links_schema_version" INTEGER NOT NULL DEFAULT 1,
    "visibility" "ProfileVisibility" NOT NULL DEFAULT 'PUBLIC',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_methods" (
    "id" UUID NOT NULL,
    "user_id" VARCHAR(30) NOT NULL,
    "type" "AuthMethodType" NOT NULL,
    "password_hash" TEXT,
    "failed_attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(6),
    "password_updated_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "auth_methods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "user_id" VARCHAR(30) NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "csrf_token_hash" CHAR(64),
    "transport" "SessionTransport" NOT NULL DEFAULT 'COOKIE',
    "user_agent" VARCHAR(512),
    "ip_hash" CHAR(64),
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "last_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_verification_tokens" (
    "id" UUID NOT NULL,
    "user_id" VARCHAR(30) NOT NULL,
    "email_normalized" VARCHAR(320) NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "consumed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_verification_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "password_reset_tokens" (
    "id" UUID NOT NULL,
    "user_id" VARCHAR(30) NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "consumed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_reset_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "username_claims" (
    "id" UUID NOT NULL,
    "user_id" VARCHAR(30) NOT NULL,
    "username_display" VARCHAR(30) NOT NULL,
    "username_normalized" VARCHAR(30) NOT NULL,
    "status" "UsernameClaimStatus" NOT NULL,
    "claimed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "released_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "username_claims_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "actor_user_id" VARCHAR(30),
    "actor_vey_id" VARCHAR(30),
    "subject_user_id" VARCHAR(30),
    "action" VARCHAR(100) NOT NULL,
    "resource_type" VARCHAR(60) NOT NULL,
    "resource_id" VARCHAR(100),
    "outcome" "AuditOutcome" NOT NULL,
    "ip_hash" CHAR(64),
    "user_agent" VARCHAR(512),
    "metadata_json" JSONB NOT NULL DEFAULT '{"schemaVersion":1}',
    "metadata_schema_version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sync_jobs" (
    "id" UUID NOT NULL,
    "user_id" VARCHAR(30) NOT NULL,
    "job_type" "SyncJobType" NOT NULL,
    "target_type" VARCHAR(40) NOT NULL,
    "target_id" VARCHAR(100) NOT NULL,
    "status" "SyncJobStatus" NOT NULL DEFAULT 'PENDING',
    "idempotency_key" VARCHAR(128),
    "payload_json" JSONB NOT NULL DEFAULT '{"schemaVersion":1}',
    "payload_schema_version" INTEGER NOT NULL DEFAULT 1,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 3,
    "run_after" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "locked_at" TIMESTAMPTZ(6),
    "locked_by" VARCHAR(100),
    "last_error_code" VARCHAR(80),
    "last_error_message" VARCHAR(500),
    "completed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sync_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_normalized_key" ON "users"("email_normalized");

-- CreateIndex
CREATE UNIQUE INDEX "profiles_user_id_key" ON "profiles"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "auth_methods_user_id_type_key" ON "auth_methods"("user_id", "type");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_token_hash_key" ON "sessions"("token_hash");

-- CreateIndex
CREATE INDEX "sessions_user_id_revoked_at_expires_at_idx" ON "sessions"("user_id", "revoked_at", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "email_verification_tokens_token_hash_key" ON "email_verification_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "email_verification_tokens_user_id_consumed_at_idx" ON "email_verification_tokens"("user_id", "consumed_at");

-- CreateIndex
CREATE UNIQUE INDEX "password_reset_tokens_token_hash_key" ON "password_reset_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "password_reset_tokens_user_id_consumed_at_idx" ON "password_reset_tokens"("user_id", "consumed_at");

-- CreateIndex
CREATE INDEX "username_claims_user_id_status_idx" ON "username_claims"("user_id", "status");

-- CreateIndex
CREATE INDEX "username_claims_username_normalized_idx" ON "username_claims"("username_normalized");

-- CreateIndex
CREATE INDEX "audit_logs_actor_user_id_created_at_idx" ON "audit_logs"("actor_user_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_subject_user_id_created_at_idx" ON "audit_logs"("subject_user_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_action_created_at_idx" ON "audit_logs"("action", "created_at");

-- CreateIndex
CREATE INDEX "sync_jobs_status_run_after_idx" ON "sync_jobs"("status", "run_after");

-- CreateIndex
CREATE INDEX "sync_jobs_user_id_job_type_created_at_idx" ON "sync_jobs"("user_id", "job_type", "created_at");

-- AddForeignKey
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_methods" ADD CONSTRAINT "auth_methods_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_verification_tokens" ADD CONSTRAINT "email_verification_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "username_claims" ADD CONSTRAINT "username_claims_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_subject_user_id_fkey" FOREIGN KEY ("subject_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sync_jobs" ADD CONSTRAINT "sync_jobs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Veyrith Phase 1 Invariants: Users, Tokens & Username Claims
ALTER TABLE "users" ADD CONSTRAINT "chk_users_id_vey_ulid" CHECK ("id" ~ '^vey_[0-9A-HJKMNP-TV-Z]{26}$');
ALTER TABLE "users" ADD CONSTRAINT "chk_users_email_normalized" CHECK ("email_normalized" = LOWER(TRIM("email_normalized")));
CREATE OR REPLACE FUNCTION "veyrith_prevent_user_id_mutation"() RETURNS TRIGGER AS $$ BEGIN IF NEW."id" IS DISTINCT FROM OLD."id" THEN RAISE EXCEPTION 'users.id is immutable'; END IF; RETURN NEW; END; $$ LANGUAGE plpgsql;
CREATE TRIGGER "trg_users_immutable_id" BEFORE UPDATE ON "users" FOR EACH ROW EXECUTE FUNCTION "veyrith_prevent_user_id_mutation"();

ALTER TABLE "auth_methods" ADD CONSTRAINT "chk_auth_methods_failed_attempts_nonneg" CHECK ("failed_attempts" >= 0);
ALTER TABLE "sessions" ADD CONSTRAINT "chk_sessions_expires_after_created" CHECK ("expires_at" > "created_at");
ALTER TABLE "email_verification_tokens" ADD CONSTRAINT "chk_email_verif_expires_after_created" CHECK ("expires_at" > "created_at");
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "chk_pw_reset_expires_after_created" CHECK ("expires_at" > "created_at");

ALTER TABLE "username_claims" ADD CONSTRAINT "chk_username_claims_normalized" CHECK ("username_normalized" = LOWER(TRIM("username_normalized")));
ALTER TABLE "username_claims" ADD CONSTRAINT "chk_username_claims_format" CHECK ("username_normalized" ~ '^[a-z0-9](?:[a-z0-9_-]{1,28}[a-z0-9])$');
CREATE UNIQUE INDEX "uq_username_claims_reserved_or_active" ON "username_claims" ("username_normalized") WHERE "status" IN ('ACTIVE', 'RESERVED_HISTORICAL');
CREATE UNIQUE INDEX "uq_username_claims_one_active_per_user" ON "username_claims" ("user_id") WHERE "status" = 'ACTIVE';
CREATE OR REPLACE FUNCTION "veyrith_prevent_username_claim_transfer"() RETURNS TRIGGER AS $$ BEGIN IF NEW."user_id" IS DISTINCT FROM OLD."user_id" THEN RAISE EXCEPTION 'username_claims.user_id cannot be transferred'; END IF; RETURN NEW; END; $$ LANGUAGE plpgsql;
CREATE TRIGGER "trg_username_claims_immutable_owner" BEFORE UPDATE ON "username_claims" FOR EACH ROW EXECUTE FUNCTION "veyrith_prevent_username_claim_transfer"();

-- Veyrith Phase 1 Invariants: JSON Schema Versions, Audit Logs & Sync Jobs
ALTER TABLE "profiles" ADD CONSTRAINT "chk_profiles_links_schema_ver" CHECK ("links_schema_version" >= 1);
ALTER TABLE "audit_logs" ADD CONSTRAINT "chk_audit_logs_meta_schema_ver" CHECK ("metadata_schema_version" >= 1);
CREATE OR REPLACE FUNCTION "veyrith_prevent_audit_log_mutation"() RETURNS TRIGGER AS $$ BEGIN RAISE EXCEPTION 'audit_logs is append-only'; END; $$ LANGUAGE plpgsql;
CREATE TRIGGER "trg_audit_logs_append_only" BEFORE UPDATE OR DELETE ON "audit_logs" FOR EACH ROW EXECUTE FUNCTION "veyrith_prevent_audit_log_mutation"();
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'veyrith_app') THEN REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "audit_logs" FROM veyrith_app; END IF; END $$;

ALTER TABLE "sync_jobs" ADD CONSTRAINT "chk_sync_jobs_payload_schema_ver" CHECK ("payload_schema_version" >= 1);
ALTER TABLE "sync_jobs" ADD CONSTRAINT "chk_sync_jobs_attempts_bounds" CHECK ("attempts" >= 0 AND "max_attempts" >= 1 AND "attempts" <= "max_attempts");
ALTER TABLE "sync_jobs" ADD CONSTRAINT "chk_sync_jobs_target_type_matches_job_type" CHECK (("job_type" = 'GITHUB_SYNC' AND "target_type" = 'EXTERNAL_ACCOUNT') OR ("job_type" = 'STELLAR_SYNC' AND "target_type" = 'WALLET_CONNECTION') OR ("job_type" = 'REPUTATION_RECALC' AND "target_type" = 'USER') OR ("job_type" = 'PASSPORT_SNAPSHOT' AND "target_type" = 'USER') OR ("job_type" = 'CREDENTIAL_VERIFY' AND "target_type" = 'CREDENTIAL') OR ("job_type" = 'SOROBAN_ANCHOR' AND "target_type" IN ('PASSPORT_SNAPSHOT', 'ATTESTATION')));
CREATE UNIQUE INDEX "uq_sync_jobs_active_idempotency" ON "sync_jobs" ("idempotency_key") WHERE "idempotency_key" IS NOT NULL AND "status" IN ('PENDING', 'PROCESSING', 'RETRY_SCHEDULED');
