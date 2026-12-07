import test from "node:test";
import assert from "node:assert/strict";
import { fetchRound } from "../src/index.js";

function officialResponse(url, date, count = 1) {
  if (!url.startsWith("https://www.formula1.com/")) return null;
  if (url.endsWith("/races"))
    return new Response(
      `<table><tr><td><a href="/en/results/2026/races/999/test/race-result">Test</a></td><td>${date}</td></tr></table>`,
    );
  return new Response(
    `<table>${Array.from({ length: count }, (_, index) => `<tr><td>${index + 1}</td><td>${index + 1}</td><td>Driver</td><td>Team</td><td>1:38.000</td><td></td><td></td><td>3</td></tr>`).join("")}</table>`,
  );
}

function database() {
  const batches = [];
  return {
    batches,
    prepare(sql) {
      return {
        sql,
        bind(...values) {
          this.values = values;
          return this;
        },
        async first() {
          if (sql.includes("SELECT name, has_sprint"))
            return { name: "Canadian Grand Prix", has_sprint: 0 };
          return null;
        },
        async all() {
          return { results: [] };
        },
      };
    },
    async batch(statements) {
      batches.push(statements);
    },
  };
}

for (const scenario of [
  {
    name: "empty results",
    status: "unavailable",
    response: () => Response.json({ MRData: { RaceTable: { Races: [] } } }),
  },
  {
    name: "rate limiting",
    status: "error",
    response: () => new Response("Rate limited", { status: 429 }),
    error: /HTTP 429/,
  },
  {
    name: "provider outage",
    status: "error",
    response: () => new Response("Unavailable", { status: 503 }),
    error: /HTTP 503/,
  },
  {
    name: "invalid JSON",
    status: "error",
    response: () => new Response("<html>error</html>"),
    error: /invalid response/,
  },
  {
    name: "network failure",
    status: "error",
    response: () => {
      throw new Error("connection failed");
    },
    error: /could not be reached/,
  },
]) {
  test(`round fetch distinguishes ${scenario.name} from missing results`, async (t) => {
    t.mock.method(globalThis, "fetch", async (url) => {
      if (url.endsWith("/2026/5.json"))
        return Response.json({ MRData: { RaceTable: { Races: [] } } });
      return scenario.response();
    });
    const DB = database();
    const result = await fetchRound({ DB }, 2026, 5, "admin");
    assert.equal(result.fetchedCount, 0);
    assert.deepEqual(
      result.sessions.map(({ sessionType, status }) => ({
        sessionType,
        status,
      })),
      [
        { sessionType: "qualifying", status: scenario.status },
        { sessionType: "race", status: scenario.status },
      ],
    );
    if (scenario.error)
      for (const session of result.sessions)
        assert.match(session.error, scenario.error);
    assert.equal(DB.batches.length, 0);
  });
}

test("available round results are fetched into review", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    const official = officialResponse(url, "24 May");
    if (official) return official;
    if (url.endsWith("/2026/5.json"))
      return Response.json({ MRData: { RaceTable: { Races: [] } } });
    const key = url.includes("qualifying") ? "QualifyingResults" : "Results";
    return Response.json({
      MRData: {
        RaceTable: {
          Races: [
            {
              raceName: "Canadian Grand Prix",
              date: "2026-05-24",
              [key]: [
                {
                  position: "1",
                  Driver: {
                    driverId: "test",
                    permanentNumber: "1",
                    givenName: "Test",
                    familyName: "Driver",
                  },
                  Constructor: { constructorId: "team", name: "Team" },
                },
              ],
            },
          ],
        },
      },
    });
  });
  const DB = database();
  const result = await fetchRound({ DB }, 2026, 5, "admin");
  assert.equal(result.fetchedCount, 2);
  assert.ok(
    result.sessions.every((session) => session.status === "needs_review"),
  );
  assert.equal(DB.batches.length, 2);
});

