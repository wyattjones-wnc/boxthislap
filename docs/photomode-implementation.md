# Photomode implementation and activation

## Delivered code

The public header camera opens `#photomode` without login; the footer profile link opens `#profile`. The public profile shows up to six featured, non-spoiler captures. Neither route exposes existing Admin Home or PSN data. The shared header retains normal site artwork. The gallery uses compact controls, justified rows, private-first imports, and the shared contained media dialog.

Browse supports game/tag/orientation/featured filtering, newest/oldest sorting, 36-record cursor pages, and URL restoration. Offscreen rows retain geometry while unmounting image controls; focused rows stay mounted. The viewer loads one display asset at a time, supports keyboard/swipe/zoom, resolves adjacent metadata for cold links outside page one, and respects spoilers before requesting image bytes. Opening pushes one history entry; photo navigation replaces it, and Back/Forward closes/reopens. Rich per-photo social cards remain deferred.

Owner ID defaults to manager 6, verified against signed authentication on every owner API request. Management provides private/public batch publication, featured selection, metadata edits, deletion, and incomplete-upload cleanup. Import converts sequentially in the browser into a 960 px thumbnail and a 2560 px display image without upscaling. Quality starts at WebP 0.75 / 0.86. Browsers without WebP encoding automatically retry JPEG at the same quality settings, with matching MIME types and filenames; transparent pixels use a black background for JPEG. Generated sRGB ICC metadata is removed from both canvas JPEG and WebP exports to match the media API validation. WebP chunk lengths and the VP8X profile flag are updated without modifying encoded pixels. Variants over 300 KB / 2 MB are rejected rather than compressed indefinitely. Sources are limited to 24 MB, 8192 px per edge and 16 million pixels. Embedded source profiles are interpreted during browser decoding, then pixels are converted through an explicit sRGB canvas. Still images with profiles are accepted; animation is rejected by inspecting actual PNG/WebP chunk types instead of searching compressed data for marker strings. Generated exports omit embedded color-profile metadata. A representative owner-photo quality review is still needed before a large import.

Batches allow up to 50 files / 1 GB of source files on every device. The 24 MB per-source and prepared-variant size limits remain unchanged; conversion and uploads are sequential, and the shared storage and usage gate still enforces each reservation. Raising the local selection cap does not raise cloud quotas, and this rollout performs no library import. Image descriptions are optional for both private imports and publication. The client retains prepared variants for retry in the open dialog. Refresh may require reselecting unfinished source files; server records and completed photos survive. A failed upload retains conservative reservations until retry or deletion. Recent active uploads cannot be deleted; interrupted uploads older than 15 minutes can be removed from Incomplete uploads. A late completion checks its original upload timestamp and cannot publish a removed record.

## Storage and safety decisions

Reuse the existing private Image Library R2 bucket under `photomode/<photo-id>/...`, the existing Footy D1 binding, and the existing `account-images-v1` MediaBudget Durable Object. No new bucket, scheduled job, baseline scan, or separate byte counter is needed. Gallery files are isolated from the general `image_files` catalog so an existing public library URL cannot bypass gallery visibility.

The actual shared ledger is stricter than the proposed 5 GB gallery maximum: documented defaults are 512 MB storage, 100,000 reads/month, 2,500 writes/listings/month, and 2,000 R2 operations/day; configured values must be checked before activation. The existing implementation's absolute storage maximum is 4 GB across managed images. This feature does not raise any limit, reset counters, or reinitialize the ledger. A full 5,000-photo import therefore cannot be assumed to fit the currently configured limits.

Both variant byte reservations are atomic and idempotent in the existing ledger. Retries retain storage reservations but count additional writes. Deletion releases only reservations that actually exist and only after deleting the corresponding objects; repeated cleanup cannot subtract unrelated storage. Preparing photos and pending partial objects are never public.

Every media request checks visibility before R2 access and reserves its read against the shared gate. Gallery responses use `private, no-store` and are excluded from the service worker's library-image cache route. No gallery CDN cache is created. This favors immediate origin revocation over read savings; a previously downloaded copy still cannot be recalled. Metadata is session-memory cached in TanStack Query, with no per-view writes, polling, or durable private browser snapshots.

Public media and uploads have separate fail-closed configuration switches. The following shows the initial disabled rollout values; the activation record below documents their subsequent enablement:

```toml
PHOTOMODE_OWNER_ID = "6"
PHOTOMODE_PUBLIC_ENABLED = "false"
PHOTOMODE_UPLOADS_ENABLED = "false"
```

