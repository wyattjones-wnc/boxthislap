import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { saveState } from "../src/index.js";
import { newDraft, transition } from "../src/model.js";
import fantasyOffice from "../../fantasy-office/src/index.js";

async function setup(t) {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  sqlite.exec(
    await readFile(
      new URL("../migrations/0001_initial.sql", import.meta.url),
      "utf8",
    ),
  );
  const directory = new URL(
    "../../fantasy-office/migrations/",
    import.meta.url,
  );
  for (const file of (await readdir(directory))
    .filter((file) => file.endsWith(".sql"))
    .sort())
    sqlite.exec(await readFile(new URL(file, directory), "utf8"));
  sqlite.exec(`INSERT INTO fantasy_office_seasons (year) VALUES (2026);
    INSERT INTO fantasy_office_award_types (id,name) VALUES ('award','An award');
    INSERT INTO fantasy_office_award_rules VALUES (2026,'award',2,5);
    INSERT INTO fantasy_office_award_categories VALUES ('category','award','A category');
    INSERT INTO fantasy_office_award_category_rules VALUES (2026,'category','',NULL,10);`);
  const env = {
    DRAFT_ENVIRONMENT: "dev",
    FANTASY_OFFICE_HANDOFF_ENABLED: "true",
    ADMIN_MANAGER_IDS: "6",
    AUTH_SERVICE: {
      async fetch() {
        return Response.json({ ok: true, managerId: "6" });
      },
    },
    DB: {
      prepare(sql) {
        const statement = sqlite.prepare(sql);
        let values = [];
        return {
          bind(...params) {
            values = params;
            return this;
          },
          async first() {
            return statement.get(...values) || null;
          },
          async all() {
            return { results: statement.all(...values) };
          },
          async run() {
            return {
              meta: { changes: Number(statement.run(...values).changes) },
            };
          },
        };
      },
      async batch(statements) {
        sqlite.exec("BEGIN");
        try {
          const results = [];
          for (const statement of statements)
            results.push(await statement.run());
          sqlite.exec("COMMIT");
          return results;
        } catch (error) {
          sqlite.exec("ROLLBACK");
          throw error;
        }
      },
    },
  };
  return { sqlite, env };
}
function apply(state, action, body = {}, actor = "6", admin = true) {
  return transition(
    state,
    action,
    { revision: state.revision, ...body },
    actor,
    admin,
  );
}
function beforeFinal() {
  let state = newDraft(
    {
      league: "fantasy-office",
      year: 2027,
      name: "Fantasy Office 2027",
      rounds: 2,
      participants: [
        { id: "5", name: "Sean" },
        { id: "6", name: "Wyatt" },
      ],
      options: Array.from({ length: 6 }, (_, i) => ({
        id: `movie-${i}`,
        name: `Movie ${i}`,
      })),
    },
    "6",
  );
  state = apply(apply(state, "publish"), "start");
  for (let i = 0; i < 5; i++) state = pick(state);
  state.picks[0].sourceLinks = {
    letterboxd: "https://letterboxd.com/film/verified/",
  };
  return state;
}
function pick(state) {
  return apply(
    state,
    "pick",
    {
      optionId: `movie-${state.picks.length}`,
      requestId: `pick-${state.picks.length}`,
    },
    state.schedule[state.picks.length].managerId,
    false,
  );
}
function insert(sqlite, state) {
  sqlite
    .prepare("INSERT INTO league_drafts_state VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(
      "dev",
      state.id,
      state.league,
      state.year,
      state.status,
      state.revision,
      JSON.stringify(state),
      new Date().toISOString(),
    );
}

test("the last sub atomically prepares the live roster, inherited award rules, and scoring pages", async (t) => {
  const { sqlite, env } = await setup(t);
  const previous = beforeFinal();
  insert(sqlite, previous);
  const next = pick(previous);
  assert.equal(await saveState(env, previous, next), true);
  assert.equal(next.seasonReady.year, 2027);
  assert.equal(
    sqlite
      .prepare(
        "SELECT COUNT(*) AS n FROM fantasy_office_movies WHERE year=2027",
      )
      .get().n,
    6,
  );
  assert.deepEqual(
    sqlite
      .prepare(
        "SELECT draft_number,active,substitute FROM fantasy_office_movies WHERE year=2027 AND manager_name='Sean' ORDER BY substitute,draft_number",
      )
      .all()
      .map((row) => ({ ...row })),
    [
      { draft_number: "D1", active: 1, substitute: 0 },
      { draft_number: "D2", active: 1, substitute: 0 },
      { draft_number: "Sub", active: 0, substitute: 1 },
    ],
  );
  assert.equal(
    sqlite
      .prepare(
        "SELECT COUNT(*) AS n FROM fantasy_office_award_rules WHERE year=2027",
      )
      .get().n,
    1,
  );
  assert.equal(
    sqlite
      .prepare(
        "SELECT winner_points FROM fantasy_office_award_category_rules WHERE year=2027",
      )
      .get().winner_points,
    10,
  );
  assert.equal(
    sqlite
      .prepare(
        "SELECT COUNT(*) AS n FROM fantasy_office_award_entries WHERE year=2027",
      )
      .get().n,
    0,
  );
  assert.equal(
    sqlite
      .prepare(
        "SELECT nomination_points FROM fantasy_office_award_rules WHERE year=2026",
      )
      .get().nomination_points,
    2,
  );
  const response = await fantasyOffice.fetch(
    new Request("https://office.test/api/seasons/2027"),
    env,
  );
  assert.equal(response.status, 200);
  const season = await response.json();
  assert.equal(season.movies.length, 6);
  assert.equal(season.draft.length, 2);
  assert.equal(season.standings.length, 2);
  assert.equal(season.provisional, true);
  assert.equal(season.season.status, "active");
  assert.deepEqual(
    season.draft[0].picks.map((p) => p.pick),
    ["D1", "D2", "Sub"],
  );
  const movie = season.movies.find(
    (movie) => movie.manager === "Sean" && !movie.substitute,
  );
  const edit = await fantasyOffice.fetch(
    new Request(
      `https://office.test/api/admin/seasons/2027/movies/${movie.id}`,
      {
        method: "PUT",
        headers: {
          Authorization: "Bearer admin",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ active: false }),
      },
    ),
    env,
  );
  assert.equal(edit.status, 200);
  const updated = await (
    await fantasyOffice.fetch(
      new Request("https://office.test/api/seasons/2027"),
      env,
    )
  ).json();
  assert.equal(
    updated.movies.find((movie) => movie.manager === "Sean" && movie.substitute)
      .active,
    true,
  );
  assert.equal(
    apply(
      next,
      "pick",
      { optionId: "movie-5", requestId: "pick-5" },
      "6",
      false,
    ),
    next,
  );
  assert.equal(apply(next, "prepare-season"), next);
  assert.throws(
    () => apply(next, "undo", { reason: "Change roster" }),
    /league settings/,
  );
});

