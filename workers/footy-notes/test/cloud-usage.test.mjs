import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "../src/index.js";
import { readCloudUsage, refreshCloudUsage } from "../src/cloud-usage.js";
import { SNAPSHOT_KEY, REFRESH_KEY } from "../../../modules/cloudUsage.js";
function fixture(managerId = "6") {
  const values = new Map();
  let reads = 0,
    writes = 0;
  const env = {
    ADMIN_MANAGER_IDS: "6",
    ALLOWED_ORIGINS: "https://site.test",
    GITHUB_ACTIONS_TOKEN: "secret",
    GITHUB_REPOSITORY: "owner/repo",
    CLOUD_USAGE: {
      async get(key) {
        reads++;
        return values.get(key) || null;
      },
      async put(key, value) {
        writes++;
        values.set(key, JSON.parse(value));
      },
      async delete(key) {
        values.delete(key);
      },
    },
    MANAGER_AUTH: { fetch: async () => Response.json({ ok: true, managerId }) },
    MEDIA_BUDGET: {
      idFromName: (n) => n,
      get: () => ({
        fetch: async () =>
          Response.json({ storage: 10, config: { enabled: true } }),
      }),
    },
  };
  const call = (token, method = "GET") =>
    worker.fetch(
      new Request("https://footy.test/api/cloud-usage", {
        method,
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      }),
      env,
      {},
    );
  return { env, values, call, counts: () => ({ reads, writes }) };
}
test("usage is admin-only and unauthorized requests touch no snapshot storage", async () => {
  const owner = fixture();
  assert.equal((await owner.call()).status, 401);
  assert.deepEqual(owner.counts(), { reads: 0, writes: 0 });
  const other = fixture("8");
  assert.equal((await other.call("token")).status, 403);
  assert.deepEqual(other.counts(), { reads: 0, writes: 0 });
});
test("GET combines the private provider snapshot and live shared image guard without scans", async () => {
  const f = fixture();
  f.values.set(SNAPSHOT_KEY, {
    version: 1,
    sampledAt: "2026-12-19T00:00:00Z",
    datasets: {},
  });
  const response = await f.call("token");
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.snapshot.version, 1);
  assert.equal(body.imageBudget.status, "ok");
  assert.equal(body.imageBudget.value.storage, 10);
  assert.deepEqual(f.counts(), { reads: 1, writes: 0 });
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});
test("missing and invalid snapshots are distinguished", async () => {
  const f = fixture();
  assert.equal(await readCloudUsage(f.env), null);
  f.values.set(SNAPSHOT_KEY, { version: 4 });
  await assert.rejects(readCloudUsage(f.env), /invalid/);
});
test("refresh dispatches only the fixed dev workflow and applies a bounded best-effort cooldown", async () => {
  const f = fixture();
  const calls = [];
  const now = Date.parse("2026-12-19T12:00:00Z");
  const dispatch = async (url, options) => {
    calls.push({ url, options });
    return new Response(null, { status: 204 });
  };
  const first = await refreshCloudUsage(f.env, dispatch, now);
  assert.equal(first.queued, true);
  const second = await refreshCloudUsage(f.env, dispatch, now + 1000);
  assert.equal(second.queued, false);
  assert.equal(calls.length, 1);
  assert.equal(JSON.parse(calls[0].options.body).ref, "dev");
  assert.equal(
    JSON.parse(calls[0].options.body).inputs.task,
    "cloud-usage-refresh",
  );
  assert.equal(
    JSON.parse(calls[0].options.body).inputs.apply_migrations,
    false,
  );
  assert.equal(JSON.parse(calls[0].options.body).inputs.deploy_footy, false);
  assert.ok(
    calls[0].url.endsWith("/deploy-image-library-worker.yml/dispatches"),
  );
});
test("a failed dispatch releases its cooldown without exposing upstream secrets", async () => {
  const f = fixture();
  await assert.rejects(
    refreshCloudUsage(
      f.env,
      async () => new Response("secret", { status: 403 }),
    ),
    /GitHub HTTP 403/,
  );
  assert.ok(!f.values.has(REFRESH_KEY));
});

test("POST returns actionable dispatch errors and permits a retry without exposing upstream content", async (t) => {
  const f = fixture();
  const dispatch = t.mock.method(globalThis, "fetch");
  t.mock.method(console, "error", () => {});
  for (const [status, detail] of [
    [401, "invalid or expired"],
    [403, "Actions write access"],
    [404, "workflow is unavailable"],
    [422, "inputs or dev ref"],
    [429, "rate limited"],
    [500, "temporarily unavailable"],
  ]) {
    dispatch.mock.mockImplementation(
      async () => new Response("private upstream secret", { status }),
    );
    const response = await f.call("token", "POST");
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.ok, false);
    assert.ok(body.error.includes(`GitHub HTTP ${status}`));
    assert.ok(body.error.includes(detail));
    assert.ok(!body.error.includes("private upstream secret"));
    assert.ok(!body.error.includes("Footy data could not be saved"));
    assert.ok(!f.values.has(REFRESH_KEY));
  }
  dispatch.mock.mockImplementation(async () => {
    throw new Error("private transport secret");
  });
  const unavailable = await f.call("token", "POST");
  assert.equal(unavailable.status, 503);
  assert.equal(
    (await unavailable.json()).error,
    "Could not reach GitHub to request the usage update. Try again.",
  );
  assert.ok(!f.values.has(REFRESH_KEY));

  dispatch.mock.mockImplementation(
    async () => new Response(null, { status: 204 }),
  );
  const retry = await f.call("token", "POST");
  assert.equal(retry.status, 202);
  assert.equal((await retry.json()).queued, true);
  assert.ok(f.values.has(REFRESH_KEY));
});

