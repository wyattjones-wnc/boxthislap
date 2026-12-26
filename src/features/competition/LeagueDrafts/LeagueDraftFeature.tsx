import { NotificationTestButton } from "../../notifications/NotificationControls";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  Plus,
  Ban,
  Filter,
  ListPlus,
  Bell,
  BellRing,
  CirclePlay,
  CirclePause,
  CircleCheck,
  CircleX,
  Clock,
  CircleDashed,
} from "lucide-react";
import { ContainedDialog } from "../../../components/ContainedDialog/ContainedDialog";
import { FloatingField } from "../../../components/FloatingField/FloatingField";
import { useEffect, useState, type CSSProperties, type FormEvent } from "react";
import { useAppState } from "../../../app/providers";
import {
  draftEndpoint,
  draftTestSite,
  draftPushDeviceEnabled,
  draftLink,
  draftQueryKey,
  draftRequest,
  enableDraftPush,
  managerName,
} from "./api";
import type {
  Draft,
  DraftConfiguration,
  DraftOption,
  League,
  Participant,
  Pick,
} from "./types";
import styles from "./LeagueDrafts.module.css";
import {
  eligibleMovies,
  movieRanks,
  loadMovieList,
  saveMovie,
  savedMovie,
} from "./movieDraftList";
import { MANAGER_COLORS } from "../../../../modules/siteConfig.js";

export function useDrafts(league?: League) {
  const { session } = useAppState();
  const managerId = session?.managerId || "";
  const client = useQueryClient();
  useEffect(() => {
    let channel: BroadcastChannel | undefined;
    try {
      channel = new BroadcastChannel("boxthislap-league-drafts");
      channel.onmessage = () => {
        void client.invalidateQueries({ queryKey: ["league-drafts"] });
      };
    } catch {
      /* Polling remains available. */
    }
    return () => channel?.close();
  }, [client]);
  const query = useQuery({
    queryKey: draftQueryKey(managerId, league),
    queryFn: () =>
      draftRequest<{ drafts: Draft[] }>(
        league ? `/api/drafts?league=${league}` : "/api/me/drafts",
        Boolean(managerId),
      ),
    enabled:
      Boolean(draftEndpoint()) && (Boolean(league) || Boolean(managerId)),
    staleTime: 0,
    refetchInterval: (query) =>
      !league
        ? 30_000
        : !query.state.data?.drafts.length ||
            query.state.data.drafts.some((draft) =>
              ["setup", "published", "active", "paused"].includes(draft.status),
            )
          ? 10_000
          : false,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });
  return { ...query, managerId };
}

export function useDraftAction(draft: Draft) {
  const client = useQueryClient();
  const { session } = useAppState();
  return useMutation({
    mutationFn: ({
      action,
      body = {},
    }: {
      action: string;
      body?: Record<string, unknown>;
    }) =>
      draftRequest<{ draft: Draft }>(
        `/api/drafts/${draft.id}/${action}`,
        true,
        {
          method: action === "preferences" ? "PUT" : "POST",
          body: JSON.stringify({ ...body, revision: draft.revision }),
        },
      ),
    onSuccess: async ({ draft: updated }) => {
      // Immediate ownership/turn update followed by authoritative refresh in both views.
      for (const league of [updated.league, undefined])
        client.setQueryData<{ drafts: Draft[] }>(
          draftQueryKey(session?.managerId || "", league),
          (old) =>
            old
              ? {
                  drafts: old.drafts.map((entry) =>
                    entry.id === updated.id ? updated : entry,
                  ),
                }
              : old,
        );
      await client.invalidateQueries({ queryKey: ["league-drafts"] });
      try {
        const channel = new BroadcastChannel("boxthislap-league-drafts");
        channel.postMessage(updated.id);
        channel.close();
      } catch {
        /* Polling remains available. */
      }
    },
    onError: () => {
      void client.invalidateQueries({ queryKey: ["league-drafts"] });
    },
  });
}

function LoginLink() {
  return (
    <a
      className="action-button"
      href="#login"
      data-page-link="login"
      onClick={() =>
        sessionStorage.setItem(
          "boxThisLapDraftLoginReturn",
          window.location.hash.slice(1),
        )
      }
    >
      Log in
    </a>
  );
}

export function DraftBanner({
  draft,
  managerId,
  compact = false,
  drafting = false,
}: {
  draft: Draft;
  managerId: string;
  compact?: boolean;
  drafting?: boolean;
}) {
  const current = draft.schedule[draft.picks.length];
  const next = draft.schedule
    .slice(draft.picks.length)
    .find((pick) => pick.managerId === managerId);
  const participant = draft.participants.find(
    (manager) => manager.id === managerId,
  );
  let message =
    draft.status === "published"
      ? "Waiting for the admin to start."
      : draft.status === "setup"
        ? "Unpublished setup."
        : draft.status === "completed"
          ? "Draft completed. All selections are recorded below."
          : draft.status === "cancelled"
            ? `Draft cancelled. ${draft.reason}`
            : draft.status === "paused"
              ? `Draft paused. ${draft.reason}`
              : `Draft is open. ${current ? managerName(draft, current.managerId) : ""} is on the clock${current?.substitute ? " for a sub pick" : ""}.`;
  if (draft.status === "active" && managerId) {
    message += participant
      ? next
        ? next.number === current?.number
          ? ` Your turn — ${next.substitute ? "sub pick" : `round ${next.round}`}, pick #${next.number}.`
          : ` Your next pick is #${next.number} — ${next.number - (current?.number || 0)} selections before you.`
        : " Your selections are complete."
      : " You are not participating in this draft.";
  }
  const consecutive =
    draft.status === "active" &&
    current?.managerId === managerId &&
    draft.schedule[draft.picks.length + 1]?.managerId === managerId;
  if (compact)
    return (
      <section className={styles.thinBanner} aria-label="Draft status">
        <p role="status">
          {draft.status === "active"
            ? drafting
              ? current?.managerId === managerId
                ? `Your turn · ${current.substitute ? "Sub pick" : "Pick"} #${current.number}`
                : `${managerName(draft, current?.managerId || "")} is picking${current?.substitute ? " a sub" : ""}${next ? ` · Your pick #${next.number}` : ""}`
              : `Draft is open · ${participant && current?.managerId === managerId ? "Your turn" : `${managerName(draft, current?.managerId || "")} is picking`}`
            : draft.status === "paused"
              ? "Draft paused"
              : draft.status === "completed"
                ? "Draft completed"
                : draft.status === "published"
                  ? "Draft opens soon"
                  : draft.status === "cancelled"
                    ? "Draft cancelled"
                    : "Draft setup"}
        </p>
        {participant &&
          !drafting &&
          ["active", "paused"].includes(draft.status) && (
            <a href={draftLink(draft, "active")}>
              Go to drafting <span aria-hidden="true">→</span>
            </a>
          )}
        {!managerId &&
          ["active", "published", "paused"].includes(draft.status) && (
            <LoginLink />
          )}
      </section>
    );
  return (
    <section
      className={`${styles.panel} ${styles.banner}`}
      aria-label="Draft status"
    >
      <span className={styles.badge}>
        {draft.status === "active" ? "Live draft" : draft.status}
      </span>
      <h2>{draft.name}</h2>
      <p role="status">{message}</p>
      {participant && (
        <p className={styles.muted}>
          Seed #{draft.participants.indexOf(participant) + 1} · {draft.rounds}{" "}
          regular picks
          {draft.schedule.some((pick) => pick.substitute) ? " + 1 sub" : ""} per
          manager ·{" "}
          {draft.participants.length >= 4
            ? "Snake order"
            : "Repeating seed order"}
        </p>
      )}
      {consecutive && <p>You have another pick immediately after this one.</p>}
      {!managerId && (
        <>
          <p>Log in to see your position and make your pick.</p>
          <LoginLink />
        </>
      )}
      {participant && ["active", "paused"].includes(draft.status) && (
        <a className="action-button" href={draftLink(draft, "active")}>
          Go to drafting
        </a>
      )}
      {managerId && (
        <NotificationSettings draft={draft} managerId={managerId} />
      )}
    </section>
  );
}

