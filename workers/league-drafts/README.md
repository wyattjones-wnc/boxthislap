# 2027 league drafts on dev

This service owns the 2027 Fantasy Office and World Cup asynchronous drafts. The site has Draft overview, Active drafting, and admin-only Manage pages for each league, plus a League Drafts card in Manager Hub. Earlier leagues keep their existing data and workflow.

The shipped configuration names the Worker `box-this-lap-league-drafts-dev`, uses the `dev` data namespace, and links notifications to `/boxthislap/dev/`. Production frontend pages do not connect to the dev draft service. No drafts are created automatically.

New drafts and saved setups include one sub pick per manager after the configured regular rounds. The sub round continues the same snake order (four or more managers) or repeating seed order. Sub picks reserve their options like regular picks and are labelled in the schedule, rosters, confirmations, and turn notifications. The draft completes only after the sub round. Existing started drafts retain their persisted schedule; no remote backfill or migration is performed.

## State and authentication

`league_drafts_state` is a new, prefixed table in the existing Formula One D1 database. It does not change Formula One or Fantasy Office tables. Migration history is isolated as `league_drafts_dev_migrations`.

Each draft is a bounded JSON aggregate containing its configuration, scheduled turns, picks, retry receipts, notification preferences, audit history, and outbox. A conditional single-row update checks revision and prior state and saves the entire aggregate atomically. There is no independently editable Taken flag: ownership is derived from accepted picks. This is intentionally simpler than normalized cross-table transactions for small manager leagues. Limits are 16 participants, 24 regular rounds plus one sub round, and 500 manually configured options per draft. The centrally refreshed TMDB catalog is added separately.

The Rankings service verifies manager access tokens and supplies active manager accounts. Admin ID is configured server-side, initially `6`. Private Draft Lists and 2026 rosters are separate services and are not modified by these drafts.

## Local checks

From the repository root:

```bash
npm run test:league-drafts
npm run check:league-drafts
npx vitest run src/features/competition/LeagueDrafts src/features/competition/leagueYears.test.tsx src/app/routes.test.ts
npm run check:types
npm run build
```

Backend tests use Node 22's SQLite engine with a D1-shaped adapter to exercise the actual migration and conditional-update SQL, as well as authenticated requests. They do not use remote league data.

For a local backend with the real manager authentication service:

```bash
npx wrangler d1 migrations apply formula-one --local --config workers/league-drafts/wrangler.toml
npm run dev:league-drafts
```

Run the frontend in another terminal:

```bash
VITE_LEAGUE_DRAFTS_ENDPOINT=http://127.0.0.1:8787 npx vite --host 127.0.0.1 --port 8000
```

Port 8000 matches the existing authentication service's allowed local origins. Wrangler needs authorized Cloudflare access for the remote authentication binding. Draft state remains local. Do not set `DRAFT_PUSH_SECRET` locally unless deliberately testing real browser delivery. Local draft picks do not need push configured.

## Hosted dev rollout

Publishing requires explicit authorization under `AGENTS.md`. The dev rollout is authorized. The isolated schema migration was applied on 2026-10-09; deployment results are recorded with the release.

1. Apply only this service's migration history:

   ```bash
   npx wrangler d1 migrations apply formula-one --remote --config workers/league-drafts/wrangler.toml
   ```

2. If browser alerts are being tested, provision the same newly generated `DRAFT_PUSH_SECRET` in both Workers through secure secret input:

   ```bash
   npx wrangler secret put DRAFT_PUSH_SECRET --config workers/league-drafts/wrangler.toml
   npx wrangler secret put DRAFT_PUSH_SECRET --config workers/footy-push/wrangler.toml
   ```

   Do not put its value in the frontend, repository, documentation, or logs. Existing Footy push VAPID keys and authentication secret remain in that Worker.

3. Deploy the backward-compatible Footy push extension, then the new draft Worker:

   ```bash
   npx wrangler deploy --config workers/footy-push/wrangler.toml
   npx wrangler deploy --config workers/league-drafts/wrangler.toml
   ```