Disabled public listings return empty results before querying D1. Upload and publication require their explicit gates and the existing initialized, enabled shared media budget. The public switch is also the immediate gallery origin kill switch. These controls do not guarantee a $0 account bill; R2 operations, Workers, D1, and Durable Objects have separate usage limits.

## Activation procedure

Implementation and local tests do not authorize production migration, Worker deployment, gate enablement, or bulk import. Follow [deployment instructions](../.agents/deployment.md), which require explicit approval and a usage review before those actions.

1. Inspect the deployed Worker revision, current budget configuration/account usage, and pending D1 migration names using bounded reads. Do not reset the existing budget or treat unknown usage as zero.
2. Review `workers/footy-notes/migrations/0013_photomode.sql`: three empty tables, seven explicit indexes plus primary/unique indexes, and visibility-counter triggers. No existing rows are rewritten or scanned. Ensure the canonical workflow will not unexpectedly apply earlier pending migrations; it applies **all** pending Footy migrations when `apply_migrations=true`.
3. Obtain approval for the exact pending migrations and the Image Library Worker deployment. Use the manual `deploy-image-library-worker.yml` workflow against `dev`, with `deploy_footy=false`; this feature needs no Footy Worker deployment. Keep both gates false for the first deployment.
4. After the approved empty schema and Worker are present, perform a bounded check: one public empty listing, one owner status request, and one unauthorized write. This needs no R2 objects or writes. The owner status request reads the existing Durable Object status.
5. Resolve the public metered-service decision and approve a small pilot before changing either switch. Use the existing configured limits. Start with a handful of owner-selected photos, not a 5,000-image import.

Before deploying, recheck the account's current free quotas and headroom. Historical figures in the design document are context, not live usage evidence.

## Pilot usage estimate

For **N** photos and **T** tags/photo, a successful import requires approximately:

- R2: `2N` object writes, storage equal to the sum of actual variant bytes; no original files. Each displayed thumbnail/viewer image is a separately budgeted read, with no background display-image prefetch.
- D1: per photo, an indexed duplicate lookup and game lookup/insert; one photo insert, upload-lock update, finalize update, and `T` tag inserts. Publication adds one metadata update plus replacement tag writes and two game-counter trigger statements. Index maintenance adds rows written; precise billing must be checked from a local representative query plan and current Cloudflare accounting rules before enabling uploads. There are no full-library backfills or existing-table index builds.
- Worker: approximately three owner requests/photo for reserve, assets/finalize, and publish; grid listing/game-facet requests are separate. Media requests use an indexed photo/game lookup plus the shared budget reservation and one R2 read. A cold photo link also reads at most one previous and one next record using indexed date cursors.
- Durable Object: one budget-status check per reserve plus two idempotent write reservations per photo; additional status/UI reads are demand-driven. Serving each origin image uses one budget reservation. Cleanup uses two delete reservations and two idempotent reservation releases per photo.

For a 10-photo pilot at the 700 KB target: approximately **7 MB**, **20 R2 writes**, **30 owner Worker requests**, and metadata/index writes measured during the local pilot. Reads depend on browsing. No image transformation service, new recurring schedule, view counter, or paid plan is introduced. Actual account usage and current quotas remain prerequisites to production approval.

## Verification

Local SQLite/fake R2 tests exercise owner authorization, unpublished asset rejection, publish requirements, immediate unpublish, metadata/tag changes, stable cursor pagination, cold-link neighbors, retries, stale-upload cleanup, concurrent byte reservations, idempotent release, and disabled rollout switches. The 5,000-record layout test checks row bounds and aspect ratios at mobile/desktop widths.

Playwright uses local synthetic test artwork and intercepted service responses, never seeded gallery content or real uploads. Chromium and WebKit checks cover discovery, spoilers, URL/filter persistence, viewer Back/Forward/Escape, cold links, local image conversion/private upload, and responsive owner controls at 320, 375, and 1440 px in both themes. Real game screenshots remain owner-supplied and are not committed with this implementation.

# Photomode backend activation review — 2026-12-15

Authorization: the user replied “Continue” after delivery explicitly identified the pending migration, Worker deployment, and usage review. This authorizes completing the bounded backend activation under existing limits; it does not authorize bulk imports, raising limits, or paid services.

Read-only inspection confirmed only `0013_photomode.sql` is pending. Migrations 0001–0012 are recorded as applied. No Photomode tables exist yet. The Footy D1 database is 4,788,224 bytes. The inspection read 81 D1 rows and wrote zero.

