import assert from "node:assert/strict";
import test from "node:test";
import {
  draftSlotOrder,
  scheduledBatch,
  scheduledSeason,
} from "../src/index.js";

function movie(index, configured = false) {
  return {
    boxOfficeMojoUrl: configured
      ? `https://www.boxofficemojo.com/release/rl${index}/`
      : "",
    id: `movie-${index}`,
    letterboxdUrl: configured
      ? `https://letterboxd.com/film/movie-${index}/`
      : "",
    rottenTomatoesUrl: configured
      ? `https://www.rottentomatoes.com/m/movie_${index}`
      : "",
  };
}

test("scheduled discovery stays within the Worker subrequest budget", () => {
  const batch = scheduledBatch(
    Array.from({ length: 55 }, (_, index) => movie(index)),
    0,
  );
  assert.equal(batch.movies.length, 5);
  assert.equal(batch.nextCursor, 5);
});

test("configured sources rotate through fourteen movies per run", () => {
  const movies = Array.from({ length: 55 }, (_, index) => movie(index, true));
  const batch = scheduledBatch(movies, 50);
  assert.equal(batch.movies.length, 14);
  assert.equal(batch.movies[0].id, "movie-50");
  assert.equal(batch.movies[5].id, "movie-0");
  assert.equal(batch.nextCursor, 9);
});

test("draft slots sort D1 through D10 before Sub", () => {
  assert.deepEqual(
    ["D1", "D10", "D2", "Sub"].sort(
      (left, right) => draftSlotOrder(left) - draftSlotOrder(right),
    ),
    ["D1", "D2", "D10", "Sub"],
  );
});

test("active seasons share the existing schedule without collecting future seasons early", () => {
  assert.equal(
    scheduledSeason([2026, 2027], new Date("2026-12-31T13:00:00Z")),
    2026,
  );
  const first = scheduledSeason([2026, 2027], new Date("2027-01-01T01:00:00Z"));
  const second = scheduledSeason(
    [2026, 2027],
    new Date("2027-01-01T07:00:00Z"),
  );
  assert.deepEqual(new Set([first, second]), new Set([2026, 2027]));
  assert.equal(scheduledSeason([2027], new Date("2026-12-31T13:00:00Z")), null);
  assert.equal(scheduledSeason([2027], new Date("2027-01-01T13:00:00Z")), 2027);
  assert.deepEqual(
    ["Sub", "D24", "D2", "D11"].sort(
      (a, b) => draftSlotOrder(a) - draftSlotOrder(b),
    ),
    ["D2", "D11", "D24", "Sub"],
  );
});

test("mixed batches reserve capacity for the active-season lookup", () => {
  const movies = [
    movie(0),
    movie(1),
    ...Array.from({ length: 9 }, (_, index) => movie(index + 2, true)),
  ];
  const batch = scheduledBatch(movies, 0);
  assert.equal(batch.movies.length, 10);
  assert.ok(
    2 +
      batch.movies.reduce(
        (cost, movie) => cost + (movie.letterboxdUrl ? 3 : 8),
        0,
      ) <=
      44,
  );
});
