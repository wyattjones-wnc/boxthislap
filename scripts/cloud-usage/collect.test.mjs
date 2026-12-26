import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DATASETS,
  GROUP_LIMIT,
  aggregate,
  r2Class,
  usageMetrics,
} from "../../modules/cloudUsage.js";
import { collectUsage, publishUsage, readDataset } from "./collect.mjs";
const account = "a".repeat(32);
const row = {
  dimensions: { scriptName: "worker", actionType: "GetObject" },
  sum: { requests: 10, errors: 2, rowsRead: 25, cpuTimeUs: 5000 },
  max: { payloadSize: 100 },
};
const fetcher = async (url) => {
  if (url.endsWith("graphql"))
    return Response.json({
      data: { viewer: { accounts: [{ metrics: [row] }] } },
    });
  return Response.json({
    success: true,
    result: [{ id: "resource", name: "Resource" }],
  });
};
test("collector covers every service and both periods without D1 queries or bucket-object listings", async () => {
  const calls = [];
  const snapshot = await collectUsage({
    account,
    token: "secret",
    root: process.cwd(),
    now: new Date("2026-12-19T12:00:00Z"),
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return fetcher(url, options);
    },
  });
  assert.equal(snapshot.version, 1);
  assert.equal(Object.keys(snapshot.datasets).length, 17);
  assert.equal(calls.length, 22);
  assert.equal(snapshot.periods.today.start, "2026-12-19T00:00:00.000Z");
  assert.equal(snapshot.periods.month.start, "2026-12-01T00:00:00.000Z");
  assert.ok(
    snapshot.repository.resources.some(
      (r) => r.name === "box-this-lap-image-library",
    ),
  );
  assert.ok(
    snapshot.repository.workflows.some(
      (w) => w.name === "update-cloud-usage.yml",
    ),
  );
  assert.ok(
    calls.every(
      (c) => !c.url.includes("/query") && !c.url.includes("/objects"),
    ),
  );
  assert.ok(!JSON.stringify(snapshot).includes("secret"));
});
test("denied and incomplete datasets never become zero totals", async () => {
  const denied = await readDataset(
    account,
    "secret",
    "workers",
    "2026-12-19T00:00:00Z",
    "2026-12-19T12:00:00Z",
    async () => Response.json({ errors: [{ message: "Not authorized" }] }),
  );
  assert.equal(denied.status, "unavailable");
  assert.equal(aggregate(denied, "requests"), null);
  const partial = await readDataset(
    account,
    "secret",
    "workers",
    "2026-12-19T00:00:00Z",
    "2026-12-19T12:00:00Z",
    async () =>
      Response.json({
        data: {
          viewer: { accounts: [{ metrics: Array(GROUP_LIMIT).fill(row) }] },
        },
      }),
  );
  assert.equal(partial.status, "partial");
  assert.equal(aggregate(partial, "requests"), null);
  assert.equal(
    aggregate({ status: "ok", storage: true, rows: [] }, "payloadSize"),
    null,
  );
  assert.equal(aggregate({ status: "ok", rows: [] }, "requests"), 0);
  assert.equal(
    aggregate({ status: "ok", rows: [{ sum: {} }] }, "requests"),
    null,
  );
});
test("one unavailable source leaves other native datasets measurable", async () => {
  const snapshot = await collectUsage({
    account,
    token: "secret",
    fetchImpl: async (url, options) => {
      if (options?.body?.includes(DATASETS.kv.field))
        return Response.json({ errors: [{ message: "Dataset unavailable" }] });
      return fetcher(url, options);
    },
  });
  const metrics = usageMetrics(snapshot);
  assert.equal(
    metrics.find((m) => m.service === "Workers" && m.label === "Requests")
      .value,
    10,
  );
  assert.equal(
    metrics.find((m) => m.service === "KV" && m.label === "Read operations")
      .value,
    null,
  );
});
test("R2 classification retains unknown actions and does not offer false monthly billing headroom", () => {
  assert.equal(r2Class("GetObject"), "B");
  assert.equal(r2Class("PutObject"), "A");
  assert.equal(r2Class("DeleteObject"), "free");
  assert.equal(r2Class("FutureOperation"), "unknown");
  const metrics = usageMetrics(
    { datasets: { "month.r2": { status: "ok", rows: [row] } } },
    "month",
  );
  assert.equal(
    metrics.find((m) => m.service === "R2" && m.label === "Class B").value,
    10,
  );
  assert.equal(
    metrics.find((m) => m.service === "R2" && m.label === "Class B").free,
    null,
  );
});
test("publication is one namespaced KV write and preserves the previous snapshot on total failure", async () => {
  const calls = [];
  await publishUsage(
    { datasets: { workers: { status: "ok" } } },
    account,
    "secret",
    async (url, options) => {
      calls.push({ url, options });
      return Response.json({ success: true });
    },
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.method, "PUT");
  assert.ok(calls[0].url.includes("cloud-usage%3Av1%3Asnapshot"));
  await assert.rejects(
    publishUsage(
      { datasets: { workers: { status: "unavailable" } } },
      account,
      "secret",
      fetcher,
    ),
    /keeping the previous/,
  );
});
