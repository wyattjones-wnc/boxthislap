import { FantasyOfficeWinnerChecklist } from "./FantasyOfficeWinnerChecklist";
import {
  AwardDatesView,
  AnnouncementEditor,
  AnnouncementDateFields,
  AwardDateStatus,
  type AwardAnnouncement,
} from "./FantasyOfficeAwardDates";
import { sameNomination } from "../../../modules/fantasyOfficeAwardIdentity.js";
import {
  ArrowLeft,
  List,
  ListFilter,
  Pencil,
  Plus,
  Settings,
  Trophy,
} from "lucide-react";
import {
  exportAwardCatalogCsv,
  parseAwardCatalogCsv,
  planAwardCatalogImport,
} from "../../../modules/fantasyOfficeAwardCatalog.js";
import { useState, useId, type FormEvent } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ContainedDialog } from "../../components/ContainedDialog/ContainedDialog";
import { FloatingField } from "../../components/FloatingField/FloatingField";
import { FANTASY_OFFICE_ENDPOINT } from "../../../modules/siteConfig.js";
import styles from "./FantasyOfficeAwards.module.css";

export interface Movie {
  id: string;
  movie: string;
  manager: string;
  undrafted?: boolean;
}
export interface AwardCategory {
  id: string;
  name: string;
  pointClass: string;
  nominationPoints: number | null;
  winnerPoints: number | null;
}
export interface Award {
  id: string;
  name: string;
  categories?: AwardCategory[];
  nominationPoints?: number;
  winnerPoints?: number;
}
export interface Entry {
  id: string;
  movieId: string;
  awardId: string;
  category: string;
  categoryId?: string | null;
  nominee: string;
  winner: boolean;
  points: number;
}
interface AwardsData {
  scope?: "drafted" | "undrafted";
  catalog: Award[];
  entries: Entry[];
  events?: AwardAnnouncement[];
}
type Editor =
  | {
      kind: "entry";
      entry?: Entry;
      selection?: {
        awardId: string;
        categoryId: string;
        category: string;
        winner?: boolean;
      };
    }
  | { kind: "award"; award?: Award }
  | { kind: "category"; award: Award; category?: AwardCategory };
