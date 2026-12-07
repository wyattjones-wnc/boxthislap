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

function database({ roster = [], raceDate = "", approvedRace = false } = {}) {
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
          if (sql.includes("SELECT name, race_date, has_sprint"))
            return {
              name: "Abu Dhabi Grand Prix",
              race_date: raceDate,
              has_sprint: 0,
            };
          if (
            approvedRace &&
            sql.includes("SELECT status, source") &&
            this.values?.[2] === "race"
          )
            return { status: "approved", source: "jolpica" };
          if (sql.includes("SELECT name, has_sprint"))
            return { name: "Canadian Grand Prix", has_sprint: 0 };
          return null;
        },
        async all() {
          return {
            results: sql.includes("JOIN f1_drivers drivers") ? roster : [],
          };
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

const fallbackRoster = [
  {
    driver_id: "max_verstappen",
    permanent_number: "3",
    given_name: "Max",
    family_name: "Verstappen",
    display_name: "Max Verstappen",
    code: "VER",
    constructor_id: "red_bull",
    constructor_name: "Red Bull",
  },
  {
    driver_id: "norris",
    permanent_number: "1",
    given_name: "Lando",
    family_name: "Norris",
    display_name: "Lando Norris",
    code: "NOR",
    constructor_id: "mclaren",
    constructor_name: "McLaren",
  },
];
const fallbackIndex =
  '<table><tr><td><a href="/en/results/2026/races/1302/abu-dhabi/race-result">Abu Dhabi</a></td><td>06 Dec</td></tr></table>';
const fallbackHtml =
  "<table><tr><td>1</td><td>3</td><td>Max VerstappenVER</td><td>Red Bull Racing</td><td>1:25.000</td><td>1:24.500</td><td>1:24.000</td><td>15</td></tr><tr><td>DQ</td><td>1</td><td>Lando NorrisNOR</td><td>McLaren</td><td></td><td></td><td>1:24.100</td><td>12</td></tr></table>";
for (const scenario of [
  {
    name: "imports official classifications",
    html: fallbackHtml,
    success: true,
  },
  {
    name: "rejects a mismatched driver",
    html: fallbackHtml.replace("Max VerstappenVER", "Someone ElseOTH"),
    success: false,
  },
  {
    name: "rejects a mismatched team",
    html: fallbackHtml.replace("Red Bull Racing", "Ferrari"),
    success: false,
  },
  {
    name: "rejects missing classifications",
    html: fallbackHtml.replace(/<tr><td>DQ[\s\S]*?<\/tr>/, ""),
    success: false,
  },
  {
    name: "rejects ambiguous rounds",
    html: fallbackHtml,
    index: fallbackIndex + fallbackIndex,
    success: false,
  },
]) {
  test(`qualifying fallback ${scenario.name} when Jolpica returns 429`, async (t) => {
    const calls = [];
    t.mock.method(globalThis, "fetch", async (url) => {
      calls.push(url);
      if (url.endsWith("/2026/23.json"))
        return Response.json({ MRData: { RaceTable: { Races: [] } } });
      if (url.startsWith("https://www.formula1.com/"))
        return new Response(
          url.endsWith("/races")
            ? scenario.index || fallbackIndex
            : scenario.html,
        );
      return new Response("Rate limited", { status: 429 });
    });
    const DB = database({
      roster: fallbackRoster,
      raceDate: "2026-12-06",
      approvedRace: true,
    });
    const result = await fetchRound({ DB }, 2026, 23, "admin");
    assert.equal(
      calls.filter(
        (url) =>
          url.includes("api.jolpi.ca") && url.includes("qualifying.json"),
      ).length,
      1,
    );
    assert.deepEqual(result.sessions[1], {
      sessionType: "race",
      status: "approved",
      skipped: true,
    });
    if (!scenario.success) {
      assert.equal(result.sessions[0].status, "error");
      assert.match(result.sessions[0].error, /Official fallback:/);
      assert.equal(DB.batches.length, 0);
      return;
    }
    assert.equal(result.sessions[0].status, "needs_review");
    assert.equal(result.sessions[0].resultCount, 2);
    assert.equal(DB.batches.length, 1);
    const statements = DB.batches[0];
    const session = statements.find((statement) =>
      statement.sql.includes("INSERT INTO f1_sessions"),
    );
    assert.equal(session.values[3], "formula1");
    assert.equal(
      session.values[4],
      "https://www.formula1.com/en/results/2026/races/1302/abu-dhabi/qualifying",
    );
    const results = statements.filter((statement) =>
      statement.sql.includes("INSERT INTO f1_session_results"),
    );
    assert.equal(results[0].values[3], "max_verstappen");
    assert.equal(results[0].values[4], 1);
    assert.equal(results[0].values[12], "1:25.000");
    assert.equal(results[1].values[4], null);
    assert.equal(results[1].values[5], "DSQ");
    assert.equal(results[1].values[14], "1:24.100");
    assert.equal(
      JSON.parse(results[0].values[20]).official.sourceUrl,
      session.values[4],
    );
  });
}

test("approved official-source qualifying is skipped until explicitly reopened", async (t) => {
  const DB = database();
  const prepare = DB.prepare.bind(DB);
  DB.prepare = (sql) => {
    const statement = prepare(sql);
    if (sql.includes("SELECT status, source"))
      statement.first = async () => ({
        status: "approved",
        source: "formula1",
      });
    return statement;
  };
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    calls.push(url);
    return Response.json({ MRData: { RaceTable: { Races: [] } } });
  });
  const result = await fetchRound({ DB }, 2026, 23, "admin");
  assert.ok(result.sessions.every((session) => session.skipped));
  assert.equal(DB.batches.length, 0);
  assert.ok(!calls.some((url) => url.includes("qualifying.json")));
});

