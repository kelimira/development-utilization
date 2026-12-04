import { Chip, PrimaryCta, SectionCard } from '@elastio/pursuit-ui';
import type { Team } from '@dev-util/shared';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { api, ApiError, setUnauthorizedHandler, useApi } from './api';
import { ErrorState, Loading } from './components/States';
import { ReportsPage } from './pages/ReportsPage';
import { TeamsPage } from './pages/TeamsPage';
import { WeekPage } from './pages/WeekPage';

const RoadmapPage = lazy(() => import('./pages/RoadmapPage'));
type Tab = 'week' | 'teams' | 'reports' | 'roadmap';
const TABS: [Tab, string][] = [['week', 'Briefing'], ['roadmap', 'Roadmap'], ['reports', 'Reports'], ['teams', 'Teams']];

function Login({ onDone }: { onDone: () => void }): ReactNode {
  const [pw, setPw] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = async (): Promise<void> => {
    try {
      await api('/api/auth/login', { method: 'POST', body: { password: pw } });
      onDone();
    } catch (e) {
      setError(e instanceof ApiError && e.status === 429 ? e.message : 'The password was not accepted.');
    }
  };
  return (
    <main className="login">
      <h1 className="sr-only">Sign in to the utilization reporter</h1>
      <SectionCard as="h2" title="Sign in" subtitle="Development utilization">
        <form className="stack" onSubmit={(e) => (e.preventDefault(), void submit())}>
          <label className="field">Password
            <input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
          </label>
          {error && <p role="alert" className="error-text">{error}</p>}
          <PrimaryCta type="submit">Sign in</PrimaryCta>
        </form>
      </SectionCard>
    </main>
  );
}

function Shell({ today, onSignOut }: { today: string; onSignOut: () => void }): ReactNode {
  const teams = useApi<Team[]>('/api/teams');
  const [tab, setTab] = useState<Tab>('week');
  const [team, setTeam] = useState<string | null>(null);
  const reload = teams.reload;
  const changed = useCallback((id?: string) => (reload(), id && setTeam(id), id && setTab('week')), [reload]);
  const list = teams.status === 'ready' ? teams.data : [];
  const active = team && list.some((t) => t.id === team) ? team : (list[0]?.id ?? null);
  const goTeams = useCallback(() => setTab('teams'), []);
  return (
    <>
      <header className="top"><div className="top-inner">
        <h1>Development utilization</h1>
        <nav aria-label="Sections" className="tabs">
          {TABS.map(([id, label]) => (
            <button key={id} type="button" className="tab" aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>{label}</button>
          ))}
        </nav>
        {tab !== 'teams' && list.length > 0 && (
          <span className="chip-row team-switch" role="group" aria-label="Team">
            {list.map((t) => (
              <Chip key={t.id} active={t.id === active} onClick={() => setTeam(t.id)}>{t.name}</Chip>
            ))}
          </span>
        )}
        <button type="button" className="btn btn-quiet" onClick={onSignOut}>Sign out</button>
      </div></header>
      <main>
        {teams.status === 'loading' && <Loading label="Loading teams" />}
        {teams.status === 'error' && <ErrorState message="Teams could not be loaded." onRetry={teams.reload} />}
        {teams.status === 'ready' && tab === 'week' && <WeekPage key={active ?? 'none'} team={active} today={today} goTeams={goTeams} />}
        {teams.status === 'ready' && tab === 'teams' && <TeamsPage teams={list} onChanged={changed} />}
        {teams.status === 'ready' && tab === 'reports' && <ReportsPage key={active ?? 'none'} team={active} today={today} goTeams={goTeams} />}
        {teams.status === 'ready' && tab === 'roadmap' && (
          <Suspense fallback={<Loading label="Loading roadmap" />}>
            <RoadmapPage key={active ?? 'none'} team={active} goTeams={goTeams} />
          </Suspense>
        )}
      </main>
    </>
  );
}

export function App(): ReactNode {
  const [auth, setAuth] = useState<{ status: 'checking' } | { status: 'out' } | { status: 'in'; today: string }>({ status: 'checking' });
  const check = useCallback(() => {
    api<{ now: string }>('/api/auth/me').then((r) => setAuth({ status: 'in', today: r.now.slice(0, 10) }), () => setAuth({ status: 'out' }));
  }, []);
  useEffect(() => {
    setUnauthorizedHandler(() => setAuth({ status: 'out' }));
    check();
  }, [check]);
  if (auth.status === 'checking') return <Loading label="Loading" />;
  if (auth.status === 'out') return <Login onDone={check} />;
  return <Shell today={auth.today} onSignOut={() => void api('/api/auth/logout', { method: 'POST' }).catch(() => undefined).finally(() => setAuth({ status: 'out' }))} />;
}
