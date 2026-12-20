import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FOOTY_MATCH_NOTES_ENDPOINT } from "../../../modules/siteConfig";
import { DATASETS, usageMetrics } from "../../../modules/cloudUsage";
import { FloatingField } from "../../components/FloatingField/FloatingField";
import styles from "./CloudUsage.module.css";
type Dataset = {
  status: string;
  storage?: boolean;
  rows: {
    dimensions?: Record<string, string>;
    sum?: Record<string, number>;
    max?: Record<string, number>;
  }[];
  error?: string;
};
type Snapshot = {
  version: number;
  sampledAt: string;
  periods: Record<string, { start: string; end: string }>;
  datasets: Record<string, Dataset>;
  inventories: Record<
    string,
    {
      status: string;
      resources: { id: string; name: string; script?: string }[];
      error?: string;
    }
  >;
  repository: {
    resources: {
      kind: string;
      name: string;
      owner?: string;
      config?: string;
      scheduled?: boolean;
    }[];
    workflows: { name: string; scheduled: boolean }[];
    coverageGaps?: string[];
  };
};
type Budget = {
  config: {
    storageLimit: number;
    readLimit: number;
    writeLimit: number;
    dailyLimit?: number;
    enabled: boolean;
    initialized?: boolean;
  };
  storage: number;
  reads: number;
  writes: number;
  daily: number;
};
type Report = {
  snapshot: Snapshot | null;
  imageBudget: { status: string; value: Budget | null };
};
export async function usageApi<T>(
  method = "GET",
  signal?: AbortSignal,
): Promise<T> {
  if (!window.boxThisLapGetManagerAccessToken) {
    await new Promise<void>((resolve) => {
      const ready = () => {
        clearTimeout(timer);
        window.removeEventListener("boxthislap:manager-auth-ready", ready);
        signal?.removeEventListener("abort", ready);
        resolve();
      };
      const timer = window.setTimeout(ready, 5000);
      window.addEventListener("boxthislap:manager-auth-ready", ready, {
        once: true,
      });
      signal?.addEventListener("abort", ready, { once: true });
      if (window.boxThisLapGetManagerAccessToken || signal?.aborted) ready();
    });
  }
  signal?.throwIfAborted();
  const token = await window.boxThisLapGetManagerAccessToken?.();
  if (!token) throw new Error("Sign in again to view Cloudflare usage.");
  const response = await fetch(
    `${FOOTY_MATCH_NOTES_ENDPOINT}/api/cloud-usage`,
    {
      method,
      headers: { Authorization: `Bearer ${token}` },
      signal: signal || AbortSignal.timeout(30000),
    },
  );
  const value = await response.json();
  if (!response.ok)
    throw new Error(value.error || "Cloud usage is unavailable.");
  return value;
}
export function formatUsage(value: number | null, unit: string) {
  if (value === null) return "Unavailable";
  if (unit === "bytes")
    return value < 1000000
      ? `${(value / 1000).toFixed(1)} KB`
      : value < 1000000000
        ? `${(value / 1000000).toFixed(1)} MB`
        : `${(value / 1000000000).toFixed(2)} GB`;
  if (unit === "microseconds")
    return `${(value / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} ms`;
  const formatted = value.toLocaleString(undefined, {
    maximumFractionDigits: 2,
  });
  return unit === "GB-seconds" ? `${formatted} GB-s` : formatted;
}
const services = ["Workers", "D1", "R2", "KV", "Durable Objects"];
export default function CloudUsage({ managerId }: { managerId: string }) {
  const [period, setPeriod] = useState("today"),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);
  const report = useQuery({
    queryKey: ["cloud-usage", managerId],
    queryFn: ({ signal }) => usageApi<Report>("GET", signal),
    staleTime: 300000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  const snapshot = report.data?.snapshot;
  const metrics = usageMetrics(snapshot, period);
  const coverage = snapshot ? Object.entries(snapshot.datasets) : [];
  const gaps = coverage.filter(([, data]) => data.status !== "ok");
  const inventoryGaps = snapshot
    ? Object.values(snapshot.inventories).filter(
        (value) => value.status !== "ok",
      ).length
    : 0;
  const gapCount =
    gaps.length +
    inventoryGaps +
    (snapshot?.repository.coverageGaps?.length || 0);
  const resourceNames = new Map(
    snapshot
      ? Object.values(snapshot.inventories).flatMap((inventory) =>
          inventory.resources.map(
            (resource) => [resource.id, resource.name] as const,
          ),
        )
      : [],
  );
  const stale = snapshot
    ? Date.now() - Date.parse(snapshot.sampledAt) > 2 * 60 * 60 * 1000
    : false;
  const update = async () => {
    setBusy(true);
    setMessage("");
    try {
      const result = await usageApi<{ queued: boolean; nextRefreshAt: string }>(
        "POST",
      );
      if (!alive.current) return;
      setMessage(
        result.queued
          ? "Update requested. Reload the snapshot shortly."
          : `Next update available ${new Date(result.nextRefreshAt).toLocaleTimeString()}.`,
      );
      if (result.queued)
        timer.current = setTimeout(() => {
          void report.refetch();
          timer.current = null;
        }, 60000);
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not request an update.",
      );
    } finally {
      setBusy(false);
    }
  };
  const budget = report.data?.imageBudget.value;
  const blocked =
    budget &&
    (!budget.config.enabled ||
      budget.config.initialized === false ||
      (budget.config.dailyLimit !== undefined &&
        budget.daily >= budget.config.dailyLimit) ||
      budget.reads >= budget.config.readLimit ||
      budget.writes >= budget.config.writeLimit ||
      budget.storage >= budget.config.storageLimit);
  return (
    <div className={styles.page}>
      <a href="#the-monster-maniac" data-page-link="the-monster-maniac">
        Admin Home
      </a>
      <div className={styles.heading}>
        <div>
          <h1>Cloud usage</h1>
          <p>Account-wide · Cloudflare analytics</p>
        </div>
        <div className={styles.actions}>
          <button disabled={busy} onClick={() => void update()}>
            {busy ? "Requesting…" : "Update metrics"}
          </button>
          <button
            disabled={report.isFetching}
            onClick={() => void report.refetch()}
          >
            Reload snapshot
          </button>
        </div>
      </div>
      {message ? <p role="status">{message}</p> : null}
      {report.isPending ? <p role="status">Loading usage…</p> : null}
      {report.isError ? <p role="alert">{report.error.message}</p> : null}
      {report.isSuccess && !snapshot ? (
        <p role="status">No account snapshot yet. Request an update.</p>
      ) : null}
      {snapshot ? (
        <>
          <div className={styles.meta}>
            <span>
              {stale ? "Stale snapshot · " : ""}Updated{" "}
              <time dateTime={snapshot.sampledAt}>
                {new Date(snapshot.sampledAt).toLocaleString()}
              </time>
            </span>
            <FloatingField label="Period">
              <select
                aria-label="Period"
                value={period}
                onChange={(event) => setPeriod(event.target.value)}
              >
                <option value="today">Today · UTC</option>
                <option value="month">Month to date · UTC</option>
              </select>
            </FloatingField>
          </div>
          <p className={styles.note}>
            Analytics may be sampled or delayed. UTC calendar periods can differ
            from billing cycles. Free-plan references are not a spending cap.
          </p>
          {gapCount ? (
            <p role="status">Coverage gaps: {gapCount}. See coverage.</p>
          ) : null}
          <div className={styles.services}>
            {services.map((service) => (
              <section key={service} className={styles.card}>
                <h2>{service}</h2>
                <dl>
                  {metrics
                    .filter((metric) => metric.service === service)
                    .map((metric) => {
                      const percent =
                        metric.value !== null && metric.free
                          ? (metric.value / metric.free) * 100
                          : null;
                      return (
                        <div key={metric.label} className={styles.metric}>
                          <dt>{metric.label}</dt>
                          <dd
                            className={
                              percent !== null && percent >= 80
                                ? styles.warning
                                : undefined
                            }
                          >
                            {formatUsage(metric.value, metric.unit)}
                            {percent !== null ? (
                              <small>{percent.toFixed(1)}%</small>
                            ) : null}
                          </dd>
                          {metric.allowance ? (
                            <small>{metric.allowance}</small>
                          ) : null}
                          {percent !== null ? (
                            <progress
                              aria-label={`${service} ${metric.label} free allowance`}
                              max={100}
                              value={Math.min(100, percent)}
                            />
                          ) : null}
                        </div>
                      );
                    })}
                </dl>
                {service === "R2" ? (
                  <p className={styles.note}>
                    Standard-class allowances. Peak storage is not billed
                    GB-month usage; other storage classes have different
                    pricing.
                  </p>
                ) : null}
              </section>
            ))}
          </div>
          <details className={styles.details}>
            <summary>Coverage & resources</summary>
            <p className={styles.note}>
              Includes account analytics for background jobs, imports and direct
              API activity. Sources unavailable to this account stay marked
              unavailable. Resource inventories are bounded; storage is the sum
              of observed per-resource peaks.
            </p>
            {snapshot.repository.coverageGaps?.length ? (
              <ul>
                {snapshot.repository.coverageGaps.map((gap) => (
                  <li key={gap}>{gap}</li>
                ))}
              </ul>
            ) : null}
            <div className={styles.tableWrap}>
              <table>
                <thead>
                  <tr>
                    <th>Dataset</th>
                    <th>Period</th>
                    <th>Coverage</th>
                  </tr>
                </thead>
                <tbody>
                  {coverage.map(([key, dataset]) => (
                    <tr key={key}>
                      <th>{key}</th>
                      <td>{key.startsWith("today") ? "Today" : "Month"}</td>
                      <td>
                        {dataset.status}
                        {dataset.error ? ` · ${dataset.error}` : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {Object.entries(snapshot.inventories).map(([kind, inventory]) => (
              <section key={kind}>
                <h3>
                  {kind} · {inventory.status}
                </h3>
                {inventory.error ? <p>{inventory.error}</p> : null}
                <ul>
                  {inventory.resources.map((resource) => (
                    <li key={resource.id}>
                      {resource.name}
                      {resource.script ? ` · ${resource.script}` : ""}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            <h3>Repository configurations</h3>
            <ul>
              {snapshot.repository.resources
                .filter((r) => r.kind === "worker")
                .map((resource) => (
                  <li key={resource.config}>
                    {resource.name}
                    {resource.scheduled ? " · scheduled" : ""}
                  </li>
                ))}
            </ul>
            <h3>Site workflows</h3>
            <ul>
              {snapshot.repository.workflows.map((workflow) => (
                <li key={workflow.name}>
                  {workflow.name}
                  {workflow.scheduled ? " · scheduled" : ""}
                </li>
              ))}
            </ul>
          </details>
          <details className={styles.details}>
            <summary>Operations by resource</summary>
            {Object.entries(DATASETS).map(([id, definition]) => {
              const dataset =
                snapshot.datasets[
                  `${definition.storage ? "today" : period}.${id}`
                ];
              return (
                <section key={id}>
                  <h3>
                    {definition.source} · {id}
                  </h3>
                  {dataset?.status !== "ok" ? (
                    <p>Unavailable or incomplete</p>
                  ) : (
                    <div className={styles.tableWrap}>
                      <table>
                        <thead>
                          <tr>
                            <th>Resource / operation</th>
                            <th>Measured values</th>
                          </tr>
                        </thead>
                        <tbody>
                          {dataset.rows.map((row, index) => (
                            <tr key={index}>
                              <td>
                                {Object.values(row.dimensions || {})
                                  .map(
                                    (value) =>
                                      resourceNames.get(value) || value,
                                  )
                                  .join(" · ") || "Account"}
                              </td>
                              <td>
                                {Object.entries(row.sum || row.max || {})
                                  .map(
                                    ([name, value]) =>
                                      `${name}: ${value.toLocaleString()}`,
                                  )
                                  .join(" · ")}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              );
            })}
          </details>
          <details className={styles.details}>
            <summary>Pricing references</summary>
            <ul>
              {[
                ["Workers", "workers"],
                ["D1", "d1"],
                ["R2", "r2"],
                ["KV", "kv"],
                ["Durable Objects", "durable-objects"],
              ].map(([name, path]) => (
                <li key={name}>
                  <a
                    href={`https://developers.cloudflare.com/${path}/${path === "r2" ? "pricing/" : "platform/pricing/"}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {name}
                  </a>
                </li>
              ))}
            </ul>
            <p>
              Free-plan references checked December 19, 2026. Limits depend on
              the account plan. This tracker does not enforce account-wide
              billing limits.
            </p>
          </details>
        </>
      ) : null}
      <section className={styles.budget}>
        <h2>Shared image guard</h2>
        {budget ? (
          <>
            <p role="status">
              {!budget.config.enabled || budget.config.initialized === false
                ? "Image guard disabled or uninitialized"
                : blocked
                  ? "An image safety cap is reached"
                  : "Within configured image caps"}
            </p>
            <dl>
              {[
                ...(budget.config.dailyLimit === undefined
                  ? []
                  : [
                      [
                        "Legacy daily operations",
                        budget.daily,
                        budget.config.dailyLimit,
                      ],
                    ]),
                [
                  "R2 Class B reads / period",
                  budget.reads,
                  budget.config.readLimit,
                ],
                [
                  "R2 Class A writes / listings / period",
                  budget.writes,
                  budget.config.writeLimit,
                ],
                [
                  "Reserved storage",
                  budget.storage,
                  budget.config.storageLimit,
                ],
              ].map(([label, value, limit]) => (
                <div key={String(label)}>
                  <dt>{label}</dt>
                  <dd>
                    {label === "Reserved storage"
                      ? `${formatUsage(Number(value), "bytes")} / ${formatUsage(Number(limit), "bytes")}`
                      : `${Number(value).toLocaleString()} / ${Number(limit).toLocaleString()}`}
                  </dd>
                </div>
              ))}
            </dl>
            <a href="#image-editor" data-page-link="image-editor">
              Manage image limits
            </a>
          </>
        ) : (
          <p>Image guard status unavailable</p>
        )}
      </section>
    </div>
  );
}
