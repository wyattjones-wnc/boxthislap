# Footy Push Notifications

This setup uses a Cloudflare Worker with KV and the shared Rankings D1 database so manager-specific Footy match notifications can be delivered even when the site is not open. The same browser push subscription also carries opt-in Formula 1 weekly deadline alerts, backed by the Formula 1 D1 database.

## Pieces

- `service-worker.js`: receives encrypted push payloads and displays their notification details directly, with `/pending` support for legacy empty wakeups.
- `workers/footy-push`: Cloudflare Worker that stores authenticated manager push subscriptions, checks the Footy schedule, resolves current followed-team and match-specific recipients from D1, and sends encrypted Web Push notifications.
- Formula 1 subscribers receive alerts 24 hours, 12 hours, and 1 hour before the weekly deadline, plus a deadline-passed alert containing the race start time.
- `FOOTY_PUSH_ENDPOINT` in `modules/siteConfig.js`: the deployed Worker URL used by the site.
- `FOOTY_PUSH_ENDPOINT` in `service-worker.js`: the same deployed Worker URL used by the background service worker.
- `FOOTY_SCHEDULE_URL` / `NOTIFICATION_URL`: production schedule and destination.
- `FOOTY_DEV_SCHEDULE_URL` / `DEV_NOTIFICATION_URL`: development schedule and destination. The Worker selects these when the subscription's saved page URL is under `/boxthislap/dev/`.

## Cloudflare Setup

1. Create a Cloudflare KV namespace.
2. Put the namespace ID into `workers/footy-push/wrangler.toml`.
3. Generate VAPID keys:

   ```bash
   node scripts/generate-vapid-keys.mjs
   ```

4. In the Worker, set secrets:

   ```bash
   wrangler secret put VAPID_PUBLIC_KEY
   wrangler secret put VAPID_PRIVATE_KEY
   ```

5. Update `VAPID_SUBJECT` in `wrangler.toml` to a real `mailto:` or website URL.
6. Set `AUTH_SECRET` to the same secret used by the Rankings Worker:

   ```bash
   wrangler secret put AUTH_SECRET
   ```

7. Apply `workers/rankings/migrations/0005_manager_followed_teams.sql` to the shared `rankings` D1 database.
8. Apply `workers/rankings/migrations/0007_manager_match_notifications.sql` to the same database.
9. Push the reviewed Footy Push changes to `dev`. The path-triggered GitHub Actions workflow tests, validates, and deploys the Worker using encrypted repository secrets. A manual deployment can also be requested from GitHub Actions or with an authenticated GitHub CLI:

   ```bash
   gh workflow run deploy-footy-push-worker.yml --ref dev
   ```

10. Copy the deployed Worker URL into both:

- `modules/siteConfig.js` as `FOOTY_PUSH_ENDPOINT`
- `service-worker.js` as `FOOTY_PUSH_ENDPOINT`

Main and dev use the same Worker and VAPID keys. Each service-worker scope creates its own browser subscription; the Worker stores the subscribing page URL and sends that subscription alerts from the matching schedule with a matching notification link.

## Cron

The first cron is set to every 15 minutes:

```toml
crons = ["*/15 * * * *"]
```

The Worker is designed so this can later become every minute:

```toml
crons = ["* * * * *"]
```

If you change to one minute, also set:

```toml
NOTIFICATION_LOOKBACK_MINUTES = "2"
```

For the 15 minute schedule, the current lookback is 16 minutes so a run that starts slightly late still catches due notifications.

## How Duplicate Prevention Works

Each sent alert writes a KV key using:

```text
sent:{matchKey}:{offset}:{managerId}
```

The event's canonical home and away team IDs are intersected with each manager's current followed teams immediately before delivery. A match is also eligible when its stable match ID appears in that manager's `manager_match_notifications` rows. A manager following both teams or explicitly selecting the same match still receives one alert for the event and offset.

Offsets:

- `2h`
- `1h`
- `start`

## iPhone Notes

On iPhone, Web Push requires:

- iOS/iPadOS 16.4 or later.
- The site saved to the Home Screen.
- Notification permission granted from a direct tap on the Footy bell button.

## Testing

After deploy, use:

```bash
curl https://YOUR_WORKER.workers.dev/health
curl https://YOUR_WORKER.workers.dev/vapid-public-key
```

To manually run the check:

```bash
curl -X POST https://YOUR_WORKER.workers.dev/run
```

If `ADMIN_RUN_TOKEN` is set as a Worker secret, include:

```bash
curl -X POST https://YOUR_WORKER.workers.dev/run -H "Authorization: Bearer TOKEN"
```

## Admin device tests

In Account Settings, admins can enable **Show notification test buttons**. This
preference is saved on the current browser/device and is off by default. Test
buttons appear beside the Footy and Formula 1 bells and draft device-alert controls.
Enable the relevant alerts first, then select **Test push**. A successful request
means the push provider accepted it; verify that the notification arrives on the
device to confirm delivery. A generic fallback notification still indicates that
the background wakeup arrived, but its queued details were unavailable.

`POST /test` requires a signed admin access token, an active subscription owned by
that admin, and the selected topic enabled. It targets only the supplied device,
preserves existing pending alerts, and uses a best-effort KV cooldown of one minute
per device and alert type, so testing Footy does not block a Formula 1 test. Each click uses bounded KV reads/writes and one push request, with no
D1 queries, subscription scans, new scheduled jobs, or migrations.

## Generic notification fallback

“An alert is ready. Open Box This Lap to check for updates.” means the service worker received a push but could not load its details. Legacy empty pushes fetch `/pending` from Cloudflare KV, where propagation delays, expired or consumed queues, or network failures can leave the details unavailable. This message alone does not identify the triggering topic.

New sends include the title, body, tag, and destination in an RFC 8291 encrypted `aes128gcm` payload using the subscription’s `p256dh` and `auth` keys. The phone displays these without a `/pending` request, so F1 alerts retain their deadline details and F1 destination even when that request would fail. Pending queues remain available during the rollout for older service workers. Reopen the installed dev app after publication so its service worker can update.
