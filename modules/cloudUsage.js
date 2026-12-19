/** @typedef {{dimensions?: Record<string, string>, sum?: Record<string, number>, max?: Record<string, number>}} UsageRow */
/** @typedef {{status: string, storage?: boolean, rows: UsageRow[], error?: string}} UsageDataset */
export const SNAPSHOT_KEY = "cloud-usage:v1:snapshot";
export const REFRESH_KEY = "cloud-usage:v1:refresh";
export const USAGE_KV_ID = "18bc15da284647deb5eda7baf59a0cd9";
export const GROUP_LIMIT = 2000;
/** @type {Record<string, { field: string, dimensions: string, select: string, storage?: boolean, source: string }>} */
export const DATASETS = {
  workers: {
    field: "workersInvocationsAdaptive",
    dimensions: "scriptName",
    select: "sum { requests errors cpuTimeUs }",
    source: "Workers",
  },
  d1: {
    field: "d1AnalyticsAdaptiveGroups",
    dimensions: "databaseId",
    select: "sum { rowsRead rowsWritten readQueries writeQueries }",
    source: "D1",
  },
  r2: {
    field: "r2OperationsAdaptiveGroups",
    dimensions: "bucketName actionType actionStatus storageClass",
    select: "sum { requests responseBytes }",
    source: "R2",
  },
  kv: {
    field: "kvOperationsAdaptiveGroups",
    dimensions: "namespaceId actionType",
    select: "sum { requests }",
    source: "KV",
  },
  doRequests: {
    field: "durableObjectsInvocationsAdaptiveGroups",
    dimensions: "namespaceId scriptName",
    select: "sum { requests errors }",
    source: "Durable Objects",
  },
  doWork: {
    field: "durableObjectsPeriodicGroups",
    dimensions: "namespaceId",
    select:
      "sum { rowsRead rowsWritten storageReadUnits storageWriteUnits duration cpuTime }",
    source: "Durable Objects",
  },
  d1Storage: {
    field: "d1StorageAdaptiveGroups",
    dimensions: "databaseId",
    select: "max { databaseSizeBytes }",
    storage: true,
    source: "D1",
  },
  r2Storage: {
    field: "r2StorageAdaptiveGroups",
    dimensions: "bucketName storageClass",
    select: "max { payloadSize metadataSize objectCount }",
    storage: true,
    source: "R2",
  },
  kvStorage: {
    field: "kvStorageAdaptiveGroups",
    dimensions: "namespaceId",
    select: "max { byteCount keyCount }",
    storage: true,
    source: "KV",
  },
  doStorage: {
    field: "durableObjectsSqlStorageGroups",
    dimensions: "namespaceId",
    select: "max { storedBytes }",
    storage: true,
    source: "Durable Objects",
  },
  doKvStorage: {
    field: "durableObjectsStorageGroups",
    dimensions: "",
    select: "max { storedBytes }",
    storage: true,
    source: "Durable Objects",
  },
};
const classA = new Set([
  "ListBuckets",
  "ListObjects",
  "ListObjectsV2",
  "ListMultipartUploads",
  "ListParts",
  "PutObject",
  "CopyObject",
  "CreateMultipartUpload",
  "UploadPart",
  "UploadPartCopy",
  "CompleteMultipartUpload",
  "CreateBucket",
  "LifecycleStorageTierTransition",
  "PutBucket",
  "PutBucketOwnershipControls",
  "PutBucketCors",
  "PutBucketLifecycleConfiguration",
  "PutBucketEncryption",
]);
const classB = new Set([
  "HeadBucket",
  "HeadObject",
  "GetObject",
  "GetBucketLocation",
  "GetBucketCors",
  "GetBucketLifecycleConfiguration",
  "GetBucketEncryption",
  "UsageSummary",
  "GetBucketUsage",
]);
/** @param {string} action */
export function r2Class(action) {
  if (classA.has(action)) return "A";
  if (classB.has(action)) return "B";
  if (
    [
      "DeleteObject",
      "DeleteObjects",
      "AbortMultipartUpload",
      "DeleteBucket",
    ].includes(action)
  )
    return "free";
  return "unknown";
}
/**
 * @param {UsageDataset | null | undefined} dataset
 * @param {string} field
 * @param {(row: UsageRow) => boolean} [filter]
 */