function NotificationSettings({
  draft,
  managerId,
  compact = false,
}: {
  draft: Draft;
  managerId: string;
  compact?: boolean;
}) {
  const { session } = useAppState();
  const admin = Boolean(session?.isAdmin || session?.manager?.isAdmin);
  const mutation = useDraftAction(draft);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState("");
  const [deviceEnabled, setDeviceEnabled] = useState(false);
  const [checkingDevice, setCheckingDevice] = useState(true);
  useEffect(() => {
    let active = true;
    setDeviceEnabled(false);
    setCheckingDevice(true);
    void draftPushDeviceEnabled()
      .then((enabled) => {
        if (active) setDeviceEnabled(enabled);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setCheckingDevice(false);
      });
    return () => {
      active = false;
    };
  }, [managerId, draft.preference.push]);
  if (!draft.participants.some((manager) => manager.id === managerId) && !admin)
    return null;
  const on = draft.preference.enabled && draft.preference.push && deviceEnabled;
  const label = checkingDevice
    ? "Checking alerts…"
    : pushBusy || mutation.isPending
      ? "Saving…"
      : on
        ? "Turn off device alerts"
        : "Enable device alerts";
  return (
    <div className={styles.alertControl}>
      <button
        type="button"
        className={compact ? styles.hubIcon : undefined}
        aria-label={label}
        title={label}
        aria-pressed={on}
        disabled={mutation.isPending || pushBusy || checkingDevice}
        onClick={async () => {
          setPushError("");
          if (on) {
            mutation.mutate({
              action: "preferences",
              body: { enabled: false, push: false },
            });
            return;
          }
          setPushBusy(true);
          try {
            await enableDraftPush();
            setDeviceEnabled(true);
            await mutation.mutateAsync({
              action: "preferences",
              body: { enabled: true, push: true },
            });
          } catch (error) {
            setPushError((error as Error).message);
          } finally {
            setPushBusy(false);
          }
        }}
      >
        {compact ? (
          on ? (
            <BellRing aria-hidden="true" />
          ) : (
            <Bell aria-hidden="true" />
          )
        ) : (
          label
        )}
      </button>
      <NotificationTestButton topic="league-drafts" label="draft alerts" />
      {(pushError || mutation.error) && (
        <p role="alert" className={styles.error}>
          {pushError || mutation.error?.message}
        </p>
      )}
    </div>
  );
}

