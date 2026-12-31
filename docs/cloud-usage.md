# Account-wide Cloudflare usage

Admin Home → **Cloud usage** opens `#image-editor?usage=1`. The existing Image Studio also links to it. This is an authenticated, account-wide **monitor**, alongside the separate shared image enforcement ledger. It is not an account-wide spending cap.

## Coverage

The collector reads Cloudflare's native analytics across the whole configured account, including activity from Workers, service bindings, scheduled triggers, imports, GitHub workflows, direct API requests, and resources outside this repository. It does not rely on every feature reporting its own counters.

- Workers: requests, errors and CPU time, grouped by script.
- D1: rows read/written, query counts, and observed database peak sizes, grouped by database.
- R2: operations grouped by bucket/action/status/storage class, response bytes, and observed peak stored bytes, metadata and object counts. Standard Class A/B action classification is separate from free and unknown operations.
- KV: reads, writes, lists and deletes, stored bytes/key counts, grouped by namespace.
- Durable Objects: invocations/errors, duration, CPU, SQL rows and storage, and legacy storage units/bytes, grouped by namespace.
- An independent live status read shows the existing shared image caps and current reserved counters. No counters or limits are changed by this feature.

Seventeen datasets cover UTC today, calendar month to date, and storage peaks today. Resource inventories include deployed Workers, all D1 databases, R2 buckets, KV namespaces and Durable Object namespaces. Repository configurations and all workflows are listed for comparison. Future unsupported bindings and configured Workers log ingestion are flagged as coverage gaps. Empty storage telemetry, denied data and truncated datasets are never presented as zero usage.

Provider analytics can be delayed or sampled. An aggregate of per-resource storage peaks is not a simultaneous account size or billed GB-month value. Calendar month totals can differ from subscription billing cycles, so the monitor does not calculate monthly R2 remaining allowance or dollar spending. Pricing references are Free-plan reference values, not an assertion of the actual account plan. R2 free allowances apply to Standard storage; other classes have different pricing. Workers log ingestion is **not measured** by the selected analytics datasets and is explicitly marked unavailable. Per-job/per-feature attribution is not inferred from Worker totals. Billing invoices, subscription charges, third-party services, and a universal $0 cutoff are outside this monitor.

## Collection and privacy

`modules/cloudUsage.js` defines the datasets, classification and display summaries. `scripts/cloud-usage/collect.mjs` makes bounded read-only analytics and resource-inventory requests. It never scans D1 application tables or lists/reads R2 objects. Five inventories are capped at one page; analytics grouping is capped at 2,000 rows per dataset. A hit at the bound is marked incomplete and excluded from totals. Partial failures leave other datasets available. A total analytics failure keeps the previous snapshot.

The manual-only **Update Cloudflare Usage** reusable GitHub workflow runs the collector with the existing encrypted Cloudflare account/token secrets, then publishes one JSON snapshot to the existing Footy Push KV namespace under `cloud-usage:v1:snapshot`. Cloudflare collector credentials are not copied into a Worker, the browser, generated reports, or public artifacts. Account metrics remain in private KV and are returned only after the existing Footy admin authentication. Other KV keys are never listed or changed. The Footy Push subscription scanner uses its own prefix.

The Footy API exposes admin-only GET/POST `/api/cloud-usage`. GET reads the saved snapshot and image guard status; it performs no provider analytics query. POST requests the registered Cloud Services workflow on **dev** in `cloud-usage-refresh` mode, which invokes only the reusable collector using a short-lived GitHub App installation token when configured, or the existing personal token during migration. A 15-minute KV cooldown is best-effort, not an atomic billing guard. The workflow serializes runs. No new cron or continuous polling is added. The dashboard makes one delayed snapshot read after an explicit update request, cancels it when leaving, and otherwise reloads on user action. Cached snapshots are scoped by manager; the dashboard does not start Image Studio's editor APIs, and existing local image projects remain mounted when switching to usage.

## Bounded rollout review — December 19, 2026

Scope: the user requested comprehensive tracking after learning the image ledger was not account-wide. Deliver the monitor to dev, publish its initial private snapshot, and deploy the authenticated Footy endpoint/KV binding. No migrations, new buckets/namespaces/DOs, data backfills, quota increases, paid plan changes, or scheduled jobs are included.

A refresh uses **22 analytics/inventory API calls** (17 datasets and five resource inventories), up to three concurrently, followed by **one KV snapshot write**. An in-site request also uses one KV cooldown write/read and one GitHub dispatch. R2 bucket inventory is a control-plane listing and may be reflected as a Class A operation; it does not enumerate objects. Admin dashboard reads use one KV read and one existing image-ledger status transaction, plus normal manager authentication. There are no additional application D1 scans/writes or R2 object reads/writes. A typical four updates/day is eight KV writes including cooldowns, about 0.8% of the Free 1,000/day write allowance, and four bucket inventory calls versus 1 million free Standard Class A operations/month. This is a planning estimate, not an account-wide billing guarantee; concurrent admins can bypass a best-effort cooldown.

The bounded live validation read all 17 datasets and five inventories successfully: 14 deployed Workers, 10 D1 databases, three R2 buckets, five KV namespaces and one Durable Object namespace. At that sample, today's provider totals were 7,655 Worker requests, 234,820 D1 rows read and 6,318 D1 rows written—about 7.7%, 4.7% and 6.3% of the respective Free daily reference allowances. These observations are sampled/delayed, not zero-risk guarantees or current invoices. KV reported 404 operations across its operation types; no provider permission change was needed. The existing image guard can be stopped while these metadata analytics remain available.

