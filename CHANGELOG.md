# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- Briefing page: a headline for the week, measures against the 8-week average with trends, a ranked "Needs your attention" list, and developer-days by kind of work and by initiative.
- Attention signals: unreviewed pull requests, stale open work, dated work forecast to slip, overloaded queues, quiet weeks, weekend work, review concentration and unplanned bug share.
- Capacity allocation: each working day is attributed to the pull requests in flight and the reviews given.
- Executive report: highlights, comparison with the previous period, charts per week, investment by initiative, roadmap outlook and current risks. The Markdown and CSV exports carry the same sections.
- Roadmap: progress, forecast finish, slow-case finish and days of slip or margin per milestone and epic.

### Changed
- Expected finish is now a queue forecast from each developer's 8-week pace. Target dates and milestone due dates are commitments the forecast is compared with, not the forecast itself.
- Utilization counts days with a pull request in flight, not only days with an event.
- `/api/weeks`, `/api/reports` and `/api/roadmap` responses have new fields; `expectedFinish.source` and roadmap `bars` are gone.
- Printing a report uses the light theme.

## [0.1.0] - 2026-12-03

### Added
- Weekly developer view (`GET /api/weeks`): last-week finished work, this-week plan (features, bugs, chores), expected finish with source and confidence, and a Flow Fingerprint.
- Flow metrics per developer-week: throughput, cycle time P50/P85, review load, time to first review, focus, carry-over, unplanned share, utilization. Lines of code and commit counts are never used.
- Teams CRUD (`/api/teams`) with per-member availability percentage.
- Executive utilization reports (`GET /api/reports`) in JSON, CSV and Markdown, with executive summary and manager detail modes.
- Generated roadmap (`GET /api/roadmap`) grouped by milestone, `epic:`/`roadmap:` label, or repo, with a Gantt view.
- Cache-first sync model: `POST /api/sync` (202, coalesced per team, widened follow-up runs) and `GET /api/sync/:runId`. Page loads never call GitHub.
- GitHub GraphQL adapter with bisecting windows, pagination caps, rate limiting and retry, plus a deterministic offline `FixtureSource`.
- Single-user auth: scrypt password hash, hashed server-side sessions, login throttling, CSRF defenses, strict CSP.
- SQLite storage through `node:sqlite` (no native addons).
- React UI built on `@elastio/pursuit-ui`, with Loading, Empty, Error and stale-sync banner states.
- Playwright UI suite with screenshots in `qa/screenshots/`.
- Documentation: `docs/USER-GUIDE.md`, `docs/TUTORIAL.md`.

### Security
- CSV formula-injection guard, Markdown escaping, sanitized download filenames, org/login allowlist regex, `https://github.com/` URL allowlist, token never logged or sent to the browser.

### Fixed
- Server boot: `.env` is loaded from the working directory and repo root, config errors print one line and exit 1 without a stack trace, `APP_PASSWORD_HASH` tolerates pasted banner text, an `APP_PASSWORD_HASH=` prefix and quotes, and `npm start` / `npm run dev` work from the repo root.
- Sync: widened coalesced runs, authored-PR reconciliation, authored links kept on open sync, valid report ranges accepted, UTC date rendering, warning on missing coverage.

### Known limitations
- GitHub exposes current assignees only; historical plans use the assignee snapshot from the last sync.
- Live GitHub behavior and the production `Secure` cookie over HTTPS were not verified offline.
