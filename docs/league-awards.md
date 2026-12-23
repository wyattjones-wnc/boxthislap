# League trophies

Trophy definitions live in `modules/siteConfig.js`. Add each supplied transparent
image under `assets/awards` and match its definition to the league's draft name.
Awards belong to the saved **Winner Manager ID** on a completed portal draft;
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
record stores trophy flags using `<league-id>-awards` keys. No migration or
backfill is required. Deploy the updated Rankings Worker before saving trophy
visibility. Its manual deployment workflow is `deploy-rankings-worker.yml` with
all migration inputs set to false; deployment requires separate authorization.
The frontend push follows the normal dev Pages workflow.

Focused checks:

```sh
node --test modules/leagueAwardVisibility.test.mjs workers/rankings/test/league-results.test.mjs
npx vitest run src/features/competition/LeagueResultsVisibility.test.tsx
```
