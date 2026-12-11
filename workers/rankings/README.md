# Rankings Worker

Stores manager-owned Game, Movie, and TV submissions plus manager-scoped manual order, Elo, comparisons, exclusions, and snapshots. It also stores private Draft List sheets and ordered items for each manager, including the default Fantasy Critic and Fantasy Office sheets. MCU catalog content remains in the validated `data/rankings.json` snapshot.

Adding a Game, Movie, or TV item saves a snapshot of the existing active calculated rankings, inserts the new item at the requested position in that calculated order, and normalizes all active Elo ratings with comparison counters and history reset. Manual order retains its existing placement behavior. These writes share one transactional revision claim; failed or stale additions cannot leave a partial snapshot or normalization. The first item starts at the base rating without creating an empty snapshot. Archived items and other managers or ranking types are untouched.

Writes require a signed manager access token and use a revision number plus a transactional revision claim to reject stale or simultaneous updates. Normal login credentials are revalidated through the existing Manager Portal before tokens are issued; legacy site sessions can use the origin-restricted bootstrap route only until the configured cutoff. Dev and production intentionally share the production Worker and D1 database so tests exercise functionality and UI without creating divergent ranking data.

The generated migrations are idempotent. `0002_import_legacy.sql` intentionally preserves Manager 6 item IDs and excludes Manager 8's Game history because that manager has no owned Game set.

## Deploying schema changes

Draft List image positioning requires `0021_draft_image_positions.sql` before deploying the updated Rankings Worker. Existing images default to centered (50%, 50%); positions are manager-scoped and preserved by edits that omit them. The frontend controls require this Worker rollout to retain positions after reload.

Apply D1 migrations before deploying a Worker version that depends on them:

```powershell
npx wrangler d1 migrations apply rankings --remote --config workers\rankings\wrangler.toml
npx wrangler deploy --config workers\rankings\wrangler.toml
```

### League results visibility

Admin Account Settings includes independent results visibility controls for World
Cup, Formula 1, Fantasy Critic, and Fantasy Office seasons with results pages.
Settings are shared within each site channel (`dev` or `main`), preserve existing
public visibility until changed, and use revision checks to reject stale saves.
Admins can always view hidden results. This controls display in the site, not
access to the underlying public league data feeds.

Before using these controls, apply migration
`workers/rankings/migrations/0022_league_results_visibility.sql` and deploy the
Rankings Worker. The Deploy Rankings Worker workflow on `dev` can apply pending
migrations and deploy. No remote migration or Worker deployment is performed by
pushing the frontend change alone.

To deploy only the league results settings schema without applying other pending
migrations, run:

```bash
gh workflow run deploy-rankings-worker.yml --ref dev -f apply_migrations=false -f apply_league_results=true
```

This creates only an empty table and primary-key index; it does not scan or
rewrite existing league data. Verification uses a bounded number of indexed
settings reads. No scheduled job or additional recurring writes are introduced.
