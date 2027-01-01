import {
  GALLERY_SHARDS,
  galleryShard,
  galleryImages,
} from "../../modules/watchGalleryCatalog.mjs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { withWatchSequences } from "./sequences.mjs";
import { mkdir, writeFile, rename, readFile } from "node:fs/promises";
const exec = promisify(execFile);
const root = "https://www.thewatchpages.com";
async function get(url) {
  const { stdout } = await exec(
    "curl",
    [
      "--fail",
      "--silent",
      "--show-error",
      "--retry",
      "3",
      "--max-time",
      "60",
      url,
    ],
    { maxBuffer: 15 * 1024 * 1024 },
  );
  return stdout;
}
// Discover the site's published, read-only search configuration; never use account credentials.
const html = await get(`${root}/watches/all`);
let config;
for (const [, src] of html.matchAll(/<script[^>]*src="([^\"]+)"/g)) {
  if (!src.startsWith("/_next/")) continue;
  const js = await get(new URL(src, root).href);
  const host = js.match(/NEXT_PUBLIC_TYPESENSE_HOST:"([^"]+)"/)?.[1];
  const key = js.match(/NEXT_PUBLIC_TYPESENSE_SEARCH_KEY:"([^"]+)"/)?.[1];
  const collection = js.match(
    /NEXT_PUBLIC_TYPESENSE_COLLECTION:"([^"]+)"/,
  )?.[1];
  if (host && key && collection) {
    config = { host, key, collection };
    break;
  }
}
if (!config || !/^[a-z0-9.-]+\.thewatchpages\.com$/.test(config.host))
  throw new Error("Public search configuration unavailable");
const items = new Map();
const galleries = Array.from({ length: GALLERY_SHARDS }, () =>
  Object.create(null),
);
let expected;
for (let page = 1; ; page++) {
  const url = new URL(
    `https://${config.host}/collections/${encodeURIComponent(config.collection)}/documents/search`,
  );
  url.search = new URLSearchParams({
    q: "*",
    query_by: "name,brandName",
    per_page: "250",
    page: String(page),
    sort_by: "createdAt:desc",
    include_fields:
      "id,slug,name,brandName,sku,mainImage,priceUSD,isPriceOnRequest,otherImages",
    "x-typesense-api-key": config.key,
  }).toString();
  const result = JSON.parse(await get(url.href));
  if (!Number.isInteger(result.found) || !Array.isArray(result.hits))
    throw new Error("Invalid catalog response");
  expected ??= result.found;
  if (expected !== result.found)
    throw new Error(
      "Catalog changed during import; retry for a complete snapshot",
    );
  for (const { document: w } of result.hits) {
    if (!w.id || !w.slug || !w.name || !w.brandName || !w.mainImage)
      throw new Error("Incomplete watch");
    const image = new URL(w.mainImage);
    if (image.protocol !== "https:")
      throw new Error(
        `Unexpected image protocol: ${image.protocol} (${image.hostname})`,
      );
    galleries[Number.parseInt(galleryShard(w.slug), 16)][w.slug] =
      galleryImages([
        w.mainImage,
        ...(Array.isArray(w.otherImages) ? w.otherImages : []),
      ]);
    items.set(w.id, {
      id: w.id,
      name: w.name,
      brand: w.brandName,
      reference: w.sku || "",
      image: image.hostname === "cdn.thewatchpages.com" ? image.href : null,
      url: `${root}/watches/${encodeURIComponent(w.slug)}`,
      price:
        !w.isPriceOnRequest && Number.isFinite(w.priceUSD) && w.priceUSD > 0
          ? w.priceUSD
          : null,
    });
  }
  console.log(`Page ${page}: ${items.size}/${expected}`);
  if (page * 250 >= expected) break;
  if (!result.hits.length) throw new Error("Catalog ended early");
  await new Promise((resolve) => setTimeout(resolve, 300));
}
if (!expected || items.size !== expected)
  throw new Error(`Incomplete import: ${items.size}/${expected}`);
const previous = JSON.parse(
  await readFile("data/watches.json", "utf8").catch((error) => {
    if (error.code === "ENOENT") return "{}";
    throw error;
  }),
);
const sequenced = withWatchSequences(previous, [...items.values()]);
await mkdir("data", { recursive: true });
const target = "data/watches.json";
const updatedAt = new Date().toISOString();
await mkdir("data/watch-galleries", { recursive: true });
let photos = 0;
for (let i = 0; i < galleries.length; i++) {
  const path = `data/watch-galleries/${i.toString(16).padStart(2, "0")}.json`;
  const content = JSON.stringify({
    schema: 1,
    updatedAt,
    images: galleries[i],
  });
  if (Buffer.byteLength(content) > 1024 * 1024)
    throw new Error(`Gallery file ${i} exceeds the Worker size limit`);
  await writeFile(`${path}.tmp`, content);
  await rename(`${path}.tmp`, path);
  photos += Object.values(galleries[i]).reduce(
    (sum, images) => sum + images.length,
    0,
  );
}
console.log(`Saved ${photos} photo URLs in ${galleries.length} gallery files.`);
await writeFile(
  `${target}.tmp`,
  JSON.stringify({
    updatedAt,
    count: items.size,
    currency: "USD",
    ...sequenced,
  }),
);
await rename(`${target}.tmp`, target);
