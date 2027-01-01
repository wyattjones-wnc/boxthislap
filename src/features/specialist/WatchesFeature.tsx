import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MERCHANDISE_ENDPOINT } from "../../../modules/siteConfig";
import { useAppState } from "../../app/providers";
import styles from "./WatchesFeature.module.css";
import { WatchGallery } from "./WatchGallery";
import { FloatingField } from "../../components/FloatingField/FloatingField";

type Watch = {
  id: string;
  name: string;
  brand: string;
  reference: string;
  image: string | null;
  url: string;
  price: number | null;
};
type Catalog = { updatedAt: string; count: number; items: Watch[] };
type Labels = {
  labels: { id: string; name: string }[];
  entries: { labelId: string; watchId: string }[];
};
async function api(path: string, method = "GET", body?: object) {
  const token = await window.boxThisLapGetManagerAccessToken?.();
  if (!token) throw new Error("Sign in as an admin to manage watch labels.");
  const response = await fetch(`${MERCHANDISE_ENDPOINT}/api/watches/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const result = await response.json();
  if (!response.ok || result.ok === false)
    throw new Error(result.error || "Watch labels are unavailable.");
  return result;
}
const loadGallery = (slug: string): Promise<{ images: string[] }> =>
  api(`gallery/${encodeURIComponent(slug)}`);
export function WatchesFeature() {
  const { session } = useAppState();
  const admin = Boolean(session?.isAdmin || session?.manager?.isAdmin);
  const client = useQueryClient();
  const key = ["watch-labels", session?.managerId];
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [name, setName] = useState("");
  const [page, setPage] = useState(1);
  const [deleteId, setDeleteId] = useState("");
  const catalog = useQuery<Catalog>({
    queryKey: ["watch-catalog"],
    enabled: admin,
    queryFn: async () => {
      const response = await fetch(
        `${import.meta.env.BASE_URL}data/watches.json`,
        { signal: AbortSignal.timeout(30000) },
      );
      if (!response.ok) throw new Error("The watch catalog is unavailable.");
      return response.json();
    },
  });
  const labels = useQuery<Labels>({
    queryKey: key,
    enabled: admin,
    queryFn: () => api("labels"),
  });
  const mutation = useMutation({
    mutationFn: ({
      path,
      method,
      body,
    }: {
      path: string;
      method: string;
      body?: object;
    }) => api(path, method, body),
    onSuccess: async (_, variables) => {
      if (variables.method === "POST") setName("");
      setDeleteId("");
      await client.invalidateQueries({ queryKey: key });
    },
  });
  if (!admin) return <p>Sign in as an admin to browse watches.</p>;
  const data = labels.data;
  const terms = search.toLowerCase().trim().split(/\s+/);
  const selected = new Set(
    data?.entries
      .filter((entry) => entry.labelId === filter)
      .map((entry) => entry.watchId),
  );
  const matches = (catalog.data?.items || []).filter(
    (watch) =>
      (!filter || selected.has(watch.id)) &&
      terms.every((term) =>
        `${watch.brand} ${watch.name} ${watch.reference}`
          .toLowerCase()
          .includes(term),
      ),
  );
  const pages = Math.max(1, Math.ceil(matches.length / 48));
  const current = Math.min(page, pages);
  const error = catalog.error || labels.error || mutation.error;
  return (
    <div className={styles.page}>
      <a href="#the-monster-maniac" data-page-link="the-monster-maniac">
        TheMonsterManiac
      </a>
      <h1>Watches</h1>
      <p>
        Explore The Watch Pages catalog and save watches to as many labels as
        you like.
      </p>
      {catalog.data && (
        <p>
          {catalog.data.count.toLocaleString()} watches · USD reference prices ·
          Updated {new Date(catalog.data.updatedAt).toLocaleDateString()}
        </p>
      )}
      {error && (
        <p role="alert">
          {error.message}{" "}
          <button
            onClick={() => {
              void catalog.refetch();
              void labels.refetch();
              mutation.reset();
            }}
          >
            Retry
          </button>
        </p>
      )}
      <div className={styles.toolbar}>
        <FloatingField>
          Search watches
          <input
            type="search"
            value={search}
            placeholder="Brand, model, or reference"
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
        </FloatingField>
        <FloatingField>
          Label
          <select
            value={filter}
            disabled={!data}
            onChange={(event) => {
              setFilter(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All watches</option>
            {data?.labels.map((label) => (
              <option key={label.id} value={label.id}>
                {label.name}
              </option>
            ))}
          </select>
        </FloatingField>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            mutation.mutate({
              path: "labels",
              method: "POST",
              body: { name: name.trim() },
            });
          }}
        >
          <FloatingField>
            New label
            <input
              maxLength={80}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </FloatingField>
          <button disabled={!data || mutation.isPending || !name.trim()}>
            Create label
          </button>
        </form>
      </div>
      {filter && (
        <div>
          {deleteId === filter ? (
            <>
              <span>Delete this label from all watches?</span>{" "}
              <button
                disabled={mutation.isPending}
                onClick={() =>
                  mutation.mutate(
                    { path: `labels/${filter}`, method: "DELETE" },
                    { onSuccess: () => setFilter("") },
                  )
                }
              >
                Confirm delete
              </button>{" "}
              <button onClick={() => setDeleteId("")}>Cancel</button>
            </>
          ) : (
            <button onClick={() => setDeleteId(filter)}>
              Delete selected label
            </button>
          )}
        </div>
      )}
      {(catalog.isPending || labels.isPending) && (
        <p role="status">Loading watches and labels…</p>
      )}
      <p role="status">{matches.length.toLocaleString()} results</p>
      <div className={styles.grid}>
        {matches.slice((current - 1) * 48, current * 48).map((watch) => (
          <article className={styles.card} key={watch.id}>
            <WatchGallery
              name={`${watch.brand} ${watch.name}`}
              image={watch.image}
              slug={watch.url.split("/").pop() || ""}
              load={loadGallery}
            />
            <a href={watch.url} target="_blank" rel="noopener noreferrer">
              <strong>
                {watch.brand} {watch.name}
              </strong>
            </a>
            <small>{watch.reference}</small>
            <p>
              {watch.price === null
                ? "Price on request / unavailable"
                : new Intl.NumberFormat("en-US", {
                    style: "currency",
                    currency: "USD",
                    maximumFractionDigits: 0,
                  }).format(watch.price)}
            </p>
            <details>
              <summary>
                Labels (
                {data?.entries.filter((entry) => entry.watchId === watch.id)
                  .length || 0}
                )
              </summary>
              {!data?.labels.length && (
                <p>Create a label above to save this watch.</p>
              )}
              {data?.labels.map((label) => {
                const checked = data.entries.some(
                  (entry) =>
                    entry.watchId === watch.id && entry.labelId === label.id,
                );
                return (
                  <label className={styles.check} key={label.id}>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={mutation.isPending}
                      onChange={() =>
                        mutation.mutate({
                          path: `labels/${label.id}/entries/${watch.id}`,
                          method: checked ? "DELETE" : "PUT",
                        })
                      }
                    />
                    {label.name}
                  </label>
                );
              })}
            </details>
          </article>
        ))}
      </div>
      {!catalog.isPending && !matches.length && (
        <p>No watches match your search or label.</p>
      )}
      <nav className={styles.pagination} aria-label="Watch pages">
        <button disabled={current <= 1} onClick={() => setPage(current - 1)}>
          Previous
        </button>
        <span>
          Page {current} of {pages}
        </span>
        <button
          disabled={current >= pages}
          onClick={() => setPage(current + 1)}
        >
          Next
        </button>
      </nav>
      <p>
        <a
          href="https://www.thewatchpages.com/watches/all"
          target="_blank"
          rel="noopener noreferrer"
        >
          Catalog and images: The Watch Pages
        </a>
        . Check the source for current prices and availability.
      </p>
    </div>
  );
}