function optionKey(name: string) {
  return name
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("en-US");
}
function dateLabel(option: DraftOption) {
  return option.releaseDate
    ? new Date(`${option.releaseDate}T12:00:00Z`).toLocaleDateString(
        undefined,
        { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" },
      )
    : "Release date TBA";
}
function Options({
  draft,
  managerId,
  testMode = false,
}: {
  draft: Draft;
  managerId: string;
  testMode?: boolean;
}) {
  const [tab, setTab] = useState(() =>
    new URLSearchParams(window.location.hash.split("?")[1] || "").get(
      "view",
    ) === "resource"
      ? "resource"
      : "pick",
  );
  const [search, setSearch] = useState("");
  const [resourceSearch, setResourceSearch] = useState("");
  const [sort, setSort] = useState<{
    column: "name" | "release" | "rank";
    descending: boolean;
  }>({
    column: draft.league === "fantasy-office" ? "rank" : "name",
    descending: false,
  });
  const sortBy = (column: "name" | "release" | "rank") =>
    setSort((current) => ({
      column,
      descending: current.column === column ? !current.descending : false,
    }));
  const [selected, setSelected] = useState<DraftOption | null>(null);
  const [retryKey, setRetryKey] = useState("");
  const mutation = useDraftAction(draft);
  const canPick =
    draft.status === "active" &&
    draft.schedule[draft.picks.length]?.managerId === managerId;
  const claimed = (option: DraftOption) =>
    draft.picks.find((pick) => {
      const previous = draft.options.find(
        (entry) => entry.id === pick.optionId,
      );
      if (pick.optionId === option.id) return true;
      const tmdbId = pick.tmdbId || previous?.tmdbId;
      if (tmdbId && option.tmdbId) return tmdbId === option.tmdbId;
      return (
        optionKey(previous?.name || pick.optionName) === optionKey(option.name)
      );
    });
  const taken = selected ? claimed(selected) : undefined;
  const availableOptions = eligibleMovies(draft);
  const ranks = movieRanks(availableOptions);
  const [showFilters, setShowFilters] = useState(false);
  const [showSave, setShowSave] = useState(false);
  const client = useQueryClient();
  const saved = useQuery({
    queryKey: ["movie-draft-list", managerId],
    queryFn: () => loadMovieList(managerId),
    enabled: Boolean(
      managerId && showSave && draft.league === "fantasy-office",
    ),
    staleTime: 30_000,
  });
  const save = useMutation({
    mutationFn: (option: DraftOption) => saveMovie(managerId, option),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: ["movie-draft-list", managerId] }),
  });
  const exact =
    availableOptions.find(
      (option) => optionKey(option.name) === optionKey(search),
    ) ||
    availableOptions.find((option) =>
      (option.previousNames || []).some(
        (name) => optionKey(name) === optionKey(search),
      ),
    );
  const custom = exact || { id: "", name: search.trim() };
  const choose = (option: DraftOption) => {
    mutation.reset();
    setRetryKey(crypto.randomUUID());
    setSelected(option);
  };
  const query = tab === "resource" ? resourceSearch : search;
  const options =
    tab === "resource" || query.trim()
      ? availableOptions.filter((option) =>
          [option.name, ...(option.previousNames || [])].some((name) =>
            optionKey(name).includes(optionKey(query)),
          ),
        )
      : [];
  options.sort((a, b) => {
    if (sort.column === "rank") {
      const aRank = ranks.get(a.id);
      const bRank = ranks.get(b.id);
      if (aRank == null || bRank == null) {
        if ((aRank == null) !== (bRank == null)) return aRank == null ? 1 : -1;
      }
      const difference = (aRank ?? 0) - (bRank ?? 0);
      return (
        (sort.descending ? -difference : difference) ||
        a.name.localeCompare(b.name)
      );
    }
    // Undated entries stay last in either direction.
    if (sort.column === "release" && (!a.releaseDate || !b.releaseDate)) {
      if (Boolean(a.releaseDate) !== Boolean(b.releaseDate))
        return a.releaseDate ? -1 : 1;
    }
    const comparison =
      sort.column === "name"
        ? a.name.localeCompare(b.name, undefined, {
            sensitivity: "base",
            numeric: true,
          })
        : (a.releaseDate || "").localeCompare(b.releaseDate || "") ||
          a.name.localeCompare(b.name);
    return sort.descending ? -comparison : comparison;
  });
  return (
    <section
      className={`${styles.panel} ${styles.resourcePanel}`}
      id="draft-options"
    >
      {testMode && <h2>Admin test drafting</h2>}
      {testMode && (
        <p>
          Dev testing: make a selection for {managerName(draft, managerId)}. The
          selection will be marked as an admin test pick.
        </p>
      )}
      {draft.league === "fantasy-office" && !testMode && (
        <div className={styles.listTools}>
          <button
            type="button"
            className={styles.pickIcon}
            aria-label="Movie list options"
            title="Movie list options"
            aria-expanded={showFilters}
            aria-controls="movie-list-options"
            onClick={() => setShowFilters(!showFilters)}
          >
            <Filter aria-hidden="true" />
          </button>
          {showFilters && (
            <div id="movie-list-options" className={styles.listOptions}>
              {managerId ? (
                <label>
                  <input
                    type="checkbox"
                    checked={showSave}
                    onChange={(event) => setShowSave(event.target.checked)}
                  />
                  Save to Draft List
                </label>
              ) : (
                <LoginLink />
              )}
              <a href="#draft-list?sheet=fantasy-office">
                Open Fantasy Office Draft List
              </a>
            </div>
          )}
        </div>
      )}
      <div
        role="tablist"
        aria-label="Drafting views"
        className={styles.viewTabs}
      >
        {["pick", "resource"].map((view) => (
          <button
            key={view}
            type="button"
            role="tab"
            id={`draft-${testMode ? "test-" : ""}${view}-tab`}
            aria-controls={`draft-${testMode ? "test-" : ""}panel`}
            aria-selected={tab === view}
            onClick={() => setTab(view)}
            tabIndex={tab === view ? 0 : -1}
            onKeyDown={(event) => {
              if (
                ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
              ) {
                event.preventDefault();
                const next =
                  event.key === "Home"
                    ? "pick"
                    : event.key === "End"
                      ? "resource"
                      : view === "pick"
                        ? "resource"
                        : "pick";
                setTab(next);
                document
                  .getElementById(`draft-${testMode ? "test-" : ""}${next}-tab`)
                  ?.focus();
              }
            }}
          >
            {view === "pick" ? "Pick" : "Resource"}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        className={styles.resourceView}
        id={`draft-${testMode ? "test-" : ""}panel`}
        aria-labelledby={`draft-${testMode ? "test-" : ""}${tab}-tab`}
      >
        {tab === "pick" && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (
                canPick &&
                search.trim() &&
                !claimed(custom) &&
                !("retired" in custom && custom.retired)
              )
                choose(custom);
            }}
          >
            <p id="pick-help" className={styles.pickHelp}>
              Enter any name or choose a matching suggestion.
            </p>
            <div className={styles.pickInput}>
              <FloatingField>
                <span>Movie or pick name</span>
                <input
                  type="search"
                  maxLength={200}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  aria-describedby="pick-help"
                />
              </FloatingField>
              <button
                type="submit"
                className={`${styles.pickSubmit} ${styles.pickIcon}`}
                aria-label={claimed(custom) ? "Taken" : "Draft"}
                title={claimed(custom) ? "Already taken" : "Draft this name"}
                data-taken={Boolean(claimed(custom))}
                disabled={
                  !canPick ||
                  !search.trim() ||
                  Boolean(claimed(custom)) ||
                  ("retired" in custom && Boolean(custom.retired))
                }
              >
                {claimed(custom) ? (
                  <Check aria-hidden="true" />
                ) : (
                  <Plus aria-hidden="true" />
                )}
              </button>
            </div>
            {search.trim() && !options.length && (
              <p>No resource matches. You can still draft this name.</p>
            )}
          </form>
        )}
        {tab === "resource" && (
          <FloatingField className={styles.resourceSearch}>
            <span>Search resource</span>
            <input
              type="search"
              value={resourceSearch}
              onChange={(event) => setResourceSearch(event.target.value)}
            />
          </FloatingField>
        )}
        {showSave && (save.error || saved.error) && (
          <p role="alert">{(save.error || saved.error)?.message}</p>
        )}
        {showSave && save.isSuccess && (
          <p role="status">
            {save.data.existed ? "Already in" : "Saved to"} your Fantasy Office
            Draft List.
          </p>
        )}
        <div
          className={styles.resourceScroll}
          role="region"
          aria-label={tab === "resource" ? "Resource list" : "Pick suggestions"}
          tabIndex={0}
        >
          {options.length > 0 && (
            <table className={styles.resourceTable}>
              <thead>
                <tr>
                  {(draft.league === "fantasy-office"
                    ? (["name", "release", "rank"] as const)
                    : (["name", "release"] as const)
                  ).map((column) => (
                    <th
                      scope="col"
                      key={column}
                      aria-sort={
                        sort.column === column
                          ? sort.descending
                            ? "descending"
                            : "ascending"
                          : "none"
                      }
                    >
                      <button
                        type="button"
                        className={styles.sortButton}
                        title={
                          column === "rank"
                            ? "Popularity rank among eligible movies; #1 is highest"
                            : undefined
                        }
                        onClick={() => sortBy(column)}
                      >
                        {column === "name"
                          ? "Name"
                          : column === "release"
                            ? "Release"
                            : "Rank"}
                        <span aria-hidden="true">
                          {" "}
                          {sort.column === column
                            ? sort.descending
                              ? "↓"
                              : "↑"
                            : "↕"}
                        </span>
                      </button>
                    </th>
                  ))}
                  <th scope="col">Pick</th>
                  {showSave && !testMode && <th scope="col">Save</th>}
                </tr>
              </thead>
              <tbody>
                {options.map((option) => {
                  const pick = claimed(option);
                  return (
                    <tr key={option.id}>
                      <th scope="row">
                        {option.name}
                        {pick && (
                          <span className={styles.resourceOwner}>
                            Taken by {managerName(draft, pick.managerId)}
                          </span>
                        )}
                      </th>
                      <td>{option.releaseDate ? dateLabel(option) : "TBA"}</td>
                      {draft.league === "fantasy-office" && (
                        <td title="Popularity rank among eligible movies; #1 is highest">
                          {ranks.has(option.id)
                            ? `#${ranks.get(option.id)}`
                            : "—"}
                        </td>
                      )}
                      <td>
                        <button
                          type="button"
                          className={
                            testMode && !pick ? undefined : styles.pickIcon
                          }
                          aria-label={
                            pick
                              ? "Taken"
                              : option.retired
                                ? "Unavailable"
                                : testMode
                                  ? "Test select"
                                  : "Draft"
                          }
                          title={
                            pick
                              ? `Taken by ${managerName(draft, pick.managerId)}`
                              : option.retired
                                ? "Unavailable"
                                : `Draft ${option.name}`
                          }
                          data-taken={Boolean(pick)}
                          disabled={Boolean(pick) || !canPick || option.retired}
                          onClick={() => choose(option)}
                        >
                          {pick ? (
                            <Check aria-hidden="true" />
                          ) : option.retired ? (
                            <Ban aria-hidden="true" />
                          ) : testMode ? (
                            "Test select"
                          ) : (
                            <Plus aria-hidden="true" />
                          )}
                        </button>
                      </td>
                      {showSave && !testMode && (
                        <td>
                          <button
                            type="button"
                            className={styles.pickIcon}
                            aria-label={
                              savedMovie(saved.data?.items || [], option)
                                ? `Saved ${option.name}`
                                : `Save ${option.name} to Draft List`
                            }
                            title={
                              savedMovie(saved.data?.items || [], option)
                                ? "Already in your Draft List"
                                : "Save to Fantasy Office Draft List"
                            }
                            disabled={
                              !managerId ||
                              !option.tmdbId ||
                              save.isPending ||
                              saved.isLoading ||
                              Boolean(
                                savedMovie(saved.data?.items || [], option),
                              )
                            }
                            onClick={() => save.mutate(option)}
                          >
                            {savedMovie(saved.data?.items || [], option) ? (
                              <Check aria-hidden="true" />
                            ) : (
                              <ListPlus aria-hidden="true" />
                            )}
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {tab === "resource" && !options.length && (
            <p>
              {draft.options.length
                ? "No matching titles."
                : "No resource options yet. Use Pick to enter any name."}
            </p>
          )}
          {draft.movieResource && (
            <details className={styles.movieCredits}>
              <summary>
                Movie data and credits · updated{" "}
                {new Date(draft.movieResource.updatedAt).toLocaleDateString()}
              </summary>
              <p>
                {draft.movieResource.policy === "unreleased-na-2027"
                  ? "Unreleased worldwide. Dates are first US/Canada releases in 2027; unannounced North American dates show TBA."
                  : draft.movieResource.policy === "first-north-america"
                    ? "First US/Canada release, across all release types."
                    : "First recorded worldwide release, across all release types."}{" "}
                Refreshed nightly; dates can change.
              </p>
              <a
                href="https://www.themoviedb.org/"
                target="_blank"
                rel="noreferrer"
              >
                <img
                  src="assets/tmdb-logo.svg"
                  width="76"
                  height="12"
                  alt="TMDB"
                />
              </a>
              <p>
                This product uses the TMDB API but is not endorsed or certified
                by TMDB.
              </p>
            </details>
          )}
        </div>
      </div>
      {selected && (
        <ContainedDialog
          title="Confirm your selection"
          description={`${selected.name} · ${draft.schedule[draft.picks.length]?.substitute ? "sub pick" : "pick"} #${draft.picks.length + 1}`}
          close={() => {
            if (!mutation.isPending) setSelected(null);
          }}
          footer={
            <div className={styles.actions}>
              <button
                type="button"
                disabled={mutation.isPending || !canPick || Boolean(taken)}
                onClick={() =>
                  mutation.mutate(
                    {
                      action: testMode ? "test-pick" : "picks",
                      body: {
                        ...(selected.id
                          ? { optionId: selected.id }
                          : { optionName: selected.name }),
                        requestId: retryKey,
                      },
                    },
                    {
                      onSuccess: () => {
                        setSelected(null);
                        setSearch("");
                      },
                    },
                  )
                }
              >
                {mutation.isPending
                  ? "Saving…"
                  : testMode
                    ? "Confirm test pick"
                    : "Confirm pick"}
              </button>
              <button
                type="button"
                disabled={mutation.isPending}
                onClick={() => setSelected(null)}
              >
                Cancel
              </button>
            </div>
          }
        >
          {taken && (
            <p role="alert">
              This option has been taken. Choose another option.
            </p>
          )}
          {mutation.error && (
            <p role="alert" className={styles.error}>
              {mutation.error.message}
            </p>
          )}
          <p>
            {selected.id
              ? dateLabel(selected)
              : "This name is outside the resource and will be flagged for admin review."}
          </p>
        </ContainedDialog>
      )}
    </section>
  );
}
function ManagerChip({ name }: { name: string }) {
  const displayName = name.trim().split(/\s+/)[0] || "Manager";
  const color =
    MANAGER_COLORS[displayName.toLowerCase() as keyof typeof MANAGER_COLORS] ||
    "#5f6978";
  return (
    <span
      className="manager-chip"
      style={{ "--manager-color": color } as CSSProperties}
    >
      <span aria-hidden="true" className="manager-dot" />
      <span className="manager-name">{displayName}</span>
    </span>
  );
}
function Rosters({ draft }: { draft: Draft }) {
  return (
    <section aria-label="Draft choices">
      <div className={styles.grid}>
        {draft.participants.map((manager) => {
          const picks = draft.picks.filter(
            (pick) => pick.managerId === manager.id,
          );
          const turns = draft.schedule.filter(
            (turn) => turn.managerId === manager.id,
          );
          return (
            <article
              className={`${styles.panel} ${styles.roster}`}
              key={manager.id}
            >
              <header>
                <h2 aria-label={manager.name}>
                  <ManagerChip name={manager.name} />
                </h2>
                <span>
                  {picks.length} / {turns.length}
                </span>
              </header>
              <ol>
                {turns.map((turn) => {
                  const pick = picks.find(
                    (entry) => entry.number === turn.number,
                  );
                  return (
                    <li key={turn.number}>
                      <span>
                        {turn.substitute ? "Sub" : `Round ${turn.round}`}
                      </span>
                      <strong className={pick ? "" : styles.muted}>
                        {pick
                          ? draft.options.find(
                              (option) => option.id === pick.optionId,
                            )?.name || pick.optionName
                          : "Awaiting pick"}
                      </strong>
                    </li>
                  );
                })}
              </ol>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function needsReview(pick: Pick) {
  return (
    !pick.reviewedAt &&
    (typeof pick.needsReview === "boolean"
      ? pick.needsReview
      : pick.optionId.startsWith("custom-"))
  );
}

function PickReview({ draft }: { draft: Draft }) {
  const [selected, setSelected] = useState<Pick | null>(null);
  const [reference, setReference] = useState("");
  const [optionId, setOptionId] = useState("");
  const [links, setLinks] = useState<Record<string, string>>({});
  const mutation = useDraftAction(draft);
  const pending = draft.picks.filter(needsReview);
  const reviewed = draft.picks.filter((pick) => pick.reviewedAt);
  const fields =
    draft.league === "fantasy-office"
      ? [
          ["letterboxd", "Letterboxd link"],
          ["rottenTomatoes", "Rotten Tomatoes link"],
          ["boxOfficeMojo", "Box Office Mojo link"],
        ]
      : [["reference", "Reference link"]];
  function open(pick: Pick) {
    mutation.reset();
    setSelected(pick);
    setReference(
      String(
        pick.tmdbId ||
          draft.options.find((option) => option.id === pick.optionId)?.tmdbId ||
          "",
      ),
    );
    setOptionId("");
    setLinks(pick.sourceLinks || {});
  }
  return (
    <section className={styles.panel} aria-label="Pick review">
      <h2>Unlisted picks · {pending.length} to review</h2>
      {!pending.length && (
        <p className={styles.muted}>No unlisted picks need review.</p>
      )}
      {pending.map((pick) => (
        <div className={styles.reviewRow} key={pick.number}>
          <div>
            <strong>{pick.optionName}</strong>
            <small>
              {managerName(draft, pick.managerId)} · pick #{pick.number}
            </small>
          </div>
          <button type="button" onClick={() => open(pick)}>
            Review
          </button>
        </div>
      ))}
      {reviewed.length > 0 && (
        <details>
          <summary>Reviewed picks</summary>
          {reviewed.map((pick) => (
            <div className={styles.reviewRow} key={pick.number}>
              <span>{pick.optionName}</span>
              <button type="button" onClick={() => open(pick)}>
                Edit links
              </button>
            </div>
          ))}
        </details>
      )}
      {selected && (
        <ContainedDialog
          title="Associate draft pick"
          description={`${selected.optionName} · pick #${selected.number}`}
          close={() => {
            if (!mutation.isPending) setSelected(null);
          }}
          footer={
            <div className={styles.actions}>
              <button
                type="button"
                disabled={
                  mutation.isPending ||
                  (!reference.trim() &&
                    !optionId &&
                    !fields.some(([key]) => links[key]?.trim()))
                }
                onClick={() =>
                  mutation.mutate(
                    {
                      action: "associate-pick",
                      body: {
                        pickNumber: selected.number,
                        tmdbReference: reference,
                        optionId: optionId || undefined,
                        links,
                      },
                    },
                    { onSuccess: () => setSelected(null) },
                  )
                }
              >
                {mutation.isPending ? "Saving…" : "Save association"}
              </button>
              <button
                type="button"
                disabled={mutation.isPending}
                onClick={() => setSelected(null)}
              >
                Cancel
              </button>
            </div>
          }
        >
          <p>Link this pick without changing its manager or draft order.</p>
          {draft.league === "fantasy-office" ? (
            <>
              <a
                href={`https://www.themoviedb.org/search/movie?query=${encodeURIComponent(selected.optionName)}`}
                target="_blank"
                rel="noreferrer"
              >
                Find on TMDB
              </a>
              <FloatingField>
                <span>TMDB movie ID or link</span>
                <input
                  type="text"
                  value={reference}
                  onChange={(event) => setReference(event.target.value)}
                />
              </FloatingField>
            </>
          ) : (
            <FloatingField>
              <span>Resource option</span>
              <select
                value={optionId}
                onChange={(event) => setOptionId(event.target.value)}
              >
                <option value="">Keep entered name</option>
                {draft.options.map((option) => (
                  <option value={option.id} key={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </FloatingField>
          )}
          <p className={styles.muted}>
            Source links are optional when a resource is associated.
          </p>
          {fields.map(([key, label]) => (
            <FloatingField key={key}>
              <span>{label}</span>
              <input
                type="url"
                value={links[key] || ""}
                onChange={(event) =>
                  setLinks({ ...links, [key]: event.target.value })
                }
              />
            </FloatingField>
          ))}
          {mutation.error && (
            <p role="alert" className={styles.error}>
              {mutation.error.message}
            </p>
          )}
        </ContainedDialog>
      )}
    </section>
  );
}

function ResourceDates({ draft }: { draft: Draft }) {
  const [dates, setDates] = useState<Record<string, string>>({});
  const [search, setSearch] = useState("");
  const visible = draft.options
    .filter((option) => optionKey(option.name).includes(optionKey(search)))
    .slice(0, 25);
  const mutation = useDraftAction(draft);
  return (
    <details className={styles.panel}>
      <summary>Resource release dates</summary>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          mutation.mutate(
            {
              action: "resource-dates",
              body: {
                options: Object.entries(dates).map(([id, releaseDate]) => ({
                  id,
                  releaseDate,
                })),
              },
            },
            { onSuccess: () => setDates({}) },
          );
        }}
      >
        <p>
          Search to edit a release date. Corrections stay in place when movie
          data refreshes.
        </p>
        <FloatingField>
          <span>Find a movie to edit</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </FloatingField>
        {visible.map((option) => (
          <FloatingField key={option.id}>
            <span>{option.name}</span>
            <input
              type="date"
              value={dates[option.id] ?? option.releaseDate ?? ""}
              onChange={(event) =>
                setDates({ ...dates, [option.id]: event.target.value })
              }
            />
          </FloatingField>
        ))}
        <button
          type="submit"
          disabled={mutation.isPending || !Object.keys(dates).length}
        >
          Save release dates
        </button>
        {mutation.error && <p role="alert">{mutation.error.message}</p>}
      </form>
    </details>
  );
}

function Order({ draft }: { draft: Draft }) {
  return (
    <section className={styles.panel}>
      <h2>Turn order</h2>
      <ol className={styles.order}>
        {draft.schedule.map((pick) => (
          <li
            className={
              pick.number === draft.picks.length + 1 &&
              ["active", "paused"].includes(draft.status)
                ? styles.current
                : ""
            }
            key={pick.number}
          >
            {pick.substitute ? "Sub" : `Round ${pick.round}`} ·{" "}
            {managerName(draft, pick.managerId)}
            {pick.number <= draft.picks.length
              ? " · Picked"
              : pick.number === draft.picks.length + 1 &&
                  ["active", "paused"].includes(draft.status)
                ? " · Current turn"
                : ""}
          </li>
        ))}
      </ol>
    </section>
  );
}

function History({ draft }: { draft: Draft }) {
  return (
    <section className={styles.panel}>
      <h2>Selections</h2>
      {draft.picks.length ? (
        <ol className={styles.history}>
          {draft.picks.map((pick) => (
            <li key={pick.number}>
              <strong>{pick.optionName}</strong> ·{" "}
              {managerName(draft, pick.managerId)} ·{" "}
              {pick.substitute ? "Sub" : `round ${pick.round}`}
              {pick.adminActor ? " · Admin test pick" : ""}
            </li>
          ))}
        </ol>
      ) : (
        <p>No selections yet.</p>
      )}
    </section>
  );
}

function Setup({
  league,
  draft,
  onSaved,
}: {
  league: League;
  draft?: Draft;
  onSaved: (id: string) => void;
}) {
  const [baseRevision, setBaseRevision] = useState(draft?.revision);
  const accounts = useQuery({
    queryKey: ["league-draft-managers"],
    queryFn: () =>
      draftRequest<{ managers: Participant[] }>("/api/managers", true),
    staleTime: 300_000,
  });
  const managers = accounts.data?.managers || [];
  const [name, setName] = useState(
    draft?.name ||
      `${league === "fantasy-office" ? "Fantasy Office" : "World Cup"} 2027`,
  );
  const [resourceLabel, setResourceLabel] = useState(
    draft?.resourceLabel ||
      (league === "fantasy-office" ? "Movies" : "Options"),
  );
  const [participants, setParticipants] = useState<Participant[]>(
    draft?.participants || [],
  );
  const [rounds, setRounds] = useState(draft?.rounds || 2);
  const [options, setOptions] = useState(
    draft?.options
      .filter((option) => !option.tmdbId)
      .map(
        (option) =>
          `${option.name}${option.releaseDate ? ` | ${option.releaseDate}` : ""}`,
      )
      .join("\n") || "",
  );
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: (configuration: DraftConfiguration) =>
      draftRequest<{ draft: Draft }>(
        draft ? `/api/drafts/${draft.id}/configure` : "/api/drafts",
        true,
        {
          method: "POST",
          body: JSON.stringify({
            ...configuration,
            ...(draft ? { revision: baseRevision } : {}),
          }),
        },
      ),
    onSuccess: async ({ draft: updated }) => {
      setBaseRevision(updated.revision);
      await client.invalidateQueries({ queryKey: ["league-drafts"] });
      onSaved(updated.id);
    },
  });
  function move(index: number, direction: number) {
    const next = [...participants];
    [next[index], next[index + direction]] = [
      next[index + direction],
      next[index],
    ];
    setParticipants(next);
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    const names = options
      .split("\n")
      .map((value) => value.trim())
      .filter(Boolean);
    mutation.mutate({
      league,
      year: 2027,
      name,
      resourceLabel,
      participants,
      rounds,
      options: names.map((value) => {
        const parts = value.split(/\s+\|\s+/);
        const name = parts[0];
        const existing = draft?.options.find((option) => option.name === name);
        return {
          id: existing?.id || crypto.randomUUID(),
          name,
          releaseDate: parts[1] || existing?.releaseDate || "",
        };
      }),
    });
  }
  const order = Array.from(
    {
      length:
        Number.isInteger(rounds) && rounds > 0 && rounds <= 24 ? rounds + 1 : 0,
    },
    (_, round) =>
      (participants.length >= 4 && round % 2
        ? [...participants].reverse()
        : participants
      )
        .map((manager) => manager.name)
        .join(" → "),
  );
  return (
    <form className={`${styles.panel} ${styles.stack}`} onSubmit={submit}>
      <h2>{draft ? "Edit draft setup" : "Create draft"}</h2>
      <FloatingField>
        <span>Draft name</span>
        <input
          required
          maxLength={160}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </FloatingField>
      {accounts.isLoading && <p>Loading manager accounts…</p>}
      {accounts.error && (
        <>
          <p role="alert">{accounts.error.message}</p>
          <button type="button" onClick={() => void accounts.refetch()}>
            Retry loading managers
          </button>
        </>
      )}
      <fieldset>
        <legend>Participating managers</legend>
        {[
          ...managers,
          ...participants.filter(
            (participant) =>
              !managers.some((manager) => manager.id === participant.id),
          ),
        ].map((manager) => (
          <label className={styles.check} key={manager.id}>
            <input
              type="checkbox"
              checked={participants.some((entry) => entry.id === manager.id)}
              onChange={(event) =>
                setParticipants(
                  event.target.checked
                    ? [...participants, manager]
                    : participants.filter((entry) => entry.id !== manager.id),
                )
              }
            />
            {manager.name}
          </label>
        ))}
      </fieldset>
      <ol className={styles.order}>
        {participants.map((manager, index) => (
          <li key={manager.id}>
            <div className={styles.seed}>
              <span>{manager.name}</span>
              <button
                type="button"
                aria-label={`Move ${manager.name} earlier`}
                disabled={index === 0}
                onClick={() => move(index, -1)}
              >
                Earlier
              </button>
              <button
                type="button"
                aria-label={`Move ${manager.name} later`}
                disabled={index === participants.length - 1}
                onClick={() => move(index, 1)}
              >
                Later
              </button>
            </div>
          </li>
        ))}
      </ol>
      <FloatingField>
        <span>Regular picks per manager</span>
        <input
          type="number"
          min={1}
          max={24}
          required
          value={rounds}
          onChange={(event) => setRounds(Number(event.target.value))}
        />
      </FloatingField>
      <p>Each manager also drafts one sub after the regular rounds.</p>
      <p>
        {participants.length >= 4
          ? "Snake order is required with four or more managers."
          : "The seed order repeats each round for fewer than four managers."}
      </p>
      {league === "fantasy-office" && (
        <p>
          The 2027 movies resource (TMDB) is attached automatically when you
          save setup. Choose managers, seed order, and rounds, then save,
          publish, and start the draft. Movies are available in Active →
          Resource.
        </p>
      )}
      <FloatingField>
        <span>Resource label</span>
        <input
          required
          maxLength={80}
          value={resourceLabel}
          onChange={(event) => setResourceLabel(event.target.value)}
        />
      </FloatingField>
      <FloatingField>
        <span>
          {league === "fantasy-office"
            ? "Additional movies (optional)"
            : "Options — name | YYYY-MM-DD, one per line"}
        </span>
        <textarea
          rows={10}
          value={options}
          onChange={(event) => setOptions(event.target.value)}
        />
      </FloatingField>
      <p className={styles.muted}>
        {league === "fantasy-office"
          ? "Leave blank to use the 2027 movies resource. For additions, enter one movie per line: name | YYYY-MM-DD. The resource label only changes its display name."
          : "Resource suggestions are optional. Managers can also draft names outside the resource."}
      </p>
      <button
        type="button"
        onClick={() =>
          setOptions(
            Array.from(
              { length: Math.max(12, participants.length * (rounds + 1)) },
              (_, index) =>
                `Test ${league === "fantasy-office" ? "Movie" : "Option"} ${index + 1}`,
            ).join("\n"),
          )
        }
      >
        Fill with sample test options
      </button>
      <details>
        <summary>Preview pick schedule</summary>
        <ol>
          {order.map((round, index) => (
            <li key={index}>
              {index === rounds ? "Sub" : `Round ${index + 1}`}: {round}
            </li>
          ))}
        </ol>
      </details>
      {mutation.error && (
        <p role="alert" className={styles.error}>
          {mutation.error.message}
        </p>
      )}
      {draft && (
        <button
          type="button"
          disabled={mutation.isPending}
          onClick={() => {
            setName(draft.name);
            setResourceLabel(draft.resourceLabel);
            setParticipants(draft.participants);
            setRounds(draft.rounds);
            setOptions(
              draft.options
                .filter((option) => !option.tmdbId)
                .map(
                  (option) =>
                    `${option.name}${option.releaseDate ? ` | ${option.releaseDate}` : ""}`,
                )
                .join("\n"),
            );
            setBaseRevision(draft.revision);
            mutation.reset();
          }}
        >
          Reload saved setup (discard unsaved edits)
        </button>
      )}
      <button
        type="submit"
        disabled={
          mutation.isPending || participants.length < 2 || !accounts.data
        }
      >
        {mutation.isPending ? "Saving…" : "Save setup"}
      </button>
    </form>
  );
}

function Manage({
  draft,
  league,
  onSaved,
}: {
  draft: Draft;
  league: League;
  onSaved: (id: string) => void;
}) {
  const mutation = useDraftAction(draft);
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState("");
  const actions =
    draft.status === "setup"
      ? ["publish", "cancel"]
      : draft.status === "published"
        ? ["start", "cancel"]
        : draft.status === "active"
          ? ["pause", ...(draft.picks.length ? ["undo"] : []), "cancel"]
          : draft.status === "paused"
            ? ["resume", ...(draft.picks.length ? ["undo"] : []), "cancel"]
            : draft.status === "completed" &&
                draft.picks.length &&
                !draft.seasonReady
              ? ["undo"]
              : [];
  return (
    <>
      {["setup", "published"].includes(draft.status) && (
        <Setup
          key={`${draft.id}-${draft.status}`}
          draft={draft}
          league={league}
          onSaved={onSaved}
        />
      )}
      {draft.status === "active" && draftTestSite() && (
        <Options
          draft={draft}
          managerId={draft.schedule[draft.picks.length].managerId}
          testMode
        />
      )}
      <section className={`${styles.panel} ${styles.stack}`}>
        <h2>Draft controls</h2>
        {["setup", "published"].includes(draft.status) && (
          <p>Publish and Start use the saved setup. Save any edits first.</p>
        )}
        <FloatingField>
          <span>Reason for pause, undo, or cancellation</span>
          <input
            maxLength={500}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </FloatingField>
        <div className={styles.actions}>
          {actions.map((action) => (
            <button
              type="button"
              key={action}
              disabled={
                mutation.isPending ||
                (["pause", "undo", "cancel"].includes(action) && !reason.trim())
              }
              onClick={() => setConfirm(action)}
            >
              {action === "undo"
                ? "Undo latest pick"
                : action.charAt(0).toUpperCase() + action.slice(1)}
            </button>
          ))}
        </div>
        {mutation.error && (
          <p role="alert" className={styles.error}>
            {mutation.error.message}
          </p>
        )}
        {confirm && (
          <ContainedDialog
            title={`Confirm ${confirm}`}
            close={() => {
              if (!mutation.isPending) setConfirm("");
            }}
          >
            <p>
              {confirm === "start"
                ? "Start this draft and open the first manager’s turn? The seed order and options will be locked."
                : confirm === "undo"
                  ? "Release the latest selection and pause the draft? Resume must be explicit."
                  : confirm === "cancel"
                    ? "Cancel this draft? Existing selections remain recorded and taken."
                    : `${confirm} this draft?`}
            </p>
            <button
              type="button"
              disabled={mutation.isPending}
              onClick={() =>
                mutation.mutate(
                  { action: confirm, body: { reason } },
                  {
                    onSuccess: () => {
                      setConfirm("");
                      setReason("");
                    },
                  },
                )
              }
            >
              Confirm {confirm}
            </button>

            <button
              type="button"
              disabled={mutation.isPending}
              onClick={() => setConfirm("")}
            >
              Back
            </button>
          </ContainedDialog>
        )}
        <details>
          <summary>Audit history</summary>
          <ul>
            {draft.audit?.map((entry, index) => (
              <li key={index}>
                {new Date(entry.at).toLocaleString()} · {entry.action} · manager{" "}
                {entry.actor}
                {entry.reason ? ` · ${entry.reason}` : ""}
              </li>
            ))}
          </ul>
        </details>
      </section>
    </>
  );
}

export function LeagueDraftPage({
  league,
  mode,
}: {
  league: League;
  mode: "draft" | "active" | "manage";
}) {
  const { session } = useAppState();
  const query = useDrafts(league);
  const admin = Boolean(session?.isAdmin || session?.manager?.isAdmin);
  const requested = new URLSearchParams(
    window.location.hash.split("?")[1] || "",
  ).get("draft");
  const [selected, setSelected] = useState(() => {
    try {
      return (
        requested ||
        sessionStorage.getItem(`boxThisLapLeagueDraft:${league}`) ||
        ""
      );
    } catch {
      return requested || "";
    }
  });
  function selectDraft(id: string) {
    setSelected(id);
    try {
      sessionStorage.setItem(`boxThisLapLeagueDraft:${league}`, id);
    } catch {
      /* Selection still works for this page. */
    }
  }
  const [creating, setCreating] = useState(false);
  const drafts = query.data?.drafts || [];
  const draft =
    drafts.find((entry) => entry.id === selected) ||
    (!requested
      ? drafts.find((entry) => entry.status === "active") || drafts[0]
      : undefined);
  useEffect(() => {
    if (!query.data) return;
    document.documentElement.setAttribute(
      `data-${league}-draft-open`,
      String(
        drafts.some((entry) => ["active", "paused"].includes(entry.status)),
      ),
    );
  }, [query.data, league, drafts]);
  const client = useQueryClient();
  useEffect(() => {
    const update = () => {
      const id = new URLSearchParams(
        window.location.hash.split("?")[1] || "",
      ).get("draft");
      if (id) {
        setSelected(id);
        try {
          sessionStorage.setItem(`boxThisLapLeagueDraft:${league}`, id);
        } catch {
          /* Optional persistence. */
        }
      }
    };
    window.addEventListener("hashchange", update);
    let channel: BroadcastChannel | undefined;
    try {
      channel = new BroadcastChannel("boxthislap-league-drafts");
      channel.onmessage = () => {
        void client.invalidateQueries({ queryKey: ["league-drafts"] });
      };
    } catch {
      /* Polling is the fallback. */
    }
    return () => {
      window.removeEventListener("hashchange", update);
      channel?.close();
    };
  }, [client, league]);
  if (mode === "manage" && !admin)
    return <p>Administrator access is required.</p>;
  const saved = (id: string) => {
    selectDraft(id);
    setCreating(false);
  };
  return (
    <div className={styles.stack}>
      <div className={styles.pageHeading}>
        <h1>{league === "fantasy-office" ? "Fantasy Office" : "World Cup"}</h1>
        <p>
          2027 ·{" "}
          {mode === "active"
            ? "Active draft"
            : mode === "manage"
              ? "Manage drafts"
              : "Draft"}
        </p>
      </div>
      {!draftEndpoint() && (
        <p>League drafting is currently available on dev.</p>
      )}
      {query.isLoading && <p>Loading drafts…</p>}
      {query.error && (
        <section className={styles.panel}>
          <p role="alert" className={styles.error}>
            {query.error.message}
          </p>
          <button type="button" onClick={() => void query.refetch()}>
            Retry
          </button>
        </section>
      )}
      {drafts.length > 1 && (
        <FloatingField>
          <span>Draft</span>
          <select
            value={draft?.id || ""}
            onChange={(event) => {
              selectDraft(event.target.value);
              setCreating(false);
            }}
          >
            <option value="" disabled>
              Choose draft
            </option>
            {drafts.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name} · {entry.status}
              </option>
            ))}
          </select>
        </FloatingField>
      )}
      {admin && mode === "manage" && (
        <button type="button" onClick={() => setCreating(!creating)}>
          {creating ? "Back to existing draft" : "Create another draft"}
        </button>
      )}
      {mode === "manage" &&
        (creating || (!draft && !query.isLoading && !query.error)) && (
          <Setup league={league} onSaved={saved} />
        )}
      {!draft && !query.isLoading && !query.error && mode !== "manage" && (
        <section className={styles.panel}>
          <h2>
            {selected ? "Draft not found" : "A draft has not been scheduled."}
          </h2>
          {!query.managerId && (
            <>
              <p>Log in to see your drafts and notification settings.</p>
              <LoginLink />
            </>
          )}
          {admin && (
            <a
              href={`#${league}-2027-manage`}
              data-page-link={`${league}-2027-manage`}
            >
              Create a draft
            </a>
          )}
        </section>
      )}
      {draft && !creating && (
        <>
          <DraftBanner
            draft={draft}
            managerId={query.managerId}
            compact={mode !== "manage"}
            drafting={mode === "active"}
          />
          {mode === "active" && query.managerId && (
            <NotificationSettings draft={draft} managerId={query.managerId} />
          )}
          {mode === "manage" ? (
            <>
              <Manage draft={draft} league={league} onSaved={saved} />
              {!draft.seasonReady && (
                <>
                  <PickReview draft={draft} />
                  <ResourceDates draft={draft} />
                </>
              )}
            </>
          ) : mode === "active" ? (
            ["active", "paused"].includes(draft.status) ? (
              <Options
                key={`${draft.id}-${query.managerId}`}
                draft={draft}
                managerId={query.managerId}
              />
            ) : (
              <p>
                The draft is not open.{" "}
                <a href={draftLink(draft)}>View league draft choices</a>
              </p>
            )
          ) : (
            <Rosters draft={draft} />
          )}
          {mode === "active" && draft.status === "completed" && (
            <History draft={draft} />
          )}
          {mode === "manage" && (
            <>
              <Order draft={draft} />
              <History draft={draft} />
            </>
          )}
        </>
      )}
    </div>
  );
}

export function LeagueDraftHubCard() {
  const { session } = useAppState();
  const admin = Boolean(session?.isAdmin || session?.manager?.isAdmin);
  const query = useDrafts();
  if (!draftEndpoint()) return null;
  const drafts = [...(query.data?.drafts || [])].sort(
    (a, b) =>
      Number(
        b.status === "active" &&
          b.schedule[b.picks.length]?.managerId === query.managerId,
      ) -
      Number(
        a.status === "active" &&
          a.schedule[a.picks.length]?.managerId === query.managerId,
      ),
  );
  return (
    <section
      className={`manager-hub-card ${styles.stack} ${styles.hubSection}`}
      aria-label="League drafts"
    >
      <h2>League Drafts</h2>
      {!query.managerId ? (
        <p>Log in to load league drafts.</p>
      ) : query.isLoading ? (
        <p>Loading league drafts…</p>
      ) : query.error ? (
        <>
          <p role="alert">{query.error.message}</p>
          <button type="button" onClick={() => void query.refetch()}>
            Retry
          </button>
        </>
      ) : !drafts.length ? (
        <p>No league drafts yet.</p>
      ) : (
        drafts.map((draft) => {
          const reviewCount = draft.picks.filter(needsReview).length;
          const next = draft.schedule
            .slice(draft.picks.length)
            .find((pick) => pick.managerId === query.managerId);
          const context = `${draft.league === "fantasy-office" ? "Fantasy Office" : "World Cup"} ${draft.year}`;
          const StatusIcon = {
            active: CirclePlay,
            paused: CirclePause,
            completed: CircleCheck,
            cancelled: CircleX,
            published: Clock,
            setup: CircleDashed,
          }[draft.status];
          const summarizedTypes = new Set([
            "started",
            "turn",
            "paused",
            "resumed",
            "completed",
            "cancelled",
          ]);
          const summarizedTitles = new Set([
            "Draft started",
            "Your turn to draft",
            "Draft paused",
            "Draft resumed",
            "Draft completed",
            "Draft cancelled",
          ]);
          const alerts = [
            ...new Map(
              draft.notifications
                .filter(
                  (event) =>
                    !summarizedTypes.has(event.type || "") &&
                    !summarizedTitles.has(event.title.trim()),
                )
                .map((event) => [
                  `${event.title.trim()}\u0000${event.body.trim()}`,
                  event,
                ]),
            ).values(),
          ].sort((a, b) =>
            (b.createdAt || "").localeCompare(a.createdAt || ""),
          );
          return (
            <article className={styles.hubDraft} key={draft.id}>
              <header className={styles.hubHeading}>
                <h3>{draft.name}</h3>
                <StatusIcon
                  className={styles.hubStatus}
                  data-state={draft.status}
                  role="img"
                  aria-label={`Draft ${draft.status}`}
                >
                  <title>{`Draft ${draft.status}`}</title>
                </StatusIcon>
              </header>
              {optionKey(draft.name) !== optionKey(context) && (
                <p className={styles.muted}>{context}</p>
              )}
              {(draft.status === "active" ||
                draft.status === "published" ||
                draft.reason) && (
                <p className={styles.hubTurn}>
                  {draft.status === "active"
                    ? next?.number === draft.picks.length + 1
                      ? `Your turn · ${next.substitute ? "sub pick" : "pick"} #${next.number}`
                      : next
                        ? `Your next pick is #${next.number} — ${next.number - draft.picks.length - 1} selections before you.`
                        : "No remaining selections for you."
                    : draft.status === "published"
                      ? "Waiting for the admin to start."
                      : draft.reason}
                </p>
              )}
              <div className={styles.hubActions}>
                <a className="action-button" href={draftLink(draft)}>
                  Open draft
                </a>
                {admin && reviewCount > 0 && (
                  <a
                    href={`#${draft.league}-${draft.year}-manage?draft=${draft.id}`}
                    aria-label={`${reviewCount} unlisted ${reviewCount === 1 ? "pick needs" : "picks need"} review`}
                  >
                    Review ({reviewCount})
                  </a>
                )}
                <NotificationSettings
                  draft={draft}
                  managerId={query.managerId}
                  compact
                />
              </div>
              {alerts.length > 0 && (
                <details className={styles.hubAlerts}>
                  <summary>Alerts ({alerts.length})</summary>
                  <ul>
                    {alerts.map((event) => (
                      <li key={event.id}>
                        {event.title}: {event.body}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </article>
          );
        })
      )}
    </section>
  );
}
