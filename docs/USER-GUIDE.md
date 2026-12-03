# Development Utilization: User Guide

## What you get
- **Week view**: for each developer, what finished last week, what is planned this week (features, bugs, chores) and when each item is expected to finish.
- **Teams**: named groups of developers, each with an availability percentage.
- **Reports**: utilization for a date range, for executives. Export as CSV or Markdown, or print.
- **Roadmap**: a Gantt view of planned and completed work.

Metrics describe how work flows. They are not performance ratings.

## Start the app
Offline demo (no GitHub needed):
```sh
npm install && npm run build
DATA_SOURCE=fixture APP_PASSWORD_HASH="$(npm --silent run hash-password | sed -n 's/^APP_PASSWORD_HASH=//p')" npm start
```
`npm run hash-password` asks for a password and prints the hash. Open http://127.0.0.1:3000 and sign in with that password.

Against GitHub: copy `.env.example` to `.env` and set `GITHUB_TOKEN` (read-only), `GITHUB_ORGS` and `APP_PASSWORD_HASH` (single-quote the value: `APP_PASSWORD_HASH='scrypt$...'`), then run `npm start`.

## How-to
**Create a team.** Open Teams, choose New team, enter a name (1-80 characters) and GitHub logins (up to 200). Set availability below 100 for part-time or on-call people.

**Fill the data.** Pages read a local cache. Click **Sync now**, or use the banner that appears when data is stale. Closed weeks stay fresh for 24 hours, the current week and open backlog for 10 minutes. Large teams take a while; progress shows in the banner.

**Read the week view.** Pick a team and a week. The Flow Fingerprint shows the prior week Mon-Fri: ship, review, build or idle. Open a developer for an 8-week history. "Expected finish" always names its source: a Projects target date, a milestone due date, or a statistical forecast (low confidence under 5 samples).

**Run a report.** Choose Reports, select a team and range (up to 2 years). The default is the executive summary (team rows only). Toggle to manager detail for individuals. Export with CSV or Markdown, or print the page.

**Read the roadmap.** Items group by milestone, then `epic:` or `roadmap:` label, then repo. Status is done, on track, at risk (expected finish after milestone due date) or unscheduled.

## Reading the numbers
- Weeks run Monday to Sunday, UTC.
- Utilization = active weekdays / (working days x availability). Weekend activity shows a marker and is not counted.
- Developers with design or on-call work can look under-used. Adjust availability.
- Warnings in the banner name logins whose data failed to sync. A "truncated" notice means a week had over 1000 search results.

## Troubleshooting
| Symptom | Fix |
|---|---|
| Stale banner never clears | Check the sync warnings; verify `GITHUB_TOKEN` scope and `GITHUB_ORGS`. |
| Server will not start | Read the config error; `APP_PASSWORD_HASH` must come from `npm run hash-password`. |
| Login throttled | Wait a minute (5 attempts/min per IP). |
| Empty week view | Run a sync; the cache starts empty in GitHub mode. |
