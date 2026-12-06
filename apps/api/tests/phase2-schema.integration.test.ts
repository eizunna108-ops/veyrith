import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateVeyrithId, sha256Hex } from '../src/common/crypto.util.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const TEST_DB_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

describe('Phase 2 Schema & PostgreSQL Invariants (Option B)', () => {
  let pool: pg.Pool;
  let userA: string;
  let userB: string;
  let githubSourceId: string;
  const runTag = `${Date.now()}_${Math.floor(Math.random() * 100000)}`;

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: TEST_DB_URL, connectionTimeoutMillis: 5000 });
    userA = generateVeyrithId();
    userB = generateVeyrithId();
    await pool.query(
      'INSERT INTO users (id, email, email_normalized, updated_at) VALUES ($1, $2, $3, NOW()), ($4, $5, $6, NOW())',
      [
        userA,
        `p2a_${runTag}@example.com`,
        `p2a_${runTag}@example.com`,
        userB,
        `p2b_${runTag}@example.com`,
        `p2b_${runTag}@example.com`,
      ],
    );
    const src = await pool.query('SELECT id FROM evidence_sources WHERE code = $1', [
      'GITHUB_OAUTH_REST_V1',
    ]);
    githubSourceId = (src.rows[0] as { id: string }).id;
  });

  afterAll(async () => {
    await pool.end();
  });

  it('enforces oauth_states allowlisted redirect paths and expiry bounds', async () => {
    await expect(
      pool.query(
        "INSERT INTO oauth_states (id, user_id, provider, state_hash, nonce_hash, redirect_path, expires_at) VALUES ($1, $2, $3, $4, $5, $6, NOW() + INTERVAL '10 minutes')",
        [
          crypto.randomUUID(),
          userA,
          'GITHUB',
          sha256Hex(`s1_${runTag}`),
          sha256Hex(`n1_${runTag}`),
          'https://evil.example/phish',
        ],
      ),
    ).rejects.toThrow(/chk_oauth_states_redirect_path_allowlist/);

    await expect(
      pool.query(
        "INSERT INTO oauth_states (id, user_id, provider, state_hash, nonce_hash, redirect_path, expires_at) VALUES ($1, $2, $3, $4, $5, $6, NOW() - INTERVAL '1 minute')",
        [
          crypto.randomUUID(),
          userA,
          'GITHUB',
          sha256Hex(`s2_${runTag}`),
          sha256Hex(`n2_${runTag}`),
          '/integrations',
        ],
      ),
    ).rejects.toThrow(/chk_oauth_states_expires_after_created/);

    await pool.query(
      "INSERT INTO oauth_states (id, user_id, provider, state_hash, nonce_hash, redirect_path, expires_at) VALUES ($1, $2, $3, $4, $5, $6, NOW() + INTERVAL '10 minutes')",
      [
        crypto.randomUUID(),
        userA,
        'GITHUB',
        sha256Hex(`s3_${runTag}`),
        sha256Hex(`n3_${runTag}`),
        '/devproof',
      ],
    );
  });

  it('separates external account connection status from sync errors and enforces token/ownership invariants', async () => {
    const extId = crypto.randomUUID();
    const ghUid = `gh_${runTag}`;

    await expect(
      pool.query(
        'INSERT INTO external_accounts (id, user_id, provider, provider_user_id, provider_username, connection_status, updated_at) VALUES ($1, $2, $3, $4, $5, $6, NOW())',
        [extId, userA, 'GITHUB', ghUid, 'alice-gh', 'CONNECTED'],
      ),
    ).rejects.toThrow(/chk_external_accounts_token_state_consistency/);

    await pool.query(
      'INSERT INTO external_accounts (id, user_id, provider, provider_user_id, provider_username, connection_status, encrypted_access_token, token_iv, token_auth_tag, encryption_key_version, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())',
      [
        extId,
        userA,
        'GITHUB',
        ghUid,
        'alice-gh',
        'CONNECTED',
        'cipher',
        'iv123456',
        'tag123456',
        1,
      ],
    );

    await pool.query(
      'UPDATE external_accounts SET sync_status = $1, consecutive_sync_failures = 2, last_sync_error_code = $2, updated_at = NOW() WHERE id = $3',
      ['FAILED_TEMPORARY', 'GITHUB_RATE_LIMIT', extId],
    );
    const afterTempErr = await pool.query(
      'SELECT connection_status, sync_status, encrypted_access_token FROM external_accounts WHERE id = $1',
      [extId],
    );
    expect(afterTempErr.rows[0]).toEqual({
      connection_status: 'CONNECTED',
      sync_status: 'FAILED_TEMPORARY',
      encrypted_access_token: 'cipher',
    });

    await expect(
      pool.query(
        'INSERT INTO external_accounts (id, user_id, provider, provider_user_id, provider_username, connection_status, encrypted_access_token, token_iv, token_auth_tag, encryption_key_version, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())',
        [
          crypto.randomUUID(),
          userB,
          'GITHUB',
          ghUid,
          'alice-gh',
          'CONNECTED',
          'cipher2',
          'iv2',
          'tag2',
          1,
        ],
      ),
    ).rejects.toThrow(/uq_external_accounts_active_provider_user/);

    await expect(
      pool.query('UPDATE external_accounts SET user_id = $1 WHERE id = $2', [userB, extId]),
    ).rejects.toThrow(/external_accounts ownership and provider are immutable/);

    await expect(
      pool.query(
        'INSERT INTO sync_cursors (id, user_id, external_account_id, resource_type, next_page, updated_at) VALUES ($1, $2, $3, $4, $5, NOW())',
        [crypto.randomUUID(), userB, extId, 'GITHUB_REPOS', 1],
      ),
    ).rejects.toThrow();

    await expect(
      pool.query(
        'INSERT INTO sync_cursors (id, user_id, external_account_id, resource_type, next_page, updated_at) VALUES ($1, $2, $3, $4, $5, NOW())',
        [crypto.randomUUID(), userA, extId, 'GITHUB_REPOS', 0],
      ),
    ).rejects.toThrow(/chk_sync_cursors_next_page_positive/);

    await pool.query(
      'INSERT INTO sync_cursors (id, user_id, external_account_id, resource_type, etag, next_page, watermark_at, in_progress_watermark_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW(), NOW())',
      [crypto.randomUUID(), userA, extId, 'GITHUB_MERGED_PRS', '"etag-v1"', 2],
    );

    await expect(
      pool.query(
        'INSERT INTO external_accounts (id, user_id, provider, provider_user_id, provider_username, connection_status, encrypted_access_token, token_iv, token_auth_tag, encryption_key_version, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())',
        [
          crypto.randomUUID(),
          userA,
          'GITHUB',
          `gh_second_${runTag}`,
          'alice-second',
          'CONNECTED',
          'cipher3',
          'iv3',
          'tag3',
          1,
        ],
      ),
    ).rejects.toThrow(/uq_external_accounts_one_active_per_user_provider/);

    await expect(
      pool.query(
        'UPDATE external_accounts SET connection_status = $1, updated_at = NOW() WHERE id = $2',
        ['DISCONNECTED', extId],
      ),
    ).rejects.toThrow(/chk_external_accounts_token_state_consistency/);

    await pool.query(
      'UPDATE external_accounts SET connection_status = $1, encrypted_access_token = NULL, token_iv = NULL, token_auth_tag = NULL, disconnected_at = NOW(), updated_at = NOW() WHERE id = $2',
      ['DISCONNECTED', extId],
    );
  });

  it('separates evidence provenance from eligibility, enforces composite ownership & deduplication, and preserves disconnected history', async () => {
    const extA = crypto.randomUUID();
    await pool.query(
      'INSERT INTO external_accounts (id, user_id, provider, provider_user_id, provider_username, connection_status, encrypted_access_token, token_iv, token_auth_tag, encryption_key_version, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())',
      [
        extA,
        userA,
        'GITHUB',
        `gh_ev_${runTag}`,
        'alice-ev',
        'CONNECTED',
        'cipher',
        'iv123',
        'tag123',
        1,
      ],
    );

    const repoEvId = crypto.randomUUID();
    const inserted = await pool.query(
      'INSERT INTO evidence_items (id, user_id, evidence_source_id, external_account_id, evidence_type, category, external_ref, title, content_hash, occurred_at, verification_status, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), $10, NOW()) RETURNING verification_status, eligibility_status, is_eligible_for_scoring',
      [
        repoEvId,
        userA,
        githubSourceId,
        extA,
        'GITHUB_REPOSITORY',
        'DEVELOPMENT',
        `github:repo:100_${runTag}`,
        'Owned Repo',
        sha256Hex('repo1'),
        'VERIFIED',
      ],
    );
    expect(inserted.rows[0]).toEqual({
      verification_status: 'VERIFIED',
      eligibility_status: 'UNASSESSED',
      is_eligible_for_scoring: false,
    });

    await expect(
      pool.query(
        'INSERT INTO evidence_items (id, user_id, evidence_source_id, external_account_id, evidence_type, category, external_ref, title, content_hash, occurred_at, verification_status, eligibility_status, is_eligible_for_scoring, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), $10, $11, $12, NOW())',
        [
          crypto.randomUUID(),
          userA,
          githubSourceId,
          extA,
          'GITHUB_MERGED_PR',
          'DEVELOPMENT',
          `github:pr:101_${runTag}`,
          'Self Claim',
          sha256Hex('pr1'),
          'SELF_SUBMITTED',
          'ELIGIBLE',
          true,
        ],
      ),
    ).rejects.toThrow(/chk_evidence_items_only_verified_eligible/);

    await expect(
      pool.query(
        'INSERT INTO evidence_items (id, user_id, evidence_source_id, external_account_id, evidence_type, category, external_ref, title, content_hash, occurred_at, verification_status, eligibility_status, is_eligible_for_scoring, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), $10, $11, $12, NOW())',
        [
          crypto.randomUUID(),
          userA,
          githubSourceId,
          extA,
          'GITHUB_REPOSITORY',
          'DEVELOPMENT',
          `github:repo:102_${runTag}`,
          'Unmodified Fork',
          sha256Hex('fork1'),
          'VERIFIED',
          'INELIGIBLE',
          false,
        ],
      ),
    ).rejects.toThrow(/chk_evidence_items_ineligible_reason_req/);

    await expect(
      pool.query(
        'INSERT INTO evidence_items (id, user_id, evidence_source_id, external_account_id, evidence_type, category, external_ref, title, content_hash, occurred_at, verification_status, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), $10, NOW())',
        [
          crypto.randomUUID(),
          userA,
          githubSourceId,
          extA,
          'GITHUB_REPOSITORY',
          'DEVELOPMENT',
          `github:repo:100_${runTag}`,
          'Duplicate',
          sha256Hex('repo1'),
          'VERIFIED',
        ],
      ),
    ).rejects.toThrow(/uq_evidence_items_dedup_external_ref/);

    await expect(
      pool.query(
        'INSERT INTO evidence_items (id, user_id, evidence_source_id, external_account_id, evidence_type, category, external_ref, title, content_hash, occurred_at, verification_status, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), $10, NOW())',
        [
          crypto.randomUUID(),
          userB,
          githubSourceId,
          extA,
          'GITHUB_REPOSITORY',
          'DEVELOPMENT',
          `github:repo:103_${runTag}`,
          'Cross User',
          sha256Hex('x1'),
          'VERIFIED',
        ],
      ),
    ).rejects.toThrow();

    await expect(
      pool.query('UPDATE evidence_items SET user_id = $1 WHERE id = $2', [userB, repoEvId]),
    ).rejects.toThrow(/evidence_items\.user_id is immutable/);

    await expect(
      pool.query(
        'INSERT INTO evidence_verifications (id, user_id, evidence_item_id, status, verification_method) VALUES ($1, $2, $3, $4, $5)',
        [crypto.randomUUID(), userB, repoEvId, 'VERIFIED', 'GITHUB_OAUTH_API_PROVENANCE'],
      ),
    ).rejects.toThrow();

    await pool.query(
      'INSERT INTO evidence_verifications (id, user_id, evidence_item_id, status, verification_method) VALUES ($1, $2, $3, $4, $5)',
      [crypto.randomUUID(), userA, repoEvId, 'VERIFIED', 'GITHUB_OAUTH_API_PROVENANCE'],
    );

    await expect(
      pool.query(
        'INSERT INTO sync_jobs (id, user_id, job_type, target_type, target_id, external_account_id, updated_at) VALUES ($1, $2, $3, $4, $5, $6, NOW())',
        [crypto.randomUUID(), userB, 'GITHUB_SYNC', 'EXTERNAL_ACCOUNT', extA, extA],
      ),
    ).rejects.toThrow();

    await pool.query(
      'INSERT INTO sync_jobs (id, user_id, job_type, target_type, target_id, external_account_id, updated_at) VALUES ($1, $2, $3, $4, $5, $6, NOW())',
      [crypto.randomUUID(), userA, 'GITHUB_SYNC', 'EXTERNAL_ACCOUNT', extA, extA],
    );

    await pool.query(
      'UPDATE external_accounts SET connection_status = $1, encrypted_access_token = NULL, token_iv = NULL, token_auth_tag = NULL, disconnected_at = NOW(), updated_at = NOW() WHERE id = $2',
      ['DISCONNECTED', extA],
    );
    const preserved = await pool.query(
      'SELECT id, verification_status FROM evidence_items WHERE id = $1',
      [repoEvId],
    );
    expect(preserved.rows[0]).toEqual({ id: repoEvId, verification_status: 'VERIFIED' });
  });
});