async function appFixture() {
  const f = fixture();
  const keys = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  );
  const der = await crypto.subtle.exportKey("pkcs8", keys.privateKey);
  const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(der).toString("base64")}\n-----END PRIVATE KEY-----`;
  Object.assign(f.env, {
    GITHUB_APP_ID: "123",
    GITHUB_APP_INSTALLATION_ID: "456",
    GITHUB_APP_PRIVATE_KEY: pem,
  });
  return { ...f, keys };
}

test("App authentication signs a valid short-lived JWT and renews a repository-scoped token after cooldown", async () => {
  const f = await appFixture();
  const now = Date.parse("2026-12-31T12:00:00Z");
  let minted = 0,
    dispatched = 0;
  const request = async (url, options) => {
    if (url.endsWith("/app/installations/456/access_tokens")) {
      const jwt = options.headers.Authorization.slice(7);
      const [header, claims, signature] = jwt.split(".");
      assert.deepEqual(JSON.parse(Buffer.from(header, "base64url")), {
        alg: "RS256",
        typ: "JWT",
      });
      const payload = JSON.parse(Buffer.from(claims, "base64url"));
      assert.equal(payload.iss, "123");
      assert.equal(payload.exp - payload.iat, 600);
      assert.equal(
        await crypto.subtle.verify(
          "RSASSA-PKCS1-v1_5",
          f.keys.publicKey,
          Buffer.from(signature, "base64url"),
          new TextEncoder().encode(`${header}.${claims}`),
        ),
        true,
      );
      assert.deepEqual(JSON.parse(options.body), {
        repositories: ["repo"],
        permissions: { actions: "write" },
      });
      minted++;
      return Response.json({ token: `installation-${minted}` });
    }
    dispatched++;
    assert.equal(
      options.headers.Authorization,
      `Bearer installation-${minted}`,
    );
    assert.ok(url.endsWith("/deploy-image-library-worker.yml/dispatches"));
    return new Response(null, { status: 204 });
  };
  assert.equal((await refreshCloudUsage(f.env, request, now)).queued, true);
  assert.equal(
    (await refreshCloudUsage(f.env, request, now + 1000)).queued,
    false,
  );
  assert.equal(minted, 1);
  delete f.env.GITHUB_ACTIONS_TOKEN;
  assert.equal(
    (await refreshCloudUsage(f.env, request, now + 900001)).queued,
    true,
  );
  assert.equal(minted, 2);
  assert.equal(dispatched, 2);
  assert.deepEqual([...f.values.keys()], [REFRESH_KEY]);
  assert.ok(!JSON.stringify([...f.values.values()]).includes("installation-"));
});

test("partial or malformed App configuration fails safely without falling back to the expired personal token", async () => {
  const f = fixture();
  f.env.GITHUB_APP_ID = "123";
  const noFetch = async () => assert.fail("must not send a request");
  await assert.rejects(
    refreshCloudUsage(f.env, noFetch),
    /authentication is incomplete/,
  );
  assert.ok(!f.values.has(REFRESH_KEY));
  Object.assign(f.env, {
    GITHUB_APP_INSTALLATION_ID: "456",
    GITHUB_APP_PRIVATE_KEY: "private-invalid-secret",
  });
  await assert.rejects(refreshCloudUsage(f.env, noFetch), /PKCS#8 PEM/);
  assert.ok(!f.values.has(REFRESH_KEY));
});

test("App token issuance failures release cooldown, hide response bodies, and never dispatch", async () => {
  const f = await appFixture();
  for (const status of [401, 403, 404, 422, 429, 500]) {
    await assert.rejects(
      refreshCloudUsage(f.env, async (url) => {
        assert.ok(url.endsWith("/access_tokens"));
        return new Response("private upstream secret", { status });
      }),
      (error) =>
        error.status === 503 &&
        error.message.includes(`GitHub HTTP ${status}`) &&
        !error.message.includes("private upstream secret"),
    );
    assert.ok(!f.values.has(REFRESH_KEY));
  }
  for (const response of [Response.json({}), new Response("invalid-json")]) {
    await assert.rejects(
      refreshCloudUsage(f.env, async () => response),
      /did not return an installation token/,
    );
    assert.ok(!f.values.has(REFRESH_KEY));
  }
  await assert.rejects(
    refreshCloudUsage(f.env, async () => {
      throw new Error("private network secret");
    }),
    /Could not reach GitHub to authenticate/,
  );
  assert.ok(!f.values.has(REFRESH_KEY));
});
