import assert from "node:assert/strict";
import test from "node:test";
import { readFile, readdir } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import worker from "../src/index.js";
import {
  parseAwardCatalogCsv,
  planAwardCatalogImport,
} from "../../../modules/fantasyOfficeAwardCatalog.js";

async function setup(t) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  t.after(() => sqlite.close());
  const directory = new URL("../migrations/", import.meta.url);
  for (const file of (await readdir(directory))
    .filter((name) => name.endsWith(".sql"))
    .sort())
    sqlite.exec(await readFile(new URL(file, directory), "utf8"));
  sqlite.exec(`INSERT INTO fantasy_office_seasons (year) VALUES (2026), (2027);
    INSERT INTO fantasy_office_movies (id, year, manager_name, draft_number, title, award_points) VALUES ('movie-1', 2026, 'Manager', 'D1', 'Alpha', 3), ('movie-2', 2027, 'Manager', 'D1', 'Beta', 0);`);
  const env = {
    ADMIN_MANAGER_IDS: "6",
    AUTH_SERVICE: {
      async fetch(request) {
        const token = (await request.json()).accessToken;
        return Response.json(
          token === "admin" ? { ok: true, managerId: "6" } : { ok: false },
          {
            status: token === "admin" ? 200 : 401,
          },
        );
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
            return statement.run(...params);
          },
        };
      },
      async batch(statements) {
        sqlite.exec("BEGIN");
        try {
          const result = [];
          for (const statement of statements)
            result.push(await statement.run());
          sqlite.exec("COMMIT");
          return result;
        } catch (error) {
          sqlite.exec("ROLLBACK");
          throw error;
        }
      },
    },
  };
  async function request(
    path,
    method = "GET",
    body,
    token = "admin",
    status = 200,
  ) {
    const response = await worker.fetch(
      new Request(`https://example.test/api/${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
      env,
    );
    const value = await response.json();
    assert.equal(response.status, status, JSON.stringify(value));
    return value;
  }
  return { request, sqlite };
}

test("nominations, winners, renames, scoring edits, and deletion retain identity and update standings", async (t) => {
  const { request, sqlite } = await setup(t);
  const award = await request("admin/seasons/2026/award-types", "POST", {
    name: "Academy Awards",
    nominationPoints: 5,
    winnerPoints: 25,
  });
  const body = {
    movieId: "movie-1",
    awardId: award.id,
    category: "Best picture",
    nominee: "",
    winner: false,
  };
  const entry = await request("admin/seasons/2026/award-entries", "POST", body);
  let season = await request("seasons/2026");
  assert.equal(season.movies[0].awardPoints, 8);
  assert.equal(season.movies[0].manualAwardPoints, 3);
  assert.equal(season.standings[0].awardPoints, 8);
  await request(`admin/seasons/2026/award-entries/${entry.id}`, "PUT", {
    ...body,
    winner: true,
  });
  season = await request("seasons/2026");
  assert.equal(season.standings[0].awardPoints, 28);
  await request(`admin/seasons/2026/award-types/${award.id}`, "PUT", {
    name: "Oscars",
    nominationPoints: 10,
    winnerPoints: 30,
  });
  const awards = await request("seasons/2026/awards");
  assert.equal(awards.catalog[0].id, award.id);
  assert.equal(awards.catalog[0].name, "Oscars");
  assert.equal(awards.entries[0].id, entry.id);
  assert.equal(awards.entries[0].points, 30);
  await request(`admin/seasons/2026/award-entries/${entry.id}`, "PUT", {
    ...body,
    winner: false,
    category: "Best director",
    nominee: "Director",
  });
  assert.equal((await request("seasons/2026/awards")).entries[0].points, 10);
  await request(`admin/seasons/2026/award-entries/${entry.id}`, "DELETE");
  assert.equal((await request("seasons/2026")).movies[0].awardPoints, 3);
  assert.ok(
    sqlite
      .prepare(
        "SELECT COUNT(*) AS count FROM fantasy_office_audit_log WHERE year = 2026",
      )
      .get().count >= 6,
  );
});

test("year scoping, validation, duplicate protection, and administrator authentication", async (t) => {
  const { request } = await setup(t);
  const rule = { name: "Festival", nominationPoints: 5, winnerPoints: 20 };
  await request("admin/seasons/2026/award-types", "POST", rule, "", 401);
  await request(
    "admin/seasons/2026/award-types",
    "POST",
    { ...rule, winnerPoints: -1 },
    "admin",
    400,
  );
  const award = await request("admin/seasons/2026/award-types", "POST", rule);
  await request(
    "admin/seasons/2026/award-types",
    "POST",
    { ...rule, name: "festival" },
    "admin",
    409,
  );
  const body = {
    movieId: "movie-1",
    awardId: award.id,
    category: "Acting",
    nominee: "First Actor",
    winner: false,
  };
  const entry = await request("admin/seasons/2026/award-entries", "POST", body);
  await request("admin/seasons/2026/award-entries", "POST", body, "admin", 409);
  await request("admin/seasons/2026/award-entries", "POST", {
    ...body,
    nominee: "Second Actor",
  });
  await request(
    "admin/seasons/2026/award-entries",
    "POST",
    { ...body, movieId: "movie-2" },
    "admin",
    400,
  );
  await request(
    "admin/seasons/2027/award-entries",
    "POST",
    { ...body, movieId: "movie-2" },
    "admin",
    400,
  );
  await request(`admin/seasons/2027/award-types/${award.id}`, "PUT", {
    ...rule,
    nominationPoints: 7,
  });
  assert.equal(
    (await request("seasons/2026/awards")).catalog[0].nominationPoints,
    5,
  );
  assert.equal(
    (await request("seasons/2027/awards")).catalog[0].nominationPoints,
    7,
  );
  await request(
    `admin/seasons/2027/award-entries/${entry.id}`,
    "PUT",
    body,
    "admin",
    404,
  );
  await request(
    `admin/seasons/2025/award-types/${award.id}`,
    "PUT",
    rule,
    "admin",
    409,
  );
});

test("CSV preserves immutable IDs and validates every row before importing", () => {
  const csv =
    'Award ID,Award,Nomination Points,Winner Points\r\nabc,"Academy, Renamed",5,25\r\n,New Award,0,10';
  const rows = parseAwardCatalogCsv(csv);
  const plan = planAwardCatalogImport(rows, [{ id: "abc", name: "Old Name" }]);
  assert.equal(plan[0].id, "abc");
  assert.equal(plan[0].name, "Academy, Renamed");
  assert.equal(plan[1].id, "");
  assert.throws(() => planAwardCatalogImport(rows, []), /Unknown Award ID/);
  assert.throws(
    () =>
      parseAwardCatalogCsv("Award,Nomination Points,Winner Points\nTest,,5"),
    /Invalid/,
  );
  assert.throws(
    () =>
      parseAwardCatalogCsv(
        "Award,Nomination Points,Winner Points\nTest,5,25\nTest,5,25",
      ),
    /unique/,
  );
});

test("CORS permits deleting award entries from the site", async () => {
  const response = await worker.fetch(
    new Request(
      "https://example.test/api/admin/seasons/2026/award-entries/entry",
      {
        method: "OPTIONS",
        headers: {
          Origin: "https://wyattjones-wnc.github.io",
          "Access-Control-Request-Method": "DELETE",
        },
      },
    ),
    { ALLOWED_ORIGINS: "https://wyattjones-wnc.github.io" },
  );
  assert.equal(response.status, 204);
  assert.match(response.headers.get("Access-Control-Allow-Methods"), /DELETE/);
});

test("published category import is idempotent, preserves IDs, and scores categories and N/A outcomes", async (t) => {
  const { request, sqlite } = await setup(t);
  const seed = await readFile(
    new URL(
      "../../../data/fantasy-office/awards/import-2026.sql",
      import.meta.url,
    ),
    "utf8",
  );
  sqlite.exec(seed);
  sqlite.exec(seed);
  const data = await request("seasons/2026/awards");
  assert.equal(data.catalog.length, 14);
  assert.equal(data.catalog.flatMap((award) => award.categories).length, 178);
  assert.equal(data.entries.length, 0);
  const oscars = data.catalog.find((award) => award.name === "Oscars");
  const picture = oscars.categories.find(
    (category) => category.name === "Best Picture",
  );
  const song = oscars.categories.find(
    (category) => category.name === "Best Original Song",
  );
  assert.equal(picture.nominationPoints, 50);
  assert.equal(picture.winnerPoints, 100);
  assert.equal(song.nominationPoints, 15);
  assert.equal(song.winnerPoints, 50);
  const body = {
    movieId: "movie-1",
    awardId: oscars.id,
    categoryId: picture.id,
    category: "Ignored client text",
    nominee: "",
    winner: false,
  };
  const entry = await request("admin/seasons/2026/award-entries", "POST", body);
  assert.equal((await request("seasons/2026")).movies[0].awardPoints, 53);
  assert.equal(
    (await request("seasons/2026/awards")).entries[0].category,
    "Best Picture",
  );
  await request(`admin/seasons/2026/award-entries/${entry.id}`, "PUT", {
    ...body,
    winner: true,
  });
  assert.equal((await request("seasons/2026")).movies[0].awardPoints, 103);
  const nyfcc = data.catalog.find((award) => award.name === "NYFCC Awards");
  const nyfilm = nyfcc.categories.find(
    (category) => category.name === "Best Film",
  );
  assert.equal(nyfilm.nominationPoints, null);
  await request(
    "admin/seasons/2026/award-entries",
    "POST",
    { ...body, awardId: nyfcc.id, categoryId: nyfilm.id },
    "admin",
    400,
  );
  await request("admin/seasons/2026/award-entries", "POST", {
    ...body,
    awardId: nyfcc.id,
    categoryId: nyfilm.id,
    winner: true,
  });
  await request(
    "admin/seasons/2026/award-entries",
    "POST",
    { ...body, categoryId: nyfilm.id },
    "admin",
    400,
  );
  await request(
    "admin/seasons/2026/award-entries",
    "POST",
    { ...body, categoryId: undefined },
    "admin",
    400,
  );
  // A category rename retains the linked entry and prevents duplicate nominations.
  sqlite
    .prepare("UPDATE fantasy_office_award_categories SET name = ? WHERE id = ?")
    .run("Picture renamed", picture.id);
  assert.equal(
    (await request("seasons/2026/awards")).entries.find(
      (row) => row.id === entry.id,
    ).category,
    "Picture renamed",
  );
  await request("admin/seasons/2026/award-entries", "POST", body, "admin", 409);
  const future = await request("seasons/2027/awards");
  assert.ok(future.catalog.every((award) => !award.categories.length));
  assert.equal((await request("seasons/2025")).standings[0].points, 12663);
});

test("published rules normalize duplicates, retain IDs, and reproduce reviewed SQL", async () => {
  const { parseAwardRules, buildAwardImportSql } =
    await import("../../../scripts/build-fantasy-office-awards.mjs");
  const directory = new URL(
    "../../../data/fantasy-office/awards/",
    import.meta.url,
  );
  const csv = await readFile(new URL("rules.csv", directory), "utf8");
  const { catalog } = JSON.parse(
    await readFile(new URL("catalog.json", directory), "utf8"),
  );
  const parsed = parseAwardRules(csv, catalog);
  assert.deepEqual(parsed, catalog);
  assert.equal(
    buildAwardImportSql(parsed, 2026),
    await readFile(new URL("import-2026.sql", directory), "utf8"),
  );
  assert.throws(
    () => parseAwardRules("Award,Category,Class"),
    /No award rules/,
  );
});

test("category CSV export preserves rules and cannot be accidentally flattened", async () => {
  const { exportAwardCatalogCsv } =
    await import("../../../modules/fantasyOfficeAwardCatalog.js");
  const { catalog } = JSON.parse(
    await readFile(
      new URL(
        "../../../data/fantasy-office/awards/catalog.json",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  const csv = exportAwardCatalogCsv(catalog);
  assert.match(csv, /Category ID/);
  assert.match(csv, /Best Picture/);
  assert.match(csv, /N\/A/);
  assert.throws(() => parseAwardCatalogCsv(csv), /cannot be flattened/);
});

test("award settings edit stable category identities and season-specific points with administrator protection", async (t) => {
  const { request, sqlite } = await setup(t);
  const organization = await request("admin/seasons/2026/award-types", "POST", {
    name: "Organization",
    nominationPoints: 0,
    winnerPoints: 0,
  });
  const rule = {
    awardId: organization.id,
    name: "Best Picture",
    nominationPoints: 50,
    winnerPoints: 100,
  };
  await request("admin/seasons/2026/award-categories", "POST", rule, "", 401);
  const category = await request(
    "admin/seasons/2026/award-categories",
    "POST",
    rule,
  );
  const entry = await request("admin/seasons/2026/award-entries", "POST", {
    movieId: "movie-1",
    awardId: organization.id,
    categoryId: category.id,
    winner: false,
    nominee: "",
  });
  await request(`admin/seasons/2026/award-categories/${category.id}`, "PUT", {
    ...rule,
    name: "Renamed Picture",
    nominationPoints: 60,
    winnerPoints: 120,
  });
  const data = await request("seasons/2026/awards");
  assert.equal(data.catalog[0].categories[0].id, category.id);
  assert.equal(data.entries[0].id, entry.id);
  assert.equal(data.entries[0].category, "Renamed Picture");
  assert.equal(data.entries[0].points, 60);
  await request(
    `admin/seasons/2026/award-categories/${category.id}`,
    "PUT",
    { ...rule, nominationPoints: null },
    "admin",
    409,
  );
  await request(
    "admin/seasons/2026/award-categories",
    "POST",
    { ...rule, name: "renamed picture" },
    "admin",
    409,
  );
  await request(
    "admin/seasons/2026/award-categories",
    "POST",
    { ...rule, nominationPoints: null, winnerPoints: null },
    "admin",
    400,
  );
  await request(
    `admin/seasons/2025/award-categories/${category.id}`,
    "PUT",
    rule,
    "admin",
    409,
  );
  await request(`admin/seasons/2027/award-types/${organization.id}`, "PUT", {
    name: "Organization",
    nominationPoints: 0,
    winnerPoints: 0,
  });
  await request(`admin/seasons/2027/award-categories/${category.id}`, "PUT", {
    ...rule,
    nominationPoints: 10,
  });
  assert.equal((await request("seasons/2026/awards")).entries[0].points, 60);
  assert.equal(
    (await request("seasons/2027/awards")).catalog[0].categories[0]
      .nominationPoints,
    10,
  );
  assert.ok(
    sqlite
      .prepare(
        "SELECT COUNT(*) AS count FROM fantasy_office_audit_log WHERE action = 'save_award_category'",
      )
      .get().count >= 3,
  );
});

test("normalizes nomination duplicates and keeps different nominees and years separate", async (t) => {
  const { request, sqlite } = await setup(t);
  const org = await request("admin/seasons/2026/award-types", "POST", {
    name: "Festival",
    nominationPoints: 5,
    winnerPoints: 25,
  });
  const body = {
    movieId: "movie-1",
    awardId: org.id,
    category: "Supporting",
    nominee: "Actor One",
    winner: false,
  };
  const first = await request("admin/seasons/2026/award-entries", "POST", body);
  await request(
    "admin/seasons/2026/award-entries",
    "POST",
    { ...body, nominee: " actor   ONE ", winner: true },
    "admin",
    409,
  );
  await request("admin/seasons/2026/award-entries", "POST", {
    ...body,
    nominee: "Actor Two",
  });
  await request(`admin/seasons/2026/award-entries/${first.id}`, "PUT", {
    ...body,
    winner: true,
  });
  const canonical = sqlite
    .prepare(
      "SELECT category_key, nominee_key FROM fantasy_office_award_entries WHERE id = ?",
    )
    .get(first.id);
  assert.throws(
    () =>
      sqlite
        .prepare(
          "INSERT INTO fantasy_office_award_entries (id, year, movie_id, award_id, category, nominee, category_key, nominee_key) VALUES (?, 2026, ?, ?, ?, ?, ?, ?)",
        )
        .run(
          "racing-duplicate",
          "movie-1",
          org.id,
          "Supporting",
          "ACTOR ONE",
          canonical.category_key,
          canonical.nominee_key,
        ),
    /UNIQUE/,
  );
  await request(`admin/seasons/2027/award-types/${org.id}`, "PUT", {
    name: "Festival",
    nominationPoints: 5,
    winnerPoints: 25,
  });
  await request("admin/seasons/2027/award-entries", "POST", {
    ...body,
    movieId: "movie-2",
  });
  assert.equal((await request("seasons/2026/awards")).entries.length, 2);
  assert.equal((await request("seasons/2027/awards")).entries.length, 1);
});

test("announcement dates are season scoped, audited, editable, and reject duplicates and invalid dates", async (t) => {
  const { request, sqlite } = await setup(t);
  const orgBody = {
    name: "Festival",
    nominationPoints: 5,
    winnerPoints: 25,
    nomineeDate: "2027-01-10",
    winnerDate: "2027-03-07",
  };
  const org = await request("admin/seasons/2026/award-types", "POST", orgBody);
  let data = await request("seasons/2026/awards");
  assert.equal(data.events.length, 2);
  const nominee = data.events.find((event) => event.eventType === "nominee");
  assert.equal(nominee.eventDate, "2027-01-10");
  await request(
    `admin/seasons/2026/award-events/${nominee.id}`,
    "PUT",
    { completed: true },
    "",
    401,
  );
  await request(`admin/seasons/2026/award-events/${nominee.id}`, "PUT", {
    completed: true,
  });
  await request(`admin/seasons/2026/award-types/${org.id}`, "PUT", {
    ...orgBody,
    name: "Renamed Festival",
  });
  assert.equal(
    (await request("seasons/2026/awards")).events.find(
      (event) => event.id === nominee.id,
    ).completed,
    true,
  );
  await request(`admin/seasons/2026/award-types/${org.id}`, "PUT", {
    ...orgBody,
    name: "Renamed Festival",
    nomineeDate: "2027-01-11",
  });
  data = await request("seasons/2026/awards");
  assert.equal(
    data.events.find((event) => event.id === nominee.id).eventDate,
    "2027-01-11",
  );
  assert.equal(
    data.events.find((event) => event.id === nominee.id).completed,
    false,
  );
  await request(
    "admin/seasons/2026/award-events",
    "POST",
    { awardId: org.id, eventType: "nominee", eventDate: "2027-01-11" },
    "admin",
    409,
  );
  await request(
    `admin/seasons/2026/award-events/${nominee.id}`,
    "PUT",
    { eventDate: "2027-02-30" },
    "admin",
    400,
  );
  await request(
    `admin/seasons/2026/award-events/${nominee.id}`,
    "PUT",
    { completed: "yes" },
    "admin",
    400,
  );
  await request(
    `admin/seasons/2026/award-events/${nominee.id}`,
    "PUT",
    { eventType: "winner" },
    "admin",
    400,
  );
  await request(
    `admin/seasons/2027/award-events/${nominee.id}`,
    "PUT",
    { completed: true },
    "admin",
    404,
  );
  await request(
    "admin/seasons/2025/award-events",
    "POST",
    { awardId: org.id, eventType: "winner", eventDate: "2026-01-01" },
    "admin",
    409,
  );
  await request(
    `admin/seasons/2026/award-types/${org.id}`,
    "PUT",
    { ...orgBody, name: "Must not save", winnerDate: "bad" },
    "admin",
    400,
  );
  assert.equal(
    (await request("seasons/2026/awards")).catalog[0].name,
    "Renamed Festival",
  );
  const category = await request(
    "admin/seasons/2026/award-categories",
    "POST",
    {
      awardId: org.id,
      name: "Picture",
      nominationPoints: 5,
      winnerPoints: 25,
      nomineeDate: "2027-01-09",
      winnerDate: "2027-03-06",
    },
  );
  assert.equal(
    (await request("seasons/2026/awards")).events.filter(
      (event) => event.categoryId === category.id,
    ).length,
    2,
  );
  await request(`admin/seasons/2026/award-events/${nominee.id}`, "PUT", {
    eventDate: "",
  });
  await request(
    `admin/seasons/2026/award-events/${nominee.id}`,
    "PUT",
    { completed: true },
    "admin",
    400,
  );
  assert.equal((await request("seasons/2027/awards")).events.length, 0);
  assert.equal((await request("seasons/2026")).movies[0].awardPoints, 3);
  assert.ok(
    sqlite
      .prepare(
        "SELECT COUNT(*) AS count FROM fantasy_office_audit_log WHERE action = 'save_award_announcement'",
      )
      .get().count >= 2,
  );
});

test("undrafted nominations, winners, edits and deletion remain isolated even in locked seasons", async (t) => {
  const { request, sqlite } = await setup(t);
  sqlite.exec(
    "INSERT INTO fantasy_office_movies (id,year,manager_name,draft_number,title,undrafted) VALUES ('comparison',2026,'','comparison','Comparison Film',1)",
  );
  const award = await request("admin/seasons/2026/award-types", "POST", {
    name: "Comparison Award",
    nominationPoints: 5,
    winnerPoints: 25,
  });
  const official = await request("admin/seasons/2026/award-entries", "POST", {
    movieId: "movie-1",
    awardId: award.id,
    category: "Official",
    nominee: "",
    winner: false,
  });
  const before = await request("seasons/2026");
  const body = {
    movieId: "comparison",
    awardId: award.id,
    category: "Picture",
    nominee: "",
    winner: false,
  };
  await request(
    "admin/seasons/2026/award-entries",
    "POST",
    body,
    "invalid",
    401,
  );
  const entry = await request("admin/seasons/2026/award-entries", "POST", body);
  assert.deepEqual(
    (await request("seasons/2026/awards")).entries.map((e) => e.id),
    [official.id],
  );
  assert.deepEqual(
    (await request("seasons/2026/awards?undrafted=1")).entries.map((e) => e.id),
    [entry.id],
  );
  assert.equal(
    (await request("seasons/2026/undrafted-movies")).movies[0].score
      .awardPoints,
    5,
  );
  assert.deepEqual((await request("seasons/2026")).standings, before.standings);
  sqlite.exec(
    "UPDATE fantasy_office_seasons SET status = 'complete' WHERE year = 2026",
  );
  await request(`admin/seasons/2026/award-entries/${entry.id}`, "PUT", {
    ...body,
    winner: true,
  });
  assert.equal(
    (await request("seasons/2026/undrafted-movies")).movies[0].score
      .awardPoints,
    25,
  );
  await request(
    `admin/seasons/2026/award-entries/${entry.id}`,
    "PUT",
    { ...body, movieId: "movie-1" },
    "admin",
    409,
  );
  await request(
    `admin/seasons/2026/award-entries/${official.id}`,
    "PUT",
    body,
    "admin",
    409,
  );
  await request(
    `admin/seasons/2026/award-entries/${official.id}`,
    "DELETE",
    undefined,
    "admin",
    409,
  );
  await request(
    `admin/seasons/2026/award-types/${award.id}`,
    "PUT",
    { name: "Changed", nominationPoints: 1, winnerPoints: 2 },
    "admin",
    409,
  );
  await request(`admin/seasons/2026/award-entries/${entry.id}`, "DELETE");
  assert.equal(
    (await request("seasons/2026/undrafted-movies")).movies[0].score
      .awardPoints,
    0,
  );
  assert.deepEqual((await request("seasons/2026")).standings, before.standings);
});

test("category deletion is admin-only, scoped to the season, and preserves other years and organization dates", async (t) => {
  const { request, sqlite } = await setup(t);
  const award = await request("admin/seasons/2026/award-types", "POST", {
    name: "Delete test",
    nominationPoints: 5,
    winnerPoints: 25,
  });
  const body = {
    awardId: award.id,
    name: "Unused category",
    nominationPoints: 5,
    winnerPoints: 25,
    nomineeDate: "2026-01-01",
    winnerDate: "2026-02-01",
  };
  const category = await request(
    "admin/seasons/2026/award-categories",
    "POST",
    body,
  );
  await request(`admin/seasons/2027/award-types/${award.id}`, "PUT", {
    name: "Delete test",
    nominationPoints: 5,
    winnerPoints: 25,
  });
  await request(`admin/seasons/2027/award-categories/${category.id}`, "PUT", {
    ...body,
    winnerDate: "2027-02-01",
  });
  await request("admin/seasons/2026/award-events", "POST", {
    awardId: award.id,
    eventType: "winner",
    eventDate: "2026-03-01",
  });
  const path = `admin/seasons/2026/award-categories/${category.id}`;
  await request(path, "DELETE", undefined, "", 401);
  assert.equal(
    (await request("seasons/2026/awards")).catalog[0].categories.length,
    1,
  );
  await request(path, "DELETE");
  const after = await request("seasons/2026/awards");
  assert.deepEqual(after.catalog[0].categories, []);
  assert.equal(after.events.length, 1);
  assert.equal(after.events[0].categoryId, null);
  assert.equal(
    (await request("seasons/2027/awards")).catalog[0].categories[0].id,
    category.id,
  );
  assert.ok(
    (await request("seasons/2027/awards")).events.some(
      (event) => event.categoryId === category.id,
    ),
  );
  assert.equal(
    sqlite
      .prepare(
        "SELECT count(*) AS count FROM fantasy_office_audit_log WHERE action = 'delete_award_category'",
      )
      .get().count,
    1,
  );
  await request(path, "DELETE", undefined, "admin", 404);
  const restored = await request(
    "admin/seasons/2026/award-categories",
    "POST",
    { ...body, name: "unused category" },
  );
  assert.equal(restored.id, category.id);
  assert.equal(
    (await request("seasons/2027/awards")).catalog[0].categories[0].name,
    "Unused category",
  );
  await request(
    `admin/seasons/2025/award-categories/${category.id}`,
    "DELETE",
    undefined,
    "admin",
    409,
  );
});

test("categories used by drafted, undrafted or legacy nominations cannot be deleted", async (t) => {
  const { request, sqlite } = await setup(t);
  const award = await request("admin/seasons/2026/award-types", "POST", {
    name: "Used award",
    nominationPoints: 5,
    winnerPoints: 25,
  });
  const category = await request(
    "admin/seasons/2026/award-categories",
    "POST",
    {
      awardId: award.id,
      name: "Picture",
      nominationPoints: 5,
      winnerPoints: 25,
      winnerDate: "2026-02-01",
    },
  );
  const entry = await request("admin/seasons/2026/award-entries", "POST", {
    awardId: award.id,
    movieId: "movie-1",
    categoryId: category.id,
    winner: false,
  });
  const path = `admin/seasons/2026/award-categories/${category.id}`;
  await request(path, "DELETE", undefined, "admin", 409);
  sqlite.exec(
    "UPDATE fantasy_office_movies SET undrafted = 1 WHERE id = 'movie-1'",
  );
  await request(path, "DELETE", undefined, "admin", 409);
  sqlite
    .prepare(
      "UPDATE fantasy_office_award_entries SET category_id = NULL, category = '  PICTURE  ' WHERE id = ?",
    )
    .run(entry.id);
  await request(path, "DELETE", undefined, "admin", 409);
  assert.equal(
    sqlite
      .prepare(
        "SELECT count(*) AS count FROM fantasy_office_audit_log WHERE action = 'delete_award_category'",
      )
      .get().count,
    0,
  );
  assert.equal((await request("seasons/2026/awards")).events.length, 1);
  await request(`admin/seasons/2026/award-entries/${entry.id}`, "DELETE");
  await request(path, "DELETE");
});
