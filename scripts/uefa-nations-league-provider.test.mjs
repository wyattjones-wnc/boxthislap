import assert from "node:assert/strict";
import test from "node:test";
import { loadUefaNationsLeagueFixtures, parseUefaNationsLeagueMatches } from "./uefa-nations-league-provider.mjs";
const apiMatch = {
  id: "2048003",
  competition: { id: "2014" },
  homeTeam: { internationalName: "Netherlands" },
  awayTeam: { internationalName: "Germany" },
  kickOffTime: { dateTime: "2026-09-24T18:45:00Z" },
  status: "UPCOMING",
};

test("normalizes official match data without changing UEFA source IDs", () => {
  const [upcoming, finished] = parseUefaNationsLeagueMatches([
    apiMatch,
    { ...apiMatch, id: "2048004", status: "FINISHED", score: { total: { home: 0, away: 0 } } },
    { ...apiMatch, kickOffTime: { date: "2026-09-24" } },
    { ...apiMatch, competition: { id: "19" } },
  ]);
  assert.equal(upcoming.status, "SCHEDULED");
  assert.equal(upcoming.timestamp, "2026-09-24T18:45:00.000Z");
  assert.equal(upcoming.score, "");
  assert.deepEqual(upcoming.sourceIds, { "UEFA.com": "2048003" });
  assert.equal(finished.score, "0-0");
  assert.equal(finished.status, "FINISHED");
  assert.equal(parseUefaNationsLeagueMatches([{ ...apiMatch, kickOffTime: {} }]).length, 0);
});

test("loads every page and selects the biennial ending year", async () => {
  for (const seasonStartYear of [2026, 2027]) {
    const urls = [];
    const fixtures = await loadUefaNationsLeagueFixtures({
      seasonStartYear,
      loadJson: async (url) => {
        urls.push(new URL(url));
        return urls.length === 1 ? Array.from({ length: 100 }, (_, id) => ({ ...apiMatch, id: String(id) })) : [apiMatch];
      },
    });
    assert.equal(fixtures.length, 101);
    assert.deepEqual(urls.map((url) => url.searchParams.get("offset")), ["0", "100"]);
    assert.ok(urls.every((url) => url.searchParams.get("seasonYear") === "2027"));
    assert.ok(urls.every((url) => url.searchParams.get("competitionId") === "2014"));
  }
});

test("invalid responses and request failures remain visible as errors", async () => {
  await assert.rejects(loadUefaNationsLeagueFixtures({ seasonStartYear: 2026, loadJson: async () => ({}) }), /invalid match response/);
  await assert.rejects(loadUefaNationsLeagueFixtures({ seasonStartYear: 2026, loadJson: async () => { throw new Error("503"); } }), /503/);
});
