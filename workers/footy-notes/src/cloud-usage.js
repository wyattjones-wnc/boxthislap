import { SNAPSHOT_KEY, REFRESH_KEY } from "../../../modules/cloudUsage.js";
const fail = (status, message) => Object.assign(new Error(message), { status });

const appFields = [
  "GITHUB_APP_ID",
  "GITHUB_APP_INSTALLATION_ID",
  "GITHUB_APP_PRIVATE_KEY",
];
const usesApp = (env) => appFields.some((field) => Boolean(env[field]));
const githubHeaders = (token) => ({
  Accept: "application/vnd.github+json",
  Authorization: `Bearer ${token}`,
  "Content-Type": "application/json",
  "User-Agent": "box-this-lap-usage",
  "X-GitHub-Api-Version": "2022-11-28",
});

function base64url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

async function workflowToken(env, fetchImpl, now) {
  if (!usesApp(env)) return env.GITHUB_ACTIONS_TOKEN;
  if (
    !appFields.every((field) => env[field]) ||
    !/^\d+$/.test(env.GITHUB_APP_ID) ||
    !/^\d+$/.test(env.GITHUB_APP_INSTALLATION_ID)
  )
    throw fail(
      503,
      "GitHub App refresh authentication is incomplete. Configure the app ID, installation ID, and private key.",
    );
  let jwt;
  try {
    // GitHub downloads PKCS#1 keys; setup converts them to Web Crypto's PKCS#8 format.
    const pem = String(env.GITHUB_APP_PRIVATE_KEY).trim();
    if (!pem.startsWith("-----BEGIN PRIVATE KEY-----"))
      throw new Error("PKCS#8 required");
    const der = Uint8Array.from(
      atob(pem.replace(/-----[^-]+-----/g, "").replace(/\s/g, "")),
      (c) => c.charCodeAt(0),
    );
    const key = await crypto.subtle.importKey(
      "pkcs8",
      der,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const encode = (value) =>
      base64url(new TextEncoder().encode(JSON.stringify(value)));
    const seconds = Math.floor(now / 1000);
    const payload = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({ iss: String(env.GITHUB_APP_ID), iat: seconds - 60, exp: seconds + 540 })}`;
    const signature = await crypto.subtle.sign(
      "RSASSA-PKCS1-v1_5",
      key,
      new TextEncoder().encode(payload),
    );
    jwt = `${payload}.${base64url(signature)}`;
  } catch {
    throw fail(
      503,
      "The GitHub App private key could not be loaded. Configure a PKCS#8 PEM private key.",
    );
  }
  let response;
  try {
    response = await fetchImpl(
      `https://api.github.com/app/installations/${env.GITHUB_APP_INSTALLATION_ID}/access_tokens`,
      {
        method: "POST",
        headers: githubHeaders(jwt),
        body: JSON.stringify({
          repositories: [env.GITHUB_REPOSITORY.split("/")[1]],
          permissions: { actions: "write" },
        }),
        signal: AbortSignal.timeout(15000),
      },
    );
  } catch {
    throw fail(
      503,
      "Could not reach GitHub to authenticate the refresh. Try again.",
    );
  }
  if (!response.ok)
    throw fail(
      503,
      `GitHub App authentication failed (GitHub HTTP ${response.status}). Check the app key, installation ID, and repository Actions write permission.`,
    );
  const result = await response.json().catch(() => null);
  if (typeof result?.token !== "string" || !result.token)
    throw fail(503, "GitHub did not return an installation token. Try again.");
  return result.token;
}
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
  if (
    !env.CLOUD_USAGE ||
    (!usesApp(env) && !env.GITHUB_ACTIONS_TOKEN) ||
    !env.GITHUB_REPOSITORY
  )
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
  try {
    const token = await workflowToken(env, fetchImpl, now);
    const response = await fetchImpl(
      `https://api.github.com/repos/${env.GITHUB_REPOSITORY}/actions/workflows/deploy-image-library-worker.yml/dispatches`,
      {
        method: "POST",
        headers: githubHeaders(token),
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
      throw fail(
        503,
        "Could not reach GitHub to request the usage update. Try again.",
      );
    });
    if (!response.ok) {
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
  } catch (error) {
    await env.CLOUD_USAGE.delete(REFRESH_KEY);
    throw error;
  }
}
