import {
  FantasyOfficeMoviePicker,
  type MovieIdentity,
} from "./FantasyOfficeMoviePicker";
import { FantasyOfficeMovieFilters } from "./FantasyOfficeMovieFilters";
import { LeaguePresentButton } from "../presentations/LeaguePresentationControls";
import { FantasyOfficeExport } from "./FantasyOfficeExport";
import { FantasyOfficeAwards } from "./FantasyOfficeAwards";
import { FloatingField } from "../../components/FloatingField/FloatingField";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useState,
  type ReactNode,
  type CSSProperties,
  type FormEvent,
} from "react";
import { useAppState } from "../../app/providers";
import {
  FANTASY_OFFICE_ENDPOINT,
  MANAGER_COLORS,
} from "../../../modules/siteConfig.js";
import styles from "./FantasyOffice2026Feature.module.css";

declare global {
  interface Window {
    boxThisLapGetManagerAccessToken?: () => Promise<string>;
  }
}

type MetricName =
  | "domestic_gross"
  | "letterboxd_rating"
  | "tomatometer"
  | "number_one_weekends";

interface MetricHealth {
  automaticValue?: number | null;
  consecutiveFailures?: number;
  frozenValue?: number | null;
  lastAttemptAt: string;
  lastChangedAt?: string;
  lastErrorMessage?: string;
  lastErrorType?: string;
  lastSuccessAt: string;
  manualOverride?: number | null;
  status: string;
}

interface MovieScore {
  awardPoints: number;
  boxOfficePoints: number;
  criticalPoints: number;
  points: number;
  provisional: boolean;
}

interface FantasyOfficeMovie {
  undrafted?: boolean;
  manualAwardPoints?: number;
  active: boolean;
  nonTheatrical?: boolean;
  awardPoints: number;
  boxOfficeMojoReleaseId?: string;
  boxOfficeMojoUrl?: string;
  boxOfficeMojoVerified?: boolean;
  domesticGross: number | null;
  draftNumber: string;
  health: Record<MetricName, MetricHealth>;
  id: string;
  letterboxdRating: number | null;
  letterboxdUrl?: string;
  letterboxdVerified?: boolean;
  manager: string;
  movie: string;
  numberOneWeekends: number | null;
  rottenTomatoesUrl?: string;
  rottenTomatoesVerified?: boolean;
  sourceDiscoveredAt?: string;
  score: MovieScore;
  substitute: boolean;
  tomatometer: number | null;
}

interface DraftManager {
  manager: string;
  picks: Array<{
    active: boolean;
    id: string;
    movie: string;
    pick: string;
    substitute: boolean;
  }>;
}

interface Standing {
  awardPoints: number;
  boxOfficePoints: number;
  criticalPoints: number;
  manager: string;
  movies: FantasyOfficeMovie[];
  points: number;
  provisional: boolean;
  rank: number;
}

interface SeasonData {
  draft: DraftManager[];
  generatedAt: string;
  latestVerification: string;
  movies: FantasyOfficeMovie[];
  ok: boolean;
  provisional: boolean;
  runs?: Array<{
    completed_at: string;
    failed: number;
    id: string;
    status: string;
    succeeded: number;
  }>;
  standings: Standing[];
}

async function request<T>(
  path: string,
  admin = false,
  options: RequestInit = {},
) {
  const token = admin ? await window.boxThisLapGetManagerAccessToken?.() : "";
  if (admin && !token)
    throw new Error("Sign in as an administrator to continue.");
  const response = await fetch(`${FANTASY_OFFICE_ENDPOINT}${path}`, {
    ...options,
    headers: {
      Accept: "application/json",
      ...(admin ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {}),
    },
  });
  const value = (await response.json().catch(() => ({}))) as T & {
    error?: string;
    ok?: boolean;
  };
  if (!response.ok || value.ok === false) {
    throw new Error(value.error || "Fantasy Office data could not be loaded.");
  }
  return value;
}

function heading(subtitle: string) {
  return (
    <div className="league-detail-heading">
      <div>
        <h2>Fantasy Office</h2>
        <p>{subtitle}</p>
      </div>
    </div>
  );
}

function Loading({ text }: { text: string }) {
  return <p className="table-message">{text}</p>;
}

function ErrorMessage({ error }: { error: Error }) {
  return <p className={styles.error}>{error.message}</p>;
}

