import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DATASETS,
  GROUP_LIMIT,
  SNAPSHOT_KEY,
  USAGE_KV_ID,
} from "../../modules/cloudUsage.js";

export async function cloudJson(path, token, options = {}, fetchImpl = fetch) {
  const response = await fetchImpl(
    `https://api.cloudflare.com/client/v4/${path}`,
    {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(20000),
    },
  );
  const data = await response.json();
  if (!response.ok || data.success === false)
    throw new Error(
      `Cloudflare API unavailable (${response.status}). Check account analytics and resource permissions.`,
    );
  return data;
}
export async function readDataset(
  account,
  token,
  id,
  start,
  end,
  fetchImpl = fetch,
) {
  const definition = DATASETS[id];
  try {
    const query = `query{viewer{accounts(filter:{accountTag:${JSON.stringify(account)}}){metrics:${definition.field}(limit:${GROUP_LIMIT},filter:{datetime_geq:${JSON.stringify(start)},datetime_lt:${JSON.stringify(end)}}){${definition.dimensions ? `dimensions{${definition.dimensions}}` : ""} ${definition.select}}}}}`;
    const data = await cloudJson(
      "graphql",
      token,
      { method: "POST", body: JSON.stringify({ query }) },
      fetchImpl,
    );
    if (data.errors?.length)
      throw new Error(String(data.errors[0].message).slice(0, 250));
    const rows = data.data?.viewer?.accounts?.[0]?.metrics;
    if (!Array.isArray(rows))
      throw new Error("Account analytics returned no dataset.");
    return {
      status: rows.length >= GROUP_LIMIT ? "partial" : "ok",
      storage: Boolean(definition.storage),
      rows,
      ...(rows.length >= GROUP_LIMIT
        ? { error: "Group limit reached; totals are incomplete." }
        : {}),
    };
  } catch (error) {
    return {
      status: "unavailable",
      storage: Boolean(definition.storage),
      rows: [],
      error: error.message,
    };
  }
}
export async function repositoryInventory(root) {
  const resources = [];
  const coverageGaps = [];
  for (const dir of await readdir(resolve(root, "workers"))) {
    let source;
    try {
      source = await readFile(
        resolve(root, "workers", dir, "wrangler.toml"),
        "utf8",
      );
    } catch {
      continue;
    }
    resources.push({
      kind: "worker",
      name: source.match(/^name\s*=\s*"([^"]+)"/m)?.[1] || dir,
      config: `workers/${dir}/wrangler.toml`,
      scheduled: /\[triggers\]/.test(source),
    });
    if (/\[observability\][\s\S]*?enabled\s*=\s*true/.test(source))
      coverageGaps.push(
        `${dir}: Workers log ingestion is not measured by this collector.`,
      );
    for (const match of source.matchAll(/^\[\[([^\]]+)\]\]/gm)) {
      const type = match[1].replace(/^env\.[^.]+\./, "");
      if (
        ![
          "d1_databases",
          "kv_namespaces",
          "r2_buckets",
          "durable_objects.bindings",
          "services",
          "migrations",
        ].includes(type)
      )
        coverageGaps.push(
          `${dir}: ${match[1]} binding needs a usage collector.`,
        );
    }
    for (const match of source.matchAll(
      /^\[(ai|browser|images|vectorize|analytics_engine)\]/gm,
    ))
      coverageGaps.push(`${dir}: ${match[1]} binding needs a usage collector.`);
    for (const block of source.split(/(?=\[\[)/)) {
      const type = block.match(
        /^\[\[(d1_databases|kv_namespaces|r2_buckets|durable_objects.bindings)\]\]/,
      )?.[1];
      if (!type) continue;
      const field =
        type === "d1_databases"
          ? "database_name"
          : type === "r2_buckets"
            ? "bucket_name"
            : type === "kv_namespaces"
              ? "id"
              : "class_name";
      const name = block.match(
        new RegExp(`^${field}\\s*=\\s*"([^"\\n]+)"`, "m"),
      )?.[1];
      if (name) resources.push({ kind: type, name, owner: dir });
    }
  }
  const workflows = [];
  for (const file of await readdir(resolve(root, ".github/workflows"))) {
    const text = await readFile(
      resolve(root, ".github/workflows", file),
      "utf8",
    );
    workflows.push({ name: file, scheduled: /\n\s+schedule:/.test(text) });
  }
  return { resources, workflows, coverageGaps };
}
export async function collectUsage({
  account,
  token,
  now = new Date(),
  root = process.cwd(),
  fetchImpl = fetch,
}) {
  if (!account || !token)
    throw new Error("Cloudflare account credentials are not configured.");
  const end = now.toISOString(),
    today = new Date(end);
  today.setUTCHours(0, 0, 0, 0);
  const month = new Date(today);
  month.setUTCDate(1);
  const periods = {
    today: { start: today.toISOString(), end },
    month: { start: month.toISOString(), end },
  };
  const datasets = {},
    tasks = [];
  for (const [period, range] of Object.entries(periods))
    for (const [id, definition] of Object.entries(DATASETS)) {
      if (definition.storage && period !== "today") continue;
      tasks.push(async () => {
        datasets[`${period}.${id}`] = await readDataset(
          account,
          token,
          id,
          range.start,
          range.end,
          fetchImpl,
        );
      });
    }
  const inventories = {},
    endpoints = {
      workers: "workers/scripts",
      d1: "d1/database?per_page=100",
      r2: "r2/buckets?per_page=100",
      kv: "storage/kv/namespaces?per_page=100",
      durableObjects: "workers/durable_objects/namespaces?per_page=100",
    };
  for (const [kind, path] of Object.entries(endpoints))
    tasks.push(async () => {
      try {
        const data = await cloudJson(
          `accounts/${account}/${path}`,
          token,
          {},
          fetchImpl,
        );
        const resources = Array.isArray(data.result)
          ? data.result
          : data.result?.buckets || data.result?.namespaces;
        if (!Array.isArray(resources))
          throw new Error("Resource inventory returned no list.");
        const more =
          Number(data.result_info?.total_pages || 1) > 1 ||
          (kind !== "workers" && resources.length >= 100) ||
          Boolean(data.result?.cursor);
        inventories[kind] = {
          status: more ? "partial" : "ok",
          resources: resources.map((r) => ({
            id: r.uuid || r.id || r.name,
            name: r.name || r.title || r.id,
            script: r.script || r.script_name || null,
          })),
          ...(more
            ? {
                error:
                  "Inventory page limit reached; additional resources may exist.",
              }
            : {}),
        };
      } catch (error) {
        inventories[kind] = {
          status: "unavailable",
          resources: [],
          error: error.message,
        };
      }
    });
  let index = 0;
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      while (index < tasks.length) await tasks[index++]();
    }),
  );
  return {
    version: 1,
    sampledAt: end,
    revision: process.env.GITHUB_SHA || null,
    periods,
    datasets,
    inventories,
    repository: await repositoryInventory(root),
    note: "Provider analytics may be delayed or sampled. Free allowances are reference values, not a billing statement or spending cap.",
  };
}
export async function publishUsage(
  snapshot,
  account,
  token,
  fetchImpl = fetch,
) {
  if (!Object.values(snapshot.datasets).some((d) => d.status === "ok"))
    throw new Error(
      "No analytics datasets were available; keeping the previous snapshot.",
    );
  await cloudJson(
    `accounts/${account}/storage/kv/namespaces/${USAGE_KV_ID}/values/${encodeURIComponent(SNAPSHOT_KEY)}`,
    token,
    { method: "PUT", body: JSON.stringify(snapshot) },
    fetchImpl,
  );
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const snapshot = await collectUsage({
      account: process.env.CLOUDFLARE_ACCOUNT_ID,
      token: process.env.CLOUDFLARE_API_TOKEN,
    });
    const path = resolve(".tmp/cloud-usage/snapshot.json");
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify(snapshot));
    if (process.argv.includes("--publish"))
      await publishUsage(
        snapshot,
        process.env.CLOUDFLARE_ACCOUNT_ID,
        process.env.CLOUDFLARE_API_TOKEN,
      );
    console.log(
      JSON.stringify({
        sampledAt: snapshot.sampledAt,
        available: Object.values(snapshot.datasets).filter(
          (d) => d.status === "ok",
        ).length,
        total: Object.keys(snapshot.datasets).length,
        published: process.argv.includes("--publish"),
      }),
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
