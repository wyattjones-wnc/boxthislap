# Photomode collection: design and free-usage plan

Status: implementation is tracked in [Photomode implementation and activation](photomode-implementation.md). This document preserves the agreed design; rollout differences, verification, and pending activation are recorded there. No production uploads or billing settings have been changed.

## Recommendation

Add a discoverable public TheMonsterManiac profile and a Photomode collection to the existing React site. Lead with photography, compact navigation, and restrained controls; keep editing in the collection for the authenticated owner. Start with a small curated public selection; keep the full archive private if desired. Store optimized derivatives online and retain originals in a local archive with a separate backup.

## Existing setup and verified usage

The existing site uses Cloudflare **R2**, rather than R1. Its footy-notes Worker already binds roster and match media buckets; an image-library bucket also exists. These share the account's free allowance with any new gallery bucket.

Read-only Cloudflare analytics checked on December 15, 2026 reported these latest available storage samples (05:00–05:20 UTC):

| Bucket                          | Objects | Payload bytes |
| ------------------------------- | ------: | ------------: |
| box-this-lap-footy-match-media  |       1 |        65,156 |
| box-this-lap-footy-roster-media |       1 |       965,394 |
| box-this-lap-image-library      |       4 |       883,016 |
| Total                           |       6 |     1,913,566 |

This is about 1.9 MB of payload, plus negligible reported metadata. These are sampled storage figures, not a billing statement, a real-time inventory, or monthly request totals. Current monthly operations and other Cloudflare product usage have not been verified.

## R2 limits and 5,000-photo estimates

