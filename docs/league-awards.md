# League trophies

Trophy definitions live in `modules/siteConfig.js`. Add each supplied transparent
image under `assets/awards` and match its definition to the league's draft name.
League metadata lives in the existing Rankings D1 database,
managed in **Account Settings → League results → League details**. Awards belong
to the saved **Winner Manager ID** on a completed league record;
current standings do not publish a provisional winner. Before a winner is saved,
administrators can preview the enabled Fantasy Critic trophy in its results-page
banner, labeled **Winner pending**. This preview is never shown to other viewers
or added to a manager's earned awards.

Administrators control publication in **Account Settings → League results**.
The year selector filters the controls while preserving unsaved edits for other
years. Results and winners/trophies each offer **Everyone**, **Admin only**, and
**Hidden**. A trophy is shown only when the viewer can also see its league results.
Hidden content stays hidden for administrators too. Existing boolean result
settings retain their former behavior: false means admin-only. New selections
store explicit audience modes. Existing trophies before
2026 remain visible by default; 2026 trophies require explicit publication.

The Rankings Worker's existing channel-scoped, revision-protected visibility
record stores trophy flags using `<league-id>-awards` keys. Metadata lives in the
separate `league_records` table described below. Both use the existing Rankings
service; the frontend follows the normal dev Pages workflow.

Focused checks:

```sh
node --test modules/leagueAwardVisibility.test.mjs workers/rankings/test/league-results.test.mjs
npx vitest run src/features/competition/LeagueResultsVisibility.test.tsx
```

## League metadata import and editing

`0023_league_records.sql` imports the 12 existing portal league records into a
single dev-scoped row in the existing Rankings database. It preserves every
source field, including historic winners, draft and league completion, due dates,
workflow targets, and image filenames. Unknown winners and images stay blank.
A repeated import never overwrites administrator edits. `0024_promote_league_records.sql` initializes the main row from the current saved
dev records once. Reruns preserve production edits; dev and main remain isolated.

Administrators can edit completion, winner, winning entry, trophy image, and due
date using the same year filter as visibility. Each save checks the revision;
conflicting edits remain available until the administrator explicitly reloads.
Known artwork is selected from existing assets. Saved image metadata extends the
award definitions, so an existing league can receive its trophy when its artwork
and winner are known. A winner is never inferred from current standings.

Both sites’ results, awards, and Manager Hub workflows read `/api/league-records`
for their own channel instead of the portal league Sheet. Manager authentication, source scores,
rosters, logs, and 2027 asynchronous draft state are unchanged. Saving metadata
updates the open page through the shared compatibility bridge; no polling or
scheduled synchronization is added.

Rollout uses `deploy-rankings-worker.yml` with `apply_league_records=true` and all
other migration inputs false. Only the new table and one dev row are created;
there are no broad scans or index rebuilds, and no existing score rows are rewritten. Normal
reads and saves use the channel primary key and touch one small metadata row.
The initial JSON payload contains about 4 KB of public metadata. Do not run all
pending Rankings migrations for this rollout.

Checks:

```sh
node workers/rankings/test/league-records.test.mjs
npx vitest run src/features/competition/LeagueRecordsSettings.test.tsx src/features/competition/leagueRecords.test.ts
```

## Production promotion

Both channels support the administrator editor with the same authorization and
revision checks. Production uses `channel=main`, dev uses `channel=dev`; saving
one does not change the other. Main uses a new channel-specific metadata cache,
so cached Sheet records cannot retain a pending winner after the handoff.

Run `deploy-rankings-worker.yml` on dev with `promote_league_records=true` and
all other migration inputs false before promoting the frontend to main. The
one-time SQL reads at most one row by primary key and inserts at most one row
(about 4 KB), without changing scores, visibility settings, or schedules. It
copies the current saved metadata, including Sean’s 2026 Fantasy Critic win,
rather than replaying the original import’s blank winner. No additional polling,
resource provisioning, or recurring queries are introduced.

Verify the workflow migration step, `/api/league-records?channel=main`, the live
Fantasy Critic trophy, and the production League details editor after Pages
publishes. A Git merge alone does not promote channel-scoped database records.
