import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { galleryShard } from "../../../modules/watchGalleryCatalog.mjs";
test("published gallery metadata loads and caches with the real Workers fetch implementation", async () => {
  const bundle = await build({
    entryPoints: [
      fileURLToPath(new URL("../src/watch-gallery.js", import.meta.url)),
    ],
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
  });
  const images = [
    "https://cdn.thewatchpages.com/front.jpg",
    "https://cdn.thewatchpages.com/back.jpg",
  ];
  let calls = 0;
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      compatibilityDate: "2026-09-18",
      script: `${bundle.outputFiles[0].text}\nexport default {async fetch(){return Response.json(await getWatchGallery('example-watch'));}};`,
      outboundService: async (request) => {
        calls++;
        assert.equal(
          request.url,
          `https://wyattjones-wnc.github.io/boxthislap/dev/data/watch-galleries/${galleryShard("example-watch")}.json`,
        );
        assert.equal(request.headers.get("Authorization"), null);
        return Response.json({
          schema: 1,
          images: { "example-watch": images },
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
    assert.equal(calls, 1);
  } finally {
    await mf.dispose();
  }
});
