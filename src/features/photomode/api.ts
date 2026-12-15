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
export async function privateImage(
  id: string,
  variant: string,
  signal: AbortSignal,
) {
  const token = await window.boxThisLapGetManagerAccessToken?.();
  if (!token) throw new Error("Sign in again");
  const response = await fetch(
    `${endpoint}/media/photomode/${id}/${variant}?owner=1`,
    {
      headers: { Authorization: `Bearer ${token}` },
      signal,
      cache: "no-store",
    },
  );
  if (!response.ok) throw new Error("Photo unavailable");
  return URL.createObjectURL(await response.blob());
}
