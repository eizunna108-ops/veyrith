import { Injectable } from '@nestjs/common';
import { getEnv } from '../config/env.js';

export interface GitHubOAuthTokenResult {
  accessToken: string;
  scopes: string[];
}

export interface GitHubAuthenticatedUser {
  id: string;
  login: string;
  profileUrl: string | null;
  avatarUrl: string | null;
}

export class GitHubClientError extends Error {
  constructor(
    public readonly code:
      'GITHUB_OAUTH_EXCHANGE_FAILED' | 'GITHUB_INVALID_TOKEN' | 'GITHUB_API_UNAVAILABLE',
    message: string,
  ) {
    super(message);
    this.name = 'GitHubClientError';
  }
}

@Injectable()
export class GitHubOAuthClient {
  async exchangeCodeForToken(code: string): Promise<GitHubOAuthTokenResult> {
    const env = getEnv();
    let response: Response;
    try {
      response = await fetch(`${env.GITHUB_OAUTH_BASE_URL}/login/oauth/access_token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'Veyrith-API/1.0',
        },
        body: JSON.stringify({
          client_id: env.GITHUB_CLIENT_ID,
          client_secret: env.GITHUB_CLIENT_SECRET,
          code,
          redirect_uri: env.GITHUB_CALLBACK_URL,
        }),
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      throw new GitHubClientError(
        'GITHUB_API_UNAVAILABLE',
        'Unable to reach GitHub OAuth token endpoint',
      );
    }
    if (response.ok === false) {
      throw new GitHubClientError(
        'GITHUB_OAUTH_EXCHANGE_FAILED',
        'GitHub OAuth token exchange failed',
      );
    }
    const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (
      body === null ||
      typeof body.error === 'string' ||
      typeof body.access_token !== 'string' ||
      body.access_token.trim().length === 0
    ) {
      throw new GitHubClientError(
        'GITHUB_OAUTH_EXCHANGE_FAILED',
        'GitHub did not return a valid OAuth access token',
      );
    }
    const rawScope = typeof body.scope === 'string' ? body.scope : '';
    const scopes = rawScope
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    return { accessToken: body.access_token, scopes };
  }

  async fetchAuthenticatedUser(accessToken: string): Promise<GitHubAuthenticatedUser> {
    const env = getEnv();
    let response: Response;
    try {
      response = await fetch(`${env.GITHUB_API_BASE_URL}/user`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'Veyrith-API/1.0',
        },
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      throw new GitHubClientError('GITHUB_API_UNAVAILABLE', 'Unable to reach GitHub user endpoint');
    }
    if (response.status === 401 || response.status === 403) {
      throw new GitHubClientError('GITHUB_INVALID_TOKEN', 'GitHub rejected the access token');
    }
    if (response.ok === false) {
      throw new GitHubClientError(
        'GITHUB_API_UNAVAILABLE',
        'GitHub user endpoint returned an error',
      );
    }
    const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (
      data === null ||
      typeof data.id !== 'number' ||
      Number.isSafeInteger(data.id) === false ||
      data.id <= 0 ||
      typeof data.login !== 'string' ||
      data.login.trim().length === 0
    ) {
      throw new GitHubClientError(
        'GITHUB_API_UNAVAILABLE',
        'GitHub returned malformed user identity payload',
      );
    }
    return {
      id: String(data.id),
      login: data.login.trim(),
      profileUrl:
        typeof data.html_url === 'string' && data.html_url.startsWith('https://')
          ? data.html_url
          : null,
      avatarUrl:
        typeof data.avatar_url === 'string' && data.avatar_url.startsWith('https://')
          ? data.avatar_url
          : null,
    };
  }

  async revokeGrantBestEffort(accessToken: string): Promise<void> {
    const env = getEnv();
    if (env.GITHUB_CLIENT_ID.trim().length === 0 || env.GITHUB_CLIENT_SECRET.trim().length === 0)
      return;
    const basic = Buffer.from(
      `${env.GITHUB_CLIENT_ID}:${env.GITHUB_CLIENT_SECRET}`,
      'utf8',
    ).toString('base64');
    try {
      await fetch(
        `${env.GITHUB_API_BASE_URL}/applications/${encodeURIComponent(env.GITHUB_CLIENT_ID)}/grant`,
        {
          method: 'DELETE',
          headers: {
            Authorization: `Basic ${basic}`,
            Accept: 'application/vnd.github+json',
            'Content-Type': 'application/json',
            'User-Agent': 'Veyrith-API/1.0',
          },
          body: JSON.stringify({ access_token: accessToken }),
          signal: AbortSignal.timeout(3000),
        },
      );
    } catch {
      return;
    }
  }
}