test("fallback imports recorded race participants even when roster provenance remains weekly_entry", async (t) => {
  const { DatabaseSync } = await import("node:sqlite");
  const { readFileSync } = await import("node:fs");
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  for (const name of [
    "0001_initial.sql",
    "0002_qualifying_comparisons.sql",
    "0005_result_constructors.sql",
    "0006_round_drivers.sql",
  ]) {
    db.exec(
      readFileSync(new URL(`../migrations/${name}`, import.meta.url), "utf8"),
    );
  }
  db.exec(
    "INSERT INTO f1_rounds(year,round,name,race_date) VALUES(2026,23,'Abu Dhabi Grand Prix','2026-12-06'); INSERT INTO f1_sessions(year,round,session_type,status,source) VALUES(2026,23,'race','approved','jolpica');",
  );
  for (const [index, driver] of fallbackRoster.entries()) {
    db.prepare(
      "INSERT INTO f1_drivers(year,driver_id,permanent_number,given_name,family_name,display_name,constructor_id,constructor_name) VALUES(2026,?,?,?,?,?,?,?)",
    ).run(
      driver.driver_id,
      driver.permanent_number,
      driver.given_name,
      driver.family_name,
      driver.display_name,
      driver.constructor_id,
      driver.constructor_name,
    );
    db.prepare(
      "INSERT INTO f1_round_drivers(year,round,driver_id,source) VALUES(2026,23,?,'weekly_entry')",
    ).run(driver.driver_id);
    db.prepare(
      "INSERT INTO f1_session_results(year,round,session_type,driver_id,position) VALUES(2026,23,'race',?,?)",
    ).run(driver.driver_id, index + 1);
  }
  const DB = {
    prepare(sql) {
      let values = [];
      return {
        bind(...args) {
          values = args;
          return this;
        },
        async first() {
          return db.prepare(sql).get(...values) ?? null;
        },
        async all() {
          return { results: db.prepare(sql).all(...values) };
        },
        async run() {
          return db.prepare(sql).run(...values);
        },
      };
    },
    async batch(statements) {
      db.exec("BEGIN");
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.endsWith("/2026/23.json"))
      return Response.json({ MRData: { RaceTable: { Races: [] } } });
    if (url.startsWith("https://www.formula1.com/"))
      return new Response(
        url.endsWith("/races") ? fallbackIndex : fallbackHtml,
      );
    return new Response("Rate limited", { status: 429 });
  });
  const result = await fetchRound({ DB }, 2026, 23, "admin");
  assert.equal(result.sessions[0].status, "needs_review");
  assert.equal(
    db
      .prepare(
        "SELECT count(*) AS count FROM f1_session_results WHERE session_type='qualifying'",
      )
      .get().count,
    2,
  );
  assert.equal(
    db
      .prepare("SELECT source FROM f1_sessions WHERE session_type='qualifying'")
      .get().source,
    "formula1",
  );
  assert.equal(
    db.prepare("SELECT status FROM f1_sessions WHERE session_type='race'").get()
      .status,
    "approved",
  );
  assert.equal(
    db.prepare("SELECT count(*) AS count FROM f1_weekly_scores").get().count,
    0,
  );
});
