import assert from "node:assert/strict";
import test from "node:test";
import { movieIdentity, resolveMovie } from "../src/movie-search.js";
test("movie identity rejects malformed/adult identities and unsafe image paths", () => {
  assert.equal(movieIdentity({ id: 0, title: "Invalid" }), null);
  assert.equal(movieIdentity({ id: 1, title: "Adult", adult: true }), null);
  assert.equal(
    movieIdentity({
      id: 1,
      title: "Film",
      poster_path: "https://evil.test/poster.jpg",
    }).posterPath,
    "",
  );
});
test("selected identities are resolved from TMDB and require the selected year unless broadened", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ id: 12, title: "Older Movie", release_date: "2025-01-01" }),
  );
  const env = { TMDB_READ_ACCESS_TOKEN: "test" };
  await assert.rejects(
    () => resolveMovie(env, 12, 2026),
    (error) => error.status === 400,
  );
  assert.equal((await resolveMovie(env, 12, 2026, true)).title, "Older Movie");
  await assert.rejects(
    () => resolveMovie(env, "12", 2026),
    (error) => error.status === 400,
  );
});
