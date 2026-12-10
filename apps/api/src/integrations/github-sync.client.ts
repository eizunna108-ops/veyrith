import { Injectable } from '@nestjs/common';
import { getEnv } from '../config/env.js';

export type GitHubApiErrorKind = 'REVOKED' | 'RATE_LIMITED' | 'TRANSIENT';

export class GitHubSyncApiError extends Error {
  constructor(
    public readonly kind: GitHubApiErrorKind,
    public readonly code: string,
    message: string,
    public readonly retryAfterMs?: number,
    public readonly resetAt?: Date,
  ) {
    super(message);
    this.name = 'GitHubSyncApiError';
  }
}

export interface GitHubRepoPayload {
  id: number;
  full_name: string;
  name: string;
  private?: boolean;
  fork: boolean;
  archived?: boolean;
  size: number;
  stargazers_count?: number;
  language?: string | null;
  html_url: string;
  description?: string | null;
  created_at: string;
  updated_at: string;
  pushed_at?: string | null;
  owner: { id: number; login: string };
}

export interface GitHubSearchIssueItem {
  id: number;
  number: number;
  title: string;
  state: string;
  body?: string | null;
  html_url: string;
  repository_url: string;
  created_at: string;
  updated_at: string;
  closed_at?: string | null;
  user?: { id: number; login: string } | null;
  pull_request?: { html_url?: string; merged_at?: string | null } | null;
}

export interface GitHubPullDetailPayload {
  id: number;
  number: number;
  title: string;
  state: string;
  html_url: string;
  created_at: string;
  updated_at: string;
  merged_at: string | null;
  additions?: number;
  deletions?: number;
  changed_files?: number;
  commits?: number;
  user?: { id: number; login: string } | null;
  merged_by?: { id: number; login: string } | null;
  base?: { repo?: GitHubRepoPayload } | null;
}

export interface ConditionalPageResult<T> {
  notModified: boolean;
  etag: string | null;
  items: T[];
  hasNextPage: boolean;
}

function parseRateLimitInfo(headers: Headers): {
  remaining: number | null;
  resetAt: Date | undefined;
  retryAfterMs: number | undefined;
} {
  const remRaw = headers.get('x-ratelimit-remaining');
  const remaining =
    remRaw !== null && /^[0-9]+$/.test(remRaw.trim()) ? Number(remRaw.trim()) : null;
  const resetRaw = headers.get('x-ratelimit-reset');
  const resetSec =
    resetRaw !== null && /^[0-9]+$/.test(resetRaw.trim()) ? Number(resetRaw.trim()) : null;
  const resetAt = resetSec !== null ? new Date(resetSec * 1000) : undefined;
  const retryRaw = headers.get('retry-after');
  let retryAfterMs: number | undefined;
  if (retryRaw !== null) {
    if (/^[0-9]+$/.test(retryRaw.trim())) {
      retryAfterMs = Number(retryRaw.trim()) * 1000;
    } else {
      const ts = Date.parse(retryRaw);
      if (Number.isNaN(ts) === false) retryAfterMs = Math.max(1000, ts - Date.now());
    }
  }
  return { remaining, resetAt, retryAfterMs };
}

