-- CreateEnum
CREATE TYPE "ExternalProvider" AS ENUM ('GITHUB');

-- CreateEnum
CREATE TYPE "ExternalAccountConnectionStatus" AS ENUM ('CONNECTED', 'DISCONNECTED', 'REVOKED');

-- CreateEnum
CREATE TYPE "ExternalAccountSyncStatus" AS ENUM ('IDLE', 'QUEUED', 'SYNCING', 'SUCCEEDED', 'PARTIAL', 'FAILED_TEMPORARY', 'FAILED_PERMANENT');

-- CreateEnum
CREATE TYPE "SyncCursorResourceType" AS ENUM ('GITHUB_USER_PROFILE', 'GITHUB_REPOS', 'GITHUB_MERGED_PRS', 'GITHUB_ISSUES');

-- CreateEnum
CREATE TYPE "EvidenceCategory" AS ENUM ('DEVELOPMENT', 'TECHNICAL_ACHIEVEMENT', 'CREDENTIAL', 'ONCHAIN', 'COMMUNITY', 'ENDORSEMENT');

-- CreateEnum
CREATE TYPE "EvidenceType" AS ENUM ('GITHUB_REPOSITORY', 'GITHUB_MERGED_PR', 'GITHUB_ISSUE_CONTRIBUTION', 'GITHUB_REPO_MAINTENANCE');

-- CreateEnum
CREATE TYPE "EvidenceVerificationStatus" AS ENUM ('SELF_SUBMITTED', 'PENDING', 'VERIFIED', 'REJECTED', 'EXPIRED', 'REVOKED');

-- CreateEnum
CREATE TYPE "EvidenceEligibilityStatus" AS ENUM ('UNASSESSED', 'ELIGIBLE', 'INELIGIBLE');

-- AlterTable
ALTER TABLE "sync_jobs" ADD COLUMN     "external_account_id" UUID;