test("round fetch retries transient outages and imports qualifying independently of race availability", async (t) => {
  const requests = [];
  let qualifyingAttempts = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    requests.push(url);
    const official = officialResponse(url, "04 Oct", 22);
    if (official) return official;
    if (!url.includes("qualifying"))
      return Response.json({ MRData: { RaceTable: { Races: [] } } });
    qualifyingAttempts += 1;
    if (qualifyingAttempts === 1)
      return new Response("Temporarily unavailable", { status: 503 });
    return Response.json({
      MRData: {
        RaceTable: {
          Races: [
            {
              raceName: "Bahrain Grand Prix in Malaysia",
              date: "2026-10-04",
              QualifyingResults: Array.from({ length: 22 }, (_, index) => ({
                position: String(index + 1),
                Driver: {
                  driverId: `driver_${index}`,
                  permanentNumber: String(index + 1),
                  givenName: "Driver",
                  familyName: String(index),
                },
                Constructor: { constructorId: "team", name: "Team" },
                Q1: "1:38.000",
              })),
            },
          ],
        },
      },
    });
  });
  const DB = database();
  const result = await fetchRound({ DB }, 2026, 16, "admin");
  assert.equal(qualifyingAttempts, 2);
  assert.equal(result.fetchedCount, 1);
  assert.equal(result.sessions[0].status, "needs_review");
  assert.equal(result.sessions[0].resultCount, 22);
  assert.equal(result.sessions[1].status, "unavailable");
  assert.ok(
    requests.includes("https://api.jolpi.ca/ergast/f1/2026/16/qualifying.json"),
  );
  assert.equal(DB.batches.length, 1);
});

for (const permanentNumber of [undefined, ""]) {
  test(`qualifying matches a reserve driver's session number when the profile number is ${permanentNumber === undefined ? "missing" : "empty"}`, async (t) => {
    // Jolpica's Brazil 2026 result has number 51 but no Driver.permanentNumber.
    const providerResult = {
      number: "51",
      position: "13",
      Driver: {
        driverId: "rafael_camara",
        permanentNumber,
        code: "CAM",
        givenName: "Rafael",
        familyName: "Câmara",
      },
      Constructor: { constructorId: "haas", name: "Haas F1 Team" },
      Q1: "1:32.809",
      Q2: "1:31.515",
    };
    t.mock.method(globalThis, "fetch", async (url) => {
      if (url.startsWith("https://www.formula1.com/")) {
        if (url.endsWith("/races")) return officialResponse(url, "08 Nov");
        return new Response(
          "<table><tr><td>13</td><td>51</td><td>Rafael Câmara</td><td>Haas F1 Team</td><td>1:32.809</td><td>1:31.515</td><td></td><td>18</td></tr></table>",
        );
      }
      const races = url.endsWith("/qualifying.json")
        ? [
            {
              raceName: "Brazilian Grand Prix",
              date: "2026-11-08",
              QualifyingResults: [providerResult],
            },
          ]
        : [];
      return Response.json({ MRData: { RaceTable: { Races: races } } });
    });
    const DB = database();
    const result = await fetchRound({ DB }, 2026, 20, "admin");
    assert.equal(result.fetchedCount, 1);
    assert.equal(result.sessions[0].status, "needs_review");
    assert.equal(result.sessions[0].resultCount, 1);
    const statements = DB.batches.flat();
    const driver = statements.find((statement) =>
      statement.sql.includes("INSERT INTO f1_drivers"),
    );
    assert.equal(driver.values[1], "rafael_camara");
    assert.equal(driver.values[2], "51");
    const qualifying = statements.find((statement) =>
      statement.sql.includes("INSERT INTO f1_session_results"),
    );
    assert.equal(qualifying.values[4], 13);
    assert.equal(qualifying.values[13], "1:31.515");
    assert.equal(qualifying.values[10], 18);
    assert.deepEqual(
      JSON.parse(qualifying.values[20]).provider,
      JSON.parse(JSON.stringify(providerResult)),
    );
  });
}

test("rate limits do not trigger immediate retries and report the provider cooldown", async (t) => {
  const attempts = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url.endsWith("/2026/5.json"))
      return Response.json({ MRData: { RaceTable: { Races: [] } } });
    attempts.push({ url, options });
    return new Response("Rate limited", {
      status: 429,
      headers: { "Retry-After": "120" },
    });
  });
  const DB = database();
  const result = await fetchRound({ DB }, 2026, 5, "admin");
  assert.equal(
    attempts.length,
    1,
    "Stop the round import when the provider rate-limits requests",
  );
  for (const attempt of attempts) {
    assert.equal(attempt.options.cf.cacheTtlByStatus["200-299"], 300);
    assert.equal(attempt.options.cf.cacheTtlByStatus["400-599"], 0);
  }
  for (const session of result.sessions) {
    assert.equal(session.status, "error");
    assert.match(session.error, /Wait at least 120 seconds/);
  }
  assert.equal(DB.batches.length, 0);
});
