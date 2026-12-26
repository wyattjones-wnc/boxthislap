import type { InfiniteData } from "@tanstack/react-query";
import type { Collection, Photo } from "./model";

export function updateEditedCollection(
  data: InfiniteData<Collection, string> | undefined,
  photo: Photo,
  params: URLSearchParams,
) {
  if (!data) return data;
  const visibility = params.get("visibility") || "private";
  const matches =
    (visibility === "all" || photo.state === visibility) &&
    (!params.get("game") || photo.gameId === params.get("game")) &&
    (!params.get("tag") || photo.tags.includes(params.get("tag")!)) &&
    (!params.get("orientation") ||
      params.get("orientation") ===
        (photo.width >= photo.height ? "landscape" : "portrait")) &&
    (params.get("featured") !== "1" || (photo.featured && !photo.spoiler)) &&
    (params.get("original") !== "missing" || !photo.originalUrl);
  const photos = data.pages
    .flatMap((page) => page.photos)
    .flatMap((p) => (p.id === photo.id ? (matches ? [photo] : []) : [p]));
  const unique = [...new Map(photos.map((p) => [p.id, p])).values()];
  const direction = params.get("sort") === "newest" ? -1 : 1;
  unique.sort(
    (a, b) =>
      direction *
      (a.captured.localeCompare(b.captured) || a.id.localeCompare(b.id)),
  );
  let offset = 0;
  return {
    ...data,
    // Preserve server cursors: removing a row does not consume another page.
    pages: data.pages.map((page) => {
      const next = {
        ...page,
        photos: unique.slice(offset, offset + page.photos.length),
      };
      offset += page.photos.length;
      return next;
    }),
  };
}
