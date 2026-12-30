# Fantasy Office data service

This Worker and its D1 database are the source of truth for Fantasy Office 2026 after the legacy Google Sheet import. Public endpoints expose the draft, movie scores, and provisional standings. Authenticated admin endpoints own roster changes, source identities, Award points, audited corrections, and freezes. The Worker cron collects scoring observations automatically; a GitHub Actions updater provides an authenticated manual fallback with `SYNC_SECRET`.

## Provisioning

1. Create the database with `npx wrangler d1 create fantasy-office` and put its ID in `wrangler.toml`. If the account is at its D1 limit, bind an existing shared database instead; all application tables are prefixed `fantasy_office_`, and the binding must set a dedicated `migrations_table` so migration histories remain isolated.
2. Apply `migrations/0001_initial.sql` locally and remotely.
3. Set the Worker secret with `npx wrangler secret put SYNC_SECRET --config workers/fantasy-office/wrangler.toml` for authenticated manual GitHub fallback runs.
4. Add the same value as the repository secret `FANTASY_OFFICE_SYNC_SECRET`.
5. Deploy the Worker, then run `node scripts/import-fantasy-office-2026.mjs --apply` with a valid manager access token in `FANTASY_OFFICE_ADMIN_TOKEN`.
6. Run the updater once. It discovers Letterboxd, Rotten Tomatoes, and Box Office Mojo pages from each movie title and season year, records confidence metadata, and immediately uses the best matches without overwriting administrator-verified sources.
7. Review the discovered matches on the Fantasy Office Manage page and mark correct sources as verified. Edit only incorrect matches.
8. The Worker cron rotates through a subrequest-budgeted group of films every six hours. Keep the GitHub repository variable `FANTASY_OFFICE_AUTOMATION_ENABLED` false unless moving scheduled ownership back to Actions; the workflow remains a manual fallback.

The importer is idempotent. It may be used to preview the sheet repeatedly, but after the initial applied import the Google Sheet is legacy input and D1 owns the roster.

## Updater troubleshooting

Skipped scheduled GitHub runs are expected while the Worker owns automatic updates. Do not enable the Actions schedule alongside the Worker cron. Review the Manage page's automatic update history to diagnose the active collector.

For a limited verification of the fallback on current `dev`, run:

```bash
gh workflow run update-fantasy-office.yml --ref dev -f movie_limit=1
```

To update specific additions without touching the drafted roster, pass `-f movie_ids='ID1,ID2' -f movie_limit=0`. IDs must belong to the selected season; unknown IDs fail before source requests or writes. Selected-ID runs are always partial and do not open or close the whole-season incident issue. At most 50 IDs can be selected per run.

This updates four metrics for the first configured movie. Limited runs do not open or close the whole-season incident issue. A successful limited run confirms only the selected movies; it is not a full-season health check. A whole-season manual run uses `movie_limit=0` and requires the repository's usage review before execution.

The fallback saves discovered sources and observations one movie at a time to keep Worker requests within the D1 subrequest budget. Each movie has its own ingestion ID; writes are not automatically replayed after a timeout because the server may already have applied them. The report artifact preserves completed movie counts and outcomes, and records the failed stage, movie, and API path if a later request fails. Completed runs succeed when only source URLs/release IDs are missing or scores are not published yet. Missing sources remain warnings in the Actions summary and Manage page. Authentication, API/network/save failures, unexpected parser errors, rejected observations, and incomplete runs still fail execution and retain debug responses; successful movies remain saved. Incident reporting uses the same classification: source gaps do not open an execution incident, and a completed whole-season run with only gaps closes a previous incident without claiming every source is available.

## Non-theatrical movies

In Manage, open a movie and check **Non-theatrical — no box office**, then save. These movies earn only ratings and award points. Domestic gross and number-one weekends contribute no points and are excluded from missing-source and health warnings. Both collectors skip Box Office Mojo discovery, gross, and weekend collection for these movies. Previously saved box office values remain stored so unchecking the option restores theatrical handling.

