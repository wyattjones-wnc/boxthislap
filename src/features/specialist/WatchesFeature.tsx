import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MERCHANDISE_ENDPOINT } from "../../../modules/siteConfig";
import { useAppState } from "../../app/providers";
import styles from "./WatchesFeature.module.css";
import { WatchGallery } from "./WatchGallery";
import { Filter } from "lucide-react";
import { IconButton } from "../../components/IconButton/IconButton";
import {
  decodeSeenBits,
  encodeSeenSequences,
  isWatchSeen,
  mergeSeenBits,
} from "../../../modules/watchSeen.mjs";
import { FloatingField } from "../../components/FloatingField/FloatingField";

type Watch = {
  id: string;
  sequence: number;
  name: string;
  brand: string;
  reference: string;
  image: string | null;
  url: string;
  price: number | null;
};
type Catalog = { updatedAt: string; count: number; items: Watch[] };
type SeenState = { bits: string; revision: number };
type SeenView = "unseen" | "seen" | "all";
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
  const seenKey = ["watch-seen", session?.managerId];
  const [view, setView] = useState<SeenView>("unseen");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [confirmingId, setConfirmingId] = useState("");
  const [message, setMessage] = useState("");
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
        { cache: "no-cache", signal: AbortSignal.timeout(30000) },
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
  const seen = useQuery<SeenState>({
    queryKey: seenKey,
    enabled: admin,
    queryFn: async () => {
      try {
        const value = await api("seen");
        decodeSeenBits(value.bits);
        return value;
      } catch {
        throw new Error("Seen progress is unavailable. Try again.");
      }
    },
  });
  const seenBytes = useMemo(
    () => decodeSeenBits(seen.data?.bits || ""),
    [seen.data?.bits],
  );
  const markSeen = useMutation({
    mutationFn: (bits: string): Promise<SeenState> =>
      api("seen-through", "PUT", { bits }),
    onSuccess: (value) => {
      client.setQueryData<SeenState>(seenKey, (current) => ({
        ...value,
        bits: mergeSeenBits(current?.bits || "", value.bits),
      }));
      setConfirmingId("");
      setPage(1);
      setMessage("Marked seen.");
      document
        .querySelector('[data-page="watches"]')
        ?.scrollIntoView?.({ block: "start", behavior: "smooth" });
    },
    onError: () => {
      setConfirmingId("");
      void client.invalidateQueries({ queryKey: seenKey });
    },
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
      setConfirmingId("");
      setMessage("");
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
      (view === "all" ||
        (Boolean(seen.data) &&
          (view === "seen"
            ? isWatchSeen(seenBytes, watch.sequence)
            : !isWatchSeen(seenBytes, watch.sequence)))) &&
      (!filter || selected.has(watch.id)) &&
      terms.every((term) =>
        `${watch.brand} ${watch.name} ${watch.reference}`
          .toLowerCase()
          .includes(term),
      ),
  );
  const pages = Math.max(1, Math.ceil(matches.length / 48));
  const current = Math.min(page, pages);
  const error =
    catalog.error ||
    labels.error ||
    seen.error ||
    markSeen.error ||
    mutation.error;
  const markThrough = (watch: Watch) => {
    if (confirmingId !== watch.id) {
      setConfirmingId(watch.id);
      setMessage(
        "Click again to mark this watch and every earlier matching watch across all pages seen.",
      );
      return;
    }
    const anchor = matches.findIndex((item) => item.id === watch.id);
    if (anchor < 0) return;
    markSeen.mutate(
      encodeSeenSequences(
        matches.slice(0, anchor + 1).map((item) => item.sequence),
      ),
    );
  };
  const changeFilters = () => {
    setPage(1);
    setConfirmingId("");
    setMessage("");
    markSeen.reset();
  };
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
            className="action-button"
            type="button"
            onClick={() => {
              void catalog.refetch();
              void labels.refetch();
              mutation.reset();
              markSeen.reset();
              void seen.refetch();
            }}
          >
            Retry
          </button>
        </p>
      )}
      <div className={styles.filterToggle}>
        <IconButton
          icon={<Filter />}
          label="Filter watches"
          aria-expanded={filtersOpen}
          aria-controls="watch-filters"
          onClick={() => setFiltersOpen((open) => !open)}
        />
        <span>
          {view === "unseen"
            ? "Unseen"
            : view === "seen"
              ? "Seen"
              : "All watches"}
        </span>
      </div>
      <div id="watch-filters" className={styles.toolbar} hidden={!filtersOpen}>
        <FloatingField>
          View
          <select
            aria-label="View"
            value={view}
            disabled={markSeen.isPending}
            onChange={(event) => {
              setView(event.target.value as SeenView);
              changeFilters();
            }}
          >
            <option value="unseen">Unseen</option>
            <option value="seen">Seen</option>
            <option value="all">All watches</option>
          </select>
        </FloatingField>
        <FloatingField>
          Search watches
          <input
            type="search"
            value={search}
            placeholder="Brand, model, or reference"
            onChange={(event) => {
              setSearch(event.target.value);
              changeFilters();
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
              changeFilters();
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
      {(catalog.isPending || labels.isPending || seen.isPending) && (
        <p role="status">Loading watches and labels…</p>
      )}
      {message && <p role="status">{message}</p>}
      {(seen.data || view === "all") && (
        <p role="status">{matches.length.toLocaleString()} results</p>
      )}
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
            {isWatchSeen(seenBytes, watch.sequence) && (
              <small className={styles.seenBadge}>Seen</small>
            )}
            {view === "unseen" && (
              <button
                className={`action-button ${styles.seenThrough}`}
                data-confirming={confirmingId === watch.id}
                disabled={!seen.data || seen.isError || markSeen.isPending}
                onClick={() => markThrough(watch)}
              >
                {markSeen.isPending && confirmingId === watch.id
                  ? "Saving…"
                  : confirmingId === watch.id
                    ? "Confirm through here"
                    : "Seen through here"}
              </button>
            )}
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
      {!catalog.isPending &&
        !seen.isPending &&
        !seen.isError &&
        !matches.length && (
          <p>
            {view === "unseen" && !search && !filter
              ? "You’re caught up."
              : "No watches match this view."}
          </p>
        )}
      <nav className={styles.pagination} aria-label="Watch pages">
        <button
          disabled={current <= 1}
          onClick={() => {
            setPage(current - 1);
            setConfirmingId("");
            setMessage("");
          }}
        >
          Previous
        </button>
        <span>
          Page {current} of {pages}
        </span>
        <button
          disabled={current >= pages}
          onClick={() => {
            setPage(current + 1);
            setConfirmingId("");
            setMessage("");
          }}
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
