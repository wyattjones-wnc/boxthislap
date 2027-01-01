export const GALLERY_SHARDS = 128;
/** @param {string} slug */
export function galleryShard(slug) {
  let hash = 2166136261;
  for (let i = 0; i < slug.length; i++)
    hash = Math.imul(hash ^ slug.charCodeAt(i), 16777619) >>> 0;
  return (hash % GALLERY_SHARDS).toString(16).padStart(2, "0");
}
/** @param {unknown[]} values */
export function galleryImages(values) {
  return [
    ...new Set(
      values.flatMap((value) => {
        if (typeof value !== "string") return [];
        try {
          const url = new URL(value);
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
  ].slice(0, 64);
}
