import { tmdbRequest } from "../../league-drafts/src/movie-resource.js";

export function movieIdentity(movie) {
  if (
    !Number.isSafeInteger(movie?.id) ||
    movie.id <= 0 ||
    typeof movie.title !== "string" ||
    !movie.title.trim() ||
    movie.title.length > 200 ||
    movie.adult === true
  )
    return null;
  return {
    tmdbId: movie.id,
    title: movie.title.trim(),
    releaseDate: /^\d{4}-\d{2}-\d{2}$/.test(movie.release_date || "")
      ? movie.release_date
      : "",
    posterPath: /^\/[a-zA-Z0-9_.-]+\.(jpg|png|webp)$/.test(
      movie.poster_path || "",
    )
      ? movie.poster_path
      : "",
  };
}
export async function searchMovies(env, year, text, allYears = false) {
  const query = String(text || "").trim();
  if (query.length < 2) return [];
  if (query.length > 100)
    throw Object.assign(new Error("Search must be at most 100 characters."), {
      status: 400,
    });
  const data = await tmdbRequest(env, "search/movie", {
    query,
    include_adult: false,
    page: 1,
    ...(allYears ? {} : { primary_release_year: year }),
  });
  return (Array.isArray(data.results) ? data.results : [])
    .map(movieIdentity)
    .filter(
      (movie) =>
        movie && (allYears || movie.releaseDate.startsWith(`${year}-`)),
    )
    .slice(0, 20);
}
export async function resolveMovie(env, id, year, allYears = false) {
  if (!Number.isSafeInteger(id) || id <= 0)
    throw Object.assign(new Error("Select a valid TMDB movie."), {
      status: 400,
    });
  const movie = movieIdentity(await tmdbRequest(env, `movie/${id}`));
  if (
    !movie ||
    movie.tmdbId !== id ||
    (!allYears && !movie.releaseDate.startsWith(`${year}-`))
  )
    throw Object.assign(
      new Error(
        "Select a movie released in this year, or enable Search other years.",
      ),
      { status: 400 },
    );
  return movie;
}
