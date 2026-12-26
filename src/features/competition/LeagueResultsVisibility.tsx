import {
  canViewLeagueSetting,
  setLeagueAwardVisibility,
} from "../../../modules/leagueAwardVisibility.js";
import { useEffect, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAppState } from "../../app/providers";
import { RANKINGS_ENDPOINT } from "../../../modules/siteConfig.js";

export const resultLeagues = {
  "world-cup": "World Cup 2026",
  "formula-1-2024": "Formula 1 2024",
  "formula-1-2025": "Formula 1 2025",
  "formula-1-2026": "Formula 1 2026",
  "fantasy-critic-2025": "Fantasy Critic 2025",
  "fantasy-critic-2026": "Fantasy Critic 2026",
  "fantasy-office-2025": "Fantasy Office 2025",
  "fantasy-office-2026": "Fantasy Office 2026",
};
export type League = keyof typeof resultLeagues;
export type VisibilityKey = League | `${League}-awards`;
export type VisibilityMode = "public" | "admin" | "hidden";
export interface Settings {
  visibility: Partial<Record<VisibilityKey, boolean | VisibilityMode>>;
  revision: number;
}
export const channel = location.pathname.split("/").includes("dev")
  ? "dev"
  : "main";
export async function request(body?: Settings): Promise<Settings> {
  const token = body ? await window.boxThisLapGetManagerAccessToken?.() : "";
  if (body && !token) throw new Error("Sign in as an administrator to save.");
  const response = await fetch(
    `${RANKINGS_ENDPOINT}/api/${body ? "admin/" : ""}league-results?channel=${channel}`,
    {
      method: body ? "PUT" : "GET",
      cache: "no-store",
      headers: body
        ? {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          }
        : {},
      ...(body
        ? {
            body: JSON.stringify({
              visibility: body.visibility,
              expectedRevision: body.revision,
            }),
          }
        : {}),
    },
  );
  if (response.status === 404)
    throw new Error(
      "League results settings are not available yet. The settings service needs updating.",
    );
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.visibility || !Number.isSafeInteger(data.revision))
    throw new Error(data.error || "League results settings are unavailable.");
  return data;
}
export function useSettings() {
  const { session } = useAppState();
  const admin = Boolean(session?.isAdmin || session?.manager?.isAdmin);
  const query = useQuery({
    queryKey: ["league-results", channel],
    queryFn: () => request(),
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  useEffect(() => {
    setLeagueAwardVisibility(
      query.isSuccess ? query.data.visibility : null,
      admin,
    );
  }, [query.isSuccess, query.data, admin]);
  return query;
}
export function LeagueResultsGate({
  league,
  children,
}: {
  league: League;
  children: ReactNode;
}) {
  const { session } = useAppState();
  const query = useSettings();
  const admin = Boolean(session?.isAdmin || session?.manager?.isAdmin);
  const shown =
    query.isSuccess &&
    canViewLeagueSetting(query.data.visibility[league], admin, true, true);
  return (
    <>
      <div hidden={!shown}>{children}</div>
      {!shown && (
        <p role="status">
          {query.isLoading
            ? "Loading results visibility…"
            : query.isError
              ? "Results visibility is unavailable. Please try again later."
              : "These league results are hidden until an administrator publishes them."}
        </p>
      )}
    </>
  );
}
