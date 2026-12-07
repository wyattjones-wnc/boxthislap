# Formula 1 data service

This Worker is the D1-backed source of truth for modular Formula 1 data entry. A round fetch checks qualifying, sprint when applicable, and race data; every available session lands in `needs_review`, and approvals remain independent. Weekly scoring is published only after qualifying and race are both approved. Driver of the Day and other subjective or unsupported round facts remain manual.

Qualifying imports use Jolpica for driver/team identities and the official Formula1.com qualifying table for classifications, Q1/Q2/Q3 times, and laps. The official round is discovered by race date (including the previous local day when the UTC start is before noon), then drivers are matched by car number; no round-specific overrides are used. When Jolpica omits a driver profile’s permanent number, imports use the session result’s car number so reserve drivers can still be matched. Disqualifications are stored as `DSQ` / `Disqualified` with no numeric position, while published session times remain available as raw facts. Both source records are retained in result provenance. Missing or mismatched official tables fail the fetch before any database writes. Reopen and fetch an existing approved qualifying session to refresh it, then review and approve it again.

Qualifying imports preserve Q1, Q2, and Q3 times. The review page shows an unadjusted teammate comparison using each driver's last completed qualifying session and an adjusted comparison using the latest session in which both teammates recorded a time. Season summaries keep both measurements visible rather than replacing the raw session times.

The service stores the reusable facts (session positions, points, laps, qualifying times, and manual round facts) and derives podium/pole/progression flags, teammate head-to-heads, adjusted sprint points, and winner comparisons for a selected season. Main and Weekly exports are separate full-season operations; the Apps Script writes them to year-prefixed tabs so another season does not overwrite the prior one.

## Weekly entry rollout

Signed-in managers make native P1, P2, P3, and wildcard choices on the Weekly page. The manager endpoint returns only that manager's entries, together with round deadlines and eligible driver rosters. Admins continue to see every manager and can make corrections from the Manage page.

## Provisioning and migration

1. The `formula-one` D1 database is provisioned and its ID is recorded in `wrangler.toml`.
2. `migrations/0001_initial.sql` is applied locally and remotely.
3. Set `GOOGLE_SHEETS_EXPORT_KEY` as a Worker secret. Deploy `scripts/formula-one-export-webapp.gs`, set its matching script properties, and configure `GOOGLE_SHEETS_EXPORT_ENDPOINT`.
4. Run `node scripts/migrate-formula-one-2026.mjs` to refresh the reviewable payload. Build an idempotent D1 seed with `node scripts/build-formula-one-seed-sql.mjs` when a direct database import is preferable to the authenticated API.
5. Reconcile every imported weekly score against the current workbook before expanding access.
6. Deploy the Worker and configure `FORMULA_ONE_ENDPOINT` for the native Weekly entry UI.

The public `GET /api/seasons/:year/weekly` endpoint exposes scored, completed weekly rounds for the Results standings. Authenticated `GET /api/seasons/:year/weekly/me` exposes only the signed-in manager's entries. Admin reads and Weekly exports include every manager's entries and scores; exports also include season standings and the podium/wildcard scoring reference tables.

The public `GET /api/seasons/:year/calculator` endpoint builds the points-calculator season state directly from approved D1 sessions. It exposes active drivers, completed points, remaining race and sprint rounds, and the standard scoring options without reading the exported Google workbook.

The public `GET /api/seasons/:year/questions/progress` endpoint supplies the React-owned 2026 Questions page. Its season facts include championship totals, the opening-round driver roster, reweighted sprint points, qualifying averages and adjusted/unadjusted teammate gaps, finishing positions, race/sprint winners, podiums, poles, laps, and recorded round facts. Provider standings are requested at the last approved race, cached for five minutes, and used for definitive positions only when their points agree with the approved dataset; result countback provides a fallback. No unapproved session results or manager entries are exposed.

The Questions page uses explicit workbook question mappings, preserves final answers and bet scoring, and excludes questions with no actual bets from In Progress. Driver and constructor aliases are normalized, as are race picks (including Catalunya/Barcelona, Austin/United States, and the rescheduled Bahrain round). Question 16 displays Isack Hadjar in place of the workbook typo without writing back to the sheet. Questions 35/36 appear only for true cases where both drivers finished for the constructors named in the question. Subjective questions and questions requiring a future outcome remain available through All questions and individual selections. Deploy the Worker with the frontend; no D1 migration is required.

`Fetch round` treats approved sheet/manual sessions as reconciliation candidates: provider rows are merged into the imported session, non-participant classifications are retained, and the session returns to review. Sessions already sourced from Jolpica remain unchanged until explicitly reopened.

No cron trigger is configured. Admins explicitly fetch a session and explicitly approve it.

Jolpica schedule and session requests cache successful responses for five minutes to reduce provider quota usage. A session HTTP 429 stops further session requests in that round fetch and reports the provider’s `Retry-After` delay when supplied; it does not imply that results are missing. Wait for the cooldown before fetching again. Qualifying still requires official verification and explicit approval.

## Final question verdicts (2026)

Administrators use **Questions → Review answers** or a question's **Final verdict** action. The contained editor shows each saved manager choice and a score preview; **Save and next** walks through the season. Saved verdicts publish to Questions, yearly Results, and Manager Hub. **Reopen question** removes the native verdict and restores the workbook answer/points. Workbook choices are never overwritten.

Defaults in `modules/formulaOneQuestionRules.js` follow the [2026 prediction form](https://docs.google.com/forms/d/e/1FAIpQLScRTMhTHMH_jtZssZxaok05DDwf34nXs1e9d_GPC76LfKMUrA/viewform): 25 points unless specified, 50 for the champion, podium +10/−5, DNF picks +10, the 60-minus-distance rule, 25/18/12 rounding bands, and safety-car distance bands. Championship-order predictions share 25 points per driver among equally close bettors. That mode requires complete orders in the workbook; absent grid responses cannot be reconstructed. Subjective/bold predictions can be scored per manager, and every mode allows explicit overrides. Blank choices score zero. No verdict is inferred or published from provisional data. Selected-race questions can start with approved race-point facts for admin review; any missing chosen race needs an explicit value or override.

`GET /api/seasons/2026/questions` combines workbook choices with native D1 verdicts and returns yearly standings. `PUT /api/admin/seasons/2026/questions/:number/verdict` requires server-verified admin authentication, the expected revision, and the current question/choices signature. The server rereads the workbook and recomputes scores rather than trusting a browser's point totals. Updates and audit records commit together. Changed workbook choices suspend a saved verdict until it is reviewed again. A tombstone revision prevents stale edits after reopening. Reads keep existing workbook scores for questions without a native verdict.

Rollout: after explicit deployment authorization, run the manual **Deploy Formula One Worker** workflow on `dev` with `apply_question_verdicts=true` once, then false on later deployments. It creates only `0008_question_verdicts.sql` before deploying; it does not execute other pending migrations or data rewrites. The migration creates an empty table and its primary key without scanning existing tables. Each read loads at most the season's roughly 67 verdict rows by the `(year, question_number)` key; each save writes one small verdict row and one audit row, plus their indexes. There are no new scheduled jobs, polling loops, backfills, or paid services. Workbook fetches cache successful responses for 60 seconds. Until the Worker is deployed, the frontend falls back only on a 404 to workbook questions and hides verdict controls; other service errors stay visible. No schema migration or deployment is performed merely by pushing this feature.