async function request<T>(
  year: number,
  path = "awards",
  method = "GET",
  body?: object,
): Promise<T> {
  const token =
    method === "GET" ? "" : await window.boxThisLapGetManagerAccessToken?.();
  if (method !== "GET" && !token)
    throw new Error("Sign in as an administrator to continue.");
  const response = await fetch(
    `${FANTASY_OFFICE_ENDPOINT}/api/${method === "GET" ? "" : "admin/"}seasons/${year}/${path}`,
    {
      method,
      headers: {
        Accept: "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    },
  );
  const value = await response.json();
  if (!response.ok || value.ok === false)
    throw new Error(value.error || "Awards could not be saved.");
  if (
    method === "GET" &&
    (path === "undrafted-movies"
      ? !Array.isArray(value.movies)
      : !Array.isArray(value.catalog) || !Array.isArray(value.entries))
  ) {
    throw new Error("Awards could not be loaded.");
  }
  return value as T;
}

async function loadAwards(year: number, undrafted: boolean) {
  const data = await request<AwardsData>(
    year,
    undrafted ? "awards?undrafted=1" : "awards",
  );
  if (undrafted && data.scope !== "undrafted")
    throw new Error("Undrafted awards are not available yet.");
  return data;
}

export function FantasyOfficeAwards({
  year,
  movies,
  canEdit = false,
  undrafted = false,
}: {
  year: number;
  movies: Movie[];
  canEdit?: boolean;
  undrafted?: boolean;
}) {
  const [dateView, setDateView] = useState(false);
  const [winnerView, setWinnerView] = useState(false);
  const [announcementEditor, setAnnouncementEditor] = useState<
    AwardAnnouncement | null | undefined
  >(undefined);
  const [dateType, setDateType] = useState("");
  const [dateRange, setDateRange] = useState("");
  const [completionFilter, setCompletionFilter] = useState("pending");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const inSettings = canEdit && settingsOpen;
  const filterId = useId();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [includeUndrafted, setIncludeUndrafted] = useState(false);
  const [awardFilter, setAwardFilter] = useState("");
  const [movieFilter, setMovieFilter] = useState("");
  const [managerFilter, setManagerFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [savedComparison, setSavedComparison] = useState("");
  const [lastNomination, setLastNomination] = useState({
    awardId: "",
    categoryId: "",
    category: "",
  });
  const comparisonMovies = useQuery({
    queryKey: ["fantasy-office-nomination-movies", year],
    enabled:
      (canEdit && editor?.kind === "entry") || includeUndrafted || winnerView,
    queryFn: () => request<{ movies: Movie[] }>(year, "undrafted-movies"),
    staleTime: 0,
    retry: false,
  });
  const nominationMovies = [
    ...new Map(
      [
        ...movies,
        ...(comparisonMovies.data?.movies || []).map((movie) => ({
          ...movie,
          undrafted: true,
        })),
      ].map((movie) => [movie.id, movie]),
    ).values(),
  ];
  const queryClient = useQueryClient();
  const awardKey = ["fantasy-office-awards", year];
  const queryKey = undrafted ? [...awardKey, "undrafted"] : awardKey;
  const query = useQuery({
    queryKey,
    queryFn: () => loadAwards(year, undrafted),
  });
  const comparisonAwards = useQuery({
    queryKey: [...awardKey, "undrafted"],
    enabled: (includeUndrafted || winnerView) && !undrafted,
    staleTime: 0,
    queryFn: () => loadAwards(year, true),
    retry: false,
  });
  const refresh = async (closeEditor = true) => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: awardKey,
      }),
      queryClient.invalidateQueries({ queryKey: ["fantasy-office", year] }),
      queryClient.invalidateQueries({
        queryKey: ["fantasy-office-undrafted", year],
      }),
    ]);
    if (closeEditor) setEditor(null);
  };
  const mutation = useMutation({
    mutationFn: ({
      path,
      method,
      body,
    }: {
      path: string;
      method: string;
      body?: object;
      keepOpen?: boolean;
    }) => request(year, path, method, body),
    onMutate: (variables) => {
      if (
        !variables.path.startsWith("award-events/") ||
        !variables.body ||
        !("completed" in variables.body) ||
        typeof variables.body.completed !== "boolean"
      )
        return;
      const key = queryKey;
      void queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<AwardsData>(key);
      const completed = variables.body.completed;
      const id = decodeURIComponent(
        variables.path.slice("award-events/".length),
      );
      if (previous)
        queryClient.setQueryData<AwardsData>(key, {
          ...previous,
          events: previous.events?.map((event) =>
            event.id === id ? { ...event, completed } : event,
          ),
        });
      return { previous };
    },
    onError: (_error, _variables, context) => {
      if (context?.previous)
        queryClient.setQueryData(awardKey, context.previous);
    },
    onSuccess: async (_result, variables) => {
      if (variables.path.startsWith("award-events")) {
        await queryClient.invalidateQueries({
          queryKey: awardKey,
        });
        setAnnouncementEditor(undefined);
      } else {
        if (
          variables.path === "award-entries" &&
          variables.body &&
          "awardId" in variables.body
        ) {
          const body = variables.body as Record<string, unknown>;
          setLastNomination({
            awardId: String(body.awardId || ""),
            categoryId: String(body.categoryId || ""),
            category: String(body.category || ""),
          });
        }
        await refresh(!variables.keepOpen);
        const movieId =
          variables.body && "movieId" in variables.body
            ? String(variables.body.movieId)
            : "";
        const movie = nominationMovies.find((movie) => movie.id === movieId);
        if (!undrafted && movie?.undrafted)
          setSavedComparison(`Award saved for ${movie.movie} · Undrafted.`);
      }
    },
  });
  const importMutation = useMutation({
    mutationFn: async (file: File) => {
      const rows = planAwardCatalogImport(
        parseAwardCatalogCsv(await file.text()),
        query.data?.catalog || [],
      );
      for (const row of rows) {
        await request(
          year,
          `award-types${row.id ? `/${encodeURIComponent(row.id)}` : ""}`,
          row.id ? "PUT" : "POST",
          row,
        );
      }
    },
    onSettled: () => refresh(),
  });
  const open = (next: Editor) => {
    setSavedComparison("");
    mutation.reset();
    setEditor(next);
  };
  const comparisonLoading =
    (includeUndrafted || winnerView) &&
    (comparisonMovies.isFetching || comparisonAwards.isFetching);
  const comparisonError =
    (includeUndrafted || winnerView) &&
    (comparisonMovies.isError || comparisonAwards.isError);
  const visibleMovies = includeUndrafted ? nominationMovies : movies;
  const data =
    query.data && includeUndrafted
      ? {
          ...query.data,
          catalog: comparisonAwards.data?.catalog || query.data.catalog,
          entries: [
            ...query.data.entries,
            ...(comparisonAwards.data?.entries || []),
          ],
        }
      : query.data;
  const moviesById = new Map(visibleMovies.map((movie) => [movie.id, movie]));
  const awardsById = new Map(
    data?.catalog.map((award) => [award.id, award]) || [],
  );
  const filteredEntries = (data?.entries || []).filter((entry) => {
    const movie = moviesById.get(entry.movieId);
    return (
      moviesById.has(entry.movieId) &&
      (!awardFilter || entry.awardId === awardFilter) &&
      (!movieFilter || entry.movieId === movieFilter) &&
      (!categoryFilter || entry.category === categoryFilter) &&
      (!managerFilter || movie?.manager === managerFilter) &&
      (!statusFilter || entry.winner === (statusFilter === "winner")) &&
      (!search.trim() ||
        [
          movie?.movie,
          movie?.manager,
          awardsById.get(entry.awardId)?.name,
          entry.category,
          entry.nominee,
        ]
          .join(" ")
          .toLowerCase()
          .includes(search.trim().toLowerCase()))
    );
  });
  const groups = new Map<string, Entry[]>();
  for (const entry of filteredEntries)
    groups.set(entry.awardId, [...(groups.get(entry.awardId) || []), entry]);
  const awardGroups = [...groups].sort(([left], [right]) =>
    (awardsById.get(left)?.name || left).localeCompare(
      awardsById.get(right)?.name || right,
    ),
  );
  const hasFilters = dateView
    ? Boolean(
        awardFilter ||
        search ||
        dateType ||
        dateRange ||
        completionFilter !== "pending",
      )
    : Boolean(
        awardFilter ||
        movieFilter ||
        managerFilter ||
        categoryFilter ||
        statusFilter ||
        search ||
        includeUndrafted,
      );
  const openAnnouncement = (event: AwardAnnouncement | null) => {
    mutation.reset();
    setAnnouncementEditor(event);
  };
  const categories = [
    ...new Set(
      data?.entries.map((entry) => entry.category).filter(Boolean) || [],
    ),
  ].sort((a, b) => a.localeCompare(b));
  const managers = [
    ...new Set(visibleMovies.map((movie) => movie.manager).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b));

  return (
    <section className={styles.panel} aria-label="Fantasy Office awards">
      <header className={`league-detail-heading ${styles.header}`}>
        <div>
          <h2>Fantasy Office</h2>
          <p>
            {year}{" "}
            {inSettings
              ? "Awards Settings"
              : winnerView
                ? "Missing winners"
                : dateView
                  ? "Award dates"
                  : undrafted
                    ? "Undrafted awards"
                    : "Awards"}
          </p>
        </div>
        <div className={styles.headerActions}>
          {inSettings ? (
            <>
              <button
                type="button"
                className="icon-action-button"
                aria-label="Back to awards"
                title="Back to awards"
                onClick={() => setSettingsOpen(false)}
              >
                <ArrowLeft aria-hidden="true" />
              </button>
              <button
                type="button"
                className="icon-action-button"
                aria-label="Add organization"
                title="Add organization"
                onClick={() => open({ kind: "award" })}
              >
                <Plus aria-hidden="true" />
              </button>
            </>
          ) : (
            <>
              {!winnerView && (
                <button
                  type="button"
                  className={`icon-action-button${hasFilters ? " is-active" : ""}`}
                  aria-label="Filters"
                  title="Filters"
                  aria-expanded={filtersOpen}
                  aria-controls={filterId}
                  onClick={() => setFiltersOpen(!filtersOpen)}
                >
                  <ListFilter aria-hidden="true" />
                </button>
              )}
              {canEdit && !undrafted && (
                <button
                  type="button"
                  className={`icon-action-button${winnerView ? " is-active" : ""}`}
                  aria-label="Missing winners"
                  title="Missing winners"
                  aria-pressed={winnerView}
                  onClick={() => {
                    setWinnerView(!winnerView);
                    setDateView(false);
                    setFiltersOpen(false);
                  }}
                >
                  <Trophy aria-hidden="true" />
                </button>
              )}
              {!undrafted && (
                <>
                  <button
                    type="button"
                    className={`icon-action-button${dateView ? " is-active" : ""}`}
                    aria-label="Announcement dates"
                    title="Announcement dates"
                    aria-pressed={dateView}
                    onClick={() => {
                      mutation.reset();
                      setDateView(!dateView);
                      setWinnerView(false);
                      setFiltersOpen(false);
                    }}
                  >
                    <List aria-hidden="true" />
                  </button>
                </>
              )}
              {canEdit && (
                <>
                  <button
                    type="button"
                    className="icon-action-button"
                    aria-label={
                      dateView ? "Add announcement date" : "Add nomination"
                    }
                    title={
                      dateView ? "Add announcement date" : "Add nomination"
                    }
                    onClick={() =>
                      dateView
                        ? openAnnouncement(null)
                        : open({ kind: "entry" })
                    }
                    disabled={!data || (dateView && mutation.isPending)}
                  >
                    <Plus aria-hidden="true" />
                  </button>
                  {!undrafted && (
                    <>
                      <button
                        type="button"
                        className="icon-action-button"
                        aria-label="Award settings"
                        title="Award settings"
                        onClick={() => setSettingsOpen(true)}
                        disabled={!data}
                      >
                        <Settings aria-hidden="true" />
                      </button>
                    </>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </header>
      {savedComparison && <p role="status">{savedComparison}</p>}
      {comparisonLoading && !winnerView && (
        <p role="status">Loading undrafted awards…</p>
      )}
      {comparisonError && !winnerView && (
        <div role="alert">
          Undrafted awards could not be loaded.{" "}
          <button
            type="button"
            className="action-button secondary-action"
            onClick={() => {
              void comparisonMovies.refetch();
              void comparisonAwards.refetch();
            }}
          >
            Retry
          </button>
        </div>
      )}
      {filtersOpen && !inSettings && !winnerView && (
        <div id={filterId} role="group" aria-label="Award filters">
          <div className={styles.filters}>
            {!undrafted && !dateView && (
              <label className={styles.undraftedToggle}>
                <span>Undrafted movies</span>
                <input
                  type="checkbox"
                  role="switch"
                  checked={includeUndrafted}
                  onChange={(event) => {
                    setIncludeUndrafted(event.target.checked);
                    if (
                      !event.target.checked &&
                      comparisonMovies.data?.movies.some(
                        (movie) => movie.id === movieFilter,
                      )
                    )
                      setMovieFilter("");
                  }}
                />
              </label>
            )}
            <FloatingField label="Award giver">
              <select
                value={awardFilter}
                onChange={(event) => setAwardFilter(event.target.value)}
              >
                <option value="">All award givers</option>
                {data?.catalog.map((award) => (
                  <option value={award.id} key={award.id}>
                    {award.name}
                  </option>
                ))}
              </select>
            </FloatingField>
            {!dateView ? (
              <>
                {" "}
                <FloatingField label="Movie">
                  <select
                    value={movieFilter}
                    onChange={(event) => setMovieFilter(event.target.value)}
                  >
                    <option value="">All movies</option>
                    {[...visibleMovies]
                      .sort((a, b) => a.movie.localeCompare(b.movie))
                      .map((movie) => (
                        <option value={movie.id} key={movie.id}>
                          {movie.movie} · {movie.manager || "Undrafted"}
                        </option>
                      ))}
                  </select>
                </FloatingField>
                <FloatingField label="Manager">
                  <select
                    value={managerFilter}
                    onChange={(event) => setManagerFilter(event.target.value)}
                  >
                    <option value="">All managers</option>
                    {managers.map((manager) => (
                      <option value={manager} key={manager}>
                        {manager}
                      </option>
                    ))}
                  </select>
                </FloatingField>
                <FloatingField label="Category">
                  <select
                    value={categoryFilter}
                    onChange={(event) => setCategoryFilter(event.target.value)}
                  >
                    <option value="">All categories</option>
                    {categories.map((category) => (
                      <option key={category} value={category}>
                        {category}
                      </option>
                    ))}
                  </select>
                </FloatingField>
                <FloatingField label="Status">
                  <select
                    value={statusFilter}
                    onChange={(event) => setStatusFilter(event.target.value)}
                  >
                    <option value="">All statuses</option>
                    <option value="nominated">Nominated</option>
                    <option value="winner">Winners</option>
                  </select>
                </FloatingField>
              </>
            ) : (
              <>
                <FloatingField label="Announcement type">
                  <select
                    value={dateType}
                    onChange={(event) => setDateType(event.target.value)}
                  >
                    <option value="">All announcements</option>
                    <option value="nominee">Nominee announcements</option>
                    <option value="winner">Winner announcements</option>
                  </select>
                </FloatingField>
                <FloatingField label="Date status">
                  <select
                    value={dateRange}
                    onChange={(event) => setDateRange(event.target.value)}
                  >
                    <option value="">All dates</option>
                    <option value="past">Past</option>
                    <option value="today">Today</option>
                    <option value="upcoming">Upcoming</option>
                  </select>
                </FloatingField>
                <label className={styles.completionFilter}>
                  <input
                    type="checkbox"
                    checked={completionFilter === ""}
                    onChange={(event) =>
                      setCompletionFilter(event.target.checked ? "" : "pending")
                    }
                  />
                  Show completed
                </label>
              </>
            )}
            <FloatingField label="Search">
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </FloatingField>
            <button
              type="button"
              className="action-button secondary-action"
              disabled={!hasFilters}
              onClick={() => {
                setIncludeUndrafted(false);
                setAwardFilter("");
                setMovieFilter("");
                setManagerFilter("");
                setStatusFilter("");
                setCategoryFilter("");
                setSearch("");
                setDateType("");
                setDateRange("");
                setCompletionFilter("pending");
              }}
            >
              Clear filters
            </button>
          </div>
        </div>
      )}
      {query.isPending && <p role="status">Loading awards…</p>}
      {query.error && <p role="alert">{query.error.message}</p>}
      {data && (
        <>
          {!inSettings && dateView && (
            <AwardDatesView
              events={data.events || []}
              catalog={data.catalog}
              canEdit={canEdit}
              pending={mutation.isPending}
              error={mutation.error?.message}
              awardId={awardFilter}
              type={dateType}
              range={dateRange}
              completion={completionFilter}
              search={search}
              edit={openAnnouncement}
              complete={(event, checked) =>
                mutation.mutate({
                  path: `award-events/${encodeURIComponent(event.id)}`,
                  method: "PUT",
                  body: { completed: checked },
                })
              }
            />
          )}
          {!inSettings &&
            winnerView &&
            (comparisonLoading &&
            (!comparisonMovies.data || !comparisonAwards.data) ? (
              <p role="status">Loading winner checklist…</p>
            ) : comparisonError ? (
              <div role="alert">
                <p>The winner checklist could not load all movie records.</p>
                <button
                  type="button"
                  className="action-button secondary-action"
                  onClick={() => {
                    void comparisonMovies.refetch();
                    void comparisonAwards.refetch();
                  }}
                >
                  Retry checklist
                </button>
              </div>
            ) : (
              <FantasyOfficeWinnerChecklist
                catalog={data.catalog}
                pending={mutation.isPending}
                entries={[
                  ...query.data!.entries,
                  ...(comparisonAwards.data?.entries || []),
                ]}
                movies={nominationMovies}
                events={data.events || []}
                choose={(entry) =>
                  open({ kind: "entry", entry: { ...entry, winner: true } })
                }
                add={(awardId, categoryId, category) =>
                  open({
                    kind: "entry",
                    selection: { awardId, categoryId, category, winner: true },
                  })
                }
              />
            ))}
          {!inSettings && !dateView && !winnerView && (
            <>
              {!comparisonLoading &&
                !comparisonError &&
                !data.entries.length && <p>No nominations recorded.</p>}
              {!comparisonLoading &&
                !comparisonError &&
                data.entries.length > 0 &&
                !filteredEntries.length && (
                  <p role="status">No nominations match these filters.</p>
                )}
              {hasFilters && (
                <p role="status">
                  {filteredEntries.length} of {data.entries.length} nominations
                </p>
              )}
              <div className={styles.groups}>
                {awardGroups.map(([awardId, entries]) => (
                  <details key={awardId} className={styles.group}>
                    <summary
                      aria-label={`${awardsById.get(awardId)?.name || "Award unavailable"} nominations`}
                    >
                      <strong>
                        {awardsById.get(awardId)?.name || "Award unavailable"}
                      </strong>
                      <span>
                        {entries.length}{" "}
                        {entries.length === 1 ? "nomination" : "nominations"} ·{" "}
                        {entries.filter((entry) => entry.winner).length}{" "}
                        {entries.filter((entry) => entry.winner).length === 1
                          ? "winner"
                          : "winners"}{" "}
                        ·{" "}
                        {entries.reduce((sum, entry) => sum + entry.points, 0)}{" "}
                        points
                      </span>
                    </summary>
                    <div className={styles.entries}>
                      {entries.map((entry) => (
                        <article
                          className={styles.nominationRow}
                          key={entry.id}
                        >
                          <div className={styles.movieTitle}>
                            <strong>
                              {moviesById.get(entry.movieId)?.movie ||
                                "Movie unavailable"}
                            </strong>
                            <span>
                              {moviesById.get(entry.movieId)?.manager ||
                                (moviesById.get(entry.movieId)?.undrafted ||
                                undrafted
                                  ? "Undrafted"
                                  : "")}
                            </span>
                          </div>
                          <span className={styles.nominationCategory}>
                            {[entry.category, entry.nominee]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                          <span className={styles.nominationScore}>
                            {entry.winner ? "Winner" : "Nominated"} ·{" "}
                            {entry.points} points
                          </span>
                          {canEdit && (
                            <button
                              className="icon-action-button"
                              type="button"
                              aria-label="Edit nomination"
                              title="Edit nomination"
                              onClick={() => open({ kind: "entry", entry })}
                            >
                              <Pencil aria-hidden="true" />
                            </button>
                          )}
                        </article>
                      ))}
                    </div>
                  </details>
                ))}
              </div>
            </>
          )}
          {inSettings && (
            <section aria-label="Award catalog" className={styles.groups}>
              {inSettings && (
                <details>
                  <summary>Import / export</summary>
                  {canEdit && (
                    <>
                      <FloatingField label="Import awards CSV">
                        <input
                          type="file"
                          accept=".csv,text/csv"
                          disabled={importMutation.isPending}
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) importMutation.mutate(file);
                            event.target.value = "";
                          }}
                        />
                      </FloatingField>
                      <p>
                        CSV columns: Award ID, Award, Nomination Points, Winner
                        Points. Leave IDs blank for new awards. Keep existing
                        IDs when renaming.
                      </p>
                      {importMutation.isPending && (
                        <p role="status">Importing awards…</p>
                      )}
                      {importMutation.error && (
                        <p role="alert">
                          {importMutation.error.message} Earlier rows may have
                          saved; reimport to continue.
                        </p>
                      )}
                      {importMutation.isSuccess && (
                        <p role="status">Awards imported.</p>
                      )}
                    </>
                  )}
                  <button
                    type="button"
                    className="action-button secondary-action"
                    onClick={() => {
                      const csv = exportAwardCatalogCsv(data.catalog);
                      const url = URL.createObjectURL(
                        new Blob([csv], { type: "text/csv" }),
                      );
                      const link = document.createElement("a");
                      link.href = url;
                      link.download = `fantasy-office-${year}-awards.csv`;
                      link.click();
                      URL.revokeObjectURL(url);
                    }}
                  >
                    Export awards CSV
                  </button>
                </details>
              )}
              {!data.catalog.length && <p>No awards configured.</p>}
              {data.catalog.map((award) => (
                <details className={styles.group} key={award.id}>
                  <summary aria-label={`${award.name} awards`}>
                    <strong>
                      {award.name}{" "}
                      <AwardDateStatus
                        events={data.events || []}
                        awardId={award.id}
                      />
                    </strong>
                    <span>{award.categories?.length || 0} awards</span>
                  </summary>
                  {inSettings && (
                    <div className={styles.organizationActions}>
                      <button
                        type="button"
                        className="icon-action-button"
                        aria-label={`Edit ${award.name}`}
                        title="Edit organization"
                        onClick={() => open({ kind: "award", award })}
                      >
                        <Pencil aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="icon-action-button"
                        aria-label={`Add award to ${award.name}`}
                        title="Add award"
                        onClick={() => open({ kind: "category", award })}
                      >
                        <Plus aria-hidden="true" />
                      </button>
                    </div>
                  )}
                  {award.categories?.length ? (
                    award.categories.map((category) => (
                      <div className={styles.awardRow} key={category.id}>
                        <strong>{category.name}</strong>
                        <span>
                          {category.nominationPoints ?? "N/A"} nominated ·{" "}
                          {category.winnerPoints ?? "N/A"} winner
                        </span>
                        {inSettings && (
                          <button
                            type="button"
                            className="icon-action-button"
                            aria-label={`Edit ${category.name}`}
                            title="Edit award"
                            onClick={() =>
                              open({ kind: "category", award, category })
                            }
                          >
                            <Pencil aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    ))
                  ) : (
                    <p className={styles.awardRow}>
                      {award.nominationPoints === undefined
                        ? "Points not configured for this season"
                        : `${award.nominationPoints} nominated · ${award.winnerPoints} winner`}
                    </p>
                  )}
                </details>
              ))}
            </section>
          )}
          {canEdit && announcementEditor !== undefined && (
            <AnnouncementEditor
              key={announcementEditor?.id || "new-date"}
              event={announcementEditor || undefined}
              catalog={data.catalog}
              events={data.events || []}
              pending={mutation.isPending}
              error={mutation.error?.message}
              close={() => setAnnouncementEditor(undefined)}
              save={(body, id) =>
                mutation.mutate({
                  path: `award-events${id ? `/${encodeURIComponent(id)}` : ""}`,
                  method: id ? "PUT" : "POST",
                  body,
                })
              }
            />
          )}
          {canEdit && editor && (
            <AwardEditor
              key={
                editor.kind === "entry"
                  ? editor.entry?.id || "new-entry"
                  : editor.kind === "category"
                    ? editor.category?.id || `new-category-${editor.award.id}`
                    : editor.award?.id || "new-award"
              }
              editor={editor}
              defaults={
                editor.kind === "entry" && editor.selection
                  ? editor.selection
                  : lastNomination
              }
              movies={nominationMovies}
              moviesLoading={comparisonMovies.isFetching}
              moviesError={
                comparisonMovies.isError
                  ? "Undrafted movies could not be loaded."
                  : undefined
              }
              retryMovies={() => void comparisonMovies.refetch()}
              data={data}
              close={() => setEditor(null)}
              addAward={undrafted ? undefined : () => open({ kind: "award" })}
              pending={mutation.isPending}
              error={mutation.error?.message}
              save={async (body, keepOpen = false) => {
                const id =
                  editor.kind === "entry"
                    ? editor.entry?.id
                    : editor.kind === "category"
                      ? editor.category?.id
                      : editor.award?.id;
                const resource =
                  editor.kind === "entry"
                    ? "award-entries"
                    : editor.kind === "category"
                      ? "award-categories"
                      : "award-types";
                await mutation.mutateAsync({
                  keepOpen,
                  path: `${resource}${id ? `/${encodeURIComponent(id)}` : ""}`,
                  method: id ? "PUT" : "POST",
                  body,
                });
              }}
              remove={
                editor.kind === "entry" && editor.entry
                  ? () =>
                      mutation.mutate({
                        path: `award-entries/${encodeURIComponent(editor.entry!.id)}`,
                        method: "DELETE",
                      })
                  : editor.kind === "category" && editor.category
                    ? () =>
                        mutation.mutate({
                          path: `award-categories/${encodeURIComponent(editor.category!.id)}`,
                          method: "DELETE",
                        })
                    : undefined
              }
            />
          )}
        </>
      )}
    </section>
  );
}

function AwardEditor({
  editor,
  defaults,
  movies,
  moviesLoading,
  moviesError,
  retryMovies,
  data,
  close,
  addAward,
  save,
  remove,
  pending,
  error,
}: {
  editor: Editor;
  defaults: {
    awardId: string;
    categoryId: string;
    category: string;
    winner?: boolean;
  };
  movies: Movie[];
  moviesLoading?: boolean;
  moviesError?: string;
  retryMovies?: () => void;
  data: AwardsData;
  close: () => void;
  addAward?: () => void;
  save: (body: object, keepOpen?: boolean) => Promise<void>;
  remove?: () => void;
  pending: boolean;
  error?: string;
}) {
  const formId = useId();
  const [message, setMessage] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [savedMessage, setSavedMessage] = useState("");
  const [movieReset, setMovieReset] = useState(0);
  const [nominee, setNominee] = useState(
    editor.kind === "entry" ? editor.entry?.nominee || "" : "",
  );
  const nomineeListId = useId();
  const [movieId, setMovieId] = useState(
    editor.kind === "entry" ? editor.entry?.movieId || "" : "",
  );
  const [awardId, setAwardId] = useState(
    editor.kind === "entry" ? editor.entry?.awardId || defaults.awardId : "",
  );
  const [categoryId, setCategoryId] = useState(
    editor.kind === "entry"
      ? editor.entry?.categoryId || defaults.categoryId
      : "",
  );
  const selectedAward = data.catalog.find((award) => award.id === awardId);
  const selectedCategory = selectedAward?.categories?.find(
    (category) => category.id === categoryId,
  );
  const selectedRule = selectedCategory || selectedAward;
  const [winner, setWinner] = useState(
    editor.kind === "entry" &&
      (editor.entry
        ? Boolean(editor.entry.winner)
        : defaults.winner || selectedRule?.nominationPoints === null),
  );
  const [nominationAvailable, setNominationAvailable] = useState(
    editor.kind !== "category" || editor.category?.nominationPoints !== null,
  );
  const [winnerAvailable, setWinnerAvailable] = useState(
    editor.kind !== "category" || editor.category?.winnerPoints !== null,
  );
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMessage("");
    setSavedMessage("");
    const keepOpen =
      (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") ===
      "another";
    const form = new FormData(event.currentTarget);
    if (editor.kind === "category") {
      save({
        awardId: editor.award.id,
        nomineeDate: String(form.get("nomineeDate") || ""),
        winnerDate: String(form.get("winnerDate") || ""),
        name: form.get("name"),
        nominationPoints: nominationAvailable
          ? Number(form.get("nominationPoints"))
          : null,
        winnerPoints: winnerAvailable ? Number(form.get("winnerPoints")) : null,
      }).catch(() => {});
    } else if (editor.kind === "award") {
      save({
        nomineeDate: String(form.get("nomineeDate") || ""),
        winnerDate: String(form.get("winnerDate") || ""),
        name: form.get("name"),
        nominationPoints: Number(form.get("nominationPoints")),
        winnerPoints: Number(form.get("winnerPoints")),
      }).catch(() => {});
    } else {
      if (!movieId || !awardId) {
        setMessage("Select a movie and an award from the options.");
        return;
      }
      if (selectedAward?.categories?.length && !selectedCategory) {
        setMessage("Select a category for this award giver.");
        return;
      }
      if (
        selectedRule &&
        (winner ? selectedRule.winnerPoints : selectedRule.nominationPoints) ===
          null
      ) {
        setMessage("This category does not support that outcome.");
        return;
      }
      const candidate = {
        movieId,
        awardId,
        categoryId: selectedCategory?.id || null,
        category: selectedCategory?.name || String(form.get("category") || ""),
        nominee: String(form.get("nominee") || ""),
      };
      if (
        data.entries.some(
          (entry) =>
            entry.id !==
              (editor.kind === "entry" ? editor.entry?.id : undefined) &&
            sameNomination(entry, candidate),
        )
      ) {
        setMessage(
          "This nomination already exists. Edit it, or enter a different nominee for another nomination in the same category.",
        );
        return;
      }
      try {
        await save(
          {
            movieId,
            awardId,
            ...(selectedCategory ? { categoryId: selectedCategory.id } : {}),
            category: selectedCategory?.name || form.get("category"),
            nominee,
            winner,
          },
          keepOpen,
        );
        if (keepOpen) {
          setSavedMessage(
            `Saved nomination for ${movies.find((movie) => movie.id === movieId)?.movie || "movie"}.`,
          );
          setMovieId("");
          setMovieReset((value) => value + 1);
          setNominee("");
          setWinner(selectedRule?.nominationPoints === null);
        }
      } catch {
        // Keep the entered values so a failed save can be retried.
      }
    }
  };
  return (
    <ContainedDialog
      title={
        editor.kind === "category"
          ? "Award settings"
          : editor.kind === "award"
            ? "Organization"
            : "Nomination"
      }
      description={editor.kind === "category" ? editor.award.name : undefined}
      close={close}
      footer={
        <div className={styles.actions}>
          {confirmDelete && editor.kind === "category" && (
            <p className={styles.deleteNotice} role="status">
              Delete this category and its announcement dates for this season?
              Existing nominations must be removed first.
            </p>
          )}
          {remove && (
            <button
              type="button"
              disabled={pending}
              className="action-button secondary-action"
              onClick={() =>
                confirmDelete ? remove() : setConfirmDelete(true)
              }
            >
              {confirmDelete
                ? "Confirm delete"
                : editor.kind === "category"
                  ? "Delete category"
                  : "Delete nomination"}
            </button>
          )}
          {editor.kind === "entry" && !editor.entry && (
            <button
              type="submit"
              form={formId}
              name="action"
              value="another"
              disabled={pending || !data.catalog.length}
              className="action-button secondary-action"
            >
              Save and add another
            </button>
          )}
          <button
            type="submit"
            form={formId}
            disabled={
              pending ||
              (editor.kind === "entry" &&
                !data.catalog.some(
                  (award) => award.nominationPoints !== undefined,
                ))
            }
            className="action-button"
          >
            {pending ? "Saving…" : "Save"}
          </button>
        </div>
      }
    >
      <form id={formId} className={styles.form} onSubmit={submit}>
        {editor.kind === "category" ? (
          <>
            <FloatingField label="Award name">
              <input
                name="name"
                required
                maxLength={200}
                defaultValue={editor.category?.name || ""}
              />
            </FloatingField>
            <label>
              <input
                type="checkbox"
                checked={nominationAvailable}
                onChange={(event) =>
                  setNominationAvailable(event.target.checked)
                }
              />{" "}
              Nominations available
            </label>
            <FloatingField label="Nomination points">
              <input
                name="nominationPoints"
                type="number"
                min={0}
                max={1000000}
                step="any"
                disabled={!nominationAvailable}
                required={nominationAvailable}
                defaultValue={editor.category?.nominationPoints ?? ""}
              />
            </FloatingField>
            <label>
              <input
                type="checkbox"
                checked={winnerAvailable}
                onChange={(event) => setWinnerAvailable(event.target.checked)}
              />{" "}
              Wins available
            </label>
            <FloatingField label="Winner points">
              <input
                name="winnerPoints"
                type="number"
                min={0}
                max={1000000}
                step="any"
                disabled={!winnerAvailable}
                required={winnerAvailable}
                defaultValue={editor.category?.winnerPoints ?? ""}
              />
            </FloatingField>
            <AnnouncementDateFields
              events={data.events || []}
              awardId={editor.award.id}
              categoryId={editor.category?.id || "__new_award__"}
            />
          </>
        ) : editor.kind === "award" ? (
          <>
            <FloatingField label="Organization name">
              <input
                name="name"
                required
                maxLength={200}
                defaultValue={editor.award?.name || ""}
              />
            </FloatingField>
            {!!editor.award?.categories?.length && (
              <p>Points are configured separately for each category.</p>
            )}
            <div
              hidden={!editor.award || Boolean(editor.award.categories?.length)}
            >
              <FloatingField label="Nomination points">
                <input
                  name="nominationPoints"
                  type="number"
                  min={0}
                  max={1000000}
                  step="any"
                  required={Boolean(
                    editor.award && !editor.award.categories?.length,
                  )}
                  defaultValue={editor.award?.nominationPoints ?? 0}
                />
              </FloatingField>
              <FloatingField label="Winner points">
                <input
                  name="winnerPoints"
                  type="number"
                  min={0}
                  max={1000000}
                  step="any"
                  required={Boolean(
                    editor.award && !editor.award.categories?.length,
                  )}
                  defaultValue={editor.award?.winnerPoints ?? 0}
                />
              </FloatingField>
            </div>
            {!!editor.award && !editor.award.categories?.length && (
              <p>Winner points replace nomination points.</p>
            )}
            <AnnouncementDateFields
              events={data.events || []}
              awardId={editor.award?.id}
            />
          </>
        ) : (
          <>
            {!data.catalog.some(
              (award) => award.nominationPoints !== undefined,
            ) && (
              <div>
                <p>
                  Add an award and its point values before recording a
                  nomination.
                </p>
                {addAward && (
                  <button
                    type="button"
                    className="action-button"
                    onClick={addAward}
                  >
                    Add organization
                  </button>
                )}
              </div>
            )}
            <SearchPicker
              key={`movie-${movieReset}`}
              autoFocus={movieReset > 0}
              label="Movie"
              loading={moviesLoading}
              error={moviesError}
              retry={retryMovies}
              options={movies.map((movie) => ({
                id: movie.id,
                label: `${movie.movie} · ${movie.undrafted || !movie.manager ? "Undrafted" : movie.manager}`,
                searchText: movie.movie,
              }))}
              value={movieId}
              change={setMovieId}
            />
            <SearchPicker
              label="Award"
              options={data.catalog
                .filter((award) => award.nominationPoints !== undefined)
                .map((award) => ({ id: award.id, label: award.name }))}
              value={awardId}
              change={(id) => {
                setAwardId(id);
                setCategoryId("");
                setWinner(false);
              }}
            />
            {selectedAward?.categories?.length ? (
              <SearchPicker
                key={awardId}
                label="Category"
                options={selectedAward.categories.map((category) => ({
                  id: category.id,
                  label: category.name,
                }))}
                value={categoryId}
                change={(id) => {
                  setCategoryId(id);
                  const rule = selectedAward.categories?.find(
                    (category) => category.id === id,
                  );
                  if (rule?.nominationPoints === null) setWinner(true);
                  else if (rule?.winnerPoints === null) setWinner(false);
                }}
              />
            ) : (
              <FloatingField label="Category">
                <input
                  name="category"
                  maxLength={200}
                  defaultValue={editor.entry?.category ?? defaults.category}
                />
              </FloatingField>
            )}
            <FloatingField label="Nominee">
              <input
                name="nominee"
                maxLength={200}
                value={nominee}
                onChange={(event) => setNominee(event.target.value)}
                list={nomineeListId}
              />
            </FloatingField>
            <datalist id={nomineeListId}>
              {[
                ...new Set(
                  data.entries
                    .filter((entry) => entry.movieId === movieId)
                    .map((entry) => entry.nominee)
                    .filter(Boolean),
                ),
              ].map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
            <label>
              <input
                type="checkbox"
                checked={winner}
                disabled={Boolean(
                  selectedCategory &&
                  (selectedCategory.nominationPoints === null ||
                    selectedCategory.winnerPoints === null),
                )}
                onChange={(event) => setWinner(event.target.checked)}
              />{" "}
              Winner
            </label>
            {selectedAward?.categories?.length && !selectedCategory ? (
              <p>Select a category to see its points.</p>
            ) : (
              selectedRule && (
                <p>
                  {(winner
                    ? selectedRule.winnerPoints
                    : selectedRule.nominationPoints) ?? "N/A"}{" "}
                  points
                </p>
              )
            )}
          </>
        )}
        {savedMessage && <p role="status">{savedMessage}</p>}
        {(error || message) && <p role="alert">{error || message}</p>}
      </form>
    </ContainedDialog>
  );
}

function SearchPicker({
  label,
  options,
  value,
  change,
  loading = false,
  error,
  retry,
  autoFocus = false,
}: {
  label: string;
  options: { id: string; label: string; searchText?: string }[];
  value: string;
  change: (id: string) => void;
  loading?: boolean;
  error?: string;
  retry?: () => void;
  autoFocus?: boolean;
}) {
  const listId = useId();
  const [search, setSearch] = useState(
    options.find((option) => option.id === value)?.label || "",
  );
  const [expanded, setExpanded] = useState(false);
  const [active, setActive] = useState(-1);
  const matches = options.filter(
    (option) =>
      search === options.find((option) => option.id === value)?.label ||
      (option.searchText ?? option.label)
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const select = (option: { id: string; label: string }) => {
    setSearch(option.label);
    change(option.id);
    setExpanded(false);
    setActive(-1);
  };
  return (
    <div
      className={styles.picker}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          setExpanded(false);
      }}
    >
      <FloatingField label={label}>
        <input
          role="combobox"
          autoFocus={autoFocus}
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={listId}
          aria-activedescendant={
            expanded && active >= 0 && matches[active]
              ? `${listId}-${active}`
              : undefined
          }
          value={search}
          required
          autoComplete="off"
          onFocus={() => setExpanded(true)}
          onChange={(event) => {
            setSearch(event.target.value);
            change("");
            setExpanded(true);
            setActive(-1);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              setExpanded(false);
            }
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setExpanded(true);
              setActive((index) =>
                Math.max(
                  0,
                  Math.min(
                    matches.length - 1,
                    index + (event.key === "ArrowDown" ? 1 : -1),
                  ),
                ),
              );
            }
            if (event.key === "Enter" && expanded) {
              event.preventDefault();
              if (matches[active]) select(matches[active]);
            }
          }}
        />
      </FloatingField>
      {expanded && (
        <div
          id={listId}
          role="listbox"
          aria-label={`${label} options`}
          className={styles.options}
        >
          {matches.map((option, index) => (
            <button
              id={`${listId}-${index}`}
              type="button"
              role="option"
              aria-selected={index === active}
              key={option.id}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => select(option)}
            >
              {option.label}
            </button>
          ))}
          {loading && <span role="status">Loading movies…</span>}
          {error && (
            <span role="status">
              {error}{" "}
              {retry && (
                <button type="button" onClick={retry}>
                  Retry
                </button>
              )}
            </span>
          )}
          {!matches.length && !loading && !error && <span>No matches</span>}
        </div>
      )}
    </div>
  );
}