The [official R2 pricing page](https://developers.cloudflare.com/r2/pricing/) was checked on December 15, 2026. Standard storage includes each month:

- 10 GB-month of storage, measured from average daily peak storage.
- 1 million Class A operations, including uploads and lists.
- 10 million Class B operations, including reads.
- Free internet egress; reads can still consume operations.

The free tier applies to Standard storage, not Infrequent Access. These are account allowances, not per-bucket quotas or automatic spending stops. Going over them can incur charges. Workers, D1, image transformations, and other products have separate allowances and billing rules.

Resolution alone does not determine file size. The following decimal-GB estimates assume 5,000 images retained for a full month, exclude metadata and other account storage, and use the current $0.015/GB-month Standard rate above the free allowance:

| Average stored bytes per photo, all variants combined | Total storage |               Approximate storage charge/month |
| ----------------------------------------------------- | ------------: | ---------------------------------------------: |
| 0.7 MB                                                |        3.5 GB |                                             $0 |
| 1 MB                                                  |          5 GB |                                             $0 |
| 2 MB                                                  |         10 GB | No headroom; existing storage pushes this over |
| 5 MB                                                  |         25 GB |                                          $0.23 |
| 10 MB                                                 |         50 GB |                                          $0.60 |
| 25 MB                                                 |        125 GB |                                          $1.73 |

These estimates demonstrate when charges arise; even pennies exceed the requested $0 budget. Cloudflare rounds billable units. Its published pricing also announces a Standard rate of $0.0185/GB-month for new/restarted subscriptions from January 1, 2027, and existing subscriptions from March 15, 2027; recheck pricing before implementation.

A plausible web-only starting budget per photo is a 100 KB thumbnail plus a 600 KB display image: about 3.5 GB for the whole collection. This is a target to test on actual screenshots, not a quality guarantee. Detailed foliage, grain, and dark scenes may require more bytes, especially at 4K. A separate full-resolution variant adds its full size to this budget.

Uploading two variants for 5,000 photos starts at roughly 10,000 writes, plus metadata/listing operations. For illustration, 1,000 visits opening 30 thumbnails and 10 display images each would be about 40,000 image reads before caching, retries, and other traffic. Do not load or list the entire collection on every visit. Popularity and bots can increase reads independently of storage.

## Product decisions for the first release

- Public discovery is required: visitors can reach the gallery from any normal site page while signed out.
- Photography leads. No introduction paragraphs, promotional copy, oversized welcome banner, or repeated “Browse collection” step.
- Keep originals offline. Store one thumbnail and one optimized display image per capture. No separate 4K variant in the first release.
- Private by default; publishing is an explicit owner action. No anonymous uploads, comments, likes, social accounts, or view counters.
- Game, capture date, and descriptive alt text are supported; titles, tags, and notes are optional. Notes never appear in the default viewer.
- Use only owner-supplied content. Empty collections stay empty; no invented captures, biography, or trophy data.

## Public placement and navigation

The current `#the-monster-maniac` route is Admin Home, and its profile-menu entry is admin-only. Do not make that route, its tools, To Do, Want, YouTube, or existing private PSN data public as part of this feature.

Add a distinct public `#profile` route headed **TheMonsterManiac**. Add a compact camera-icon link labeled **Photomode** in the shared header, outside the signed-in profile dropdown and visible while signed out. Its destination is `#photomode`, so discovery takes one click. On narrow screens retain a 44 px camera button with an accessible name and tooltip; do not hide this entrance behind login or horizontally clipped navigation. Preserve Footy, Next, Rankings, and Leagues.

The public profile and gallery share a slim local navigation: **Overview · Photomode**. Overview contains the profile name and up to six owner-selected public captures; images link directly into the viewer. The profile name in the gallery links back to Overview. No public Trophies tab until a separate public-safe trophy API and explicit field selection exist. This avoids coupling gallery launch to exposing the current authenticated PSN pages.

Add a Photomode card beside PSN on Admin Home for owner convenience. A secondary footer link, **TheMonsterManiac**, leads to the public profile. Visitors can browse profile → gallery → game → photo, or enter the gallery directly from the shared header. Neither path requires a shared URL.

Create a dedicated public navigation scope for `profile` and `photomode`; never reuse the existing admin scope or its PSN banner. Use the normal site shell, theme, and header treatment, without adding another large artwork banner above the gallery.

## Visual specification

These are implementation targets, adapted to existing theme tokens rather than a new visual system.

| Surface    | Specification                                                                                                                  |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Page       | Existing shell; gallery content up to 1440 px wide; 16 px mobile and 24–32 px desktop gutters                                  |
| Heading    | One compact 24–28 px Photomode heading; profile name as a quiet link; no subtitle                                              |
| Toolbar    | One row: All games selector, Filters icon, Newest selector; Add photos visible only to owner                                   |
| Controls   | About 36 px visible height with at least 44 × 44 px interactive targets; 1 px borders, 8 px radius, no heavy shadows           |
| Icons      | Existing Lucide icons, approximately 18 px with 1.5 px strokes; accessible names on every icon-only action                     |
| Typography | Existing family; controls 14 px; optional metadata 12–13 px; readable contrast in both themes                                  |
| Grid       | Justified rows preserving image aspect ratios; 8 px gaps on desktop, 6 px on mobile; subtle 4 px image corners                 |
| Row height | Target 220–280 px desktop and 150–190 px mobile; exceptionally tall images get bounded frames with contain sizing              |
| Motion     | 120–180 ms opacity transitions; no parallax, autoplay, image zoom on hover, or animated grid reshuffling; honor reduced motion |

Images appear without permanent captions or gradient overlays. On hover or keyboard focus, show only a restrained game label; on touch the viewer exposes that information. Focus outlines remain clearly visible. Metadata is never essential to discovering how to open an image.

At 320 px wide, stack the heading and toolbar, keep controls usable, and allow a single image per row. At wider widths, fit rows from actual image dimensions. Never stretch images or leave the final row enlarged merely to fill space. Preserve DOM/keyboard order and reserve layout using stored dimensions before loading. Use container-aware layout; do not let images change positions when their bytes arrive.

## Browsing behavior and states

- Open directly into the grid. Default is all public games, newest capture first, with stable ID as a tie-breaker. If capture date is unknown, use import date; do not infer capture date from file modification time.
- Fetch 36 metadata records initially. Use an indexed cursor and a **Load more** button; append results and retain existing scroll position. Do not fetch or render all 5,000 records. Bound mounted rows for long sessions while preserving scroll geometry and keyboard focus; verify the strategy with a 5,000-record local fixture.
- Game is the primary filter. Its selector supports typing to find a game. The Filters button opens optional tag, orientation, and featured controls. Only show configured filters with meaningful values. Display active selections as removable short chips and show **Clear** when needed.
- Sorting offers Newest and Oldest in v1. Avoid search, duplicate game-card navigation, or an always-visible tag cloud until actual collection use demonstrates a need.
- Empty public collection: **No photos yet**. Empty filter results: **No matches**, with **Clear filters**. Loading uses aspect-ratio skeletons. Failure uses **Couldn’t load photos** and **Retry** without clearing already loaded results. Broken images retain their reserved frame with a retry action.
- Filter changes reset pagination and scroll to the grid start. Closing a viewer restores the previous grid position, filters, and focused thumbnail. Remember browsing state for the session without storing private metadata persistently.

## Viewer and URLs

Use the shared `ContainedDialog` component and its scroll-lock behavior. Extend that shared component if necessary for the image presentation; do not implement an independent overlay. A near-black viewer contains the whole image with no cropping. Provide Close, Previous, Next, Info, and Share icons in consistent positions. Keep a minimal counter, such as **12 / 86**, only when the exact filtered count is available cheaply; otherwise omit it.

- Default visible information: image and controls only. Info reveals game, optional title, platform, capture date, and tags. Missing fields disappear. Notes, if supplied, stay inside Info.
- Arrow keys navigate; Escape closes; swipe navigates only when the image is not zoomed. Provide an explicit Zoom toggle and pan support for inspection. Disable navigation gestures while zoomed; reset zoom between photos. Controls remain reachable without hover.
- Keep focus inside the viewer and restore it on close. Do not override typing or native browser zoom. Lock underlying scroll and prevent pull-to-refresh. Mobile uses the available dynamic viewport height and safe-area insets.
- Load the display asset only on opening. Do not preload neighboring display assets in v1; fetch on navigation. Show the thumbnail while loading and preserve controls on an image failure.
- Previous/Next follows the active public filtered collection, loading adjacent metadata pages as required; disable controls at collection boundaries. Never navigate into owner-only private items from public browsing.
- Spoiler-marked thumbnails are neutral placeholders with **Spoiler** and **Reveal**, rather than blurred downloads of the spoiler itself. Only request image bytes after reveal. Direct links receive the same guard. Exclude spoiler images from profile previews and social previews.

Proposed routes use the existing hash router:

```text
#profile
#photomode
#photomode?game=<game-id>&sort=newest
#photomode?game=<game-id>&photo=<photo-id>
```

Implement parsing of hash path and query separately: the current router reads the entire hash as its route. Update route matching, active navigation, compatibility listeners, and route guards together. Use History API entries consistently: opening a photo adds one entry; moving between photos replaces that entry; Back closes to the grid. Forward reopens it. A cold direct link closes to its filtered gallery instead of navigating off-site. Encode parameter values and handle malformed or unavailable IDs with **Photo unavailable** and a gallery action; do not reveal whether a private ID exists.

Hash links work for people, but social crawlers generally do not execute the gallery or receive the hash. Rich per-photo previews therefore need a separate public Worker share endpoint with HTML metadata and a canonical link to the gallery, plus a site-approved public hostname. Until that exists, Share copies the working hash URL with the normal site preview. Do not promise image-specific social cards from client-only metadata.

## Owner workflow

Reuse existing signed manager authentication. Authorize the designated owner on the server for every write and private read; general manager login or client-side admin state is insufficient. Use the same public gallery with **Add photos** and a compact **Manage** toggle, rather than a separate everyday dashboard.

1. **Choose files.** Add photos supports a native multi-file picker and desktop drag/drop onto the gallery. Accept JPEG, PNG, and WebP initially. Validate signatures, decoded dimensions, and configurable source byte/pixel limits. Reject animated, corrupt, unsupported, or excessive files with per-file reasons. Process sequentially or at low bounded concurrency so a large batch does not exhaust mobile memory.
2. **Prepare locally.** Preserve aspect ratio, apply orientation, convert supported HDR/wide-gamut inputs to sRGB or reject them clearly, and strip GPS/other embedded metadata. Start with a 960 px long-edge thumbnail and a 2560 px long-edge display image, without upscaling. Prefer locally encoded WebP with JPEG fallback. Target 100 KB + 600 KB, but measure real screenshots before locking quality or maximum bytes; do not degrade silently to meet budget.
3. **Review.** Compact thumbnails, one game assignment per batch, optional per-photo corrections, optional tags, and a spoiler toggle. Preview defaults to Private. Use shared FloatingField controls for boxed inputs. Descriptive alt text is required before public publication; allow efficient batch review rather than inventing descriptions or repeating filenames.
4. **Confirm upload.** Show a short summary such as **24 photos · 17 MB · Private**, projected gallery usage, and Upload. Duplicate source hashes are skipped with a reviewable result. Unsupported or oversized items do not block valid items. Upload itself never publishes.
5. **Finish.** Per-file status and Retry failed; cancellation stops future work and cleans up reservations. The owner explicitly selects **Publish** after reviewing uploaded items. Batch publish/unpublish is supported in Manage mode, with a clear selected count.

No 5,000-file browser import in one operation. Start at 50 files per batch, bounded by source bytes and decoded memory, with mobile limits chosen from profiling. Preserve completed server upload sessions across refresh; a browser refresh may require reselecting local files for unfinished items. Never promise background processing after the tab closes.

Persist immutable photo IDs and separate publication state from object storage state: preparing → uploading → private → published; deletion has a retryable pending state. Finalize metadata only after both validated variants exist. Use idempotent requests and expiring upload reservations so retries cannot double-count bytes or publish partial photos. Confirm delete with the selected count; immediately remove public visibility and complete object cleanup asynchronously or through bounded retries. Explain public-copy persistence only in the relevant unpublish/delete confirmation.

## Architecture and usage controls

- Add lazy-loaded React profile/gallery features, keeping existing private admin routes unchanged. Reuse shell tokens, IconButton, FloatingField, and ContainedDialog. Check existing Image Studio/Image Library APIs and quota accounting before choosing new storage: reuse safe server-side limits and media validation rather than creating competing byte ledgers. Keep the gallery interface separate from the layered editor.
- A dedicated private R2 Standard bucket remains the proposed isolation boundary. Verify whether shared media-budget controls can cover it. A separate bucket grants no additional free quota. Keep raw originals out of Git and R2; disable public bucket endpoints.
- D1 metadata: photo ID, owner, stable game ID, optional title, alt text, platform, capture/import dates, tags, orientation, spoiler flag, visibility, featured order, source hash, and variant key/dimensions/byte lengths. Use separate indexed tables for games and photo tags. Unique owner/source-hash constraints prevent duplicate imports. Review indexes against actual paginated query plans before migration; no remote full-library scans.
- Proposed API surface: public collection listing and public photo lookup; authenticated owner listing; upload reserve/finalize/cancel; metadata edit; publish/unpublish; delete; usage summary. Public queries must apply visibility on the server. Return minimal fields for grids; details are fetched only when requested. Use stable cursors tied to filters/sort, capped page sizes, and bounded input validation.
- Every media request must enforce current visibility before serving private data. Private assets use no-store and must never enter public caches. Publishing creates versioned public asset keys. Unpublishing revokes origin access and purges known public cache URLs; previously fetched public copies cannot be recalled. Document the exact cache TTL/purge behavior before launch. Do not assume making R2 private revokes cached Worker responses.
- Public metadata can use short shared caching with invalidation on edits; public media uses browser/CDN caching chosen together with unpublish semantics. Avoid per-view writes, live counters, per-photo polling, public object listings, and paid image transformations. Fetch game facets from compact cached metadata, not an R2 list.
- Keep preview/library queries owner-only, scope database changes by the signed owner identity, validate MIME and byte length server-side, and prevent arbitrary object-key or remote-URL uploads. CSRF/origin handling follows the existing authenticated API conventions.

Use an initial **5 GB maximum gallery allocation**, subordinate to existing account-wide media limits; if those are lower, the lower limit wins. Reserve bytes atomically before accepting uploads and include both variants, concurrent batches, replacements, and abandoned uploads. Reconcile using bounded owner-triggered maintenance, not a frequent full-bucket scan. Block new batches when budget state is stale or unverified. Show usage in Manage mode, not to public visitors.

At the target 700 KB per photo, 5,000 photos need about 3.5 GB and 10,000 initial R2 writes. Metadata, reservations, tag indexes, retries, and publication add D1 writes and Worker requests; their exact counts must be estimated from the implementation before production import. Existing account-wide requests, D1 limits, and storage must be rechecked then. Do not assume the historical usage snapshot above is still current.

Keep an owner-controlled public-gallery kill switch and early account-wide usage alerts. R2's free allowance is not a spending cap: alerts, application byte limits, and rate limits cannot guarantee a $0 bill. Until a genuinely hard-capped service configuration is verified or the owner accepts metered exposure, keep production public-media enablement gated. Local development and a static prototype can proceed without that decision. No paid transformations or full-resolution storage are assumed.

## Acceptance criteria before release

| Area          | Required result                                                                                                                                              |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Discovery     | Signed-out visitor reaches Photomode from the shared header in one click, on mobile and desktop; profile/footer paths also work                              |
| Privacy       | Existing Admin Home/PSN routes remain protected; public APIs, media, facets, error responses, and share pages expose no private captures or metadata         |
| Layout        | Visual review at 320, 390, 768, and 1440 px in both themes; no horizontal overflow, obstructed controls, unexpected crop, or image-load layout shift         |
| Accessibility | Keyboard-only browse/upload/viewer; focus restoration and visible focus; screen-reader names; 44 px targets; reduced motion and 200% text zoom               |
| Navigation    | Filters survive refresh; opening, next/previous, close, Back/Forward, and cold photo links restore predictable grid state                                    |
| Scale         | 5,000-record local fixture; bounded DOM and 36-item API pages; no display-image requests until opening; no full-library fetch/list/scan                      |
| Upload        | Duplicate retry, interrupted network, expired session, cancellation, missing variant, oversized input, and concurrent budget reservation behave safely       |
| Publication   | New files stay private; publish succeeds only after validation; unpublish/delete removes discovery immediately and follows documented media-cache revocation |
| Spoilers      | No spoiler image bytes or social thumbnails requested before explicit reveal                                                                                 |
| Usage         | Actual query plans, writes per batch, account usage, storage ceilings, and public-service billing policy reviewed before provisioning/import                 |

Use focused React and API tests for route parsing/history, authorization, cursor boundaries, and reservation races. Use browser checks for responsive layout, dialog scroll containment, touch/keyboard behavior, and upload recovery. Fixture data belongs in local tests, never seeded public content.

## Implementation sequence and scope

1. Implement public routing and discoverability with an empty profile/gallery and shared shell controls. Preserve admin access boundaries.
2. Build the justified grid, filters, and shared-dialog viewer using local test assets and a 5,000-record fixture; verify desktop/mobile and Back/Forward behavior.
3. Profile local image conversion on 20–50 owner-provided screenshots. Finalize visual quality, byte/pixel limits, mobile concurrency, and memory use before building the importer.
4. Implement authenticated metadata and upload lifecycle with reservations, validation, publication, and deletion. Produce a concrete usage estimate and cache-revocation policy before remote schema changes or provisioning.
5. Complete the acceptance checks, then enable a small real collection only after the usage/billing gate is resolved. Expand in measured batches, not a full-library backfill.

Deferred: public trophy publishing, rich share cards until a hostname is approved, 4K variants, collections/albums beyond games, favorites for visitors, comments, global text search, automated tagging, and full Image Studio integration.

This document records the design baseline. See [implementation and activation](photomode-implementation.md) for delivered code, local verification, rollout differences, and the production activation gate.
