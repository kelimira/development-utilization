# Development utilization

A self-hosted web app that reads GitHub and tells a development manager what GitHub does not: what needs attention this week, where developer time went by initiative, when each queued item and each milestone is likely to finish, and how the period compares with the one before. It groups developers into teams and produces executive utilization reports and a roadmap.

Metrics describe how work flows (throughput, cycle time, review load, focus, carry-over, unplanned share, utilization). Lines of code and commit counts are never used.

## Run it offline

```sh
npm install
npm run build
DATA_SOURCE=fixture APP_PASSWORD_HASH="$(npm --silent run hash-password | sed -n 's/^APP_PASSWORD_HASH=//p')" npm start
```

Open http://127.0.0.1:3000. Fixture mode seeds 2 teams, 8 developers and 12 weeks of activity at boot with no network access.

## Run it against GitHub

Copy `.env.example` to `.env`, set `GITHUB_TOKEN` (read-only), `GITHUB_ORGS` and `APP_PASSWORD_HASH` (from `npm --silent run hash-password`, single-quoted so `$` is not expanded), then run `npm start` the server. Pages read a SQLite cache. Use **Sync now** (or the stale-data banner) to fill it; page loads never call GitHub.

## Commands

| Command | Purpose |
|---|---|
| `npm test` | server and web unit tests (vitest, no network) |
| `npm run typecheck` | strict TypeScript for all workspaces |
| `npx playwright test -c qa/playwright.config.ts` | UI tests and screenshots in fixture mode (run `npm run build` first) |
| `npm run hash-password` | print an `APP_PASSWORD_HASH` value |

Requires Node 24 or newer (`node:sqlite`, no native addons).

## Notes

- Weeks run Mon-Sun UTC. Weekend activity shows a marker and does not count toward utilization.
- GitHub exposes current assignees only. Historical plans use the assignee snapshot from the last sync.
- Developers with design or on-call work can look under-used. Use the availability percentage on the team to adjust.
- The UI depends on `@elastio/pursuit-ui`, installed from a private repository by commit SHA. CI needs a `GH_PAT` secret with read access. Without access, vendor a tarball from `npm pack` and point the dependency at it.
