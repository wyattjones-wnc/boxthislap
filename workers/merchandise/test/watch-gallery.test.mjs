import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { getWatchGallery } from "../src/watch-gallery.js";
import {
  galleryShard,
  galleryImages,
} from "../../../modules/watchGalleryCatalog.mjs";
const main = "https://cdn.thewatchpages.com/media/watch.jpg";
const side = "https://cdn.thewatchpages.com/media/watch-side.jpg";
const catalog = (slug = "example-watch", images = [main, side]) => ({
  schema: 1,
  images: {
    [slug]: images,
    unrelated: ["https://cdn.thewatchpages.com/unrelated.jpg"],
  },
});
test("gallery images preserve source order and reject unsafe/legacy image hosts", () => {
  assert.deepEqual(
    galleryImages([
      main,
      side,
      main,
      "https://twp.test/image.jpg",
      "http://cdn.thewatchpages.com/image.jpg",
      "https://other.test/image.jpg",
      null,
    ]),
    [main, side],
  );
});
test("fetches published metadata, caches the shard, and returns only the selected watch", async () => {
  let calls = 0,
    stored;
  const cache = {
    match: async () => stored?.clone(),
    put: async (_, value) => {
      stored = value;
    },
  };
  const fetcher = async (url, options) => {
    calls++;
    assert.equal(
      url,
      `https://wyattjones-wnc.github.io/boxthislap/dev/data/watch-galleries/${galleryShard("example-watch")}.json`,
    );
    assert.equal(options.redirect, "manual");
    assert.equal(options.headers.Authorization, undefined);
    return Response.json(catalog());
  };
  for (let i = 0; i < 2; i++)
    assert.deepEqual(
      await getWatchGallery("example-watch", { cache, fetcher }),
      { images: [main, side] },
    );
  assert.equal(calls, 1);
  assert.match(stored.headers.get("cache-control"), /86400/);
});
test("invalid slugs cannot select arbitrary source URLs", async () => {
  for (const slug of [
    "..",
    "a/b",
    "https://other.test",
    "%2e%2e",
    "all",
    "a".repeat(241),
  ])
    await assert.rejects(
      getWatchGallery(slug, {
        fetcher: () => {
          throw new Error("Must not fetch");
        },
      }),
      { status: 400 },
    );
});
test("rejects redirects, missing metadata, malformed JSON, and oversized responses without caching them", async () => {
  let writes = 0;
  const cache = {
    match: async () => null,
    put: async () => {
      writes++;
    },
  };
  const responses = [
    new Response(null, {
      status: 302,
      headers: { Location: "https://other.test" },
    }),
    new Response("unavailable", { status: 503 }),
    Response.json({ schema: 1, images: {} }),
    new Response("not json", {
      headers: { "Content-Type": "application/json" },
    }),
    new Response("x".repeat(1024 * 1024 + 1), {
      headers: { "Content-Type": "application/json" },
    }),
  ];
  for (const response of responses)
    await assert.rejects(
      getWatchGallery("example-watch", {
        cache,
        fetcher: async () => response,
      }),
      { status: 502 },
    );
  assert.equal(writes, 0);
});
test("refreshes a cached shard that does not yet contain a newly imported watch", async () => {
  let calls = 0;
  const result = await getWatchGallery("new-watch", {
    cache: {
      match: async () => Response.json(catalog("older-watch")),
      put: async () => {},
    },
    fetcher: async () => {
      calls++;
      return Response.json(catalog("new-watch"));
    },
  });
  assert.deepEqual(result, { images: [main, side] });
  assert.equal(calls, 1);
});
test("single-photo watches and source entries without usable photos remain valid catalog entries", async () => {
  for (const images of [[main], []])
    assert.deepEqual(
      await getWatchGallery("example-watch", {
        cache: null,
        fetcher: async () => Response.json(catalog("example-watch", images)),
      }),
      { images },
    );
});
test("gallery route requires admin authorization before any catalog request", async () => {
  for (const managerId of [null, "7"]) {
    const response = await worker.fetch(
      new Request("https://test/api/watches/gallery/example-watch", {
        headers: managerId ? { Authorization: "Bearer test" } : {},
      }),
      {
        ADMIN_MANAGER_IDS: "6",
        MANAGER_AUTH: {
          fetch: async () => Response.json({ ok: true, managerId }),
        },
      },
    );
    assert.equal(response.status, managerId ? 403 : 401);
  }
});