@Injectable()
export class GitHubSyncClient {
  private async requestJson<T>(
    url: string,
    accessToken: string,
    etag?: string | null,
  ): Promise<
    | { notModified: true; etag: string | null }
    | { notModified: false; etag: string | null; data: T; linkHeader: string | null }
  > {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Veyrith-API/1.0',
    };
    if (etag) headers['If-None-Match'] = etag;
    let response: Response;
    try {
      response = await fetch(url, { method: 'GET', headers, signal: AbortSignal.timeout(10000) });
    } catch {
      throw new GitHubSyncApiError(
        'TRANSIENT',
        'GITHUB_NETWORK_ERROR',
        'Network error reaching GitHub API',
      );
    }
    if (response.status === 304) {
      return { notModified: true, etag: response.headers.get('etag') ?? etag ?? null };
    }
    const rl = parseRateLimitInfo(response.headers);
    if (response.status === 401) {
      throw new GitHubSyncApiError(
        'REVOKED',
        'GITHUB_TOKEN_REVOKED',
        'GitHub access token is invalid or revoked',
      );
    }
    if (
      response.status === 429 ||
      (response.status === 403 && (rl.remaining === 0 || rl.retryAfterMs !== undefined))
    ) {
      const waitMs =
        rl.retryAfterMs ?? (rl.resetAt ? Math.max(1000, rl.resetAt.getTime() - Date.now()) : 60000);
      throw new GitHubSyncApiError(
        'RATE_LIMITED',
        'GITHUB_RATE_LIMITED',
        'GitHub API rate limit reached',
        waitMs,
        rl.resetAt,
      );
    }
    if (response.status === 403) {
      const errBody = (await response.json().catch(() => null)) as { message?: unknown } | null;
      const msg = typeof errBody?.message === 'string' ? errBody.message.toLowerCase() : '';
      if (msg.includes('rate limit') || msg.includes('abuse')) {
        throw new GitHubSyncApiError(
          'RATE_LIMITED',
          'GITHUB_SECONDARY_RATE_LIMIT',
          'GitHub secondary rate limit reached',
          rl.retryAfterMs ?? 60000,
          rl.resetAt,
        );
      }
      throw new GitHubSyncApiError('TRANSIENT', 'GITHUB_FORBIDDEN', 'GitHub API rejected request');
    }
    if (response.ok === false) {
      throw new GitHubSyncApiError(
        'TRANSIENT',
        `GITHUB_HTTP_${response.status}`,
        'GitHub API returned transient error',
      );
    }
    const data = (await response.json()) as T;
    return {
      notModified: false,
      etag: response.headers.get('etag'),
      data,
      linkHeader: response.headers.get('link'),
    };
  }

  async fetchAuthenticatedUser(
    accessToken: string,
    etag?: string | null,
  ): Promise<
    | { notModified: true; etag: string | null }
    | {
        notModified: false;
        etag: string | null;
        id: string;
        login: string;
        profileUrl: string | null;
        avatarUrl: string | null;
      }
  > {
    const env = getEnv();
    const res = await this.requestJson<Record<string, unknown>>(
      `${env.GITHUB_API_BASE_URL}/user`,
      accessToken,
      etag,
    );
    if (res.notModified) return res;
    if (typeof res.data.id !== 'number' || typeof res.data.login !== 'string') {
      throw new GitHubSyncApiError(
        'TRANSIENT',
        'GITHUB_MALFORMED_USER',
        'Malformed GitHub user response',
      );
    }
    return {
      notModified: false,
      etag: res.etag,
      id: String(res.data.id),
      login: res.data.login.trim(),
      profileUrl: typeof res.data.html_url === 'string' ? res.data.html_url : null,
      avatarUrl: typeof res.data.avatar_url === 'string' ? res.data.avatar_url : null,
    };
  }

  async fetchPublicReposPage(
    accessToken: string,
    login: string,
    page: number,
    etag?: string | null,
  ): Promise<ConditionalPageResult<GitHubRepoPayload>> {
    const env = getEnv();
    const url = `${env.GITHUB_API_BASE_URL}/users/${encodeURIComponent(login)}/repos?type=owner&sort=updated&direction=desc&per_page=100&page=${page}`;
    const res = await this.requestJson<GitHubRepoPayload[]>(
      url,
      accessToken,
      page === 1 ? etag : null,
    );
    if (res.notModified)
      return { notModified: true, etag: res.etag, items: [], hasNextPage: false };
    const publicRepos = res.data.filter((r) => r.private !== true);
    const hasNextPage =
      (res.linkHeader?.includes('rel="next"') ?? false) || res.data.length === 100;
    return { notModified: false, etag: res.etag, items: publicRepos, hasNextPage };
  }

  async searchPublicAuthoredItems(
    accessToken: string,
    kind: 'pr' | 'issue',
    login: string,
    page: number,
    watermarkIso?: string | null,
    etag?: string | null,
  ): Promise<ConditionalPageResult<GitHubSearchIssueItem>> {
    const env = getEnv();
    const filter = watermarkIso ? ` updated:>=${watermarkIso.slice(0, 19)}Z` : '';
    const q = `type:${kind} author:${login} is:public${filter}`;
    const params = new URLSearchParams({
      q,
      sort: 'updated',
      order: 'desc',
      per_page: '100',
      page: String(page),
    });
    const url = `${env.GITHUB_API_BASE_URL}/search/issues?${params.toString()}`;
    const res = await this.requestJson<{ items?: GitHubSearchIssueItem[] }>(
      url,
      accessToken,
      page === 1 ? etag : null,
    );
    if (res.notModified)
      return { notModified: true, etag: res.etag, items: [], hasNextPage: false };
    const items = Array.isArray(res.data.items) ? res.data.items : [];
    const hasNextPage = (res.linkHeader?.includes('rel="next"') ?? false) || items.length === 100;
    return { notModified: false, etag: res.etag, items, hasNextPage };
  }

  async fetchRepoByFullName(
    accessToken: string,
    fullName: string,
  ): Promise<GitHubRepoPayload | null> {
    const env = getEnv();
    try {
      const res = await this.requestJson<GitHubRepoPayload>(
        `${env.GITHUB_API_BASE_URL}/repos/${fullName}`,
        accessToken,
      );
      if (res.notModified) return null;
      return res.data.private === true ? null : res.data;
    } catch (err) {
      if (
        err instanceof GitHubSyncApiError &&
        (err.kind === 'RATE_LIMITED' || err.kind === 'REVOKED')
      )
        throw err;
      return null;
    }
  }

  async fetchPullRequestDetail(
    accessToken: string,
    fullName: string,
    prNumber: number,
  ): Promise<GitHubPullDetailPayload | null> {
    const env = getEnv();
    try {
      const res = await this.requestJson<GitHubPullDetailPayload>(
        `${env.GITHUB_API_BASE_URL}/repos/${fullName}/pulls/${prNumber}`,
        accessToken,
      );
      if (res.notModified) return null;
      return res.data.base?.repo?.private === true ? null : res.data;
    } catch (err) {
      if (
        err instanceof GitHubSyncApiError &&
        (err.kind === 'RATE_LIMITED' || err.kind === 'REVOKED')
      )
        throw err;
      return null;
    }
  }
}