4. Publish the frontend through the existing `dev` branch Pages workflow, following the repository's version bump and integration instructions. Do not publish `main`.
5. Verify the draft Worker `/health`. It should report `environment: dev`; `pushConfigured` confirms that the sender has its service binding and secret. Complete an actual opt-in browser test to verify the recipient Worker and VAPID delivery as well.

Core drafting and automatic Manager Hub alerts work without the push secret. Browser delivery requires the push extension and matching secret on both Workers. Migration or Worker deployment alone does not update the website.

## Manual dev test walkthrough

1. Open Leagues on dev. In 2026 it must initially show 2026. Select **2027 (Upcoming)** explicitly and open either league.
2. Signed out, open Draft and confirm the login prompt. Signing in from that action should return to the same draft page.
3. As admin, open Manage. Create a draft with four managers, choose two rounds, adjust the seeds, and use **Fill with sample test options** or enter distinct options one per line.
4. Save setup and inspect the schedule preview. Publish, subscribe from Draft or Manager Hub, and then start with the explicit confirmation.
5. On Manage, use **Test select** and **Confirm test pick** to simulate the current manager. This action is server-restricted to dev administrators and is labelled in selections and audit history. It does not change your logged-in identity.
6. Open Active → Resource in another browser or tab. Picks must acquire a Taken by label, and selecting them again must be disabled. The submitting view updates immediately; other views refresh within about ten seconds or on focus. Same-browser invalidation accelerates updates across tabs.
7. Run through the fourth and fifth picks and confirm that the last seed gets consecutive turns at the snake boundary. Run through all eight regular picks, then confirm each manager gets one labelled sub pick before the draft completes after twelve picks.
8. Before completing another test draft, pause and confirm picks are blocked; undo with a reason, confirm the option becomes available and the draft stays paused, then resume explicitly.
9. Test an ordinary participant account: only its current turn can submit. A nonparticipant can observe but cannot select. An unsubscribed participant can still draft. Manage must be hidden and rejected for non-admins.
10. Subscribe in the banner, verify the same device-alert setting in Manager Hub, and unsubscribe there; Hub alerts must remain visible. The single Enable device alerts action requests browser permission, registers this device, and enables account push preferences together. With the browser closed, verify a turn alert deep-links to the correct draft on dev. Turning draft alerts off must preserve Footy/Formula One subscriptions. Switch account or sign out and verify the previous manager's draft alerts are suppressed.
11. Repeat with three managers and confirm the seed order repeats every round. Repeat in the other 2027 league. Revisit older leagues and private Draft Lists to confirm their behavior.

Use visibly named test drafts and sample options. Admin test selections are real writes within the dev draft namespace, not scoring updates. Cancellation retains picks and ownership for audit; create another draft for a clean run.

### Prelaunch Fantasy Office test reset

The initial picks-only reset in `scripts/league-drafts/reset-fantasy-office-dev-test.sql` returned dev draft `613474b4-5701-402c-83e6-92ca258d847d` from revision 74 to setup at revision 75. The user then requested a completely fresh start, including removal of managers and draft order. After saving a local backup, `scripts/league-drafts/remove-fantasy-office-dev-test.sql` removed revision 76 after an automatic movie-resource refresh. Verification confirmed no remaining Fantasy Office 2027 dev drafts. Begin at **Manage → Create draft** and configure managers, order, and rounds from scratch. The shared movie catalog remains available for new drafts. These scripts are one-time guarded maintenance operations, not APIs or migrations; reruns cannot affect a new draft. Earlier rosters and scores were untouched.

## Completed Fantasy Office seasons

With `FANTASY_OFFICE_HANDOFF_ENABLED=true`, the last 2027 Fantasy Office pick saves completion and prepares the season in one conditional D1 transaction. It creates the season, bulk-inserts all regular picks and Subs with stable draft/pick IDs, preserves reviewed source links, copies 2026 award and category point rules, and writes one audit row. Subs begin in reserve and the existing automatic substitute rule applies. Nominations, announcement dates, metrics, and completed scores are not copied. The current rule set is 15 award rules plus 180 category rules; the roster is bounded to 16 managers × (24 regular picks + 1 Sub), and the handoff uses six SQL statements in one batch plus an indexed season lookup. No schema change, remote backfill, extra cron, or extra polling is required. Other years remain unchanged.

