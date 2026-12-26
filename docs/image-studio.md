# Image Studio and shared media

## Features

Admin Home → Image Studio opens the standalone layered editor. It supports image upload/paste, raster and text layers, layer order/visibility/opacity, move/scale/rotate (including handles), paintbrush and eraser with adjustable edge hardness (0% soft to 100% sharp), connected fill, rectangular/elliptical/freehand selections, connected-color selection, selection lifting/erasing, canvas crop/resize, brightness/contrast/saturation/blur/inversion, merge/rasterize, undo/redo, and PNG/WebP/JPEG export. JPEG requires a background color. Source images can sit anywhere relative to the output canvas; only pixels inside it are exported. The compact icon toolbar shows options for the active tool. Move mode selects layers directly on the canvas; double-click opens layer properties. Resize mode provides four corner handles and proportional image width/height controls. Canvas size changes output bounds rather than scaling image pixels. Canvas settings and adjustments collapse to keep the workspace clear.

Layered projects are local `.btl-image.json` files. They contain embedded image pixels, text, transforms, and adjustments; they do not upload project history to R2 and are not paint.net `.pdn` files. The editor limits canvas dimensions to 8192 per side / 16 million pixels, projects to 32 layers / 32 million source pixels / 48 MB serialized, source files to 12 MB, and history to 30 entries / 32 MB. Connected pixel operations run in a short-lived Web Worker with a 20-second ceiling.

Image Studio's library manages shared titles, release years, alternate titles, and image associations. Removing an association affects all managers using that shared content. Unused library files can be deleted separately. Footy files remain owned by their components to prevent deletion from leaving broken player/match references.

Ranking rows and Compare expose **Images**. Exact unambiguous title/alias matches ignore case, repeated whitespace, and Unicode presentation differences. Ambiguous names require an explicit, manager-owned link; another manager's link is never inherited. MCU and movies share the movies content category, with MCU external IDs supported. Compare combines associated images and preserves their aspect ratios. Bundled MCU pictures also match movie titles locally. The bundled games catalog belongs to manager 6; another manager must match a registered shared title rather than inherit an unrelated numeric ID.

Admins can use **Share existing bundled images** per ranking item to register file metadata and associations without copying images to R2. This is deliberate, scoped registration, not a whole-library backfill. Each image adds at most one file row and one association row, plus their indexes; batches are limited to 40 files. Existing bundled files remain on GitHub Pages.

Crop presets start empty. Admins create named pixel dimensions, contexts, and defaults in Image Studio. A ranking crop requires a configured preset. Multiple ratios are allowed for one title, and Compare uses all its associated images. Changes increment the preset version and do not rewrite existing exports. The Footy card editor uses the same engine, retains its existing 2500 × 3520 fallback, and can select admin-configured Footy presets. The server checks uploaded formats, dimensions, preset context, and version.

## Caching

`service-worker.js` caches same-origin images and only the approved image-library/Footy `/media/` routes. Cloud image URLs are immutable/versioned and cache-first, with no background refresh. Bundled same-origin images revalidate after seven days because their paths can be overwritten by a site update. The cache is capped at 100 MiB / 2000 entries with least-recently-used eviction; metadata is rebuilt if missing or malformed. Bulk offline saving retains cloud copies and skips files already cached.

A corrupt or missing cached raster image falls back to the origin. Successful downloads replace it; storage failures still permit display. The frontend performs at most one additional cache repair per broken image element, so an origin failure or budget cutoff cannot create a retry loop. Cached local and edge copies remain usable during cloud cutoffs. Browsers can independently evict local storage.

## Storage and accounting

The image-library Worker uses the existing Footy D1 database and a new R2 bucket. Migration `0012_image_library.sql` creates empty tables and indexes for files, shared content, aliases, presets, associations, and manager links, plus atomic default-preset triggers. It does not scan buckets, rewrite existing rows, or backfill the bundled library. New roster/match uploads register metadata; older Footy files retain their existing source tables and must still be included in the initial storage baseline.

All R2 operations in the library and Footy Workers reserve allowance in one private SQLite-backed Durable Object, `MediaBudget`, named `account-images-v1`. The object is shared through a namespace binding, not a public HTTP reservation route. Transactions prevent concurrent requests from spending the same allowance. Storage reservations include the full new object before an old object is removed. Read/write/list attempts remain counted even if the operation fails. Failed uploads may conservatively retain storage reservations. Successful deletion releases storage once per immutable object key; deletion remains possible while cloud access is disabled or an R2 ceiling is reached.