function formatDate(value: string) {
  if (!value) return "Not verified yet";
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? value : date.toLocaleString();
}

function formatGross(value: number | null) {
  if (value === null) return "N/A";
  return new Intl.NumberFormat("en-US", {
    currency: "USD",
    maximumFractionDigits: 0,
    style: "currency",
  }).format(value);
}

export type FantasyOfficeMode =
  "draft" | "movies" | "results" | "manage" | "awards";
export function FantasyOffice2026Page({ mode }: { mode: FantasyOfficeMode }) {
  return <FantasyOfficeSeasonPage year={2026} mode={mode} />;
}
export function FantasyOfficeSeasonPage({
  year,
  mode,
}: {
  year: number;
  mode: FantasyOfficeMode;
}) {
  const { route, session } = useAppState();
  const admin = mode === "manage";
  const isAdmin = Boolean(session?.isAdmin || session?.manager?.isAdmin);
  const query = useQuery({
    enabled: route === `fantasy-office-${year}-${mode}`,
    queryFn: () =>
      request<SeasonData>(
        admin ? `/api/admin/seasons/${year}` : `/api/seasons/${year}`,
        admin,
      ),
    queryKey: ["fantasy-office", year, admin ? "admin" : "public"],
  });

  if (admin && !isAdmin) {
    return (
      <>
        {heading(`${year} Manage`)}
        <Loading text="Administrator access is required." />
      </>
    );
  }
  if (query.isLoading) {
    return (
      <>
        {heading(`${year} ${titleCase(mode)}`)}
        <Loading text="Loading Fantasy Office…" />
      </>
    );
  }
  if (query.error) {
    return (
      <>
        {heading(`${year} ${titleCase(mode)}`)}
        <ErrorMessage error={query.error} />
      </>
    );
  }
  const data = query.data;
  if (!data) return null;

  return (
    <>
      {mode !== "awards" && heading(`${year} ${titleCase(mode)}`)}
      {mode === "draft" ? <DraftView draft={data.draft} /> : null}
      {mode === "movies" ? (
        <FantasyOfficeMovies year={year} movies={data.movies} />
      ) : null}
      {mode === "results" ? (
        <>
          {year === 2026 && (
            <LeaguePresentButton presentationId="fantasy-office-2026" />
          )}
          <FantasyOfficeExport year={year} />
          <ResultsView data={data} />
        </>
      ) : null}
      {mode === "awards" ? (
        <FantasyOfficeAwards
          year={year}
          movies={data.movies}
          canEdit={isAdmin}
        />
      ) : null}
      {mode === "manage" ? <ManageView data={data} year={year} /> : null}
    </>
  );
}

function DraftView({ draft }: { draft: DraftManager[] }) {
  if (!draft.length)
    return <Loading text="No Fantasy Office draft data is available." />;
  return (
    <div className={styles.draftGrid}>
      {draft.map((entry) => (
        <article className={styles.card} key={entry.manager}>
          <h3>
            <ManagerChip name={entry.manager} />
          </h3>
          <ol className={styles.pickList}>
            {entry.picks.map((pick) => (
              <li
                className={!pick.active ? styles.inactive : undefined}
                key={pick.id}
              >
                <span>{pick.pick}</span>
                <strong>{pick.movie}</strong>
              </li>
            ))}
          </ol>
        </article>
      ))}
    </div>
  );
}