Apply `0004_non_theatrical.sql` before deploying this Worker version. It adds a boolean column defaulting to theatrical for existing movies; there is no data backfill, index creation, or change to scoring for existing unmarked movies. The frontend exposes the checkbox only after the API returns the new setting, so an older Worker cannot silently ignore a user's selection.

Deployment is manual via `.github/workflows/deploy-fantasy-office-worker.yml`. Review pending migrations and obtain deployment approval first. The expected new migration is only `0004_non_theatrical.sql`: one schema change over the current 55-movie roster and a migration-history entry, with no bulk metric updates or full-season sync. Recurring cron frequency and request budget stay unchanged; marked movies require fewer source fetches. Account-wide usage has not been measured as part of this change. If other migrations are pending, review their impact separately before applying them.

### Completed 2025 archive

`data/fantasy-office/2025/` preserves the published draft, movie metrics, and final results. Regenerate the normalized archive and migration with `node scripts/import-fantasy-office-2025.mjs` (local files only). The importer checks all 40 picks and each manager's final total. Movie-detail metrics differ from some published final scores, so `final_score_json` preserves those scores rather than recalculating the completed season from later metrics. The 2026 scoring path is unchanged.

Migration `0005_archive_2025.sql` imports the completed season into the existing season, movie, and metric tables. Apply pending migrations before deploying the updated Worker using the existing **Deploy Fantasy Office Worker** workflow with `apply_migrations` enabled. `/api/seasons/2025` then exposes the same normalized season structure as 2026. The public 2025 pages and Manager Hub use the bundled completed archive, so their availability does not depend on Google Sheets or the timing of that separate deployment.

### Award nominations and winners

The current season's **Awards** tab (immediately left of Settings) records nominations against drafted movie IDs and a shared award catalog. Movie and award inputs filter existing options; free text cannot create an accidental movie or award. Everyone can view nominations, winners, and points. Administrators can add and edit records, import point values, and delete nominations. Entries support category, nominee (for multiple people nominated for the same category/movie), and winner status.

Apply `0006_award_entries.sql` before deploying the updated Worker. This creates empty award identity, season scoring, and nomination tables, plus an index on the new entries table; it does not backfill existing movie scores. Award IDs are generated once and remain unchanged on rename. Names are shared across seasons; nomination and winner point values belong to each season. Future seasons can reuse an existing award ID and configure new point values. API routes accept years 2025–2100; the reusable React awards component accepts a season year. Frozen/completed seasons reject changes.

- Public catalog/entries: `GET /api/seasons/:year/awards`.
- Admin catalog: `POST /api/admin/seasons/:year/award-types`, `PUT /api/admin/seasons/:year/award-types/:id` with `name`, `nominationPoints`, `winnerPoints`.
- Admin nominations: `POST /api/admin/seasons/:year/award-entries`, `PUT /api/admin/seasons/:year/award-entries/:id` with `movieId`, `awardId`, `category`, `nominee`, boolean `winner`; `DELETE` removes an entry. All writes require the existing administrator session and write an audit record.

**Worksheet points:** export an Awards worksheet as CSV with columns `Award ID,Award,Nomination Points,Winner Points`, then use **Award catalog → Import awards CSV**. Blank IDs create new awards (or reuse an existing exact name); keep exported IDs in the sheet when renaming. Export from the catalog to obtain those IDs. All CSV rows are validated before requests start. Rows save sequentially; if a server request fails, earlier saves remain and reimporting resumes safely. The published 2025 Rules source is imported separately as described below; the original 2026 published document exposes only Draft.

