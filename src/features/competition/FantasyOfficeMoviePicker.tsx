import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { SearchPicker } from "../../components/SearchPicker/SearchPicker";
import styles from "./FantasyOffice2026Feature.module.css";
export interface MovieIdentity {
  tmdbId: number;
  title: string;
  releaseDate: string;
  posterPath: string;
}
export function FantasyOfficeMoviePicker({
  year,
  value,
  selected,
  allYears,
  change,
  input,
  broaden,
  search,
}: {
  year: number;
  value: string;
  selected: MovieIdentity | null;
  allYears: boolean;
  change: (movie: MovieIdentity) => void;
  input: (text: string) => void;
  broaden: (value: boolean) => void;
  search: (
    query: string,
    allYears: boolean,
    signal: AbortSignal,
  ) => Promise<{ movies: MovieIdentity[] }>;
}) {
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(value.trim()), 400);
    return () => clearTimeout(timer);
  }, [value]);
  const results = useQuery({
    queryKey: ["fantasy-office-movie-search", year, query, allYears],
    queryFn: ({ signal }) => search(query, allYears, signal),
    enabled: query.length >= 2 && !selected,
    staleTime: 300000,
    retry: false,
  });
  const available = selected
    ? [selected]
    : query === value.trim()
      ? results.data?.movies || []
      : [];
  const options = available.map((movie) => ({
    id: String(movie.tmdbId),
    label: movie.title,
  }));
  const render = (id: string) => {
    const movie = available.find((item) => String(item.tmdbId) === id);
    return movie ? (
      <span className={styles.movieOption}>
        {movie.posterPath && (
          <img
            src={`https://image.tmdb.org/t/p/w92${movie.posterPath}`}
            alt=""
            loading="lazy"
          />
        )}
        <span>
          <strong>{movie.title}</strong>
          <small>{movie.releaseDate || "Release date unknown"}</small>
        </span>
      </span>
    ) : null;
  };
  return (
    <>
      <label className={styles.filterRow}>
        <span>Search other years</span>
        <input
          type="checkbox"
          checked={allYears}
          onChange={(event) => broaden(event.target.checked)}
        />
      </label>
      <SearchPicker
        label="Movie title"
        value={value}
        options={options}
        input={input}
        change={(option) => {
          const movie = available.find(
            (item) => String(item.tmdbId) === option.id,
          );
          if (movie) change(movie);
        }}
        loading={
          !selected &&
          value.trim().length >= 2 &&
          (query !== value.trim() || results.isFetching)
        }
        error={results.isError ? "Movie search is unavailable." : undefined}
        retry={() => void results.refetch()}
        maxLength={100}
        filterOptions={false}
        renderOption={(option) => render(option.id)}
      />
      {selected && (
        <div className={styles.movieOption}>
          {selected.posterPath && (
            <img
              src={`https://image.tmdb.org/t/p/w92${selected.posterPath}`}
              alt=""
            />
          )}
          <span>
            <strong>{selected.title}</strong>
            <small>{selected.releaseDate || "Release date unknown"}</small>
          </span>
        </div>
      )}
      <details className={styles.movieAttribution}>
        <summary>Movie data from TMDB</summary>
        <a
          href="https://www.themoviedb.org/"
          target="_blank"
          rel="noopener noreferrer"
        >
          <img src="assets/tmdb-logo.svg" alt="TMDB" width="76" height="12" />
        </a>
        <p>
          This product uses the TMDB API but is not endorsed or certified by
          TMDB.
        </p>
      </details>
    </>
  );
}
