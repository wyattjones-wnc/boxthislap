import { FantasyOfficeMovieFilters } from "./FantasyOfficeMovieFilters";
import { LeaguePresentButton } from "../presentations/LeaguePresentationControls";
import { FantasyOfficeExport } from "./FantasyOfficeExport";
import { FantasyOfficeAwards } from "./FantasyOfficeAwards";
import { useQuery } from "@tanstack/react-query";
import {
  useState,
  lazy,
  Suspense,
  type ReactNode,
  type CSSProperties,
} from "react";
import { useAppState } from "../../app/providers";
import {
  FANTASY_OFFICE_ENDPOINT,
  MANAGER_COLORS,
} from "../../../modules/siteConfig.js";
import styles from "./FantasyOffice2026Feature.module.css";

const ManageView = lazy(() => import("./FantasyOfficeManage"));

declare global {
  interface Window {
    boxThisLapGetManagerAccessToken?: () => Promise<string>;
  }
}

export type MetricName =
  | "domestic_gross"
  | "letterboxd_rating"
  | "tomatometer"
  | "number_one_weekends";

export interface MetricHealth {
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

export interface FantasyOfficeMovie {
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

export interface SeasonData {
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

export async function request<T>(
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

export function Loading({ text }: { text: string }) {
  return <p className="table-message">{text}</p>;
}

function ErrorMessage({ error }: { error: Error }) {
  return <p className={styles.error}>{error.message}</p>;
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
export function FantasyOffice2026Page({
  mode,
  year = 2026,
}: {
  mode: FantasyOfficeMode;
  year?: number;
}) {
  return <FantasyOfficeSeasonPage year={year} mode={mode} />;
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
      {mode === "manage" ? (
        <Suspense fallback={<Loading text="Loading movie settings…" />}>
          <ManageView data={data} year={year} />
        </Suspense>
      ) : null}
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
  const { session } = useAppState();
  const admin = Boolean(session?.isAdmin || session?.manager?.isAdmin);
  const [simplified, setSimplified] = useState(false);
  const [undrafted, setUndrafted] = useState(false);
  const [awardsOpen, setAwardsOpen] = useState(false);
  const key = ["fantasy-office-undrafted", year, "public"];
  const query = useQuery({
    queryKey: key,
    enabled: undrafted,
    queryFn: () =>
      request<{ movies: FantasyOfficeMovie[] }>(
        `/api/seasons/${year}/undrafted-movies`,
      ),
    retry: false,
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
      {!movies && <div hidden={undrafted}>{children}</div>}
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
                </>
              )}
              <th>{header("Total", "points")}</th>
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
                  </>
                )}
                <td>
                  <strong>{movie.score.points}</strong>
                  {movie.score.provisional ? <small>Provisional</small> : null}
                </td>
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

export function ManagerChip({ name }: { name: string }) {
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

function titleCase(value: string) {
  return `${value.charAt(0).toUpperCase()}${value.slice(1)}`;
}
