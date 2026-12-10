import { describe, expect, it } from 'vitest';
import {
  normalizeGitHubIssue,
  normalizeGitHubPullRequest,
  normalizeGitHubRepository,
} from '../src/integrations/github-evidence.normalizer.js';

describe('GitHub evidence normalizer & anti-gaming rules', () => {
  const uid = '88001';

  it('normalizes repositories conservatively and excludes forks, empty repos, and private repos', () => {
    const priv = normalizeGitHubRepository(
      {
        id: 1,
        full_name: 'a/priv',
        name: 'priv',
        private: true,
        fork: false,
        size: 100,
        html_url: 'https://github.com/a/priv',
        created_at: '2025-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        owner: { id: 88001, login: 'alice' },
      },
      uid,
    );
    expect(priv).toBeNull();

    const fork = normalizeGitHubRepository(
      {
        id: 2,
        full_name: 'a/fork',
        name: 'fork',
        fork: true,
        size: 500,
        html_url: 'https://github.com/a/fork',
        created_at: '2025-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        owner: { id: 88001, login: 'alice' },
      },
      uid,
    );
    expect(fork?.verificationStatus).toBe('VERIFIED');
    expect(fork?.eligibilityStatus).toBe('INELIGIBLE');
    expect(fork?.ineligibilityReason).toBe('UNMODIFIED_FORK_EXCLUDED');
    expect(fork?.isEligibleForScoring).toBe(false);

    const empty = normalizeGitHubRepository(
      {
        id: 3,
        full_name: 'a/empty',
        name: 'empty',
        fork: false,
        size: 0,
        html_url: 'https://github.com/a/empty',
        created_at: '2025-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        owner: { id: 88001, login: 'alice' },
      },
      uid,
    );
    expect(empty?.eligibilityStatus).toBe('INELIGIBLE');
    expect(empty?.ineligibilityReason).toBe('EMPTY_REPOSITORY');

    const owned = normalizeGitHubRepository(
      {
        id: 4,
        full_name: 'a/real',
        name: 'real',
        fork: false,
        size: 420,
        stargazers_count: 9999,
        html_url: 'https://github.com/a/real',
        created_at: '2024-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        owner: { id: 88001, login: 'alice' },
      },
      uid,
    );
    expect(owned?.verificationStatus).toBe('VERIFIED');
    expect(owned?.eligibilityStatus).toBe('UNASSESSED');
    expect(owned?.isEligibleForScoring).toBe(false);
  });

  it('normalizes PRs with provenance, self-merge tracking, and trivial/burst exclusions', () => {
    const extRepo = {
      id: 90,
      full_name: 'stellar/rs-soroban',
      name: 'rs-soroban',
      fork: false,
      size: 2000,
      html_url: 'https://github.com/stellar/rs-soroban',
      created_at: '2023-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      owner: { id: 999, login: 'stellar' },
    };
    const peerMerged = normalizeGitHubPullRequest({
      item: {
        id: 10,
        number: 42,
        title: 'Fix auth',
        state: 'closed',
        html_url: 'https://github.com/stellar/rs-soroban/pull/42',
        repository_url: 'https://api.github.com/repos/stellar/rs-soroban',
        created_at: '2026-01-01T10:00:00Z',
        updated_at: '2026-01-02T10:00:00Z',
        user: { id: 88001, login: 'alice' },
        pull_request: { merged_at: '2026-01-02T10:00:00Z' },
      },
      detail: {
        id: 10,
        number: 42,
        title: 'Fix auth',
        state: 'closed',
        html_url: 'https://github.com/stellar/rs-soroban/pull/42',
        created_at: '2026-01-01T10:00:00Z',
        updated_at: '2026-01-02T10:00:00Z',
        merged_at: '2026-01-02T10:00:00Z',
        additions: 120,
        deletions: 15,
        changed_files: 4,
        commits: 3,
        user: { id: 88001, login: 'alice' },
        merged_by: { id: 777, login: 'maintainer' },
      },
      repo: extRepo,
      providerUserId: uid,
      burstDetected: false,
    });
    expect(peerMerged?.verificationStatus).toBe('VERIFIED');
    expect(peerMerged?.eligibilityStatus).toBe('UNASSESSED');
    expect(peerMerged?.isEligibleForScoring).toBe(false);
    expect(peerMerged?.metadata.isExternalRepo).toBe(true);
    expect(peerMerged?.metadata.isSelfMerged).toBe(false);

    const ownRepo = {
      ...extRepo,
      id: 91,
      full_name: 'alice/app',
      owner: { id: 88001, login: 'alice' },
    };
    const instantSelf = normalizeGitHubPullRequest({
      item: {
        id: 11,
        number: 1,
        title: 'Typo',
        state: 'closed',
        html_url: 'https://github.com/alice/app/pull/1',
        repository_url: 'https://api.github.com/repos/alice/app',
        created_at: '2026-01-01T10:00:00Z',
        updated_at: '2026-01-01T10:00:03Z',
        user: { id: 88001, login: 'alice' },
        pull_request: { merged_at: '2026-01-01T10:00:03Z' },
      },
      detail: {
        id: 11,
        number: 1,
        title: 'Typo',
        state: 'closed',
        html_url: 'https://github.com/alice/app/pull/1',
        created_at: '2026-01-01T10:00:00Z',
        updated_at: '2026-01-01T10:00:03Z',
        merged_at: '2026-01-01T10:00:03Z',
        additions: 1,
        deletions: 0,
        changed_files: 1,
        user: { id: 88001, login: 'alice' },
        merged_by: { id: 88001, login: 'alice' },
      },
      repo: ownRepo,
      providerUserId: uid,
      burstDetected: false,
    });
    expect(instantSelf?.eligibilityStatus).toBe('INELIGIBLE');
    expect(instantSelf?.ineligibilityReason).toBe('TRIVIAL_OR_BURST_ACTIVITY');

    const wrongAuthor = normalizeGitHubIssue({
      item: {
        id: 12,
        number: 5,
        title: 'Bug',
        state: 'open',
        body: 'Detailed bug report',
        html_url: 'https://github.com/stellar/rs-soroban/issues/5',
        repository_url: 'https://api.github.com/repos/stellar/rs-soroban',
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        user: { id: 555, login: 'other' },
      },
      repo: extRepo,
      providerUserId: uid,
      burstDetected: false,
    });
    expect(wrongAuthor?.verificationStatus).toBe('REJECTED');
    expect(wrongAuthor?.eligibilityStatus).toBe('INELIGIBLE');
  });
});
