# Development Utilization: User Guide

## What you get
- **Briefing**: one sentence on the team's week, what needs your attention, where the time went, and for each developer what they finished and what is queued with a forecast date.
- **Roadmap**: milestones and epics with progress, a forecast finish and the gap to the due date.
- **Reports**: an executive report for a date range with highlights, a comparison with the period before, investment by initiative and the roadmap outlook. Export as CSV or Markdown, or print.
- **Teams**: named groups of developers, each with an availability percentage.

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

**Read the briefing.** Pick a team. The headline compares last week with the 8-week average. Each measure shows the same comparison and a 9-week trend.

**Needs your attention** lists, most urgent first:
- a pull request with no review after 2 working days
- open work with no activity for 14 days
- dated work that is forecast to miss its target date or milestone
- a developer with 3 or more weeks of work queued
- a week with no GitHub activity, weekend work in 2 of the last 4 weeks, one person giving half or more of the reviews, or 30% or more unplanned bug fixing

**Where last week went** splits developer-days by features, bugs, chores and code review, and by milestone or epic. Work with neither shows as "No initiative".

**Up next** is each developer's queue, in order: in progress first, then priority label, then oldest. Dates come from the queue: the third item finishes after three items' worth of time at that developer's 8-week pace. The second date is the slow-week case. An item with a Projects target date or a milestone due date shows On track, At risk (the slow case passes the date) or Off track (the likely date passes it, or the date is already gone). Open a developer for the full queue, last week's items and an 8-week history.

**Read the roadmap.** Initiatives are milestones, then `epic:` or `roadmap:` labels. An initiative finishes when its last open item does. The bar runs to the likely finish, the pale part to the slow case, the diamond is the due date. Open work that nobody on the team owns is Unscheduled. Work with no milestone or epic is listed by repository under "Outside any initiative".

**Run a report.** Choose Reports, select a team and a period (4, 8 or 12 weeks, or any range up to 2 years). The report compares with the equal period before it when that period is synced; Sync now fetches it. Toggle Manager detail for per-developer rows. Export with CSV or Markdown, or print the page.

## Reading the numbers
- Weeks run Monday to Sunday, UTC.
- A working day is active when the developer has a pull request in flight (opened, not yet merged, for up to 14 days), closes an issue or gives a review. Utilization = active days / (working days x availability). Weekend activity shows a marker and is not counted.
- An active day is split evenly across the developer's pull requests in flight. Each review takes a quarter of the day, up to half.
- Pace = items finished per week over the last 8 weeks. With under 3 finished items the team average is used and the forecast is marked rough.
- Developers with design or on-call work can look under-used. Adjust availability.
- Warnings in the banner name logins whose data failed to sync. A "truncated" notice means a week had over 1000 search results.

## Troubleshooting
| Symptom | Fix |
|---|---|
| Stale banner never clears | Check the sync warnings; verify `GITHUB_TOKEN` scope and `GITHUB_ORGS`. |
| Server will not start | Read the config error; `APP_PASSWORD_HASH` must come from `npm run hash-password`. |
| Login throttled | Wait a minute (5 attempts/min per IP). |
| Empty week view | Run a sync; the cache starts empty in GitHub mode. |
