# Watch catalog

The admin-only `#watches` page reads `data/watches.json`, a complete snapshot of The Watch Pages' public catalog, with USD reference prices, images hosted by the source, and links back to each watch. Missing/request-only prices are not treated as zero. Search covers brand, model, and reference; the page displays 48 results at a time.

Refresh from the repository root:

```sh
node scripts/watches/sync.mjs
```

Requires Node 22 and curl. The importer discovers the site's published read-only search configuration, fetches pages sequentially with a delay, and replaces the snapshot atomically only when the unique item count matches the source total. A source format change or a catalog count changing mid-run fails without overwriting the existing snapshot. Review and commit the updated data to publish a refresh. Source images remain external and depend on source availability.

Labels and many-to-many watch assignments are persisted per authenticated admin through the existing Merchandise Worker and rankings D1 database. No browser-local collection is used. Duplicate label names are case-insensitively idempotent. Deleting a label removes its assignments, not watches or other labels. Reimports preserve labels using the source watch ID; assignments to watches no longer listed are retained in storage.

Before using labels on the live site, apply migration `1103_watch_labels.sql` and deploy the Worker using the existing **Deploy Merchandise Worker** workflow (on `dev`), or:

```sh
npx wrangler d1 migrations apply rankings --remote --config workers/merchandise/wrangler.toml
npx wrangler deploy --config workers/merchandise/wrangler.toml
```

Catalog publication through the normal Pages workflow does not deploy this Worker. Until the Worker is updated, catalog browsing still works and label errors are visible. Deployment is a separate release operation.

## Feed galleries

Each feed card supports touch swipes, pointer drags, arrow keys, and previous/next buttons. The watch title remains a link to the source. Extra photos are requested only when the gallery is first used; cover images, prices, search, and labels stay available if the gallery source fails. Single-photo galleries disable navigation after discovery.

`GET /api/watches/gallery/:slug` uses the existing admin authorization. It fetches a fixed The Watch Pages detail URL, extracts only its gallery props, filters photo URLs to the source CDN, and caches successful metadata at the edge for 24 hours. Responses from the source are limited to 2 MiB and a 12-second timeout. Source markup changes surface a retry action without caching the error.

The usage footprint is bounded by galleries explicitly opened: one Merchandise request plus its existing authorization check per browser-cached gallery, with at most one source HTML fetch per edge-cache miss. Gallery loading adds zero D1 reads/writes, zero KV operations, no persistent storage, and no scheduled job or full-catalog backfill. Photos load directly from the source CDN, one selected image at a time. This enhancement needs a Merchandise Worker deployment; it adds no migration.

## Seen progress

The default feed is Unseen. The filter icon reveals Unseen, Seen, and All watches plus search/label controls. “Seen through here” requires a second click, then marks that watch and earlier matching watches across every page. Only the matching subset is affected; labels and galleries remain independent.

Catalog entries have stable, first-observed `sequence` numbers. The importer preserves positions when the source reorders watches, reserves removed positions, and assigns higher positions to newly discovered watches. Keep the existing snapshot when refreshing; deleting it discards the position history. The initial position assignment is a local static-file update, with no external catalog reimport or D1 backfill.

Seen positions are encoded as a compact bitset in one manager-owned D1 row. For the current 27,555 watches the complete bitset is under 4.7 KiB of base64 text. A normal read uses one primary-key lookup; marking through uses one such lookup and one row upsert regardless of how many watches are marked. Concurrent updates use a revision check and union the positions (up to three attempts). A retry is idempotent. New positions remain unseen, including watches imported after the last mark. The payload is capped at 170,000 characters and positions at 1,000,000; no scheduled job, KV storage, existing-table scan, or per-watch cloud writes are added.

Deployment uses the existing Merchandise workflow and applies `1104_watch_seen_state.sql`, which creates one empty table with its primary key. There is no existing-row migration or index build over populated data.
