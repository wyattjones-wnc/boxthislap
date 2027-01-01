import test from "node:test";
import assert from "node:assert/strict";
import {
  galleryImages,
  galleryShard,
  GALLERY_SHARDS,
} from "../../modules/watchGalleryCatalog.mjs";
test("gallery shards are deterministic, bounded, and spread the catalog over static files", () => {
  const shards = new Set();
  for (let i = 0; i < 27555; i++) {
    const slug = `watch-${i}`;
    const shard = galleryShard(slug);
    assert.match(shard, /^[0-7][0-9a-f]$/);
    assert.equal(galleryShard(slug), shard);
    shards.add(shard);
  }
  assert.equal(shards.size, GALLERY_SHARDS);
});
test("catalog ingestion includes the cover followed by all extra source photos", () => {
  const source = {
    mainImage: "https://cdn.thewatchpages.com/front.jpg",
    otherImages: [
      "https://cdn.thewatchpages.com/back.jpg",
      "https://cdn.thewatchpages.com/side.jpg",
    ],
  };
  assert.deepEqual(galleryImages([source.mainImage, ...source.otherImages]), [
    source.mainImage,
    ...source.otherImages,
  ]);
});

test("published gallery files cover every catalog watch in the same snapshot and fit runtime bounds", async () => {
  const { readFile } = await import("node:fs/promises");
  const root = new URL("../../data/", import.meta.url);
  const catalog = JSON.parse(
    await readFile(new URL("watches.json", root), "utf8"),
  );
  const files = await Promise.all(
    Array.from({ length: GALLERY_SHARDS }, async (_, i) => {
      const raw = await readFile(
        new URL(
          `watch-galleries/${i.toString(16).padStart(2, "0")}.json`,
          root,
        ),
        "utf8",
      );
      assert.ok(Buffer.byteLength(raw) <= 1024 * 1024);
      const file = JSON.parse(raw);
      assert.equal(file.schema, 1);
      assert.equal(file.updatedAt, catalog.updatedAt);
      return file.images;
    }),
  );
  for (const watch of catalog.items) {
    const slug = watch.url.split("/").pop();
    const photos = files[parseInt(galleryShard(slug), 16)][slug];
    assert.ok(Array.isArray(photos), `Missing gallery: ${slug}`);
    if (watch.image) assert.equal(photos[0], watch.image);
    assert.ok(photos.length <= 64);
  }
});
