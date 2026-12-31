import { SNAPSHOT_KEY, REFRESH_KEY } from "../../../modules/cloudUsage.js";
const fail = (status, message) => Object.assign(new Error(message), { status });
export async function readCloudUsage(env) {
  if (!env.CLOUD_USAGE)
    throw fail(503, "Cloud usage storage is not connected.");
  const snapshot = await env.CLOUD_USAGE.get(SNAPSHOT_KEY, {
    type: "json",
    cacheTtl: 60,
  });
  if (
    snapshot &&
    (snapshot.version !== 1 || !snapshot.datasets || !snapshot.sampledAt)
  )
    throw fail(503, "The usage snapshot is invalid. Request an update.");
  return snapshot;
}
export async function refreshCloudUsage(
  env,
  fetchImpl = fetch,
  now = Date.now(),
) {
  if (!env.CLOUD_USAGE || !env.GITHUB_ACTIONS_TOKEN || !env.GITHUB_REPOSITORY)
    throw fail(503, "Cloud usage refresh is not connected.");
  const previous = await env.CLOUD_USAGE.get(REFRESH_KEY, "json");
  if (previous && Number(previous.time) + 900000 > now)
    return {
      queued: false,
      nextRefreshAt: new Date(Number(previous.time) + 900000).toISOString(),
    };
  await env.CLOUD_USAGE.put(REFRESH_KEY, JSON.stringify({ time: now }), {
    expirationTtl: 900,
  });
  const response = await fetchImpl(
    `https://api.github.com/repos/${env.GITHUB_REPOSITORY}/actions/workflows/deploy-image-library-worker.yml/dispatches`,
    {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${env.GITHUB_ACTIONS_TOKEN}`,
        "Content-Type": "application/json",
        "User-Agent": "box-this-lap-usage",
      },
      body: JSON.stringify({
        ref: "dev",
        inputs: {
          task: "cloud-usage-refresh",
          apply_migrations: false,
          deploy_footy: false,
          usage_review:
            "docs/cloud-usage.md — approved manual snapshot update; no deployment or migration",
        },
      }),
      signal: AbortSignal.timeout(15000),
    },
  ).catch(async () => {
    await env.CLOUD_USAGE.delete(REFRESH_KEY);
    throw fail(
      503,
      "Could not reach GitHub to request the usage update. Try again.",
    );
  });
  if (!response.ok) {
    await env.CLOUD_USAGE.delete(REFRESH_KEY);
    const reason =
      {
        401: "The refresh credential is invalid or expired.",
        403: "The refresh credential needs Actions write access to this repository, or GitHub has rate limited it.",
        404: "The refresh workflow is unavailable or the refresh credential cannot access it.",
        422: "GitHub rejected the refresh workflow inputs or dev ref.",
        429: "GitHub has rate limited the refresh. Try again later.",
      }[response.status] || "GitHub is temporarily unavailable. Try again.";
    throw fail(
      503,
      `Could not start the usage update (GitHub HTTP ${response.status}). ${reason}`,
    );
  }
  return {
    queued: true,
    requestedAt: new Date(now).toISOString(),
    nextRefreshAt: new Date(now + 900000).toISOString(),
  };
}