-- CreateTable
CREATE TABLE "oauth_states" (
    "id" UUID NOT NULL,
    "user_id" VARCHAR(30) NOT NULL,
    "provider" "ExternalProvider" NOT NULL,
    "state_hash" CHAR(64) NOT NULL,
    "nonce_hash" CHAR(64) NOT NULL,
    "redirect_path" VARCHAR(120) NOT NULL DEFAULT '/integrations',
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "consumed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oauth_states_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "external_accounts" (
    "id" UUID NOT NULL,
    "user_id" VARCHAR(30) NOT NULL,
    "provider" "ExternalProvider" NOT NULL,
    "provider_user_id" VARCHAR(64) NOT NULL,
    "provider_username" VARCHAR(100) NOT NULL,
    "profile_url" VARCHAR(512),
    "avatar_url" VARCHAR(512),
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "connection_status" "ExternalAccountConnectionStatus" NOT NULL DEFAULT 'CONNECTED',
    "sync_status" "ExternalAccountSyncStatus" NOT NULL DEFAULT 'IDLE',
    "encrypted_access_token" TEXT,
    "token_iv" VARCHAR(32),
    "token_auth_tag" VARCHAR(32),
    "encryption_key_version" INTEGER,
    "consecutive_sync_failures" INTEGER NOT NULL DEFAULT 0,
    "connected_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "disconnected_at" TIMESTAMPTZ(6),
    "last_synced_at" TIMESTAMPTZ(6),
    "last_sync_attempt_at" TIMESTAMPTZ(6),
    "last_sync_error_code" VARCHAR(80),
    "last_sync_error_message" VARCHAR(500),
    "last_sync_error_at" TIMESTAMPTZ(6),
    "next_retry_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "external_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sync_cursors" (
    "id" UUID NOT NULL,
    "user_id" VARCHAR(30) NOT NULL,
    "external_account_id" UUID NOT NULL,
    "resource_type" "SyncCursorResourceType" NOT NULL,
    "etag" VARCHAR(255),
    "last_modified_header" VARCHAR(128),
    "next_page" INTEGER,
    "next_cursor_token" TEXT,
    "watermark_at" TIMESTAMPTZ(6),
    "in_progress_watermark_at" TIMESTAMPTZ(6),
    "last_job_id" UUID,
    "checkpoint_json" JSONB NOT NULL DEFAULT '{"schemaVersion":1}',
    "checkpoint_schema_version" INTEGER NOT NULL DEFAULT 1,
    "last_synced_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sync_cursors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evidence_sources" (
    "id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "category" "EvidenceCategory" NOT NULL,
    "provider" VARCHAR(40) NOT NULL,
    "display_name" VARCHAR(120) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "evidence_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evidence_items" (
    "id" UUID NOT NULL,
    "user_id" VARCHAR(30) NOT NULL,
    "evidence_source_id" UUID NOT NULL,
    "external_account_id" UUID,
    "evidence_type" "EvidenceType" NOT NULL,
    "category" "EvidenceCategory" NOT NULL,
    "external_ref" VARCHAR(200),
    "title" VARCHAR(300) NOT NULL,
    "summary" VARCHAR(1000),
    "source_url" VARCHAR(512),
    "content_hash" CHAR(64) NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "metadata_json" JSONB NOT NULL DEFAULT '{"schemaVersion":1}',
    "metadata_schema_version" INTEGER NOT NULL DEFAULT 1,
    "verification_status" "EvidenceVerificationStatus" NOT NULL DEFAULT 'PENDING',
    "eligibility_status" "EvidenceEligibilityStatus" NOT NULL DEFAULT 'UNASSESSED',
    "is_eligible_for_scoring" BOOLEAN NOT NULL DEFAULT false,
    "ineligibility_reason" VARCHAR(200),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "evidence_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evidence_verifications" (
    "id" UUID NOT NULL,
    "user_id" VARCHAR(30) NOT NULL,
    "evidence_item_id" UUID NOT NULL,
    "status" "EvidenceVerificationStatus" NOT NULL,
    "verification_method" VARCHAR(80) NOT NULL,
    "verifier_ref" VARCHAR(120),
    "details_json" JSONB NOT NULL DEFAULT '{"schemaVersion":1}',
    "details_schema_version" INTEGER NOT NULL DEFAULT 1,
    "checked_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evidence_verifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "oauth_states_state_hash_key" ON "oauth_states"("state_hash");

-- CreateIndex
CREATE INDEX "oauth_states_user_id_provider_expires_at_idx" ON "oauth_states"("user_id", "provider", "expires_at");

-- CreateIndex
CREATE INDEX "external_accounts_user_id_provider_connection_status_idx" ON "external_accounts"("user_id", "provider", "connection_status");

-- CreateIndex
CREATE INDEX "external_accounts_provider_provider_user_id_idx" ON "external_accounts"("provider", "provider_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "external_accounts_id_user_id_key" ON "external_accounts"("id", "user_id");

-- CreateIndex
CREATE INDEX "sync_cursors_user_id_external_account_id_idx" ON "sync_cursors"("user_id", "external_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "sync_cursors_external_account_id_resource_type_key" ON "sync_cursors"("external_account_id", "resource_type");

-- CreateIndex
CREATE UNIQUE INDEX "evidence_sources_code_key" ON "evidence_sources"("code");

-- CreateIndex
CREATE INDEX "evidence_items_user_id_category_verification_status_idx" ON "evidence_items"("user_id", "category", "verification_status");

-- CreateIndex
CREATE INDEX "evidence_items_user_id_is_eligible_for_scoring_idx" ON "evidence_items"("user_id", "is_eligible_for_scoring");

-- CreateIndex
CREATE INDEX "evidence_items_external_account_id_idx" ON "evidence_items"("external_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "evidence_items_id_user_id_key" ON "evidence_items"("id", "user_id");

-- CreateIndex
CREATE INDEX "evidence_verifications_evidence_item_id_checked_at_idx" ON "evidence_verifications"("evidence_item_id", "checked_at");

-- CreateIndex
CREATE INDEX "evidence_verifications_user_id_status_idx" ON "evidence_verifications"("user_id", "status");

-- CreateIndex
CREATE INDEX "sync_jobs_external_account_id_idx" ON "sync_jobs"("external_account_id");

-- AddForeignKey
ALTER TABLE "sync_jobs" ADD CONSTRAINT "sync_jobs_external_account_id_user_id_fkey" FOREIGN KEY ("external_account_id", "user_id") REFERENCES "external_accounts"("id", "user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "oauth_states" ADD CONSTRAINT "oauth_states_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "external_accounts" ADD CONSTRAINT "external_accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sync_cursors" ADD CONSTRAINT "sync_cursors_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sync_cursors" ADD CONSTRAINT "sync_cursors_external_account_id_user_id_fkey" FOREIGN KEY ("external_account_id", "user_id") REFERENCES "external_accounts"("id", "user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence_items" ADD CONSTRAINT "evidence_items_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence_items" ADD CONSTRAINT "evidence_items_evidence_source_id_fkey" FOREIGN KEY ("evidence_source_id") REFERENCES "evidence_sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence_items" ADD CONSTRAINT "evidence_items_external_account_id_user_id_fkey" FOREIGN KEY ("external_account_id", "user_id") REFERENCES "external_accounts"("id", "user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence_verifications" ADD CONSTRAINT "evidence_verifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence_verifications" ADD CONSTRAINT "evidence_verifications_evidence_item_id_user_id_fkey" FOREIGN KEY ("evidence_item_id", "user_id") REFERENCES "evidence_items"("id", "user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Phase 2 Invariants: OAuth States, External Accounts, Sync Cursors & Sync Jobs
ALTER TABLE "oauth_states" ADD CONSTRAINT "chk_oauth_states_expires_after_created" CHECK ("expires_at" > "created_at");
ALTER TABLE "oauth_states" ADD CONSTRAINT "chk_oauth_states_redirect_path_allowlist" CHECK ("redirect_path" IN ('/integrations', '/devproof', '/dashboard', '/profile'));
CREATE INDEX "idx_oauth_states_active_lookup" ON "oauth_states" ("state_hash") WHERE "consumed_at" IS NULL;

CREATE UNIQUE INDEX "uq_external_accounts_active_provider_user" ON "external_accounts" ("provider", "provider_user_id") WHERE "connection_status" = 'CONNECTED';
CREATE UNIQUE INDEX "uq_external_accounts_one_active_per_user_provider" ON "external_accounts" ("user_id", "provider") WHERE "connection_status" = 'CONNECTED';
ALTER TABLE "external_accounts" ADD CONSTRAINT "chk_external_accounts_token_state_consistency" CHECK (("connection_status" = 'CONNECTED' AND "encrypted_access_token" IS NOT NULL AND "token_iv" IS NOT NULL AND "token_auth_tag" IS NOT NULL AND "encryption_key_version" IS NOT NULL AND "encryption_key_version" >= 1) OR ("connection_status" IN ('DISCONNECTED', 'REVOKED') AND "encrypted_access_token" IS NULL AND "token_iv" IS NULL AND "token_auth_tag" IS NULL));
ALTER TABLE "external_accounts" ADD CONSTRAINT "chk_external_accounts_failures_nonneg" CHECK ("consecutive_sync_failures" >= 0);
ALTER TABLE "external_accounts" ADD CONSTRAINT "chk_external_accounts_disconnected_after_connected" CHECK ("disconnected_at" IS NULL OR "disconnected_at" >= "connected_at");
CREATE OR REPLACE FUNCTION "veyrith_prevent_external_account_transfer"() RETURNS TRIGGER AS $$ BEGIN IF NEW."user_id" IS DISTINCT FROM OLD."user_id" OR NEW."provider" IS DISTINCT FROM OLD."provider" THEN RAISE EXCEPTION 'external_accounts ownership and provider are immutable'; END IF; RETURN NEW; END; $$ LANGUAGE plpgsql;
CREATE TRIGGER "trg_external_accounts_immutable_owner" BEFORE UPDATE ON "external_accounts" FOR EACH ROW EXECUTE FUNCTION "veyrith_prevent_external_account_transfer"();

ALTER TABLE "sync_cursors" ADD CONSTRAINT "chk_sync_cursors_next_page_positive" CHECK ("next_page" IS NULL OR "next_page" >= 1);
ALTER TABLE "sync_cursors" ADD CONSTRAINT "chk_sync_cursors_checkpoint_schema_ver" CHECK ("checkpoint_schema_version" >= 1);

ALTER TABLE "sync_jobs" DROP CONSTRAINT "chk_sync_jobs_target_type_matches_job_type";
ALTER TABLE "sync_jobs" ADD CONSTRAINT "chk_sync_jobs_target_type_matches_job_type" CHECK (("job_type" = 'GITHUB_SYNC' AND "target_type" = 'EXTERNAL_ACCOUNT' AND "external_account_id" IS NOT NULL AND "target_id" = "external_account_id"::text) OR ("job_type" = 'STELLAR_SYNC' AND "target_type" = 'WALLET_CONNECTION' AND "external_account_id" IS NULL) OR ("job_type" = 'REPUTATION_RECALC' AND "target_type" = 'USER' AND "external_account_id" IS NULL) OR ("job_type" = 'PASSPORT_SNAPSHOT' AND "target_type" = 'USER' AND "external_account_id" IS NULL) OR ("job_type" = 'CREDENTIAL_VERIFY' AND "target_type" = 'CREDENTIAL' AND "external_account_id" IS NULL) OR ("job_type" = 'SOROBAN_ANCHOR' AND "target_type" IN ('PASSPORT_SNAPSHOT', 'ATTESTATION') AND "external_account_id" IS NULL));

-- Phase 2 Invariants: Evidence Provenance vs Eligibility, Deduplication & Seed
CREATE UNIQUE INDEX "uq_evidence_items_dedup_external_ref" ON "evidence_items" ("user_id", "evidence_source_id", "external_ref") WHERE "external_ref" IS NOT NULL;
ALTER TABLE "evidence_items" ADD CONSTRAINT "chk_evidence_items_meta_schema_ver" CHECK ("metadata_schema_version" >= 1);
ALTER TABLE "evidence_items" ADD CONSTRAINT "chk_evidence_items_only_verified_eligible" CHECK ("verification_status" = 'VERIFIED' OR "is_eligible_for_scoring" = false);
ALTER TABLE "evidence_items" ADD CONSTRAINT "chk_evidence_items_eligibility_sync" CHECK (("eligibility_status" = 'ELIGIBLE' AND "is_eligible_for_scoring" = true) OR ("eligibility_status" <> 'ELIGIBLE' AND "is_eligible_for_scoring" = false));
ALTER TABLE "evidence_items" ADD CONSTRAINT "chk_evidence_items_ineligible_reason_req" CHECK ("eligibility_status" <> 'INELIGIBLE' OR "ineligibility_reason" IS NOT NULL);
CREATE OR REPLACE FUNCTION "veyrith_prevent_evidence_owner_mutation"() RETURNS TRIGGER AS $$ BEGIN IF NEW."user_id" IS DISTINCT FROM OLD."user_id" THEN RAISE EXCEPTION 'evidence_items.user_id is immutable'; END IF; RETURN NEW; END; $$ LANGUAGE plpgsql;
CREATE TRIGGER "trg_evidence_items_immutable_owner" BEFORE UPDATE ON "evidence_items" FOR EACH ROW EXECUTE FUNCTION "veyrith_prevent_evidence_owner_mutation"();

ALTER TABLE "evidence_verifications" ADD CONSTRAINT "chk_evidence_verif_details_schema_ver" CHECK ("details_schema_version" >= 1);

INSERT INTO "evidence_sources" ("id", "code", "category", "provider", "display_name", "is_active", "created_at", "updated_at") VALUES ('01930000-0000-7000-8000-000000000001', 'GITHUB_OAUTH_REST_V1', 'DEVELOPMENT', 'GITHUB', 'GitHub Public REST API (OAuth)', true, NOW(), NOW()) ON CONFLICT ("code") DO NOTHING;

