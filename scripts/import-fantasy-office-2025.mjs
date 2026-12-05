import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import {
  parseCsvMatrix,
  parseLegacyDraft,
} from "./import-fantasy-office-2026.mjs";

export function normalizeArchive(draftCsv, resultsCsv, moviesCsv) {
  const draft = parseLegacyDraft(draftCsv);
  const rows = parseCsvMatrix(resultsCsv);
  const details = parseCsvMatrix(moviesCsv).filter((row) =>
    /^D\d+$/.test(row[0]),
  );
  const movies = [];
  let manager = "";
  for (const row of rows) {
    if (!row[0] && row[1]) manager = row[1].trim();
    if (!/^D\d+$/.test(row[0])) continue;
    const pick = draft.find(
      (entry) => entry.manager === manager && entry.draftNumber === row[0],
    );
    if (!pick || pick.title !== row[1])
      throw new Error(`Unmatched draft pick: ${manager} ${row[0]}`);
    const detail = details.find(
      (entry) => entry[0] === row[0] && entry[1] === row[1],
    );
    if (!detail) throw new Error(`Missing metrics: ${row[1]}`);
    const points = row.slice(2, 6).map(Number);
    if (
      !points.every(Number.isFinite) ||
      points[0] + points[1] + points[2] !== points[3]
    )
      throw new Error(`Invalid score: ${row[1]}`);
    movies.push({
      ...pick,
      id: `2025-${manager.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-")}-${row[0].toLowerCase()}`,
      movie: pick.title,
      domesticGross: Number(detail[2].replaceAll(/[$,]/g, "")),
      numberOneWeekends: Number(detail[3]),
      letterboxdRating: Number(detail[6]),
      tomatometer: Number(detail[8]),
      awardPoints: points[2],
      finalScore: {
        boxOfficePoints: points[0],
        criticalPoints: points[1],
        awardPoints: points[2],
        points: points[3],
      },
    });
  }
  if (movies.length !== draft.filter((pick) => pick.active).length)
    throw new Error("Incomplete archived results.");
  for (const row of rows.filter((row) => row[0] === "Total")) {
    // Per-manager totals are checked below in source order.
    const index = rows.indexOf(row);
    const name = [...rows.slice(0, index)]
      .reverse()
      .find((entry) => !entry[0] && entry[1])?.[1];
    const total = movies
      .filter((movie) => movie.manager === name)
      .reduce((sum, movie) => sum + movie.finalScore.points, 0);
    if (total !== Number(row[5])) throw new Error(`Total mismatch: ${name}`);
  }
  return { year: 2025, movies };
}

const sql = (value) => `'${String(value).replaceAll("'", "''")}'`;
export function archiveSql(archive) {
  const statements = [
    "-- Completed 2025 season: preserve published final scores independently of live metrics.",
    "ALTER TABLE fantasy_office_movies ADD COLUMN final_score_json TEXT;",
    "INSERT INTO fantasy_office_seasons (year, status, imported_from) VALUES (2025, 'complete', 'published-2025-google-sheets-archive');",
  ];
  for (const movie of archive.movies) {
    statements.push(
      `INSERT INTO fantasy_office_movies (id, year, manager_name, draft_number, title, active, substitute, award_points, final_score_json) VALUES (${sql(movie.id)}, 2025, ${sql(movie.manager)}, ${sql(movie.draftNumber)}, ${sql(movie.title)}, 1, 0, ${movie.awardPoints}, ${sql(JSON.stringify(movie.finalScore))});`,
    );
    for (const [metric, field] of Object.entries({
      domestic_gross: "domesticGross",
      number_one_weekends: "numberOneWeekends",
      letterboxd_rating: "letterboxdRating",
      tomatometer: "tomatometer",
    })) {
      statements.push(
        `INSERT INTO fantasy_office_metrics (movie_id, metric, frozen_value, status) VALUES (${sql(movie.id)}, ${sql(metric)}, ${movie[field]}, 'healthy');`,
      );
    }
  }
  return statements.join("\n") + "\n";
}

async function main() {
  const source = "data/fantasy-office/2025";
  const archive = normalizeArchive(
    ...(await Promise.all(
      ["draft", "results", "movies"].map((name) =>
        readFile(`${source}/${name}.csv`, "utf8"),
      ),
    )),
  );
  await writeFile(
    `${source}/archive.json`,
    JSON.stringify(archive, null, 2) + "\n",
  );
  await writeFile(
    "workers/fantasy-office/migrations/0005_archive_2025.sql",
    archiveSql(archive),
  );
  console.log(
    `Prepared ${archive.movies.length} archived movies. No remote changes made.`,
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main();
