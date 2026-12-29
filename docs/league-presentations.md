# Present finished league decks

Fantasy Critic 2026 and Fantasy Office 2026 Results have **Present** controls. An administrator configures the direct PowerPoint (`.pptx`/`.ppsx`) or Keynote (`.key`) links in **Account Settings → League presentations**. Empty links do not create public buttons. No presentation content is seeded or uploaded by default.

Administrators can use configured presentations while **Show Present buttons to everyone** is off. Enable that checkbox and save to show the configured buttons to all visitors, including signed-out visitors. Turning it off hides them again. This is shared server state, not a browser-only preference. Dev and main settings are separate; publishing code does not copy dev's saved links or flag into main.

Present opens the direct file in a new browser context. Mobile operating systems decide whether to show a preview/download or open an installed app; the site does not force an unavailable PowerPoint or Keynote application. On iOS, the preview/share sheet can open the file in Keynote or PowerPoint. A ChatGPT Library/Spaces share page is not a direct presentation file URL and may require a ChatGPT account. Use the finished files hosted at stable public HTTPS URLs. The visibility flag controls site buttons and link disclosure by the settings API; it does not add file authorization to externally hosted/public files.

`GET /api/site-features?channel=dev|main` returns the publication flag and links only when published. `GET` and `PUT /api/admin/site-features?channel=dev|main` require a verified access token and the existing authoritative administrator check against the manager catalog. PUT accepts `leaguePresentationsPublic`, a `presentations` map keyed by `fantasy-critic-2026`/`fantasy-office-2026`, and `expectedRevision`. HTTPS credentials, non-file links, unsupported IDs and invalid flags are rejected. Conditional revision writes reject stale saves. Private and public query caches are separate; service failures hide public controls. Account Settings is admin-only in the UI and the server independently rejects non-admin writes/reads.

## Present works on dev but not main

Open **Account Settings → League presentations on the main site** as an administrator. Enter and save each finished deck's direct HTTPS file URL. Administrators can then open Present with public access off. Enable **Show Present buttons to everyone** and save when the decks are ready for visitors. Publishing or merging dev does not configure main's presentation links or enable its publication flag.

A disabled Present button means the administrator's settings request is still loading, failed, or returned no valid file URL for that league. Check Account Settings for the actual error or missing URL. For visitors, unpublished or unavailable presentations are hidden.

The public settings response deliberately omits unpublished links: `leaguePresentationsPublic: false` with `presentations: {}` confirms publication is off, but does not establish whether an administrator has saved private links. Inspect the authenticated Account Settings view to distinguish these cases. Avoid copying dev settings automatically, since that could publish unfinished decks.

## Rollout

The prepared `0020_site_features.sql` migration creates one empty table and its primary key. It does not scan or update existing tables, seed URLs, or enable publication. The manual Rankings deployment workflow has a dedicated `apply_site_features` option that executes only this idempotent SQL when `apply_migrations=false`.

After explicit deployment approval, dispatch **Deploy Rankings Worker** on `dev` with `apply_migrations=false` and `apply_site_features=true`. Do not apply other pending migrations as part of this rollout. This first rollout is required for shared settings; before it, public Present controls remain hidden and admins see an unavailable/disabled control instead of a working link. Existing frontend actions continue to work.

Bounded usage estimate: one indexed D1 row read per active result/settings view, shared through the frontend query cache; one row insert/update and primary-key maintenance per explicit save. Admin checks reuse the existing manager-catalog cache. There are at most two small settings rows (dev/main), with two URLs capped at 1,500 characters each. No background polling, cron, KV, file ingestion, existing-data index build or backfill is added. Creating the empty table touches no existing data. Account-wide usage was not queried or assumed to be zero. The operation is bounded and small.

## Uploading finished files

Use the repository's [`assets/presentations/`](../assets/presentations/README.md) folder on dev. GitHub's **Add file → Upload files** flow publishes the files on the next successful Pages run. The folder README lists exact filenames, dev/production URLs, and the Account Settings steps. No completed file has been substituted or uploaded automatically.