Winner points are the **total for a winning entry**, replacing that entry's nomination points. If a worksheet specifies an additional winner bonus, its Winner Points column must contain nomination points plus that bonus. Multiple entries sum by movie; existing manual `award_points` remain a separate correction, shown as **Award correction points** in movie settings. Changing a rule recalculates entries without rewriting movies; inactive main picks do not contribute to standings; from 2026, substitutes count automatically when a main pick is inactive (see Automatic substitutes). The completed 2025 archive retains its exact final scores.

Usage is bounded to the small award catalog and year-filtered entries/rules on season reads; writes touch the edited definition/rule or entry and audit row. No new cron, polling, scans of unrelated tables, or remote backfill is introduced. Deployment remains a separate authorized workflow run with `apply_migrations=true`.

### Published category rules import

The now-published 2025 **rules** tab supplies the reusable scoring definitions (`gid=1203728662`); its **Awards** tab (`gid=1784840580`) contains historical nominations. `data/fantasy-office/awards/rules.csv` preserves the source rules, and `catalog.json` records 14 giver IDs and 178 category IDs. Exact duplicate category rows are normalized. `N/A` remains a disallowed outcome, rather than zero points. The 2026 import contains definitions only; it creates no historical nominations and rewrites no movie scores.

Regenerate locally with `node scripts/build-fantasy-office-awards.mjs`. Keep the committed IDs when changing names. The reviewed `import-2026.sql` adds 14 givers, 14 season defaults, 178 categories, 178 category rules, and one audit row (385 rows before index maintenance). Its data inserts are idempotent and preserve existing values; repeating it appends an audit record. The import does not scan or update existing movies/nominations. Categories/rules are new small tables, and category reads are scoped to the season. There are no new scheduled jobs or network polling.

After migration `0007_award_categories.sql`, dispatch **Deploy Fantasy Office Worker** on `dev` with both `apply_migrations=true` and `import_awards_2026=true`. The workflow applies the reviewed import before deploying. Importing and deployment were authorized in the task; the low-impact estimate above is the execution scope. Subsequent deploys should leave `import_awards_2026=false`.

The nomination editor requires a category ID for givers with category rules. It derives points from the selected category, restricts winner-only/nomination-only outcomes, and validates the same rules on the server. Renamed categories retain their entry links. Manually configured flat giver rules remain supported. Category rules are displayed in the catalog and exported with category IDs; the flat CSV importer rejects category rows to avoid silently discarding scoring differences. Administrators can edit organization names and award names/outcome points using the Settings gear in the Awards page header. The Settings view groups awards under expandable organizations; each award has an edit icon, and each organization can add an award. The nomination list uses compact rows with Add/Edit icon buttons. Existing IDs remain unchanged on rename. Disabling an outcome already used by an entry is rejected until that entry is updated.

Award settings API: `POST /api/admin/seasons/:year/award-categories` and `PUT /api/admin/seasons/:year/award-categories/:id` accept `awardId`, `name`, `nominationPoints`, and `winnerPoints`; use `null` for an unavailable outcome. At least one outcome must be available. Awards cannot move organizations, duplicate names within an organization are rejected, and frozen/completed seasons remain locked. Edits are audited and point changes are reflected in standings without rewriting nomination rows. This change requires the updated Worker but no migration or repeat import.

### Announcement dates and nomination identity

The list icon in the Awards header switches between nominations and announcement dates. Nominee and Winner announcements are separate dated rows, sorted by their manually entered calendar date. Past, Today, and Upcoming labels and colors distinguish date state; Entered checkboxes are editable only by administrators. Filters support organization, announcement type, date state, completion, and search. Dates may be in the calendar year after the league season. No dates are invented, scraped, or populated automatically.

Use the + icon in the date view to add a date. Organization-wide dates are the default; an individual award can also have its own dates. Both organization and award editors expose an **Announcement dates** section. Changing a date resets Entered; renaming an organization/award or resaving the same date preserves completion and IDs. Clearing a date hides it from the date list without discarding its identity. The API accepts `POST /api/admin/seasons/:year/award-events` and `PUT /api/admin/seasons/:year/award-events/:id` with `awardId`, optional `categoryId`, `eventType` (`nominee`/`winner`), `eventDate` (`YYYY-MM-DD`), and `completed`. Completion-only PUTs preserve the current date. Public reads include events through `/api/seasons/:year/awards`. All edits are authenticated, audited, and blocked for locked seasons.

