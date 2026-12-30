import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import worker, { scheduledSeason } from "../src/index.js";
async function setup(t) {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  const directory = new URL("../migrations/", import.meta.url);
  for (const file of (await readdir(directory))
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    sqlite.exec(await readFile(new URL(file, directory), "utf8"));
  }
  sqlite.exec(`INSERT INTO fantasy_office_seasons (year) VALUES (2026);
    INSERT INTO fantasy_office_movies (id, year, manager_name, draft_number, title, letterboxd_url, rotten_tomatoes_url)
    VALUES ('movie-1', 2026, 'Manager', 'D1', 'Movie One', 'https://letterboxd.com/film/movie-one/', 'https://www.rottentomatoes.com/m/movie_one');
    INSERT INTO fantasy_office_metrics (movie_id, metric, automatic_value, status, last_success_at)
    VALUES ('movie-1', 'domestic_gross', 100000000, 'error', '2026-01-01'),
    ('movie-1', 'number_one_weekends', 2, 'error', '2026-01-01'),
    ('movie-1', 'letterboxd_rating', 4, 'healthy', '2026-01-01'),
    ('movie-1', 'tomatometer', 80, 'healthy', '2026-01-01');`);
  const env = {
    ADMIN_MANAGER_IDS: "6",
    SYNC_SECRET: "sync-test",
    AUTH_SERVICE: {
      async fetch() {
        return Response.json({ ok: true, managerId: "6" });
      },
    },
    DB: {
      prepare(sql) {
        const statement = sqlite.prepare(sql);
        let params = [];
        return {
          bind(...values) {
            params = values;
            return this;
          },
          async first() {
            return statement.get(...params) ?? null;
          },
          async all() {
            return { results: statement.all(...params) };
          },
          async run() {
            const result = statement.run(...params);
            return { meta: { changes: result.changes } };
          },
        };
      },
    },
  };
  async function request(path, method = "GET", body) {
    const response = await worker.fetch(
      new Request(`https://example.test${path}`, {
        method,
        headers: {
          Authorization: "Bearer sync-test",
          "Content-Type": "application/json",
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
      env,
    );
    const value = await response.json();
    assert.equal(response.status, 200, JSON.stringify(value));
    return value;
  }
  return { sqlite, env, request };
}

test("undrafted movies share scoring sources but never enter drafts or standings", async (t) => {
  const { sqlite, request } = await setup(t);
  const before = await request("/api/seasons/2026");
  const added = await request(
    "/api/admin/seasons/2026/undrafted-movies",
    "POST",
    { title: "Comparison Movie" },
  );
  const id = added.movie.id;
  sqlite
    .prepare(
      "INSERT INTO fantasy_office_metrics (movie_id, metric, automatic_value) VALUES (?, 'domestic_gross', 100000000), (?, 'letterboxd_rating', 4), (?, 'tomatometer', 80)",
    )
    .run(id, id, id);
  await request(`/api/admin/seasons/2026/movies/${id}`, "PUT", {
    awardPoints: 25,
  });
  const list = await request("/api/seasons/2026/undrafted-movies");
  assert.equal(list.movies.length, 1);
  assert.equal(list.movies[0].undrafted, true);
  assert.equal(list.movies[0].score.awardPoints, 25);
  assert.equal(list.movies[0].score.points, 970);
  assert.equal(list.movies[0].health, undefined);
  const admin = await request("/api/admin/seasons/2026/undrafted-movies");
  assert.ok(admin.movies[0].health);
  const sync = await request("/api/sync/seasons/2026/config");
  assert.ok(sync.movies.some((m) => m.id === id));
  const after = await request("/api/seasons/2026");
  assert.deepEqual(after.standings, before.standings);
  assert.deepEqual(after.draft, before.draft);
  assert.equal(
    after.movies.some((m) => m.id === id),
    false,
  );
  assert.equal(after.comparisonMovies, undefined);
});

test("past-year comparison collection excludes archived draft movies", async (t) => {
  const { sqlite, request } = await setup(t);
  const before = await request("/api/seasons/2025");
  const added = await request(
    "/api/admin/seasons/2025/undrafted-movies",
    "POST",
    { title: "Past Comparison", nonTheatrical: true },
  );
  const config = await request("/api/sync/seasons/2025/config");
  assert.deepEqual(
    config.movies.map((m) => m.id),
    [added.movie.id],
  );
  const after = await request("/api/seasons/2025");
  assert.deepEqual(after.standings, before.standings);
  assert.deepEqual(after.draft, before.draft);
  const years = new Set(
    [0, 6, 12].map((hour) =>
      scheduledSeason(
        [2025, 2026, 2027],
        new Date(`2027-01-01T${String(hour).padStart(2, "0")}:00:00Z`),
      ),
    ),
  );
  assert.deepEqual(years, new Set([2025, 2026, 2027]));
  sqlite.exec(
    "UPDATE fantasy_office_seasons SET status = 'complete' WHERE year = 2026",
  );
  const completed = await request("/api/sync/seasons/2026/config");
  assert.equal(completed.movies.length, 0);
});

test("creation requires admin, rejects invalid additions and accepts more than 50 comparisons", async (t) => {
  const { env, sqlite, request } = await setup(t);
  const call = (year, body, auth = true) =>
    worker.fetch(
      new Request(
        `https://example.test/api/admin/seasons/${year}/undrafted-movies`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(auth ? { Authorization: "Bearer sync-test" } : {}),
          },
          body: JSON.stringify(body),
        },
      ),
      env,
    );
  assert.equal((await call(2026, { title: "Private" }, false)).status, 401);
  assert.equal((await call(2026, { title: "" })).status, 400);
  assert.equal((await call(2026, { title: " movie one " })).status, 409);
  assert.equal((await call(2028, { title: "Future" })).status, 404);
  await request("/api/admin/seasons/2026/undrafted-movies", "POST", {
    title: "New Movie",
  });
  assert.equal((await call(2026, { title: " NEW MOVIE " })).status, 409);
  const insert = sqlite.prepare(
    "INSERT INTO fantasy_office_movies (id,year,manager_name,draft_number,title,undrafted) VALUES (?,2026,'',?,?,1)",
  );
  for (let i = 0; i < 49; i++) insert.run(`u${i}`, `u${i}`, `Undrafted ${i}`);
  const before = await request("/api/seasons/2026");
  assert.equal((await call(2026, { title: "Comparison 51" })).status, 200);
  assert.equal((await call(2026, { title: "Comparison 52" })).status, 200);
  assert.equal((await call(2026, { title: " comparison 51 " })).status, 409);
  const comparisons = await request("/api/seasons/2026/undrafted-movies");
  assert.equal(comparisons.movies.length, 52);
  const after = await request("/api/seasons/2026");
  assert.deepEqual(after.standings, before.standings);
  assert.deepEqual(after.draft, before.draft);
});

test("year-scoped TMDB search and server-verified identity keep comparisons distinct", async (t) => {
  const { env, request, sqlite } = await setup(t);
  env.TMDB_READ_ACCESS_TOKEN = "tmdb-test";
  const calls = [];
  const film = {
    id: 42,
    title: "Canonical Title",
    release_date: "2026-05-01",
    poster_path: "/poster.jpg",
    adult: false,
  };
  t.mock.method(globalThis, "fetch", async (url) => {
    calls.push(new URL(url));
    return Response.json(
      String(url).includes("/search/movie")
        ? {
            results: [
              film,
              { ...film, id: 43, release_date: "2025-05-01" },
              { ...film, id: 44, adult: true },
            ],
          }
        : film,
    );
  });
  const scoped = await request("/api/admin/seasons/2026/movie-search?q=Canon");
  assert.deepEqual(
    scoped.movies.map((m) => m.tmdbId),
    [42],
  );
  assert.equal(calls[0].searchParams.get("primary_release_year"), "2026");
  assert.equal(calls[0].searchParams.get("include_adult"), "false");
  const broad = await request(
    "/api/admin/seasons/2026/movie-search?q=Canon&allYears=1",
  );
  assert.deepEqual(
    broad.movies.map((m) => m.tmdbId),
    [42, 43],
  );
  assert.equal(calls[1].searchParams.has("primary_release_year"), false);
  const added = await request(
    "/api/admin/seasons/2026/undrafted-movies",
    "POST",
    { tmdbId: 42, title: "Forged Title" },
  );
  const saved = sqlite
    .prepare(
      "SELECT tmdb_id,title,movie_identity_json FROM fantasy_office_movies WHERE id = ?",
    )
    .get(added.movie.id);
  assert.equal(saved.title, "Canonical Title");
  assert.equal(saved.tmdb_id, 42);
  assert.equal(JSON.parse(saved.movie_identity_json).releaseDate, "2026-05-01");
  const sync = await request("/api/sync/seasons/2026/config");
  assert.equal(
    sync.movies.find((m) => m.id === added.movie.id).releaseDate,
    "2026-05-01",
  );
  const short = await request("/api/admin/seasons/2026/movie-search?q=C");
  assert.deepEqual(short.movies, []);
  assert.equal(calls.length, 3);
});
