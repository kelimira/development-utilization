import { Pill, PrimaryCta, SectionCard } from '@elastio/pursuit-ui';
import { LOGIN_RE } from '@dev-util/shared';
import type { Team, TeamInput } from '@dev-util/shared';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { api } from '../api';
import { EmptyState } from '../components/States';

type Draft = { id: string | null; name: string; members: { login: string; availabilityPct: number }[] };
const blank: Draft = { id: null, name: '', members: [{ login: '', availabilityPct: 100 }] };

function validate(d: Draft): string | null {
  if (d.name.trim().length === 0 || d.name.trim().length > 80) return 'Enter a team name of 1 to 80 characters.';
  for (const m of d.members) {
    if (!LOGIN_RE.test(m.login)) return `"${m.login}" is not a valid GitHub login.`;
    if (!Number.isInteger(m.availabilityPct) || m.availabilityPct < 1 || m.availabilityPct > 100) return 'Availability must be a whole number from 1 to 100.';
  }
  if (new Set(d.members.map((m) => m.login.toLowerCase())).size !== d.members.length) return 'Each developer can appear once.';
  return null;
}

export function TeamsPage({ teams, onChanged }: { teams: Team[]; onChanged: (selectId?: string) => void }): ReactNode {
  const [draft, setDraft] = useState<Draft | null>(teams.length === 0 ? blank : null);
  const [error, setError] = useState<string | null>(null);

  const save = async (): Promise<void> => {
    if (!draft) return;
    const problem = validate(draft);
    setError(problem);
    if (problem) return;
    const body: TeamInput = { name: draft.name.trim(), members: draft.members.map((m) => ({ login: m.login, availabilityPct: m.availabilityPct })) };
    try {
      const saved = draft.id ? await api<Team>(`/api/teams/${draft.id}`, { method: 'PUT', body }) : await api<Team>('/api/teams', { method: 'POST', body });
      setDraft(null);
      onChanged(saved.id);
    } catch {
      setError('The team could not be saved. Check the values and try again.');
    }
  };

  const remove = async (id: string): Promise<void> => {
    try {
      await api(`/api/teams/${id}`, { method: 'DELETE' });
      onChanged();
    } catch {
      setError('The team could not be deleted.');
    }
  };

  const patch = (i: number, p: Partial<Draft['members'][number]>): void =>
    setDraft((d) => (d ? { ...d, members: d.members.map((m, k) => (k === i ? { ...m, ...p } : m)) } : d));

  return (
    <div className="stack">
      {teams.length === 0 && !draft && <EmptyState title="No teams yet" body="A team is a group of GitHub logins you want to report on together." action="Create a team" onAction={() => setDraft(blank)} />}
      {teams.length > 0 && (
        <SectionCard as="h2" title="Teams" actions={<PrimaryCta size="sm" onClick={() => setDraft(blank)}>New team</PrimaryCta>}>
          <ul className="plain-list" data-testid="team-list">
            {teams.map((t) => (
              <li key={t.id} className="plan-row">
                <span><strong>{t.name}</strong> <Pill size="sm" tone="neutral">{t.members.length} developers</Pill></span>
                <span className="chip-row">
                  <button type="button" className="btn" onClick={() => setDraft({ id: t.id, name: t.name, members: t.members.map((m) => ({ ...m })) })} aria-label={`Edit ${t.name}`}>Edit</button>
                  <button type="button" className="btn btn-danger" onClick={() => window.confirm(`Delete team "${t.name}"?`) && void remove(t.id)} aria-label={`Delete ${t.name}`}>Delete</button>
                </span>
              </li>
            ))}
          </ul>
        </SectionCard>
      )}
      {draft && (
        <div data-testid="team-editor">
        <SectionCard as="h2" title={draft.id ? 'Edit team' : 'New team'}>
          <form className="stack" onSubmit={(e) => (e.preventDefault(), void save())} aria-describedby={error ? 'team-error' : undefined}>
            <label className="field">Team name
              <input value={draft.name} maxLength={80} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </label>
            <fieldset className="stack">
              <legend>Developers</legend>
              {draft.members.map((m, i) => (
                <div key={i} className="member-row">
                  <label className="field">GitHub login
                    <input value={m.login} maxLength={39} onChange={(e) => patch(i, { login: e.target.value.trim() })} />
                  </label>
                  <label className="field">Availability %
                    <input type="number" min={1} max={100} value={m.availabilityPct} onChange={(e) => patch(i, { availabilityPct: Number(e.target.value) })} />
                  </label>
                  <button type="button" className="btn btn-danger" aria-label={`Remove member ${m.login || i + 1}`} onClick={() => setDraft({ ...draft, members: draft.members.filter((_, k) => k !== i) })}>Remove</button>
                </div>
              ))}
              <button type="button" className="btn" onClick={() => setDraft({ ...draft, members: [...draft.members, { login: '', availabilityPct: 100 }] })}>Add developer</button>
            </fieldset>
            {error && <p id="team-error" role="alert" className="error-text">{error}</p>}
            <span className="chip-row">
              <PrimaryCta type="submit" size="sm">Save team</PrimaryCta>
              <button type="button" className="btn" onClick={() => (setDraft(null), setError(null))}>Cancel</button>
            </span>
          </form>
        </SectionCard>
        </div>
      )}
    </div>
  );
}
