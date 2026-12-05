// Adapt the completed season to the shared public pages and Manager Hub.
export function normalizeFantasyOfficeArchive(archive) {
  if (archive.year !== 2025 || !archive.movies?.length) {
    throw new Error(
      "The completed Fantasy Office 2025 archive is unavailable.",
    );
  }
  const managers = new Map();
  for (const movie of archive.movies) {
    const row = managers.get(movie.manager) ?? {
      manager: movie.manager,
      award: 0,
      boxOffice: 0,
      critical: 0,
      points: 0,
      movies: [],
    };
    const score = movie.finalScore;
    row.award += score.awardPoints;
    row.boxOffice += score.boxOfficePoints;
    row.critical += score.criticalPoints;
    row.points += score.points;
    row.movies.push({
      movie: movie.movie,
      draftNumber: movie.draftNumber,
      award: score.awardPoints,
      boxOffice: score.boxOfficePoints,
      critical: score.criticalPoints,
      points: score.points,
    });
    managers.set(movie.manager, row);
  }
  const results = [...managers.values()].sort(
    (a, b) => b.points - a.points || a.manager.localeCompare(b.manager),
  );
  results.forEach((row, index) => {
    row.rank =
      index && row.points === results[index - 1].points
        ? results[index - 1].rank
        : index + 1;
  });
  return {
    results,
    draft: results.map((row) => ({
      manager: row.manager,
      picks: row.movies.map((movie) => ({
        movie: movie.movie,
        pick: movie.draftNumber.replace(/^D/, ""),
      })),
    })),
  };
}
