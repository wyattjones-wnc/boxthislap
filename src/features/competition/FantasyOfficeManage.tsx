import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAppState } from "../../app/providers";
import { FloatingField } from "../../components/FloatingField/FloatingField";
import {
  FantasyOfficeMoviePicker,
  type MovieIdentity,
} from "./FantasyOfficeMoviePicker";
import {
  request,
  Loading,
  ManagerChip,
  type SeasonData,
  type FantasyOfficeMovie,
  type MetricName,
  type MetricHealth,
} from "./FantasyOffice2026Feature";
import styles from "./FantasyOffice2026Feature.module.css";

function AddUndraftedMovie({ year }: { year: number }) {
  const { isOnline } = useAppState();
  const [title, setTitle] = useState("");
  const [selectedMovie, setSelectedMovie] = useState<MovieIdentity | null>(
    null,
  );
  const [allYears, setAllYears] = useState(false);
  const [nonTheatrical, setNonTheatrical] = useState(false);
  const client = useQueryClient();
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
        disabled={!isOnline || add.isPending || !selectedMovie}
      >
        {add.isPending ? "Adding…" : "Add movie"}
      </button>
      {add.isError && <p role="alert">{add.error.message}</p>}
    </form>
  );
}

export default function ManageView({
  data,
  year,
}: {
  data: SeasonData;
  year: number;
}) {
  const [undrafted, setUndrafted] = useState(false);
  const query = useQuery({
    queryKey: ["fantasy-office-undrafted", year, "admin"],
    enabled: undrafted,
    queryFn: () =>
      request<{ movies: FantasyOfficeMovie[] }>(
        `/api/admin/seasons/${year}/undrafted-movies`,
        true,
      ),
    retry: false,
  });
  return (
    <div className={styles.manage}>
      <label className={styles.filterRow}>
        <span>Undrafted movies</span>
        <input
          type="checkbox"
          role="switch"
          checked={undrafted}
          onChange={(event) => setUndrafted(event.target.checked)}
        />
      </label>
      {undrafted ? (
        query.isLoading ? (
          <Loading text="Loading undrafted movies…" />
        ) : query.isError ? (
          <div role="alert">
            Undrafted movies are unavailable.{" "}
            <button
              className="action-button secondary-action"
              type="button"
              onClick={() => void query.refetch()}
            >
              Retry
            </button>
          </div>
        ) : (
          <>
            <AddUndraftedMovie year={year} />
            {query.data?.movies.length ? (
              <MovieManagement
                key="undrafted"
                data={{ ...data, movies: query.data.movies }}
                year={year}
                showHistory={false}
              />
            ) : (
              <Loading text="No undrafted movies have been added." />
            )}
          </>
        )
      ) : year === 2025 ? (
        <p className={styles.notice}>Archived drafted movies are read-only.</p>
      ) : (
        <MovieManagement key="drafted" data={data} year={year} />
      )}
    </div>
  );
}

function MovieManagement({
  data,
  year,
  showHistory = true,
}: {
  data: SeasonData;
  year: number;
  showHistory?: boolean;
}) {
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
      {showHistory && (
        <details className={styles.healthSummary}>
          <summary>Automatic update history</summary>
          <p>
            Latest successful verification:{" "}
            {formatDate(data.latestVerification)}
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
      )}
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

function formatDate(value: string) {
  if (!value) return "Not verified yet";
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? value : date.toLocaleString();
}