Migration `0008_award_announcements.sql` adds the empty event table/indexes and canonical nomination keys. The production preflight found four existing nominations, with no normalized duplicates; the backfill touches only those four rows and builds a small uniqueness index. Expected usage is tens of D1 row/index writes, with no changes to movie metrics or point values, no new polling, no backfill of dates, and no recurring job. Deploy the reviewed migration with `apply_migrations=true` and leave `import_awards_2026=false`.

Nomination identity includes season, drafted movie ID, organization ID, award/category identity, and normalized nominee text. Case and whitespace variants cannot create another copy, and winner status is edited on the existing entry. Different nominees remain allowed in the same category. Existing records are preserved; the frontend checks before submitting, the API normalizes and checks again, and the database index protects concurrent submissions. The movie picker searches movie titles only while retaining the manager as display context. Picker hover/keyboard highlights and input focus rings use readable theme colors.

### Automatic substitutes

From 2026 onward, a manager’s Sub counts automatically whenever at least one of their main picks is inactive. The regular roster is ten picks in 2026; 2027 follows its configured draft size (up to 24). A single Sub fills one slot, even if multiple main picks are inactive. It returns to reserve when every main pick is active. Admins mark delayed main picks Inactive; the Sub activity control is read-only. Activity is derived consistently for draft, movies, and results on reads, without rewriting stored flags, adding database queries, or adding scheduled work. Existing manually activated Subs also follow this rule. The finalized 2025 archive retains its recorded activity. This uses the administrator’s main-pick eligibility decisions; it does not infer release eligibility from external dates.

## 2027 completed-draft handoff

The League Drafts Worker initializes 2027 from the completed draft using the same D1 database and existing season/movie/award-rule tables. Public season reads and authenticated movie and award edits remain year-scoped through this service. Initial scores are provisional until real metrics are collected; the roster and inherited award point rules are ready immediately. Draft history remains in the League Drafts service.

The existing six-hour cron selects one bounded movie batch from eligible seasons whose year has begun. Active seasons and years with undrafted comparison movies share this rotation; with two eligible seasons, each gets a run every twelve hours, while one keeps the six-hour cadence. Future seasons are not collected before January 1. The five-movie discovery and fourteen-movie configured-source limits are unchanged, so collection frequency and aggregate source-request budget do not increase. Each run adds one small season-selection query. No new scheduled job or migration is needed. Deploy through `deploy-fantasy-office-worker.yml` with `apply_migrations=false` and `import_awards_2026=false`; deployment needs explicit authorization.

The manual fallback workflow accepts a **Season to update** choice (2026 or 2027); its default remains 2026. Update-history entries are tagged with their season and the Manage page filters the existing bounded recent-run list by year. Older untagged runs retain their original 2026 identity, without a database backfill.

## Undrafted comparison movies

Each existing season has a separate admin-managed comparison list. On the year’s **Manage** page (the Settings icon), enable **Undrafted movies** to switch from drafted editors to comparison-only management. The same diagnostics, issue filters, source verification, corrections and freeze controls apply to either scope. Administrators add comparison movies through the year-scoped TMDB picker here. The 2025 archive has admin-only Manage access too; its drafted records remain read-only. Movies remains a score view, with its existing undrafted filter and award view; adding and editing movie source settings lives only on Manage. Everyone can view the list with the filter enabled. Lists start empty and reject duplicate titles or TMDB identities already in that season. There is no fixed comparison-list size cap.