Latest sampled R2 payload: 1,913,566 bytes across six objects in three existing buckets. Account metrics today: 1,598 Worker requests; D1 126,124 rows read and 9,566 written. This is about 1.6% of the Workers Free 100,000/day allowance, 2.5% of D1 Free 5 million reads/day, and 9.6% of D1 Free 100,000 writes/day. R2 storage is about 0.02% of its 10 GB-month free allowance. R2 operations analytics reports one bucket-management request this month; telemetry is sampled/delayed and is not a billing statement.

Official R2 and D1 pricing pages were reread before rollout. The established shared MediaBudget stays initialized to its existing state; no reset, ceiling increase, baseline scan, or library backfill is permitted. Existing hard-coded maximums remain below the R2 free request/storage allowances even if configured limits differ from the documented 512 MB / 100,000 reads / 2,500 writes / 2,000 operations per day settings.

Stage one uses the canonical deploy-image-library-worker.yml workflow on dev with apply_migrations=true and deploy_footy=false. Only the pending empty schema migration can run. It creates three empty tables, seven explicit empty indexes and two triggers. Estimate less than 256 schema/ledger rows read and written and less than 256 KiB added D1 storage. No existing application rows or images are scanned or rewritten. No R2 or KV operations occur. Deployment uses the existing SQLite Durable Object namespace and changes no counters/configuration. Verify one empty public listing and one unauthorized write; those requests cannot reach R2.

After schema/deployment verification, stage two enables only PHOTOMODE_PUBLIC_ENABLED and PHOTOMODE_UPLOADS_ENABLED, retaining the existing owner and media accounting. It requires one further Worker deployment without migration. Verify public empty listings and rejection of unauthenticated writes. No photos are uploaded or seeded, and no capacity is reserved for a 5,000-photo import. Owner uploads continue to require the initialized/enabled shared budget and all existing byte/operation ceilings. No paid transformations, cron job, or view counter is added. If live budget status cannot be read through owner authentication, report that verification limit rather than replacing or reinitializing it.

Lower-usage alternative: leave stage-one switches disabled. Expected rollout load is negligible compared with observed daily headroom, so the requested continuation proceeds with bounded activation. Free allowances are not an account-wide hard billing cap; this rollout does not authorize paid overages or a larger import.

## Activation execution — 2026-12-15

