const SOURCE = "https://www.thewatchpages.com";
const MAX_BYTES = 2 * 1024 * 1024;
const unavailable = () =>
  Object.assign(new Error("Watch photos are unavailable. Try again."), {
    status: 502,
  });

// Only the detail page's gallery props are used; related-watch and editorial images
// elsewhere in the document must not become photos of this watch.
export function parseWatchGallery(html) {
  for (const match of html.matchAll(
    /self\.__next_f\.push\((.*?)\)<\/script>/gs,
  )) {
    let chunk;
    try {
      chunk = JSON.parse(match[1])?.[1];
    } catch {
      continue;
    }
    if (typeof chunk !== "string") continue;
    for (const gallery of chunk.matchAll(/"images":(\[.*?\]),"watchName":/gs)) {
      let photos;
      try {
        photos = JSON.parse(gallery[1]);
      } catch {
        continue;
      }
      const images = [
        ...new Set(
          photos.flatMap((photo) => {
            try {
              const url = new URL(photo.url);
              return url.protocol === "https:" &&
                url.hostname === "cdn.thewatchpages.com" &&
                !url.username &&
                !url.password
                ? [url.href]
                : [];
            } catch {
              return [];
            }
          }),
        ),
      ];
      if (images.length) return images.slice(0, 64);
    }
  }
  throw unavailable();
}

export async function getWatchGallery(
  slug,
  { fetcher = fetch, cache = globalThis.caches?.default } = {},
) {
  // Fixed origin and slug grammar prevent this endpoint from becoming a URL proxy.
  if (
    !/^[a-z0-9][a-z0-9_-]*$/.test(slug) ||
    slug.length > 240 ||
    slug === "all"
  ) {
    throw Object.assign(new Error("Invalid watch."), { status: 400 });
  }
  const key = new Request(
    `https://box-this-lap-merchandise.boxthislap.workers.dev/_watch-gallery/v1/${slug}`,
  );
  try {
    const cached = await cache?.match(key);
    if (cached) return await cached.json();
  } catch {
    /* A cache outage must not block the source request. */
  }
  const response = await fetcher(`${SOURCE}/watches/${slug}`, {
    headers: { Accept: "text/html" },
    // Workers supports manual/follow only. Reject redirects below without following them.
    redirect: "manual",
    signal: AbortSignal.timeout(12000),
  }).catch(() => {
    throw unavailable();
  });
  if (
    !response.ok ||
    !response.headers.get("content-type")?.includes("text/html") ||
    !response.body
  )
    throw unavailable();
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let html = "",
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
      html += decoder.decode(value, { stream: true });
    }
    html += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  const value = { images: parseWatchGallery(html) };
  try {
    await cache?.put(
      key,
      Response.json(value, {
        headers: { "Cache-Control": "public, max-age=86400" },
      }),
    );
  } catch {
    /* Photos remain usable when the edge cache cannot be written. */
  }
  return value;
}