The Draft, Movies, Results, Awards, and Manage tabs then use the shared Fantasy Office season views and the year-scoped API. Active retains draft history. A prepared draft cannot be undone or have source associations rewritten through the draft API: roster eligibility, movie titles, metrics, and sources are managed through the league's Manage page. An existing season is never replaced, and a failed or stale final pick cannot leave a partial roster. Drafts completed before this feature can use the admin-only **Prepare league** action on Manage.

The League Drafts deployment remains automatic on matching `dev` pushes. Deploy the updated Fantasy Office Worker separately through its existing workflow, with migrations and the 2026 award import disabled, to enable multi-season collection and support up to 24 regular picks. This does not promote the site to main.

## Notification delivery

Participants automatically get draft start, current turn, pause/resume, cancellation, and completion events in Manager Hub. Existing drafts also show a current-turn alert without needing to recreate the draft. Subscribing controls device push only. Account push preferences are shared between Active and Hub; browser capability is per device. Active uses a compact turn banner and one device-alert control. Turn off device alerts disables draft push preferences while retaining automatic Hub alerts and unrelated Footy/Formula One subscriptions.

The retry cron runs 96 times daily and reads at most 200 indexed dev draft rows per run (19,200 rows/day at the retention limit; initially zero draft rows). It writes only when delivery state changes. The schema migration created an empty table and index without rewriting existing league data.

The outbox is saved with each accepted change, dispatched after commit, and retried every 15 minutes. Obsolete turn events are suppressed before retry. The shared Footy push service accepts draft events only with the shared secret, limits recipients to the specified manager and environment, merges pending alerts, and deduplicates per device/event. Delivery is best-effort: KV and Web Push are not an exactly-once queue. Notification failures never roll back picks.

The service worker retains the currently signed-in manager ID in its own scope and suppresses mismatched draft alerts after account changes, including while the page is closed. Footy and Formula One alerts retain their existing behavior.

## Current limits and follow-up work

- The two league names and year are supported; real eligible resources, scoring rules, and roster categories are not inferred.
- Multiple independent drafts per league are supported. Custom names and resource matches share normalized duplicate checks. Resource entries may include release dates (unknown dates remain TBA), editable on Manage without changing turn order. Option availability is scoped to each draft; shared pools across drafts are a later extension.
- Resources are managed lists on the website. Import/export and live writeback to external spreadsheets are not included.
- No deadlines, automatic skipping, preference queues, trades, or email delivery.
- Draft configuration is editable before initiation and locked afterward. Available recovery actions are pause, resume, latest-pick undo, and cancellation; there is no destructive reset/delete.
- The aggregate design is intended for small leagues, not hundreds of concurrent participants. Split normalized history/outbox tables if volume requires it.
- Listing and notification retries inspect the most recent 200 drafts in the environment. Review retention/archival before exceeding that operational limit.
- Production drafting must be configured separately. Do not rename the dev service or point production at its namespace as a shortcut.

## Draft overview and Active drafting

Draft is the first league tab: it shows the open-draft banner and each participating manager’s round-by-round choices. Participating managers can follow **Go to drafting** to Active. Active stays visible while any draft is active or paused, then hides after completion/cancellation. Direct links to ended drafts show a link back to the overview.

Active has Pick and Resource tabs. Pick accepts any nonempty name (up to 200 characters), shows matching resource suggestions as you type, and confirms before submitting. Exact normalized resource matches claim that resource entry; unlisted names are recorded directly without being added to the resource. Names already picked cannot be selected again, including case/spacing/Unicode variants. Retry receipts cover both paths and survive undo.

Resource shows all options, release dates, Taken labels, and per-entry Draft buttons. Dates display as TBA until supplied by the admin. Setup accepts `Movie name | YYYY-MM-DD` per line; Manage → Resource release dates can maintain dates after start without altering picks or schedule. Resources are optional; publish/start no longer require enough resource entries for every turn. Existing draft data needs no migration or reset.

## Automatic 2027 movie resource