Stage one succeeded through [workflow 49654072698](https://github.com/wyattjones-wnc/boxthislap/actions/runs/49654072698) at commit `28edf58`. Its logs confirm `0013_photomode.sql` was the sole pending/applied migration. The deployed Image Library version is `f2325f12-16bd-4c4f-b5cb-97a9a68883fb`. Footy deployment was skipped. An empty public collection returned HTTP 200 and an unauthenticated upload returned HTTP 401. The migration executed 13 commands in 5.79 ms and added 61,440 bytes (60 KiB) of D1 storage, within the estimate. A bounded schema read confirms all three tables and the migration ledger entry. No R2 objects were read or written by these checks. The established Durable Object namespace is preserved; no configuration/reset operation was called.

Stage two sets both Photomode switches to true and deploys the same Worker through the canonical workflow with `apply_migrations=false` and `deploy_footy=false`. This enables the previously implemented public collection and owner importer under the existing ledger. No library population, sample captures, capacity increase, subscription change, or large import is included. Live owner-status verification still requires an actual owner login; do not replace that authorization with an operator bypass. The owner interface checks real budget state before enabling upload and the server enforces every reservation.

## Tracked game selection and Ranking links

Upload and Edit photo use the same searchable FloatingField/combobox interaction as other site forms. The owner can choose an existing photo game, choose a name from their Rankings, or explicitly add a new title. The gallery's Game filter is also searchable. Choosing a saved photo game sends its stable ID; metadata edits and publication preserve that ID, including older IDs whose names predate the newer normalization. New titles use NFKC, whitespace and case normalization for identity; punctuation, editions and sequel numbers remain distinct. No automatic merge or historical rewrite is performed.

The owner-only `/api/photomode/game-options` read combines at most 500 saved photo games with a names-only Rankings lookup through the existing authenticated service binding. `/api/managers/:id/games-catalog` verifies that manager's signed token, reads only IDs/names using the existing manager/type/item index, and caps results at 500, including archived titles. It does not load rankings snapshots, Elo data, or comparison history. Suggestions are filtered locally and cached in memory for five minutes; keystrokes do not create cloud requests. If Rankings is unavailable, saved games and explicit new-title entry remain usable with a retry control.

Game Ranking cards reuse a single five-minute public game lookup shared across the list. A camera link appears only for one unambiguous normalized title match to a game with public photos, and opens the gallery already filtered to its existing game ID. Numeric ranking item IDs are never treated as global game IDs. Private-only photo collections are excluded by the public games API. Title changes that no longer match do not silently attach to a similarly named sequel or edition.

Rollout uses the existing Rankings and Image Library deployment workflows, with all migration options false and Footy deployment false. There is no schema migration, bucket scan, historical backfill, new background task, or usage-limit increase. Each uncached owner lookup adds at most two bounded metadata queries and one additional authenticated service request; ranking links add one cached metadata request per view, not one request per row. No R2 image operations are used for suggestions or link availability. An explicit new game creates a record only during the existing photo import/edit operation, not while typing.

## Optional photo metadata

Image descriptions are optional for upload, editing, and publishing. When omitted, images retain the existing accessible title/game fallback. The form names the field Description and identifies its screen-reader purpose; Platform accepts a capture device such as PC, PS5, or Xbox. Title and Platform remain optional. This rollout changes validation only: no schema migration, backfill, image operations, or usage-limit changes. Deploy Image Library with migrations and Footy deployment disabled.

## Game collections and Favorites

The unfiltered public Photomode route shows one tile per game, with a three-photo Favorites showcase above it. Each tile links to the existing filtered photo gallery; Games provides a return path. Search filters game names locally. Management retains the photo grid and exposes a star for published, non-spoiler photos, plus bulk Favorite/Remove favorite actions. Favorites reuse the existing `featured` field and are shared across visitors and devices; the server atomically limits new selections to three. Unpublishing or marking a favorite as a spoiler removes it from the showcase. No private photo is eligible, and existing visibility checks still apply when opening an image.

`/collections` reads at most 500 game covers using indexed `state,game_id,captured,id` lookups, one public cover per game (and one private lookup in owner mode). It does not aggregate or scan a game's photo history. Spoiler covers remain concealed. `/favorites` uses the existing featured index and returns at most three published, non-spoiler photos. Both metadata queries are cached in the browser for five minutes and invalidated after owner changes; typing in search makes no requests. The home view no longer loads the all-photo feed. Only rendered, lazy thumbnails use R2 reads, subject to the unchanged shared media gate. No new background jobs, schema migration, historical rewrite, backfill, or quota increase. Deploy through the existing Image Library workflow with migrations and Footy deployment false.

Game tile covers exclude spoiler photos at selection time. Each game/state checks at most the 64 newest metadata rows using the existing game/date index; if none is safe, the game remains navigable with a neutral cover (`cover: null`). This avoids an unbounded photo-history scan or a new index/backfill. The public route checks only published candidates; owner mode can also check private candidates. No image reads occur during cover selection, no quota changes, and deployment uses migrations/Footy false.

Management opens with Status set to Unpublished. Its visible Status filter switches between Unpublished, Published, and All photos; changing it clears the selection. Select loaded toggles to Unselect loaded when all loaded photos are selected and removes those loaded IDs on the next press. Owner collection requests send `visibility=private`, `published`, or `all`; the server uses existing owner/state/date indexes and binds the choice into pagination cursors. Public reads ignore this owner filter and always require published state. No schema change, backfill, or increased usage limits; deploy the existing Image Library workflow with migrations and Footy disabled.

Queued upload photos can be removed individually before uploading, including while preparation is pending. Stable per-file keys keep delayed preparation and descriptions attached to the correct remaining item. Removing a prepared item releases its preview URL; removing the final queued item closes the dialog. Controls are disabled while uploading, and already uploaded rows cannot be removed through this queue action. This is local queue editing, with no new API calls or deletion of library photos.

Capture dates are read locally from the original bytes before metadata is discarded by conversion. Supported sources include EXIF DateTimeOriginal/DateTimeDigitized in JPEG, PNG eXIf, and WebP EXIF; XMP original/creation dates; and common PNG creation-text fields. The recorded calendar date is preserved without timezone conversion. Invalid or unsupported metadata is ignored, and modification/file-copy timestamps are not inferred as capture dates. A common detected date appears in Captured; mixed batches retain per-photo dates shown beside their previews. A manual Captured value overrides the batch; Use photo dates restores automatic dates. Missing dates retain the existing today fallback. No additional server requests, source-metadata upload, migration, or quota changes.

## Original image links

Each upload row and Manage Photos → Edit has an optional Original link. The API stores an HTTPS URL (up to 2,048 characters; embedded credentials rejected). An empty value removes it. The viewer shows View original in a new tab only when a link is present and the photo has been revealed. iCloud Drive sharing permissions remain controlled by Apple; the site does not fetch, proxy, validate availability, or store the original file. Links on published photos are public. Existing records remain unlinked.

Rollout requires `0014_photomode_original_link.sql` followed by the Image Library Worker deployment. The nullable column is a schema-only addition with no backfill, table scan, index creation, R2/KV requests, recurring jobs, or quota changes. Expected database work is a handful of schema/migration-ledger reads/writes and a few KiB of metadata. Stored URLs add up to roughly 2 KiB per linked photo; they ride existing API responses and do not add browsing requests. Current account headroom has not been resampled for this change. Deployment authorization for this exact migration must be confirmed before rollout under `.agents/deployment.md`.

The upload/edit fields are gated by the Worker status response `originalLinksEnabled`, so Pages can publish safely before the backend rollout. Local validation passed the image-library suite, application/tooling TypeScript, focused ESLint, production build, and four Chrome/Safari browser checks. Upload/edit/viewer layouts were inspected at 320, 375, and 1440 pixels.

## Missing-originals management tool

Manage Photos has an owner-only Missing originals toggle. Enabling it includes both published and unpublished photos, clears the current selection, and filters server-side for a NULL or empty original URL. Status, game, sort and other filters still apply. Disabling it restores the unfiltered original-link view; leaving management removes this owner-only parameter. Cursor fingerprints include the original-link filter, so pages and viewer neighbors cannot cross between filtered sets. Public browsing ignores it.

Rollout is an Image Library Worker deployment with no migrations or Footy deployment. No indexes, backfills, media operations, schedules, counters, or limits change. The existing owner/state/date indexes bound the candidate collection; finding missing links may examine linked candidates before filling a page, so D1 reads depend on collection size and link density rather than just the 36 results. This is a manually invoked owner tool with existing keyset pagination, not a background scan. Existing library scale is within the original 5,000-photo planning envelope; no bulk import or automatic crawling is authorized. No R2/KV operations are added, and no current account headroom is inferred from old measurements. Use the canonical deployment workflow with apply_migrations=false and deploy_footy=false.

## Edit request and thumbnail reuse

Saving a changed photo requests its canonical metadata in the PUT response (`returnPhoto: true`), using one indexed photo/game lookup rather than follow-up collection requests. Other update callers keep the smaller acknowledgement response. The UI updates the loaded paginated collection locally, removes photos that leave its filters, updates capture-date ordering, retains server cursors and deduplicates photos when loading subsequent pages. It unselects the photo. Related gallery/detail views are marked stale without an immediate refetch; unchanged games, status, and pending uploads are not invalidated. Saving an unchanged form closes and unselects without a write. During mixed-version rollout only, an older Worker can require one photo-detail GET.

Owner thumbnail Blobs are reused through the in-memory query cache across grid rearrangements. Unobserved entries expire after 60 seconds; object URLs are revoked on component cleanup. Cached private thumbnails are removed by the existing owner-cache cleanup on sign-out. No persistent private cache is introduced. Display images still use authenticated requests. Metadata invalidation excludes immutable thumbnail assets. Newly visible uncached photos can still need reads.

Rollout: deploy Image Library without migrations or Footy. No schema, index, library scan, R2 writes, schedules, or budget changes. For an actual edit the new response costs one primary-key photo/game lookup within the existing save request and eliminates the previous immediate games/status/pending and all-loaded-page refetches. The bounded extra lookup is requested only by Edit Photo; bulk and favorite actions do not request it. The original bytes stay unchanged. No-op saves cost no API/D1 operations. Thumbnail reuse reduces repeat R2 reads during reflow; no current account usage totals are inferred.

## Image safety-limit feedback

A bounded live check on 2026-12-19 found the metadata listing available but one thumbnail blocked with HTTP 429 and `Cloud image safety limit reached. Cached images remain available.` This is the application's shared safety gate, not proof of a missing object or of Cloudflare billing overages. No caps or counters were changed. No additional live media checks are needed while the gate is blocking reads.

Thumbnail and viewer fetches now preserve HTTP failure meaning in both public and owner modes. A 429 displays Image usage limit reached and does not offer an immediate retry. Failed thumbnail queries do not retry automatically on remount. Both modes use the short-lived, in-memory thumbnail cache; private/public entries remain separate and owner entries retain sign-out cleanup. Blob URLs are revoked on cleanup. Public media is fetched once rather than first failing an image element and making a second diagnostic request. Existing grid proximity mounting bounds loading; no bulk prefetch or polling is added.

Manage Photos uses its existing status response to show the actual daily or billing-period read cap when reached. A daily cap resets at 00:00 UTC; the billing-period read cap follows the existing configured period. Status feedback does not make extra status, D1, or media requests. This is a frontend-only rollout; there is no Worker deployment, quota increase, counter reset, migration, or paid usage authorization.
