import type { WorkItem } from '@dev-util/shared';

export interface GitHubSource {
  /** Items authored, assigned or reviewed by `login` with activity in [from, to). */
  fetchActivity(login: string, from: Date, to: Date, signal?: AbortSignal): Promise<{ items: WorkItem[]; truncated: boolean }>;
  /** Open assigned issues and open authored PRs, independent of recent activity. */
  fetchOpenBacklog(login: string, signal?: AbortSignal): Promise<WorkItem[]>;
}

export class GitHubRateLimitError extends Error {}
export class GitHubAuthError extends Error {
  constructor() {
    super('GitHub rejected the token');
  }
}
