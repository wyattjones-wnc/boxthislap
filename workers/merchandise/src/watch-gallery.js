import {
  galleryShard,
  galleryImages,
} from "../../../modules/watchGalleryCatalog.mjs";
const CATALOG =
  "https://wyattjones-wnc.github.io/boxthislap/dev/data/watch-galleries";
const MAX_BYTES = 1024 * 1024;
const unavailable = () =>
  Object.assign(new Error("Watch photos are unavailable. Try again."), {
    status: 502,
  });
function imagesFor(value, slug) {
  if (
    value?.schema !== 1 ||
    !value.images ||
    !Object.hasOwn(value.images, slug) ||
    !Array.isArray(value.images[slug])
  )
    return null;
  return { images: galleryImages(value.images[slug]) };
}
export async function getWatchGallery(
  slug,
  { fetcher = fetch, cache = globalThis.caches?.default } = {},
) {
  if (
    !/^[a-z0-9][a-z0-9_-]*$/.test(slug) ||
    slug.length > 240 ||
    slug === "all"
  )
    throw Object.assign(new Error("Invalid watch."), { status: 400 });
  const shard = galleryShard(slug);
  const key = new Request(
    `https://box-this-lap-merchandise.boxthislap.workers.dev/_watch-gallery-catalog/v1/${shard}`,
  );
  try {
    const cached = await cache?.match(key);
    if (cached) {
      const result = imagesFor(await cached.json(), slug);
      if (result) return result;
    }
  } catch {
    /* Continue when the edge cache is unavailable. */
  }
  // Read metadata published by our importer. The source challenges Worker HTML/API fetches.
  // Only the selected image itself is fetched by the browser from the original source CDN.
  const response = await fetcher(`${CATALOG}/${shard}.json`, {
    headers: { Accept: "application/json", "Cache-Control": "no-cache" },
    redirect: "manual",
    signal: AbortSignal.timeout(12000),
  }).catch(() => {
    throw unavailable();
  });
  if (
    !response.ok ||
    !response.headers.get("content-type")?.includes("application/json") ||
    !response.body
  ) {
    console.warn(
      JSON.stringify({
        event: "watch_gallery_catalog_failed",
        status: response.status,
      }),
    );
    throw unavailable();
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "",
    bytes = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BYTES) {
        await reader.cancel();
        throw unavailable();
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw unavailable();
  }
  const result = imagesFor(value, slug);
  if (!result) throw unavailable();
  try {
    await cache?.put(
      key,
      Response.json(value, {
        headers: { "Cache-Control": "public, max-age=86400" },
      }),
    );
  } catch {
    /* Metadata is usable even if the edge cache cannot be written. */
  }
  return result;
}
