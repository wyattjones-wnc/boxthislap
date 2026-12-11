import { MANAGER_COLORS } from "../../../modules/siteConfig.js";

type Score = {
  points: number;
  boxOfficePoints: number;
  criticalPoints: number;
  awardPoints: number;
  provisional?: boolean;
};
type Movie = {
  id: string;
  movie: string;
  manager: string;
  draftNumber: string;
  active: boolean;
  substitute: boolean;
  score: Score;
  domesticGross?: number | null;
  letterboxdRating?: number | null;
  tomatometer?: number | null;
  numberOneWeekends?: number | null;
  nonTheatrical?: boolean;
};
export type ExportSeason = {
  ok?: boolean;
  season: { year: number; status?: string; cutoff_at?: string };
  generatedAt: string;
  latestVerification: string;
  provisional: boolean;
  movies: Movie[];
  standings: {
    manager: string;
    rank: number;
    points: number;
    boxOfficePoints: number;
    criticalPoints: number;
    awardPoints: number;
  }[];
};
export type ExportAwards = {
  catalog: unknown[];
  entries: unknown[];
  events: unknown[];
};
const scoreKeys = [
  "points",
  "boxOfficePoints",
  "criticalPoints",
  "awardPoints",
] as const;
function validScore(score: Score) {
  return (
    score &&
    scoreKeys.every(
      (key) => typeof score[key] === "number" && Number.isFinite(score[key]),
    )
  );
}
export function buildFantasyOfficeExport(
  year: number,
  data: ExportSeason,
  awards: ExportAwards | null,
  sourceUrl: string,
) {
  if (
    data.ok === false ||
    data.season?.year !== year ||
    !Array.isArray(data.movies) ||
    !data.movies.length ||
    !Array.isArray(data.standings) ||
    !data.standings.length ||
    data.movies.some(
      (movie) =>
        !movie ||
        !movie.id ||
        !movie.movie ||
        !movie.manager ||
        typeof movie.active !== "boolean" ||
        !validScore(movie.score),
    ) ||
    data.standings.some(
      (standing) =>
        !standing ||
        !standing.manager ||
        !Number.isInteger(standing.rank) ||
        standing.rank < 1 ||
        !validScore(standing),
    )
  ) {
    throw new Error(
      `Complete Fantasy Office ${year} results are not available to export.`,
    );
  }
  const active = data.movies.filter((movie) => movie.active);
  const rank = (movie: Movie, key: keyof Score) =>
    movie.active
      ? 1 +
        active.filter(
          (other) => Number(other.score[key]) > Number(movie.score[key]),
        ).length
      : null;
  const managerColor = (manager: string) =>
    (MANAGER_COLORS as Record<string, string>)[
      manager.toLowerCase().split(" ")[0]
    ] || null;
  const movies = data.movies.map((movie) => ({
    id: movie.id,
    title: movie.movie,
    manager: movie.manager,
    managerColor: managerColor(movie.manager),
    draftPick: movie.draftNumber,
    active: movie.active,
    substitute: movie.substitute,
    nonTheatrical: movie.nonTheatrical ?? false,
    score: { ...movie.score },
    ranks: {
      total: rank(movie, "points"),
      boxOffice: rank(movie, "boxOfficePoints"),
      critical: rank(movie, "criticalPoints"),
      awards: rank(movie, "awardPoints"),
    },
    metrics: {
      domesticGross: movie.domesticGross ?? null,
      letterboxdRating: movie.letterboxdRating ?? null,
      tomatometer: movie.tomatometer ?? null,
      numberOneWeekends: movie.numberOneWeekends ?? null,
    },
    posterUrl: null,
  }));
  return {
    format: "box-this-lap.fantasy-office-presentation",
    schemaVersion: 1,
    year,
    exportedAt: new Date().toISOString(),
    source: {
      url: sourceUrl,
      generatedAt: data.generatedAt,
      latestVerification: data.latestVerification,
      seasonStatus: data.season.status ?? null,
      cutoffAt: data.season.cutoff_at ?? null,
      provisional: data.provisional,
    },
    warnings: [
      ...(data.provisional
        ? ["Results are provisional. Label them accordingly."]
        : []),
      ...(!awards
        ? [
            "Award nomination details were unavailable. Award scores remain included.",
          ]
        : []),
      "Posters are not included. Use supplied images or verify movie artwork before adding it.",
    ],
    presentationBrief: {
      prompt:
        "Create an editable PowerPoint for Google Slides from this data and the supplied 2025 Fantasy Office reference PDF. Match the reference style, use the supplied score totals without recalculating them, and ask about any missing artwork or editorial choices.",
      style: [
        "16:9 slides",
        "Black backgrounds with pink/purple gradient accents",
        "White serif titles",
        "Movie poster on the left, manager-colored scorecard on the right",
        "Large circular manager totals and a final standings reveal",
      ],
      sequence: [
        "Title slide",
        "Active movie countdown from lowest total to highest",
        "Manager totals from lowest standing to winner",
        "Final standings",
      ],
      scoreLabels: {
        points: "Total",
        boxOfficePoints: "Box office",
        criticalPoints: "Critical",
        awardPoints: "Awards",
      },
      notes: [
        "Preserve the selected season and archived official scores.",
        "Inactive picks are included for context but excluded from countdowns and rank denominators.",
        "Tied scores share a competition rank; do not imply a tiebreaker.",
        "The reference PDF is a design reference, not the source of this season’s scores.",
      ],
    },
    activeMovieCount: active.length,
    movies,
    movieCountdown: [...active]
      .sort(
        (a, b) =>
          a.score.points - b.score.points || a.movie.localeCompare(b.movie),
      )
      .map((movie) => movie.id),
    managers: data.standings.map((standing) => ({
      name: standing.manager,
      color: managerColor(standing.manager),
      rank: standing.rank,
      score: {
        points: standing.points,
        boxOfficePoints: standing.boxOfficePoints,
        criticalPoints: standing.criticalPoints,
        awardPoints: standing.awardPoints,
      },
      movieIds: data.movies
        .filter((movie) => movie.manager === standing.manager && movie.active)
        .map((movie) => movie.id),
    })),
    managerReveal: [...data.standings]
      .sort((a, b) => b.rank - a.rank || a.manager.localeCompare(b.manager))
      .map((standing) => standing.manager),
    awards,
  };
}
