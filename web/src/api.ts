import { useCallback, useEffect, useState } from 'react';

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

let onUnauthorized: () => void = () => undefined;
export const setUnauthorizedHandler = (fn: () => void): void => {
  onUnauthorized = fn;
};

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const method = init.method ?? 'GET';
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: { ...(method === 'GET' ? {} : { 'X-Requested-With': 'fetch' }), ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  if (res.status === 401 && !path.startsWith('/api/auth/')) onUnauthorized();
  if (!res.ok) throw new ApiError(res.status, res.status === 429 ? 'Too many attempts. Wait a minute and try again.' : 'The request failed.');
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

export type Remote<T> = { status: 'loading' } | { status: 'error'; error: ApiError } | { status: 'ready'; data: T };

export function useApi<T>(path: string | null): Remote<T> & { reload: () => void } {
  const [state, setState] = useState<Remote<T>>({ status: 'loading' });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (path === null) return;
    let live = true;
    setState({ status: 'loading' });
    api<T>(path).then(
      (data) => live && setState({ status: 'ready', data }),
      (e: unknown) => live && setState({ status: 'error', error: e instanceof ApiError ? e : new ApiError(0, 'The request failed.') }),
    );
    return () => {
      live = false;
    };
  }, [path, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, reload };
}

export type SyncRun = { status: 'running' | 'done' | 'failed'; sync?: { runningRunId?: string } };

/** Starts a sync for a team and polls until it settles, then calls onDone. */
export function useSync(team: string | null, onDone: () => void, from?: string, to?: string): { running: boolean; start: () => void; failed: boolean } {
  const [runId, setRunId] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!runId) return;
    let live = true;
    const poll = async (): Promise<void> => {
      try {
        const r = await api<SyncRun>(`/api/sync/${runId}`);
        if (!live) return;
        if (r.status === 'running') {
          setTimeout(() => void poll(), 2000);
          return;
        }
        const next = r.sync?.runningRunId;
        if (next && next !== runId) {
          setRunId(next);
          return;
        }
        setFailed(r.status === 'failed');
      } catch {
        if (live) setFailed(true);
      }
      if (live) {
        setRunId(null);
        onDone();
      }
    };
    void poll();
    return () => {
      live = false;
    };
  }, [runId, onDone]);
  const start = useCallback(() => {
    if (!team) return;
    setFailed(false);
    api<{ runId: string }>('/api/sync', { method: 'POST', body: { team, ...(from ? { from } : {}), ...(to ? { to } : {}) } }).then((r) => setRunId(r.runId), () => setFailed(true));
  }, [team, from, to]);
  return { running: runId !== null, start, failed };
}