export function FantasyOfficeMovies({
  year,
  movies,
  children,
}: {
  year: number;
  movies?: FantasyOfficeMovie[];
  children?: ReactNode;
}) {
  const { session, isOnline } = useAppState();
  const admin = Boolean(session?.isAdmin || session?.manager?.isAdmin);
  const [simplified, setSimplified] = useState(false);
  const [undrafted, setUndrafted] = useState(false);
  const [awardsOpen, setAwardsOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [selectedMovie, setSelectedMovie] = useState<MovieIdentity | null>(
    null,
  );
  const [allYears, setAllYears] = useState(false);
  const [nonTheatrical, setNonTheatrical] = useState(false);
  const client = useQueryClient();
  const key = ["fantasy-office-undrafted", year, admin ? "admin" : "public"];
  const query = useQuery({
    queryKey: key,
    enabled: undrafted,
    queryFn: () =>
      request<{ movies: FantasyOfficeMovie[] }>(
        `/api/${admin ? "admin/" : ""}seasons/${year}/undrafted-movies`,
        admin,
      ),
    retry: false,
  });
  const add = useMutation({
    mutationFn: () =>
      request(`/api/admin/seasons/${year}/undrafted-movies`, true, {
        method: "POST",
        body: JSON.stringify({
          tmdbId: selectedMovie?.tmdbId,
          allYears,
          nonTheatrical,
        }),
      }),
    onSuccess: async () => {
      setTitle("");
      setSelectedMovie(null);
      setAllYears(false);
      setNonTheatrical(false);
      await client.invalidateQueries({
        queryKey: ["fantasy-office-undrafted", year],
      });
    },
  });
  return (
    <div className={styles.movies}>
      <FantasyOfficeMovieFilters
        simplified={simplified}
        onSimplifiedChange={setSimplified}
        undrafted={undrafted}
        onUndraftedChange={setUndrafted}
      />
      {undrafted ? (
        <>
          <h3>Undrafted movies</h3>
          {year < new Date().getUTCFullYear() && (
            <p className={styles.notice}>
              Current data; archived league results stay unchanged.
            </p>
          )}
          {admin && (
            <form
              className={styles.comparisonForm}
              onSubmit={(event) => {
                event.preventDefault();
                add.mutate();
              }}
            >
              <FantasyOfficeMoviePicker
                year={year}
                value={title}
                selected={selectedMovie}
                allYears={allYears}
                input={(text) => {
                  setTitle(text);
                  setSelectedMovie(null);
                }}
                change={(movie) => {
                  setTitle(movie.title);
                  setSelectedMovie(movie);
                }}
                broaden={(value) => {
                  setAllYears(value);
                  setSelectedMovie(null);
                }}
                search={(text, broad, signal) =>
                  request(
                    `/api/admin/seasons/${year}/movie-search?q=${encodeURIComponent(text)}${broad ? "&allYears=1" : ""}`,
                    true,
                    { signal },
                  )
                }
              />
              <label className={styles.filterRow}>
                <span>Non-theatrical — no box office</span>
                <input
                  type="checkbox"
                  checked={nonTheatrical}
                  onChange={(event) => setNonTheatrical(event.target.checked)}
                />
              </label>
              <button
                className="action-button"
                type="submit"
                disabled={
                  !isOnline || add.isPending || !selectedMovie || query.isError
                }
              >
                {add.isPending ? "Adding…" : "Add movie"}
              </button>
              {add.isError && <p role="alert">{add.error.message}</p>}
            </form>
          )}
          {query.isLoading ? (
            <Loading text="Loading undrafted movies…" />
          ) : query.isError ? (
            <div>
              <p role="alert">Undrafted movies are unavailable.</p>
              <button type="button" onClick={() => void query.refetch()}>
                Retry
              </button>
            </div>
          ) : (
            <>
              <MoviesView
                key={`undrafted-${simplified}`}
                movies={query.data?.movies || []}
                simplified={simplified}
                undrafted
              />
              <details
                onToggle={(event) => setAwardsOpen(event.currentTarget.open)}
              >
                <summary>Awards</summary>
                {awardsOpen && (
                  <FantasyOfficeAwards
                    year={year}
                    movies={query.data?.movies || []}
                    canEdit={admin}
                    undrafted
                  />
                )}
              </details>
              {admin &&
                query.data?.movies.map((movie) => {
                  const diagnostic = movieDiagnostic(movie);
                  return (
                    <details key={movie.id}>
                      <summary>Edit {movie.movie}</summary>
                      <MovieAdminForm
                        year={year}
                        movie={movie}
                        {...diagnostic}
                      />
                    </details>
                  );
                })}
            </>
          )}
        </>
      ) : movies ? (
        <MoviesView
          key={`drafted-${simplified}`}
          movies={movies}
          simplified={simplified}
        />
      ) : null}
      {!movies && (
        <div
          hidden={undrafted}
          className={simplified ? styles.simpleArchive : ""}
        >
          {children}
        </div>
      )}
    </div>
  );
}

function MoviesView({
  movies,
  simplified,
  undrafted = false,
}: {
  movies: FantasyOfficeMovie[];
  simplified: boolean;
  undrafted?: boolean;
}) {
  type SortColumn =
    | "movie"
    | "manager"
    | "domesticGross"
    | "numberOneWeekends"
    | "letterboxdRating"
    | "tomatometer"
    | "awardPoints"
    | "points"
    | "boxOfficePoints"
    | "criticalPoints"
    | "scoreAwardPoints";
  const [sort, setSort] = useState<{
    column: SortColumn;
    direction: "asc" | "desc";
  }>({ column: "movie", direction: "asc" });
  const active = movies.filter((movie) => movie.active);
  if (!active.length)
    return (
      <Loading
        text={
          undrafted
            ? "No undrafted movies have been added."
            : "No active Fantasy Office movies are available."
        }
      />
    );
  const sorted = [...active].sort((left, right) => {
    const value = (movie: FantasyOfficeMovie) =>
      sort.column === "points"
        ? movie.score.points
        : sort.column === "boxOfficePoints" || sort.column === "criticalPoints"
          ? movie.score[sort.column]
          : sort.column === "scoreAwardPoints"
            ? movie.score.awardPoints
            : movie[sort.column];
    const leftValue = value(left);
    const rightValue = value(right);
    if (leftValue == null) return rightValue == null ? 0 : 1;
    if (rightValue == null) return -1;
    const comparison =
      typeof leftValue === "string"
        ? leftValue.localeCompare(String(rightValue))
        : Number(leftValue) - Number(rightValue);
    return sort.direction === "asc" ? comparison : -comparison;
  });
  const header = (label: string, column: SortColumn) => (
    <button
      className={styles.sortButton}
      type="button"
      aria-label={`Sort by ${label}${sort.column === column ? `, currently ${sort.direction === "asc" ? "ascending" : "descending"}` : ""}`}
      onClick={() =>
        setSort((current) => ({
          column,
          direction:
            current.column === column && current.direction === "asc"
              ? "desc"
              : "asc",
        }))
      }
    >
      {label}
      <span aria-hidden="true">
        {sort.column === column
          ? sort.direction === "asc"
            ? " ↑"
            : " ↓"
          : " ↕"}
      </span>
    </button>
  );
  return (
    <div className={styles.movies}>
      <div className={styles.tableWrap}>
        <table
          className={`${styles.table} ${simplified ? styles.simpleTable : ""}`}
        >
          <thead>
            <tr>
              <th>{header("Movie", "movie")}</th>
              <th>{header("Manager", "manager")}</th>
              {simplified ? (
                <>
                  <th>{header("Box Office", "boxOfficePoints")}</th>
                  <th>{header("Critical", "criticalPoints")}</th>
                  <th>{header("Awards", "scoreAwardPoints")}</th>
                </>
              ) : (
                <>
                  <th>{header("Domestic", "domesticGross")}</th>
                  <th>{header("#1", "numberOneWeekends")}</th>
                  <th>{header("Letterboxd", "letterboxdRating")}</th>
                  <th>{header("RT", "tomatometer")}</th>
                  <th>{header("Awards", "awardPoints")}</th>
                  <th>{header("Total", "points")}</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {sorted.map((movie) => (
              <tr key={movie.id}>
                <td>
                  <strong>{movie.movie}</strong>
                  <small>
                    {undrafted ? "Undrafted" : movie.draftNumber}
                    {movie.nonTheatrical ? " · Non-theatrical" : ""}
                  </small>
                </td>
                <td>
                  {undrafted ? (
                    "Undrafted"
                  ) : (
                    <ManagerChip name={movie.manager} />
                  )}
                </td>
                {simplified ? (
                  <>
                    <td>{movie.score.boxOfficePoints}</td>
                    <td>{movie.score.criticalPoints}</td>
                    <td>{movie.score.awardPoints}</td>
                  </>
                ) : (
                  <>
                    <td>
                      {movie.nonTheatrical
                        ? "N/A"
                        : formatGross(movie.domesticGross)}
                    </td>
                    <td>
                      {movie.nonTheatrical
                        ? "N/A"
                        : (movie.numberOneWeekends ?? "N/A")}
                    </td>
                    <td>{movie.letterboxdRating?.toFixed(1) ?? "N/A"}</td>
                    <td>{movie.tomatometer ?? "N/A"}</td>
                    <td>{movie.awardPoints}</td>
                    <td>
                      <strong>{movie.score.points}</strong>
                      {movie.score.provisional ? (
                        <small>Provisional</small>
                      ) : null}
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ResultsView({ data }: { data: SeasonData }) {
  if (!data.standings.length)
    return <Loading text="No Fantasy Office results are available." />;
  return (
    <div className={styles.results}>
      {data.provisional ? (
        <p className={styles.notice}>
          Standings are provisional. Missing source metrics currently contribute
          zero points.
        </p>
      ) : null}
      {data.standings.map((standing) => (
        <article className={styles.resultCard} key={standing.manager}>
          <header>
            <span>#{standing.rank}</span>
            <h3>
              <ManagerChip name={standing.manager} />
            </h3>
            <strong>{standing.points} pts</strong>
          </header>
          <div className={styles.breakdown}>
            <span>
              Box office <strong>{standing.boxOfficePoints}</strong>
            </span>
            <span>
              Critical <strong>{standing.criticalPoints}</strong>
            </span>
            <span>
              Awards <strong>{standing.awardPoints}</strong>
            </span>
          </div>
          <ul>
            {[
              ...standing.movies,
              ...data.movies.filter(
                (movie) =>
                  movie.manager === standing.manager &&
                  !movie.active &&
                  !standing.movies.some((pick) => pick.id === movie.id),
              ),
            ]
              .sort(
                (left, right) =>
                  Number(Boolean(left.substitute)) -
                    Number(Boolean(right.substitute)) ||
                  (left.draftNumber || "").localeCompare(
                    right.draftNumber || "",
                    undefined,
                    { numeric: true },
                  ),
              )
              .map((movie) => (
                <li key={movie.id} data-counted={movie.active !== false}>
                  <span className={styles.resultMovie}>
                    <span>{movie.movie}</span>
                    {movie.substitute || movie.active === false ? (
                      <small
                        className={styles.resultStatus}
                        data-active={movie.active}
                      >
                        {movie.substitute
                          ? movie.active
                            ? "Sub · Active · Counts in total"
                            : "Sub · Reserve · Not counted"
                          : "Inactive · Not counted"}
                      </small>
                    ) : null}
                  </span>
                  <strong>
                    {movie.active === false ? "—" : movie.score.points}
                  </strong>
                </li>
              ))}
          </ul>
        </article>
      ))}
    </div>
  );
}

function ManageView({ data, year }: { data: SeasonData; year: number }) {
  const [issueFilter, setIssueFilter] = useState("all");
  const diagnostics = data.movies.map((movie) => ({
    movie,
    ...movieDiagnostic(movie),
  }));
  const counts = diagnostics.reduce<Record<string, number>>(
    (result, diagnostic) => {
      result[diagnostic.category] = (result[diagnostic.category] || 0) + 1;
      return result;
    },
    {},
  );
  const visibleMovies = diagnostics.filter(({ category }) =>
    issueFilter === "all"
      ? true
      : issueFilter === "attention"
        ? ["source", "error"].includes(category)
        : category === issueFilter,
  );
  return (
    <div className={styles.manage}>
      <p className={styles.notice}>
        Source pages are discovered automatically from each movie title and the
        season year. Review the suggested matches below and mark each one as
        verified; you only need to edit a URL when discovery picked the wrong
        film.
      </p>
      <details className={styles.healthSummary}>
        <summary>Automatic update history</summary>
        <p>
          Latest successful verification: {formatDate(data.latestVerification)}
        </p>
        {data.runs?.slice(0, 5).map((run) => (
          <div key={run.id}>
            <strong>{run.status}</strong>
            <span>{formatDate(run.completed_at)}</span>
            <span>
              {run.succeeded} passed / {run.failed} failed
            </span>
          </div>
        ))}
      </details>
      <section className={styles.issueQueue}>
        <header>
          <div>
            <h3>Movie diagnostics</h3>
            <p>
              Waiting movies need no action. Use “Needs review” to see missing
              source pages and update problems. Open a movie only when you need
              to review its sources or edit its settings.
            </p>
          </div>
          <FloatingField>
            <span>Show</span>
            <select
              value={issueFilter}
              onChange={(event) => setIssueFilter(event.target.value)}
            >
              <option value="attention">Needs review</option>
              <option value="pending">
                Waiting for first update ({counts.pending || 0})
              </option>
              <option value="source">
                Missing source ({counts.source || 0})
              </option>
              <option value="error">
                Update needs review ({counts.error || 0})
              </option>
              <option value="unavailable">
                Waiting for published data ({counts.unavailable || 0})
              </option>
              <option value="healthy">Healthy ({counts.healthy || 0})</option>
              <option value="all">All movies ({data.movies.length})</option>
            </select>
          </FloatingField>
        </header>
        <div className={styles.diagnosticCounts}>
          {(
            ["pending", "source", "error", "unavailable", "healthy"] as const
          ).map((category) => (
            <span className={styles[category]} key={category}>
              {counts[category] || 0} {diagnosticLabel(category)}
            </span>
          ))}
        </div>
      </section>
      {visibleMovies.map(({ movie, category, details }) => (
        <MovieAdminForm
          year={year}
          category={category}
          details={details}
          key={movie.id}
          movie={movie}
        />
      ))}
      {!visibleMovies.length ? (
        <p className={styles.notice}>No movies match this diagnostic filter.</p>
      ) : null}
    </div>
  );
}

type DiagnosticCategory =
  "pending" | "source" | "error" | "unavailable" | "healthy";

function diagnosticLabel(category: DiagnosticCategory) {
  return {
    error: "update needs review",
    healthy: "healthy",
    pending: "waiting for first update",
    source: "source pages missing",
    unavailable: "waiting for published data",
  }[category];
}

function metricLabel(metric: MetricName) {
  return {
    domestic_gross: "Domestic box office",
    letterboxd_rating: "Letterboxd rating",
    tomatometer: "Rotten Tomatoes score",
    number_one_weekends: "Number-one weekends",
  }[metric];
}

function movieDiagnostic(movie: FantasyOfficeMovie): {
  category: DiagnosticCategory;
  details: string[];
} {
  const health = Object.entries(movie.health) as Array<
    [MetricName, MetricHealth]
  >;
  const requiredHealth = health.filter(
    ([metric]) =>
      !movie.nonTheatrical ||
      !["domestic_gross", "number_one_weekends"].includes(metric),
  );
  if (requiredHealth.every(([, metric]) => !metric.lastAttemptAt)) {
    return {
      category: "pending",
      details: ["The rotating collector has not attempted this movie yet."],
    };
  }
  const missing = [
    !movie.letterboxdUrl ? "Letterboxd" : "",
    !movie.rottenTomatoesUrl ? "Rotten Tomatoes" : "",
    !movie.nonTheatrical && !movie.boxOfficeMojoUrl ? "Box Office Mojo" : "",
  ].filter(Boolean);
  const sourceDetails = missing.length
    ? [`No discovered source: ${missing.join(", ")}.`]
    : [];
  const errors = requiredHealth.filter(([, metric]) =>
    ["error", "warning", "stale"].includes(metric.status),
  );
  if (errors.length) {
    return {
      category: "error",
      details: [
        ...sourceDetails,
        ...errors.map(
          ([name, metric]) =>
            `${metricLabel(name)}: ${!metric.lastErrorType && (metric.status === "stale" || metric.status === "warning") ? "the last successful update is overdue; the saved value is being kept." : "the latest update failed; check the source page before making corrections."}`,
        ),
      ],
    };
  }
  if (missing.length) return { category: "source", details: sourceDetails };
  const unavailable = requiredHealth
    .filter(([, metric]) => metric.status === "not_available")
    .map(([name]) => name.replaceAll("_", " "));
  if (unavailable.length) {
    return {
      category: "unavailable",
      details: [`No published value yet: ${unavailable.join(", ")}.`],
    };
  }
  return {
    category: "healthy",
    details: ["All automatic sources are healthy."],
  };
}

function MovieAdminForm({
  year,
  category,
  details,
  movie,
}: {
  year: number;
  category: DiagnosticCategory;
  details: string[];
  movie: FantasyOfficeMovie;
}) {
  const queryClient = useQueryClient();
  const [message, setMessage] = useState("");
  const [nonTheatrical, setNonTheatrical] = useState(
    Boolean(movie.nonTheatrical),
  );
  const mutation = useMutation({
    mutationFn: (body: object) =>
      request(
        `/api/admin/seasons/${year}/movies/${encodeURIComponent(movie.id)}`,
        true,
        {
          body: JSON.stringify(body),
          method: "PUT",
        },
      ),
    onSuccess: async () => {
      setMessage("Saved.");
      await queryClient.invalidateQueries({
        queryKey: ["fantasy-office", year],
      });
      await queryClient.invalidateQueries({
        queryKey: ["fantasy-office-undrafted", year],
      });
    },
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMessage("");
    const form = new FormData(event.currentTarget);
    const overrides = Object.fromEntries(
      (
        [
          "domestic_gross",
          "letterboxd_rating",
          "tomatometer",
          "number_one_weekends",
        ] as MetricName[]
      )
        .filter(
          (metric) =>
            !nonTheatrical ||
            !["domestic_gross", "number_one_weekends"].includes(metric),
        )
        .map((metric) => [
          metric,
          {
            frozenValue: emptyNumber(form.get(`${metric}.frozenValue`)),
            manualOverride: emptyNumber(form.get(`${metric}.manualOverride`)),
          },
        ]),
    );
    mutation.mutate({
      active: form.get("active") === "on",
      ...(movie.nonTheatrical !== undefined ? { nonTheatrical } : {}),
      awardPoints: Number(form.get("awardPoints") || 0),
      ...(!nonTheatrical
        ? {
            boxOfficeMojoReleaseId: form.get("boxOfficeMojoReleaseId"),
            boxOfficeMojoUrl: form.get("boxOfficeMojoUrl"),
            boxOfficeMojoVerified: form.get("boxOfficeMojoVerified") === "on",
          }
        : {}),
      letterboxdUrl: form.get("letterboxdUrl"),
      letterboxdVerified: form.get("letterboxdVerified") === "on",
      overrides,
      rottenTomatoesUrl: form.get("rottenTomatoesUrl"),
      rottenTomatoesVerified: form.get("rottenTomatoesVerified") === "on",
      title: form.get("title"),
    });
  };
  const nextStep = {
    pending:
      "No action needed. This movie is waiting for its first automatic update.",
    unavailable:
      "No action needed if the movie has no published ratings or box office figures yet.",
    healthy: "No action needed. Automatic updates are working.",
    source:
      "Review sources below. Add any missing page URLs for this movie, then save.",
    error:
      "Review the affected sources below. Check that each page is for the correct movie. If the pages are correct, leave the values unchanged and check again after the next automatic update.",
  }[category];
  return (
    <article className={styles.adminCard}>
      <header>
        <div>
          <h3>{movie.movie}</h3>
          {movie.nonTheatrical ? (
            <small>Non-theatrical · no box office</small>
          ) : null}
          <p>
            {movie.undrafted ? (
              "Undrafted"
            ) : (
              <>
                <ManagerChip name={movie.manager} /> · {movie.draftNumber}
              </>
            )}
          </p>
        </div>
        <strong className={styles[category]}>
          {diagnosticLabel(category)}
        </strong>
      </header>
      <p>{nextStep}</p>
      {category === "source" || category === "error" ? (
        <ul>
          {details.map((detail) => (
            <li key={detail}>{detail}</li>
          ))}
        </ul>
      ) : null}
      <details>
        <summary>Review sources and edit movie</summary>
        <form id={`movie-admin-${movie.id}`} onSubmit={submit}>
          <header>
            <div>
              <h3>{movie.movie}</h3>
              {movie.nonTheatrical ? (
                <small>Non-theatrical · no box office</small>
              ) : null}
              <p>
                {movie.undrafted ? (
                  "Undrafted"
                ) : (
                  <>
                    <ManagerChip name={movie.manager} /> · {movie.draftNumber}
                  </>
                )}
              </p>
            </div>
            {!movie.undrafted && (
              <label>
                <input
                  key={`${movie.id}:${movie.active}`}
                  defaultChecked={movie.active}
                  disabled={movie.substitute}
                  name="active"
                  type="checkbox"
                />{" "}
                {movie.substitute ? "Active automatically" : "Active"}
              </label>
            )}
          </header>
          {movie.nonTheatrical !== undefined ? (
            <label className={styles.releaseType}>
              <input
                type="checkbox"
                name="nonTheatrical"
                checked={nonTheatrical}
                onChange={(event) => setNonTheatrical(event.target.checked)}
              />
              <span>Non-theatrical — no box office</span>
            </label>
          ) : null}
          {nonTheatrical ? (
            <p className={styles.notice}>
              Box office does not apply. Only ratings and award points count.
            </p>
          ) : null}
          <div className={styles.sourceGrid}>
            <FloatingField>
              <span>Movie title</span>
              <input defaultValue={movie.movie} name="title" required />
            </FloatingField>
            <FloatingField>
              <span>Letterboxd URL</span>
              <input
                defaultValue={movie.letterboxdUrl}
                name="letterboxdUrl"
                type="url"
              />
              <SourceVerification
                available={Boolean(movie.letterboxdUrl)}
                defaultChecked={movie.letterboxdVerified}
                name="letterboxdVerified"
              />
            </FloatingField>
            <FloatingField>
              <span>Rotten Tomatoes URL</span>
              <input
                defaultValue={movie.rottenTomatoesUrl}
                name="rottenTomatoesUrl"
                type="url"
              />
              <SourceVerification
                available={Boolean(movie.rottenTomatoesUrl)}
                defaultChecked={movie.rottenTomatoesVerified}
                name="rottenTomatoesVerified"
              />
            </FloatingField>
            <FloatingField>
              <span>Box Office Mojo URL</span>
              <input
                disabled={nonTheatrical}
                defaultValue={movie.boxOfficeMojoUrl}
                name="boxOfficeMojoUrl"
                type="url"
              />
              {nonTheatrical ? (
                <small>Not applicable</small>
              ) : (
                <SourceVerification
                  available={Boolean(movie.boxOfficeMojoUrl)}
                  defaultChecked={movie.boxOfficeMojoVerified}
                  name="boxOfficeMojoVerified"
                />
              )}
            </FloatingField>
            <FloatingField>
              <span>Box Office Mojo release ID</span>
              <input
                disabled={nonTheatrical}
                defaultValue={movie.boxOfficeMojoReleaseId}
                name="boxOfficeMojoReleaseId"
              />
            </FloatingField>
            <FloatingField>
              <span>Award correction points</span>
              <input
                defaultValue={movie.manualAwardPoints ?? movie.awardPoints}
                min="0"
                name="awardPoints"
                step="1"
                type="number"
              />
            </FloatingField>
          </div>
          <details>
            <summary>Health, emergency corrections, and freezes</summary>
            <div className={styles.metricGrid}>
              {(Object.keys(movie.health) as MetricName[])
                .filter(
                  (metric) =>
                    !nonTheatrical ||
                    !["domestic_gross", "number_one_weekends"].includes(metric),
                )
                .map((metric) => {
                  const health = movie.health[metric];
                  return (
                    <fieldset key={metric}>
                      <legend>{metricLabel(metric)}</legend>
                      <p
                        className={
                          styles[
                            health.status === "healthy"
                              ? "healthy"
                              : "unhealthy"
                          ]
                        }
                      >
                        {health.status} · {formatDate(health.lastSuccessAt)}
                      </p>
                      {health.lastErrorType ? (
                        <p>Error code: {health.lastErrorType}</p>
                      ) : null}
                      {health.lastErrorMessage ? (
                        <p className={styles.error}>
                          {health.lastErrorMessage}
                        </p>
                      ) : null}
                      <FloatingField>
                        <span>Override</span>
                        <input
                          defaultValue={health.manualOverride ?? ""}
                          name={`${metric}.manualOverride`}
                          step="any"
                          type="number"
                        />
                      </FloatingField>
                      <FloatingField>
                        <span>Frozen value</span>
                        <input
                          defaultValue={health.frozenValue ?? ""}
                          name={`${metric}.frozenValue`}
                          step="any"
                          type="number"
                        />
                      </FloatingField>
                    </fieldset>
                  );
                })}
            </div>
          </details>
          <footer>
            <button
              className="action-button"
              disabled={mutation.isPending}
              type="submit"
            >
              {mutation.isPending ? "Saving…" : "Save movie"}
            </button>
            {mutation.error ? (
              <span className={styles.error}>{mutation.error.message}</span>
            ) : (
              <span>{message}</span>
            )}
          </footer>
        </form>
      </details>
    </article>
  );
}

function ManagerChip({ name }: { name: string }) {
  const displayName = String(name).trim().split(/\s+/)[0] || "Manager";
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

function SourceVerification({
  available,
  defaultChecked,
  name,
}: {
  available: boolean;
  defaultChecked?: boolean;
  name: string;
}) {
  if (!available) {
    return <small className={styles.unhealthy}>Awaiting discovery</small>;
  }
  return (
    <span className={styles.verification}>
      <input defaultChecked={defaultChecked} name={name} type="checkbox" />
      {defaultChecked ? "Administrator verified" : "Verify this match"}
    </span>
  );
}

function emptyNumber(value: FormDataEntryValue | null) {
  return value === null || String(value).trim() === "" ? null : Number(value);
}

function titleCase(value: string) {
  return `${value.charAt(0).toUpperCase()}${value.slice(1)}`;
}