Fantasy Office uses stable TMDB movie IDs to track title and date changes. The resource contains **movies that have not released anywhere yet**, with a known first US/Canada release in 2027. All release types count, including premieres, theatrical, streaming, physical, and TV movies. An already-released Japanese film is excluded even when its North American release is in 2027. An upcoming Japanese debut in 2027 qualifies when its North American release is also in 2027; the displayed date is the earliest US/Canada date. If no North American date is announced, an upcoming worldwide debut in 2027 appears as TBA. A known North American date outside 2027 excludes it. A later video release never replaces an earlier first release. US/Canada is the domestic market used here; Mexico is not included.

Discovery checks US, Canada, and worldwide 2027 releases, then verifies country release histories. Availability is checked again in the browser and when submitting a resource ID, so a film drops out on its first worldwide release day even between nightly refreshes. Existing picks remain intact. Unlisted names can still be submitted and flagged for admin review. Coverage depends on TMDB records. Policy changes start a fresh job while retaining the last publication until completion.

The deployment workflow reads `TMDB_READ_ACCESS_TOKEN` (preferred) or `TMDB_API_KEY` from GitHub repository secrets and installs the credential as a Worker secret. No credential enters frontend files, logs, or catalog data. The official logo and required disclaimer appear in the drafting card's **Movie data and credits** disclosure. The date there is the last complete refresh. TMDB popularity is collected from the same detail responses without additional requests, displayed as a compact **Rank** within the full eligible movie resource, with #1 first by default in Pick and Resource. Ranking uses the full precision of the score; equal scores share a rank. Search filters and Taken status do not renumber the ranks. Missing scores display an em dash and sort last in both directions; zero remains a valid score. Popularity measures interest, not reviews or quality. A metrics-version upgrade refreshes the existing catalog once, with the same bounded job and no database migration.

The empty `league_drafts_movie_resource` table is created by `0002_movie_resource.sql`; it adds no index or migration to existing tables. Deployment runs that idempotent statement directly rather than applying unrelated pending migrations. One row stores the dev/2027 publication and an in-progress checkpoint. New drafts inherit the current catalog. Daily refresh starts at **09:00 UTC**; five-minute cron ticks continue bounded batches until finished. Initial installation starts a refresh immediately. A five-minute lease prevents concurrent cron/manual jobs from replacing each other's checkpoints. An incomplete, empty discovery, oversized, or failed fetch keeps the last published catalog, and the next tick retries from its checkpoint. Finished/cancelled drafts remain historical records.

Existing manual choices are retained in draft state and pick history; unverified choices are hidden from the automatic resource and unlinked picks are flagged for review. Unambiguous name/previous-name matches are adopted without changing pick IDs, turn order, pick history, retry receipts, or notifications. Renames update the resource and roster display while original submitted names remain in pick history. Old working titles remain searchable and resolve to the same claim. Manual release-date corrections survive subsequent refreshes. Films moved outside 2027 leave the available feed; picked entries remain marked taken. Duplicate titles with different TMDB IDs remain different movies.

Use Manage → Resource release dates to search for a title and correct a date. Only changed fields are submitted, so a correction does not freeze the dates of every other title. Setup's manual-options field excludes centrally maintained entries.

### Bounded usage review

The new cron adds **288 small invocations/day**; idle ticks perform one keyed insert-ignore and one keyed row read, without calling TMDB. Active ticks fetch at most **32 TMDB responses** and a handful of keyed D1 operations. This is below the Workers Free 50 external subrequests/invocation limit, with no KV, extra browser polling, or per-movie D1 rows. At the discovery ceiling (500 pages per scope / up to 30,000 discovered IDs), a refresh uses at most about 1,126 provider batches plus up to 201 draft-sync batches; existing previously-known IDs can add detail batches within the 1.5 MB combined checkpoint/publication budget. No provider page is silently dropped: exceeding TMDB's page ceiling or the storage budget fails visibly and retains the last good publication.

