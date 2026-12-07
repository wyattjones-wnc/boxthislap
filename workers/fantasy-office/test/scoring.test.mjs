import assert from "node:assert/strict";
import test from "node:test";
import {
  applyAutomaticSubstitutes,
  buildFantasyOfficeStandings,
  grossBonusPoints,
  scoreFantasyOfficeMovie,
} from "../src/scoring.js";

test("gross bonuses preserve the 2025 thresholds", () => {
  assert.equal(grossBonusPoints(24_999_999), 0);
  assert.equal(grossBonusPoints(25_000_000), 5);
  assert.equal(grossBonusPoints(50_000_000), 15);
  assert.equal(grossBonusPoints(75_000_000), 25);
  assert.equal(grossBonusPoints(100_000_000), 45);
  assert.equal(grossBonusPoints(150_000_000), 80);
  assert.equal(grossBonusPoints(200_000_000), 105);
  assert.equal(grossBonusPoints(900_000_000), 105);
});

test("scores all automated metrics and the manual award value", () => {
  assert.deepEqual(
    scoreFantasyOfficeMovie({
      awardPoints: 25,
      domesticGross: 279_989_632,
      letterboxdRating: 4.14,
      numberOneWeekends: 2,
      tomatometer: 97,
    }),
    {
      awardPoints: 25,
      boxOfficePoints: 405,
      criticalPoints: 895,
      grossBase: 280,
      grossBonus: 105,
      letterboxdPoints: 410,
      numberOneBonus: 20,
      points: 1325,
      provisional: false,
      rottenTomatoesPoints: 485,
    },
  );
});

test("missing source values contribute zero and mark scores provisional", () => {
  const score = scoreFantasyOfficeMovie({
    awardPoints: 0,
    domesticGross: null,
    letterboxdRating: null,
    numberOneWeekends: 0,
    tomatometer: null,
  });
  assert.equal(score.points, 0);
  assert.equal(score.provisional, true);
});

test("standings ignore substitutes and use competition ranks for ties", () => {
  const metrics = {
    domesticGross: 25_000_000,
    letterboxdRating: 3,
    numberOneWeekends: 0,
    tomatometer: 60,
  };
  const standings = buildFantasyOfficeStandings([
    { ...metrics, active: true, manager: "Alpha", movie: "One" },
    { ...metrics, active: true, manager: "Bravo", movie: "Two" },
    { ...metrics, active: false, manager: "Alpha", movie: "Sub" },
  ]);
  assert.deepEqual(
    standings.map(({ manager, rank }) => ({ manager, rank })),
    [
      { manager: "Alpha", rank: 1 },
      { manager: "Bravo", rank: 1 },
    ],
  );
});

test("substitutes automatically fill one inactive main slot per manager and return to reserve", () => {
  const main = Array.from({ length: 10 }, (_, index) => ({
    id: `a${index}`,
    manager: "Alpha",
    active: true,
    substitute: false,
    awardPoints: 10,
  }));
  const reserve = {
    id: "sub",
    manager: "Alpha",
    active: false,
    substitute: true,
    awardPoints: 25,
  };
  const other = {
    id: "other",
    manager: "Bravo",
    active: false,
    substitute: true,
    awardPoints: 100,
  };
  const original = [...main, reserve, other];
  assert.equal(
    applyAutomaticSubstitutes(original).find((movie) => movie.id === "sub")
      .active,
    false,
  );
  const delayed = original.map((movie) =>
    movie.id === "a0" ? { ...movie, active: false } : movie,
  );
  const resolved = applyAutomaticSubstitutes(delayed);
  assert.equal(resolved.find((movie) => movie.id === "sub").active, true);
  assert.equal(resolved.find((movie) => movie.id === "other").active, false);
  const standing = buildFantasyOfficeStandings(resolved).find(
    (row) => row.manager === "Alpha",
  );
  assert.equal(standing.movies.length, 10);
  assert.equal(standing.points, 115);
  assert.equal(reserve.active, false);
  const restored = resolved.map((movie) =>
    movie.id === "a0" ? { ...movie, active: true } : movie,
  );
  assert.equal(
    applyAutomaticSubstitutes(restored).find((movie) => movie.id === "sub")
      .active,
    false,
  );
  const twoDelayed = delayed.map((movie) =>
    movie.id === "a1" ? { ...movie, active: false } : movie,
  );
  assert.equal(
    applyAutomaticSubstitutes(twoDelayed).filter(
      (movie) => movie.manager === "Alpha" && movie.active,
    ).length,
    9,
  );
  assert.equal(
    applyAutomaticSubstitutes([...main, { ...reserve, active: true }]).find(
      (movie) => movie.id === "sub",
    ).active,
    false,
  );
});
