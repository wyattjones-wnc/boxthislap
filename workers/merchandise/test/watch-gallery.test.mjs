import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { getWatchGallery, parseWatchGallery } from "../src/watch-gallery.js";
const main = "https://cdn.thewatchpages.com/media/watch.jpg";
const side = "https://cdn.thewatchpages.com/media/watch-side.jpg";
const markup = (images) =>
  `<script>self.__next_f.push(${JSON.stringify([1, `12:${JSON.stringify(["$", "gallery", null, { images: images.map((url) => ({ url })), watchName: "Example" }])}`])})</script>`;
const htmlResponse = (html) =>
  new Response(html, { headers: { "Content-Type": "text/html" } });

test("extracts ordered gallery photos, excluding other page images and unsafe hosts", () => {
  const html = `<img src="https://cdn.thewatchpages.com/editorial.jpg">${markup([main, side, main, "https://twp.test/watch.jpg", "http://cdn.thewatchpages.com/watch.jpg", "https://attacker.test/photo.jpg"])} related`;
  assert.deepEqual(parseWatchGallery(html), [main, side]);
});
test("rejects missing and changed source markup instead of silently caching a partial gallery", () => {
  assert.throws(() => parseWatchGallery('<img src="watch.jpg">'), {
    status: 502,
  });
  assert.throws(() => parseWatchGallery(markup([])), { status: 502 });
});
test("fetches from fixed source, caches gallery, and uses cached metadata on repeat", async () => {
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
    assert.equal(url, "https://www.thewatchpages.com/watches/example-watch");
    assert.equal(options.redirect, "manual");
    assert.equal(options.headers.Authorization, undefined);
    return htmlResponse(markup([main, side]));
  };
  assert.deepEqual(await getWatchGallery("example-watch", { cache, fetcher }), {
    images: [main, side],
  });
  assert.deepEqual(await getWatchGallery("example-watch", { cache, fetcher }), {
    images: [main, side],
  });
  assert.equal(calls, 1);
  assert.match(stored.headers.get("cache-control"), /86400/);
});
test("does not accept URLs, traversal, or catalog slugs", async () => {
  for (const slug of [
    "..",
    "a/b",
    "https://example.com",
    "%2e%2e",
    "all",
    "a".repeat(241),
  ]) {
    await assert.rejects(
      getWatchGallery(slug, {
        fetcher: () => {
          throw new Error("Must not fetch");
        },
      }),
      { status: 400 },
    );
  }
});
test("bounds response size and does not cache source errors", async () => {
  let writes = 0;
  const cache = {
    match: async () => null,
    put: async () => {
      writes++;
    },
  };
  await assert.rejects(
    getWatchGallery("example", {
      cache,
      fetcher: async () => htmlResponse("x".repeat(2 * 1024 * 1024 + 1)),
    }),
    { status: 502 },
  );
  await assert.rejects(
    getWatchGallery("example", {
      cache,
      fetcher: async () => new Response("Unavailable", { status: 503 }),
    }),
    { status: 502 },
  );
  assert.equal(writes, 0);
});
test("gallery route requires admin authentication before contacting the source", async () => {
  for (const managerId of [null, "7"]) {
    const response = await worker.fetch(
      new Request("https://test/api/watches/gallery/example", {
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

test("rejects redirects without fetching their target or caching the response", async () => {
  let calls = 0,
    writes = 0;
  await assert.rejects(
    getWatchGallery("example", {
      cache: {
        match: async () => null,
        put: async () => {
          writes++;
        },
      },
      fetcher: async (url, options) => {
        calls++;
        assert.equal(options.redirect, "manual");
        assert.equal(url, "https://www.thewatchpages.com/watches/example");
        return new Response(null, {
          status: 302,
          headers: { Location: "https://other.example/photo" },
        });
      },
    }),
    { status: 502 },
  );
  assert.equal(calls, 1);
  assert.equal(writes, 0);
});