Lower-usage alternative: reload only the existing snapshot and do not request collection. This is always available. New continuous collection or instrumentation across all Worker entrypoints would require a new usage review.

## Automatic GitHub App authentication

The metrics refresh can mint a new installation token on demand, so no personal-token renewal schedule is needed. App authentication takes priority over `GITHUB_ACTIONS_TOKEN`; partially configured App credentials fail explicitly instead of falling back. This applies to Cloud usage refresh only. The existing match-media and results dispatchers still use their existing personal token.

### One-time administrator setup

1. In GitHub **Settings → Developer settings → GitHub Apps**, create an App owned by the repository owner. Supply a name and homepage URL; disable webhooks. Set repository permission **Actions: Read and write**, leaving other optional permissions unset. Keep installation limited to the owner account. Do not configure OAuth or request user authorization.
2. Install the App on **Only select repositories → boxthislap**. Record the numeric **App ID** from its settings and numeric **installation ID** from the installation settings URL (`/settings/installations/NUMBER`). These are different IDs.
3. Generate a private key in the App settings. GitHub downloads a PKCS#1 PEM file. On your own computer, convert it to the unencrypted PKCS#8 format required by Cloudflare Web Crypto:

   ```sh
   openssl pkcs8 -topk8 -nocrypt -in downloaded-app-key.pem -out app-key-pkcs8.pem
   ```

4. In Cloudflare → **Workers & Pages → box-this-lap-footy-notes → Settings → Variables and Secrets**, add `GITHUB_APP_ID`, `GITHUB_APP_INSTALLATION_ID`, and `GITHUB_APP_PRIVATE_KEY`. Save the key as a **Secret**, using the entire converted PEM including `BEGIN PRIVATE KEY` and `END PRIVATE KEY` lines and real newlines. IDs can also be saved as Secrets. Deploy the configuration. Never paste the key into chat, source control, workflow inputs, or logs. Protect the local key files and remove unnecessary copies after secure setup.
5. Ensure the GitHub App authentication code is deployed through the existing Cloud Usage deployment workflow, then click **Update metrics**. The refresh now requests a new token automatically. The old `GITHUB_ACTIONS_TOKEN` may remain for other Footy dispatchers; replacing or removing it is a separate migration.

The Worker signs a standard RS256 App JWT with native Web Crypto, backdating issuance by 60 seconds and limiting its validity to ten minutes. It requests an installation token restricted to the configured repository and Actions write permission. Tokens are used for that dispatch only, never returned to the browser, logged, persisted in KV, or shared with other features. An incomplete configuration, invalid key, token issuance failure, or dispatch failure releases the best-effort cooldown. Credentials and upstream response bodies are omitted from public errors. A fresh request after the 15-minute cooldown mints a new token; there is no background job or token cache.

Each uncached explicit refresh adds **one GitHub token-issuance API call** and one local signature before the existing dispatch. Provider collection remains 22 bounded analytics/inventory requests and one snapshot KV write, with no new D1 scans, R2 object operations, cron jobs, or usage-limit changes. Requests within the existing cooldown do not sign or request a token. The App private key remains a long-lived secret: rotate it if compromised or required by account policy, and update the Worker secret. Automatic installation-token renewal does not rotate the App key itself.

## Validation and deployment

If **Update metrics** fails, the API returns a usage-specific service error with the GitHub HTTP status, rather than the generic Footy save error. HTTP 401 indicates an invalid or expired Worker's `GITHUB_ACTIONS_TOKEN`; 403 can indicate missing repository Actions write permission or a GitHub rate limit; 404 indicates an unavailable workflow or inaccessible repository; 422 indicates rejected workflow inputs or the `dev` ref. Check the existing credential and registered dispatcher without copying credentials into source or reports. Dispatch failures release the cooldown so a corrected request can be retried immediately. The refresh explicitly sends `apply_migrations=false` and `deploy_footy=false` along with its refresh task.

- `npm run test:cloud-usage`: normalization, unknown/partial metrics, no scans, isolated publication, authenticated access and refresh cooldown/failure behavior.
- `npm run check:types`, focused lint/format, production build and Footy Wrangler dry run.
- `tests/e2e/cloud-usage.test.mjs`: admin navigation, responsive layouts, unavailable/stale data, explicit refresh request counts, non-admin access, and preservation of local editor projects.

Deploy through the registered `deploy-image-library-worker.yml` on dev with `task=cloud-usage-deploy` and a reference to this review. It calls the reusable `deploy-cloud-usage.yml`. It deploys only the existing Footy Worker, without migrations. Then dispatch the same registered workflow with `task=cloud-usage-refresh` to call `update-cloud-usage.yml` and publish the initial snapshot. The existing media deployment job is skipped for both usage modes. This works while the new workflow files exist only on dev; no default-branch promotion is needed. Check the workflow reports the expected dataset coverage. Never publish raw account snapshots as public site files or Actions artifacts. No main promotion is authorized.

### Activation authorization

The user replied **Continue** after the concrete request to deploy the admin endpoint and publish its first private snapshot. This approves the bounded rollout above, with existing resources and no migrations or quota changes. Direct dispatch of the new dev-only workflow returned GitHub HTTP 404; the registered media workflow therefore serves as a dispatcher for reusable jobs. Usage refresh mode cannot run the media deployment/migration job.