Comparison movies use the same Box Office Mojo, Letterboxd, Rotten Tomatoes, number-one-weekend collection, and point calculation as drafted movies. Award points remain administrator-entered, as with existing manual award corrections; no new automatic award feed is introduced. Scores start provisional until sources have published values and the collector reaches them. Past-year comparisons use current available metrics, not historical cutoff ratings.

`GET /api/seasons/:year/undrafted-movies` returns public comparison scores. Authenticated admin GET on `/api/admin/seasons/:year/undrafted-movies` includes source-health controls; POST adds a title. The existing year-scoped movie PUT endpoint edits its sources and point controls. Normal season responses, exports, draft picks, standings and substitute eligibility exclude comparison movies. Stored archived final scores remain unchanged. The archived Movies view remains mounted while hidden so switching back preserves its loaded results.

Apply `0009_undrafted_movies.sql` before deploying the Worker. It adds a default-false marker; it does not import films, collect sources, or recalculate official results. Deploy only after explicit approval through `deploy-fantasy-office-worker.yml`, with `import_awards_2026=false` and migration scope checked first.

The six-hour cron and existing five-movie discovery/fourteen-movie configured-source batch budgets remain unchanged. Eligible seasons now rotate across active seasons and past seasons containing comparison movies (never future years). Completed or frozen drafted rosters are excluded from collection. More seasons or movies increase refresh latency rather than source request frequency. The bounded season lookup covers at most the 76 supported years (2025–2100); it reuses the year-leading movie index. Ordinary season reads filter out comparisons; opening the comparison view reads the selected year’s comparison movies and their four metrics, plus the existing year-scoped award records. List reads and response sizes grow with that year’s saved movie count. Adding a movie reads that year's roster, inserts one movie and one audit entry, with no immediate source requests or new history backfill. Current account-wide usage is not assumed to be zero. No Worker deployment or remote migration is implied by pushing frontend code.

### Comparison-list limit removal

The former 50-movie cap has been removed from both validation and the guarded insert. Duplicate protection remains in the insert. Rollout requires only a Worker deployment with `apply_migrations=false` and `import_awards_2026=false`; it performs no data import, backfill or manual sync. Each additional saved movie adds one movie row and one audit row (plus existing index maintenance); TMDB selections still cost one identity lookup. For N saved comparison movies, opening the list reads N movie records and up to 4N metric records, plus year-scoped awards. Scheduled discovery and configured-source batch sizes remain five and fourteen respectively, so adding movies increases refresh latency without raising scheduled source-request frequency. Account-wide quota headroom has not been measured; review usage before bulk additions or full-library updates.

### Year-scoped movie picker

The undrafted add form uses authenticated `GET /api/admin/seasons/:year/movie-search?q=...`. Searches wait for two characters and a 400 ms pause, retrieve only the first 20 TMDB matches, exclude adult results, and cache results in the browser for five minutes. The default `primary_release_year` filter includes all release types. **Search other years** explicitly removes the year restriction for festival/wide-release differences; it does not move the movie out of the selected Fantasy Office season. Provider release dates are shown as returned by TMDB and may differ by territory.

Selecting a movie is required in the UI. POST supplies its TMDB ID; the Worker resolves the identity independently, rejects out-of-year choices unless the broadened search was explicitly enabled, and stores the canonical title, ID, release date and safe poster path. It detects duplicates by title or saved TMDB ID. Legacy title-only API additions remain supported. The source collector uses the selected release year for title matching, while the season's number-one-weekend scoring remains year-scoped as before. Existing records and final scores are not backfilled or rewritten.

Rollout requires `0010_movie_identity.sql` (two nullable/default fields, no new index or data backfill) and a Worker deployment. The canonical workflow installs the existing encrypted repository TMDB read credential on the Fantasy Office Worker; credentials never reach the browser. No TMDB catalog is imported and no cron frequency changes. Each deliberate search costs one bounded TMDB request plus existing admin authentication; each selection save adds one TMDB identity lookup and the existing movie/audit writes. Typing with pauses can issue several requests; the debounce, minimum query length and browser cache reduce that traffic. No account-wide usage baseline is assumed.