Defaults are **disabled/uninitialized**, 512 MB reserved storage, 100,000 Class B reads and 2,500 Class A writes/listings per billing period. Admin configuration permits up to 9 GB reserved storage, 9 million Class B reads and 900,000 Class A writes/listings. Existing saved ceilings and usage history are preserved; higher maxima do not automatically raise live settings. The former mixed daily operation cutoff is retired without resetting counters. Daily operations remain a diagnostic count, not a provider allowance. Storage only blocks new bytes, read exhaustion only blocks reads, and Class A exhaustion only blocks writes/listings; deletion stays available. Those are application ceilings, not a statement of unused account quota. Reads/listings and uploads fail closed when accounting is missing or unavailable. A billing-cycle start day from 1–28 is fixed at initialization; changing it later requires reviewed maintenance so it cannot reset counters early. Use the earlier day for a billing date after the 28th, keeping a conservative allowance.

The gate limits R2 activity; requests reaching Workers/authentication and the gate itself still use Workers/DO resources, including rejected requests. Metadata queries consume D1. Direct bucket access, other Workers, external S3 clients, and unrelated Cloudflare services bypass this accounting. Keep these resources on Workers Free if the requirement is no automatic compute overages; its SQLite DO operations fail at free limits rather than charging. Do not upgrade plans or enable public bucket domains as part of this rollout. Verify the actual account configuration. [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) and [R2 pricing](https://developers.cloudflare.com/r2/pricing/) explain the independent allowances.

## Rollout procedure

The image-library schema, bucket, private gate, and both Workers were deployed on 2026-10-09; see the deployment record below. The R2 gate was initialized and enabled later on 2026-10-09 after the bounded storage/usage review below. Further deployment and migration require explicit approval and the account usage review in `.agents/deployment.md`. Code delivery to `dev` does not provision cloud resources. The deployment workflow is manual-only; a normal push builds Pages and runs local quality checks.

1. Verify the Workers plan, current billing period, account R2 storage/operations, D1 usage, and any other R2 access paths. Confirm public bucket access is disabled. Record current storage across roster, match, and library buckets, plus conservative headroom for other account usage. Do not substitute zero for unknown usage.
2. Inspect pending Footy migrations. Review each pending migration, including older ones, before applying them. This task's new schema has zero existing rows to rewrite; it creates empty tables/indexes/triggers. No image objects are copied by the migration.
3. Provision `box-this-lap-image-library` as Standard R2 storage, without a public/custom domain. Creation is one management operation; no image uploads are part of provisioning.
4. After the usage review and approval, dispatch `deploy-image-library-worker.yml` against `dev`, supplying a reference to the approved review and explicitly selecting migration/Footy deployment flags. The library/DO must deploy before Footy's external namespace binding. The workflow uses encrypted GitHub secrets.
5. Initialize the shared budget in Image Studio with the actual existing managed storage baseline and reviewed lower limits. Existing R2 accesses stop until initialization and enablement. A first roster-ledger initialization may list one page per 1000 existing objects and insert/update their D1 ledger rows; inspect whether it is already initialized and include that work in the review before the first usage check/upload.
6. Create crop presets. Verify one small library upload, one title match from another manager, a configured card crop, a cache hit, and a temporary cutoff. Keep verification narrow; do not run a library-wide scan or repeated remote tests.

Recurring admitted R2 work is bounded by the configured operation limits; the saved Class B and Class A ceilings bound their respective operations separately; there is no combined daily R2 allowance. One library upload normally uses one R2 Put, a small number of indexed D1 metadata reads/writes, and one gate reservation; deletion adds a gate reservation and an idempotent release. A roster replacement reserves a Put and Delete, then updates its existing ledger and shared registry. A cold library/roster image uses one R2 Get and one gate reservation; match images additionally use an indexed D1 lookup. Cache hits use no R2 operation. No cron, automatic backfill, account-usage polling, or server-side image transformation is added.

Actual account headroom, existing object counts, and previously pending migration impact have not been measured in this code-only task. Those facts are required before rollout. Orphan-reservation reconciliation and any future bulk migration require a separate estimate and approval; never reset the shared accounting object to bypass a cutoff.

## Validation

- `npm run test:images`: API authorization, title/alias ambiguity and manager links, bundled registration, preset conflicts, actual image headers, budget boundaries/concurrency/idempotency, structured Footy cutoffs, and cache reuse/repair/failure.
- `npx vitest run src/features/images`: project validation, selections, fill connectivity, and coordinate transforms.
- `npx playwright test tests/e2e/image-editor.test.mjs`: exact crop pixels, local project reopening, export, pixel tools/selection/history, and embedded local fallback in Chrome/WebKit.
- `npm run check` and the existing mobile smoke suite cover shared routing, dialog containment, source compatibility, and the production mobile bundle budget.

## Metadata-first rollout review (2026-10-08)

Read-only checks confirmed that the image-library Worker and bucket are absent. Only `0012_image_library.sql` is pending; the existing Footy database is about 2.08 MB with 16 tables. The account subscription response lists R2 Paid; it does not establish remaining free-operation allowances or all account usage. No rollout has been executed.

A limited first stage can make presets, shared title metadata, and the safety settings readable while leaving R2 operations disabled. Proposed scope: create one empty Standard bucket; apply the single reviewed migration (six empty tables, seven explicit indexes, two triggers; zero existing application rows rewritten); deploy only the image-library Worker/private gate. Do not deploy Footy, initialize a storage baseline, enable the gate, migrate images, scan buckets, or upload objects. Initial verification is bounded to one health request and the three settings/library reads.

Estimated impact: zero R2 object bytes, zero R2 Get/Put/List/Delete operations, one empty migration-history record plus SQLite schema metadata, conservatively under 256 KiB additional D1 schema storage, and a few deployment/management requests. The gate status read initializes a small SQLite DO state record. There are no new scheduled jobs. Normal metadata use subsequently consumes Workers/D1/DO requests; it is not an account-wide spending cap. Verify Workers Free eligibility before deploying the SQLite DO and review current account allowances before any later R2 enablement. Remaining account headroom has not been measured and must not be treated as zero usage.

The manual deployment workflow exists only on `dev` and is not discoverable through the GitHub workflow API on the default branch. Do not promote to `main` to work around that. Once this bounded scope is explicitly approved, direct deployment with the ready environment credentials is an available fallback; never print or copy their values.

## Deployment record — 2026-10-09

The user authorized “Complete all deploys” after reviewing the bounded rollout above. Completed from `dev` commit `61b540496b6607109d2502120eaca9d0f9bcf3af` using the ready environment credentials because the manual GitHub workflow is not available on the default branch:

- Created `box-this-lap-image-library` as Standard R2 storage; confirmed its public managed domain is disabled.
- Applied only `0012_image_library.sql`: 16 statements, 4.72 ms. The database has 22 tables and 2,166,784 bytes, up 86,016 bytes (84 KiB) from the observed baseline. No existing application rows were rewritten.
- Deployed Image Library and its SQLite Durable Object: version `8eaaf1b5-3c5d-42dd-b6f8-a6df7634c21e`.
- Deployed Footy Notes with the external shared-gate binding: version `50417f7b-76ac-4d8e-96e9-e305bf993228`.

Both health endpoints returned 200; preset CORS preflight from the site's origin returned 204; invalid credentials returned 401. A single cold library request and cold Footy roster request each returned the expected structured 503 before R2 access. Initial urllib client requests received Cloudflare 1010; browser-compatible requests succeeded. Focused image-library, roster, and match-media tests passed locally. Deployment versions were verified through the management API.

Zero R2 object bytes were uploaded and no object Get/Put/List/Delete operations were performed. No bucket scan, backfill, scheduled job, preset seed, plan upgrade, or promotion to `main` was performed. The subscription response still lists R2 Paid; no paid Workers subscription was listed. Account-wide remaining free allowances have not been measured.

Presets, shared metadata, and safety settings can now connect after refresh/sign-in. The shared R2 gate starts closed: cloud image reads and uploads require an admin to supply the verified storage baseline and enable reviewed limits. Cached images remain usable. Do not enter zero for unknown existing storage or bypass the gate to restore availability.

## Usability activation — 2026-10-09

The user requested that the deployed feature be usable and that limits be established. Read-only R2 analytics showed one 965,394-byte roster object, no match objects, and negligible recent account activity (October-to-date results contained 17 bucket-management requests). The account has only the three managed R2 buckets. A bounded baseline check then listed at most ten objects in each bucket: roster one object / 965,394 bytes; match zero; library zero. All three listings were complete, with no pagination or library-wide scan.

Initialized the existing `account-images-v1` Durable Object with the measured 965,394-byte baseline and enabled these limits:

| Limit                       | Active value               |
| --------------------------- | -------------------------- |
| Reserved storage            | 512,000,000 bytes (512 MB) |
| Origin reads per month      | 100,000                    |
| Writes/listings per month   | 2,500                      |
| Total R2 operations per day | 2,000                      |
| Accounting cycle            | Calendar month, UTC day 1  |

The storage ceiling is approximately 5% of R2's 10 GB-month Standard free allowance; read and write ceilings are 1% and 0.25% of the 10 million Class B / 1 million Class A monthly allowances. The daily limit lowers the maximum admitted monthly reads further. Current storage is less than 1 MB. These limits cover managed image operations rather than every Cloudflare service; no plan upgrade or account-wide billing guarantee was made.

Initialization used a temporary, strongly authenticated, ten-minute-expiring administrative Worker with the existing private gate binding; it was deleted immediately afterward. An initial attempt encountered route propagation delay and was deleted without touching R2 objects or enabling the gate. The successful attempt measured storage, configured the gate, and reserved the three baseline listings in the counters (three writes/listings and three daily operations). No permanent administrative endpoint was introduced, no accounting object was reset, and no existing image was replaced.

Narrow verification: one real stored Footy image returned 200 with its image content type; a nonexistent library image returned 404 instead of the previous cutoff, confirming the origin-read path is enabled. These checks admit at most two additional R2 reads. Uploads and uncached managed image reads are now enabled subject to the configured hard stops. Cached images remain usable after a cutoff.

### Ranking item image review and editing

Ranking item Images dialogs show their associated shared images above the crop editor, including dimensions and full-size previews. Admins can reopen an image with **Edit image**, choose a configured crop preset, and **Save image changes**. A successful save updates the shared title association and confirms availability in Compare. Uploaded images reopen as a single raster layer; local project files preserve separate layers.

Replacement exports have immutable new URLs. The previous file remains associated with other titles that use it, or becomes available for manual unused-file cleanup. Saving identical bytes does not remove the association or create another R2 upload. Component-owned Footy images remain managed through Footy.

This rollout changes the existing Image Library Worker without migrations, bucket scans, backfills, baseline resets, or Footy deployment. Existing account safety limits remain enforced. Each edited image uses at most one budgeted R2 write (5 MiB maximum), indexed file/content lookups, and a two-statement association transaction. A bounded verification of the first Ranking upload read four D1 rows and wrote none; it confirmed the Keeper image (400 × 268) was saved and associated.

### Separate allowance controls (December 20, 2026)

The R2 free-tier references are 10 million Class B operations/month, 1 million Class A operations/month, and 10 GB-month storage. The configurable maxima leave 10% nominal R2 headroom, but are not account-wide guarantees: other clients and unmanaged buckets are outside this ledger, a custom billing-day period can overlap calendar-month allowances, and instantaneous reserved bytes are not a GB-month billing measurement. Keep saved ceilings lower when other resources need headroom. Failed attempts remain counted; nothing resets a stored baseline or an active period.

Workers, D1, KV, and Durable Objects have independent request, row, operation, storage, and/or compute allowances shown in **Admin Home → Cloud usage**. They are monitored with explicit unavailable dimensions; they are not enforced by an R2 operation counter or delayed analytics. Free-plan service rejection and paid-plan overages depend on the actual account plan. Removing the artificial daily R2 cutoff does not establish a no-charge guarantee.

This change needs only an Image Library Worker deployment, with migrations and Footy deployment disabled. No new resources, remote scans, backfills, counter resets, or scheduled collection are needed. Deployment uses management requests and no R2 object operations; normal uncached access subsequently remains bounded by saved R2 ceilings and independently consumes Worker/DO/D1 resources. The frontend retains legacy daily-limit status support until the Worker rollout. Deployment approval remains separate from delivery to dev.