test("a failed roster insert rolls back completion and leaves the final turn available", async (t) => {
  const { sqlite, env } = await setup(t);
  const previous = beforeFinal();
  insert(sqlite, previous);
  sqlite.exec(
    "CREATE TRIGGER fail_roster BEFORE INSERT ON fantasy_office_movies WHEN NEW.year=2027 BEGIN SELECT RAISE(ABORT,'simulated failure'); END;",
  );
  await assert.rejects(
    saveState(env, previous, pick(previous)),
    /simulated failure/,
  );
  assert.equal(
    sqlite.prepare("SELECT status FROM league_drafts_state").get().status,
    "active",
  );
  assert.equal(
    sqlite
      .prepare(
        "SELECT COUNT(*) AS n FROM fantasy_office_seasons WHERE year=2027",
      )
      .get().n,
    0,
  );
});

test("a stale writer creates no roster and an existing league is never overwritten", async (t) => {
  const { sqlite, env } = await setup(t);
  const previous = beforeFinal();
  insert(sqlite, previous);
  const newer = apply(
    previous,
    "preferences",
    { enabled: true, push: false },
    "5",
    false,
  );
  assert.equal(await saveState(env, previous, newer), true);
  assert.equal(await saveState(env, previous, pick(previous)), false);
  assert.equal(
    sqlite
      .prepare(
        "SELECT COUNT(*) AS n FROM fantasy_office_seasons WHERE year=2027",
      )
      .get().n,
    0,
  );
  sqlite.exec(
    "INSERT INTO fantasy_office_seasons (year,imported_from) VALUES (2027,'another-draft')",
  );
  await assert.rejects(
    saveState(env, newer, pick(newer)),
    /already has a roster/,
  );
  assert.equal(
    sqlite
      .prepare(
        "SELECT imported_from FROM fantasy_office_seasons WHERE year=2027",
      )
      .get().imported_from,
    "another-draft",
  );
});

test("an administrator can prepare an older completed draft without re-drafting", async (t) => {
  const { sqlite, env } = await setup(t);
  const completed = pick(beforeFinal());
  insert(sqlite, completed);
  assert.throws(
    () => apply(completed, "prepare-season", {}, "5", false),
    /Administrator/,
  );
  const next = apply(completed, "prepare-season");
  assert.equal(await saveState(env, completed, next), true);
  assert.equal(next.picks.length, completed.picks.length);
  assert.equal(
    sqlite
      .prepare(
        "SELECT COUNT(*) AS n FROM fantasy_office_movies WHERE year=2027",
      )
      .get().n,
    6,
  );
});

test("the maximum configured roster is inserted in one bounded batch and D24 sorts before Sub", async (t) => {
  const { sqlite, env } = await setup(t);
  let state = newDraft(
    {
      league: "fantasy-office",
      year: 2027,
      name: "Maximum roster",
      rounds: 24,
      participants: Array.from({ length: 16 }, (_, i) => ({
        id: String(i + 1),
        name: `Manager ${i + 1}`,
      })),
      options: [],
    },
    "6",
  );
  state = apply(apply(state, "publish"), "start");
  state.picks = state.schedule.slice(0, -1).map((turn) => ({
    ...turn,
    optionId: `custom-${turn.number}`,
    optionName: `Movie ${turn.number}`,
    requestId: `pick-${turn.number}`,
    at: new Date().toISOString(),
  }));
  insert(sqlite, state);
  const next = apply(
    state,
    "pick",
    { optionName: "Final sub", requestId: "last" },
    state.schedule.at(-1).managerId,
    false,
  );
  assert.equal(await saveState(env, state, next), true);
  assert.equal(
    sqlite
      .prepare(
        "SELECT COUNT(*) AS n FROM fantasy_office_movies WHERE year=2027",
      )
      .get().n,
    400,
  );
  const response = await fantasyOffice.fetch(
    new Request("https://office.test/api/seasons/2027"),
    env,
  );
  const season = await response.json();
  assert.deepEqual(
    season.draft[0].picks.slice(-3).map((pick) => pick.pick),
    ["D23", "D24", "Sub"],
  );
});