### Faster nomination entry

The Nomination dialog supports **Save and add another** for new entries. After a successful save it retains the award and category, clears the movie and nominee, resets Winner to the category’s allowed nomination outcome, and focuses the next movie search. **Save** finishes and closes the dialog. The last successfully added award/category is reused when opening another nomination during the same mounted year view. Failed saves preserve every input; existing duplicate checks apply to each entry. Existing nominee names for the selected movie are offered by the browser from loaded award records. Both drafted and undrafted movies use the same flow and existing single-entry APIs. No automated award source, bulk import, Worker deployment or migration is introduced.

### Award entries for undrafted movies

Open **Movies → Undrafted movies → Awards**, then **Add nomination**. The movie picker lists only that season's comparison movies. Choose an existing award organization/category, enter the nominee where relevant, and mark Winner when applicable. Editing or deleting an entry recalculates that movie's award points and refreshes the comparison table. Manual award correction points remain additive.

The separate awards read uses `GET /api/seasons/:year/awards?undrafted=1`; the response declares `scope: undrafted`. Ordinary awards reads declare `scope: drafted` and exclude comparison entries, including in official exports. Both views use the same year-specific catalog and point rules. The undrafted panel does not edit shared award settings or announcement dates. If a year has no configured point rules, those must be configured before recording structured entries; manual correction points remain available.

Archived/frozen seasons allow creation, editing, and deletion of comparison entries only. Both the existing entry and destination movie must be undrafted when editing a locked season; drafted entries cannot be moved, changed, or deleted through this exception. Shared point rules and official results stay locked. No migration, data backfill, source request, or new scheduled task is needed. The comparison award request is loaded only when its Awards section is opened. Activate through the existing Worker deployment workflow with `apply_migrations=false` and `import_awards_2026=false`, after explicit approval. The UI requires the scoped response before enabling comparison award edits, so an older Worker cannot mix award lists during rollout.

The regular Awards-page Nomination dialog also searches the year's saved undrafted movies, alongside drafted choices. Comparison choices are labelled **Undrafted**. Opening or reopening the dialog refreshes those choices, independently of the page's cached drafted roster. Loading and lookup failures are shown explicitly with retry, rather than as a false “No matches” result. Saving an undrafted choice displays a confirmation; its entry stays in the separate undrafted awards list and its points stay outside official standings. The comparison-only editor retains its own list. This uses the existing public year-scoped movie endpoint and requires no Worker change or deployment.

On the regular **Awards** page, open **Filters → Undrafted movies** to include comparison entries alongside drafted entries. The toggle starts off; Clear filters turns it off again. Included entries use the same award-giver groups, nomination/winner counts, displayed point totals, and movie/category/status/search filters, with **Undrafted** labels instead of a manager. Turning it off also clears a selected comparison-only movie filter. These combined display totals do not change official standings or the default award/export API.

Enabling the toggle loads the existing year-scoped comparison movie and award endpoints, without source-provider calls or a new background job. Loading and retry states are explicit; a failed comparison lookup preserves the drafted list. No Worker deployment, migration, or data rewrite is required.

### Shared movie management

**Manage → Undrafted movies** switches the whole management list and diagnostic counts to undrafted records only. Turn it off for drafted movie settings. The TMDB add form is available only in the undrafted management scope. Global season update history is shown only with drafted settings; per-movie source health remains available for undrafted records. Failed or loading comparison reads do not show guessed editors or fall back to the drafted list. The existing admin-only year-scoped endpoints and cache invalidation handle edits; no Worker deployment or migration is needed.

Movie diagnostics, source controls, and TMDB management now load as an admin-only lazy feature, keeping those controls out of the public Movies view and its initial bundle. Archived 2025 comparisons remain manageable through their own admin-only Manage route, with official archived records read-only. Initialized 2026/2027 seasons use the same component.
