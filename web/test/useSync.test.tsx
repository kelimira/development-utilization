import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSync } from '../src/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });

describe('useSync', () => {
  it('follows a chained follow-up run before calling onDone', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (path: string, init?: { method?: string }) => {
      calls.push(`${init?.method} ${path}`);
      if (path === '/api/sync') return json({ runId: 'r1' }, 202);
      if (path === '/api/sync/r1') return json({ status: 'done', sync: { runningRunId: 'r2' } });
      return json({ status: 'done' });
    });
    const onDone = vi.fn();
    const { result } = renderHook(() => useSync('t1', onDone));
    act(() => result.current.start());
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(calls).toEqual(['POST /api/sync', 'GET /api/sync/r1', 'GET /api/sync/r2']);
    expect(result.current.running).toBe(false);
    expect(result.current.failed).toBe(false);
  });

  it('reports failure and still reloads when the run fails', async () => {
    vi.stubGlobal('fetch', async (path: string) => (path === '/api/sync' ? json({ runId: 'r1' }, 202) : json({ status: 'failed' })));
    const onDone = vi.fn();
    const { result } = renderHook(() => useSync('t1', onDone));
    act(() => result.current.start());
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(result.current.failed).toBe(true);
  });
});
