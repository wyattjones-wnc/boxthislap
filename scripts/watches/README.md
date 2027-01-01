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
