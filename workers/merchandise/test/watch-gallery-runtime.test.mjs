import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

// Exercise the platform's real fetch implementation: Node fetch mocks accept
// redirect modes that workerd rejects before contacting the source.
test("gallery fetch and cache work in the Workers runtime", async () => {
  const source = await readFile(
    new URL("../src/watch-gallery.js", import.meta.url),
    "utf8",
  );
  const images = [
    "https://cdn.thewatchpages.com/media/front.jpg",
    "https://cdn.thewatchpages.com/media/back.jpg",
  ];
  const html = `<script>self.__next_f.push(${JSON.stringify([1, `12:${JSON.stringify(["$", "gallery", null, { images: images.map((url) => ({ url })), watchName: "Example" }])}`])})</script>`;
  let sourceRequests = 0;
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      // Matches the installed workerd binary; the production date is newer.
      compatibilityDate: "2026-09-18",
      script: `${source}\nexport default {async fetch() { return Response.json(await getWatchGallery("example-watch")); }};`,
      outboundService: async (request) => {
        sourceRequests++;
        assert.equal(
          request.url,
          "https://www.thewatchpages.com/watches/example-watch",
        );
        assert.equal(request.headers.get("Authorization"), null);
        return new Response(html, {
          headers: { "Content-Type": "text/html; charset=utf-8" },
        });
      },
    }),
  );
  try {
    for (let i = 0; i < 2; i++) {
      const response = await mf.dispatchFetch(
        "https://box-this-lap-merchandise.boxthislap.workers.dev/runtime-test",
      );
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { images });
    }
    assert.equal(sourceRequests, 1);
  } finally {
    await mf.dispose();
  }
});