Draft synchronization uses the existing season index, touches only dev/2027 Fantasy Office drafts, and performs at most one aggregate compare-and-swap per invocation, with a hard operational ceiling of 200 drafts. Normal use is a handful of drafts. Even a full bounded run is thousands of keyed reads and roughly 3,500 row updates, rather than a library-wide D1 scan/rewrite. The initial schema statement creates an empty table; no older league rows are rewritten. The recurring request estimate is less than 0.3% of the 100,000/day Workers Free request allowance; keyed catalog operations are a small fraction of the 5 million D1 reads/day and 100,000 writes/day allowances. These comparisons do not assert current account-wide headroom, which is not known here. Job serialization, per-tick limits, and the row/draft ceilings cap this feature's contribution. Bootstrap uses the same job through GitHub Actions and D1's authenticated API; it does not create another data pipeline or run a broad database migration.

For a first fill or a resumed checkpoint after a credential correction, dispatch the existing Worker deployment with `refresh_movies=true`:

```bash
gh workflow run deploy-league-drafts-worker.yml --ref dev -f refresh_movies=true
```

The scheduled refresh lives in the dev Worker, so it runs without promoting a new GitHub schedule to `main`. The workflow reports only batch phase/counts, not movie payloads or secrets. Public read-only status is available at `/api/movie-resource` (`updatedAt`, movie count, refresh/delay flags, and next run); provider errors and credentials are not exposed.

## Unlisted pick review

Managers may draft any name immediately. Picks outside the resource carry `needsReview`; legacy `custom-` picks without an explicit flag are inferred as pending. Draft/turn progression does not wait for review. Administrators see a review count in Manager Hub independently of notification subscription, and a **Pick review** queue on the league's Manage page.

Review opens a contained dialog. Fantasy Office accepts a TMDB movie ID or movie URL plus optional Letterboxd, Rotten Tomatoes, and Box Office Mojo links. A valid source link can be stored even if the movie has no TMDB record yet. World Cup uses a resource option or an HTTPS reference link. TMDB IDs are resolved server-side (using a cached resource entry when available), and source URL schemes/domains are validated. The admin-only `associate-pick` action atomically rekeys an unclaimed resource to the original pick ID, records source links/reviewer/time, and clears the flag. The submitted name, retry receipt, manager, pick number, and turn order remain unchanged. Duplicate ownership is rejected rather than silently reassigning another manager's selection. Correcting a mistaken association frees the previous movie. Associations follow stable IDs, so different movies with identical titles remain distinct. Original entered names remain aliases through nightly refreshes. Reviewed links can be edited later; no 2026 scoring records are changed.

### Manager Hub Draft List connection

On dev, the movie table's filter icon reveals **Save to Draft List**. This opt-in view adds a Save column; normal Pick/Resource remains compact. Saving uses the manager's existing authenticated Rankings Draft List API and the built-in `fantasy-office` sheet. It appends the movie name, first North American date (or TBA), and canonical TMDB data URL. Stable TMDB identity prevents duplicate saves after title changes. An exact-name manual entry with no existing data URL is linked in place, preserving its notes, date corrections, flags, and personal order. Other source links and distinct TMDB identities are not overwritten. Revision conflicts reload once and detect a save from another session.

The linked Fantasy Office Draft List offers Browse movies, current release date, live popularity rank, and Taken/turn status. A participating manager can confirm a pick directly there on their turn, using the same server-enforced revision, stable option ID, retry receipt, and shared confirmation dialog as drafting. It supports choosing among multiple 2027 drafts. Personal ordering is distinct from the displayed popularity rank. No movie is drafted merely by saving it, and live availability does not rewrite personal archive/drafted/unavailable flags. Fantasy Critic and earlier league workflows are unchanged.

This uses existing columns and requires no migration or Worker API change. Saving normally performs two bounded owner-list reads (one cached UI lookup, one fresh revision lookup) and one existing item mutation; concurrent conflicts add at most one reload/retry. Linking a manual entry uses the existing bounded edit path. The open Fantasy Office Draft List shares one cached league query, at the existing live-draft interval, across all cards; there is no per-card request or background polling once the page is left. Metadata refresh uses the existing movie publication, without additional TMDB requests. Draft List cards load lazily to preserve the mobile entry bundle budget.
