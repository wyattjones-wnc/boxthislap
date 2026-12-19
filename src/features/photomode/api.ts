import { IMAGE_LIBRARY_ENDPOINT } from "../../../modules/siteConfig";
import { imageApi } from "../images/api";
export const endpoint = IMAGE_LIBRARY_ENDPOINT;
export async function publicApi<T>(
  path: string,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(`${endpoint}/api/photomode${path}`, { signal });
  if (!response.ok)
    throw new Error(
      response.status === 404 ? "Photo unavailable" : "Couldn’t load photos",
    );
  return response.json() as Promise<T>;
}
export function ownerApi<T>(path: string, options: RequestInit = {}) {
  return imageApi<T>(
    `/api/photomode${path}${path.includes("?") ? "&" : "?"}owner=1`,
    options,
  );
}
export class PhotoImageError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "PhotoImageError";
  }
}
export async function photoImageBlob(
  id: string,
  variant: string,
  signal: AbortSignal,
  owner: boolean,
) {
  const token = owner
    ? await window.boxThisLapGetManagerAccessToken?.()
    : undefined;
  if (owner && !token) throw new Error("Sign in again");
  const response = await fetch(
    `${endpoint}/media/photomode/${id}/${variant}${owner ? "?owner=1" : ""}`,
    {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal,
      cache: "no-store",
    },
  );
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw new PhotoImageError(
      response.status === 429
        ? "Image usage limit reached. New image loads are paused."
        : response.status === 401
          ? "Sign in again to load photos."
          : typeof detail.error === "string"
            ? detail.error
            : "Photo unavailable",
      response.status,
    );
  }
  return response.blob();
}
