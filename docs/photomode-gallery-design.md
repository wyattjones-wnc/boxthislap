# Photomode collection: design and free-usage plan

Status: proposal, not an implemented gallery. No uploads, infrastructure, or billing settings changed.

## Recommendation

Add a Photomode destination to the React site: an image-led collection organized by game, with a cinematic viewer and an authenticated library for the owner. Start with a small curated public selection; keep the full archive private if desired. Store optimized derivatives online and retain originals in a local archive with a separate backup.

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

## Visitor experience

1. **Photomode landing page.** A wide featured screenshot, collection title, short personal introduction, and a Browse collection action. Follow with game cover cards and a curated Featured strip. Artwork should dominate; use the site's existing theme tokens and shell.
2. **Browse.** A responsive grid with consistent landscape frames, subtle game/title labels, game and tag filters, newest/oldest sorting, and a Featured toggle. Start with 30–40 items and an accessible Load more action. Keep game and filter selections in the URL. Reserve image space to avoid layout shifts, lazy-load thumbnails, and never fetch full images for the grid.
3. **Photo viewer.** A dark overlay with generous image space, next/previous controls, keyboard arrows and Escape, swipe navigation, focus trapping/restoration, and a close button. A collapsible details panel shows title, game, platform, capture date, tags, and an optional note. Respect reduced-motion preferences. Hide spoilers behind an explicit reveal. Load the display image on open; offer 4K only when a separate approved variant exists.
4. **Share.** Every public image and game collection gets a stable URL. A photo URL opens directly into the viewer with a useful title and social preview. Private URLs require authentication and never expose public image URLs.

Example layout:

```text
Photomode                                     [My library]
[              Featured screenshot                      ]
Captured worlds                       [Browse collection]

[All games v] [Landscape] [Portrait] [Featured] [Newest v]
[ Screenshot ] [ Screenshot ] [ Screenshot ]
  Game · Title   Game · Title   Game · Title
[ Screenshot ] [ Screenshot ] [ Screenshot ]
                         [Load more]
```

On mobile, use one or two columns as space permits, large filter controls, and a full-screen viewer. Use real screenshots supplied by the owner when implementing, with descriptive alt text; do not substitute unrelated stock images.

## Owner experience

Use existing manager authentication with a server-enforced owner/admin permission check. My library supports batch import, game assignment, title, tags, capture date, spoiler marking, private/public visibility, and featured ordering. New photos are private by default. Provide a public-preview mode before publishing.

Show stored bytes, variant sizes, and remaining gallery budget before upload. Import in small resumable batches, detect duplicate file hashes, and allow failed items to retry. Publishing is separate from upload. Removing a photo unpublishes metadata and deletes variants; explain that previously downloaded public copies cannot be recalled.

## Architecture fit

- Add the feature in the existing React route/shell architecture; choose its exact route using the site's routing conventions during implementation.
- Use a dedicated private R2 Standard bucket for photomode so policy and cleanup are isolated. A new bucket does not add another free allowance. Keep raw originals out of Git and out of the bucket by default.
- Generate WebP/AVIF or JPEG derivatives locally before upload. Avoid a paid transformation service. Measure quality on 20–50 representative screenshots before setting size targets.
- Store searchable metadata in D1: ID, owner, game, title, alt text, platform, capture date, tags, visibility, featured order, variant keys/dimensions/byte lengths, and source hash. Index public/game/date queries and paginate them. Check the account's D1 plan before provisioning.
- Serve metadata and media through a Worker with owner checks on all private reads/writes. Keep the bucket private with public bucket endpoints disabled. Never expose a privileged token in the browser. A hidden grid entry is not access control.
- Public images use immutable versioned keys and caching; private responses use private/no-store rules and must not enter a public cache. Publishing/unpublishing must account for cached public copies and purge behavior.

## Staying within a $0 objective

Use an initial **5 GB gallery ceiling** with allowance reserved for other buckets, and a smaller pilot before the full import. Calculate projected bytes for all variants before each batch. Enforce authenticated writes and an atomic server-side reservation ledger for concurrent imports, then reconcile it against stored objects. This is a proposed application control, not an R2 billing cap, and must include abandoned uploads and replacements.

Track account-wide storage and operation usage, set early alerts, and provide an owner-controlled public-gallery kill switch. Cache public reads and rate-limit expensive routes. Avoid public originals, anonymous uploads, per-view database writes, paid image processing, and unbounded database or R2 lists.

Alerts and application limits reduce risk but **cannot guarantee a $0 bill** from an internet-facing metered service. Traffic can overshoot thresholds before reporting or shutdown. Do not treat a budget alert as a hard cap. If absolutely no possibility of usage charges is acceptable, use a provider/plan with verified hard free limits and no paid overages, or keep the archive offline and publish only a static curated gallery on a suitably capped hosting plan. Verify those hosting terms before choosing it.

## Suggested implementation sequence

1. Review this design and decide whether full-resolution online originals are necessary and how much of the library should be public.
2. Build a local gallery prototype with a small set of real screenshots, grid/filter/viewer behavior, keyboard/mobile checks, and deep links.
3. Measure local compression on 20–50 images; agree on visual quality and byte limits.
4. Implement owner-only import and private/public access with enforced byte reservations. Verify current account allowances and controls before enabling uploads.
5. Pilot a small public collection, inspect actual storage/read usage, and expand only within the chosen budget.

No production provisioning or deployment is part of this design proposal.