export function aggregate(dataset, field, filter = () => true) {
  if (!dataset || dataset.status !== "ok") return null;
  if (!dataset.rows.length && dataset.storage) return null;
  const rows = dataset.rows.filter(filter);
  if (rows.some((row) => !Number.isFinite((row.sum || row.max)?.[field])))
    return null;
  return rows.reduce(
    (sum, row) => sum + Number((row.sum || row.max)?.[field] || 0),
    0,
  );
}
/** @param {{datasets?: Record<string, UsageDataset>} | null | undefined} snapshot */
export function usageMetrics(snapshot, period = "today") {
  /** @param {string} id */
  const get = (id) => snapshot?.datasets?.[`${period}.${id}`];
  /** @param {string} id */
  const store = (id) => snapshot?.datasets?.[`today.${id}`];
  const daily = period === "today";
  /**
   * @param {string} service
   * @param {string} label
   * @param {number | null} value
   * @param {string} [unit]
   * @param {number | null} [free]
   * @param {string} [allowance]
   * @param {string} [source]
   */
  const metric = (
    service,
    label,
    value,
    unit = "operations",
    free = null,
    allowance = "",
    source = "",
  ) => ({ service, label, value, unit, free, allowance, source });
  /** @param {string} id @param {string} field @param {(row: UsageRow) => boolean} [filter] */
  const sum = (id, field, filter) => aggregate(get(id), field, filter);
  return [
    metric(
      "Workers",
      "Requests",
      sum("workers", "requests"),
      "requests",
      daily ? 100000 : null,
      daily ? "100,000 / day" : "",
      "workers",
    ),
    metric(
      "Workers",
      "CPU time",
      sum("workers", "cpuTimeUs"),
      "microseconds",
      null,
      "10 ms / invocation on Free",
      "workers",
    ),
    metric(
      "Workers",
      "Log ingestion",
      null,
      "events",
      null,
      "Not available from this collector; see Cloudflare Logs",
      "logs",
    ),
    metric(
      "Workers",
      "Errors",
      sum("workers", "errors"),
      "errors",
      null,
      "",
      "workers",
    ),
    metric(
      "D1",
      "Rows read",
      sum("d1", "rowsRead"),
      "rows",
      daily ? 5000000 : null,
      daily ? "5 million / day" : "",
      "d1",
    ),
    metric(
      "D1",
      "Rows written",
      sum("d1", "rowsWritten"),
      "rows",
      daily ? 100000 : null,
      daily ? "100,000 / day" : "",
      "d1",
    ),
    metric(
      "D1",
      "Peak storage today",
      aggregate(store("d1Storage"), "databaseSizeBytes"),
      "bytes",
      null,
      "5 GB total on Free",
      "d1Storage",
    ),
    metric(
      "R2",
      "Class A",
      sum(
        "r2",
        "requests",
        (r) => r2Class(r.dimensions?.actionType || "") === "A",
      ),
      "operations",
      null,
      "1 million / month",
      "r2",
    ),
    metric(
      "R2",
      "Class B",
      sum(
        "r2",
        "requests",
        (r) => r2Class(r.dimensions?.actionType || "") === "B",
      ),
      "operations",
      null,
      "10 million / month",
      "r2",
    ),
    metric(
      "R2",
      "Other operations",
      sum("r2", "requests", (r) =>
        ["unknown", "free"].includes(r2Class(r.dimensions?.actionType || "")),
      ),
      "operations",
      null,
      "See operation details",
      "r2",
    ),
    metric(
      "R2",
      "Peak stored data today",
      aggregate(store("r2Storage"), "payloadSize"),
      "bytes",
      null,
      "10 GB-month free; peak is not GB-month",
      "r2Storage",
    ),
    ...["read", "write", "list", "delete"].map((action) =>
      metric(
        "KV",
        `${action[0].toUpperCase()}${action.slice(1)} operations`,
        sum(
          "kv",
          "requests",
          (r) => (r.dimensions?.actionType || "") === action,
        ),
        "operations",
        daily ? (action === "read" ? 100000 : 1000) : null,
        daily ? (action === "read" ? "100,000 / day" : "1,000 / day") : "",
        "kv",
      ),
    ),
    metric(
      "KV",
      "Peak storage today",
      aggregate(store("kvStorage"), "byteCount"),
      "bytes",
      null,
      "1 GB total on Free",
      "kvStorage",
    ),
    metric(
      "Durable Objects",
      "Requests",
      sum("doRequests", "requests"),
      "requests",
      daily ? 100000 : null,
      daily ? "100,000 / day" : "",
      "doRequests",
    ),
    metric(
      "Durable Objects",
      "Duration",
      sum("doWork", "duration"),
      "GB-seconds",
      daily ? 13000 : null,
      daily ? "13,000 GB-s / day" : "",
      "doWork",
    ),
    metric(
      "Durable Objects",
      "SQL rows read",
      sum("doWork", "rowsRead"),
      "rows",
      daily ? 5000000 : null,
      daily ? "5 million / day" : "",
      "doWork",
    ),
    metric(
      "Durable Objects",
      "SQL rows written",
      sum("doWork", "rowsWritten"),
      "rows",
      daily ? 100000 : null,
      daily ? "100,000 / day" : "",
      "doWork",
    ),
    metric(
      "Durable Objects",
      "Peak SQL storage today",
      aggregate(store("doStorage"), "storedBytes"),
      "bytes",
      null,
      "5 GB total on Free",
      "doStorage",
    ),
    metric(
      "Durable Objects",
      "Legacy storage read units",
      sum("doWork", "storageReadUnits"),
      "units",
      null,
      "Plan-specific",
      "doWork",
    ),
    metric(
      "Durable Objects",
      "Legacy storage write units",
      sum("doWork", "storageWriteUnits"),
      "units",
      null,
      "Plan-specific",
      "doWork",
    ),
    metric(
      "Durable Objects",
      "Peak legacy storage today",
      aggregate(store("doKvStorage"), "storedBytes"),
      "bytes",
      null,
      "Plan-specific",
      "doKvStorage",
    ),
  ];
}
