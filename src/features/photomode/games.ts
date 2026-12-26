import { useQuery } from "@tanstack/react-query";
import { normalizeGameTitle } from "../../../modules/gameIdentity.js";
import { ownerApi, publicApi } from "./api";
export interface PhotoGame {
  id: string;
  name: string;
}
export interface GameChoice {
  name: string;
  id?: string;
  confirmed: boolean;
}
export function usePhotoGames(enabled = true) {
  return useQuery({
    queryKey: ["photomode", "public", "games"],
    queryFn: ({ signal }) =>
      publicApi<{ games: PhotoGame[] }>("/games", signal),
    enabled,
    staleTime: 300_000,
    retry: false,
  });
}
export function useGameOptions() {
  return useQuery({
    queryKey: ["photomode", "owner", "game-options"],
    queryFn: () =>
      ownerApi<{ games: PhotoGame[]; rankingsAvailable: boolean }>(
        "/game-options",
      ),
    staleTime: 300_000,
    retry: false,
  });
}
export function photoGameLink(title: string, games: PhotoGame[]) {
  const matches = games.filter(
    (g) => normalizeGameTitle(g.name) === normalizeGameTitle(title),
  );
  return matches.length === 1
    ? `#photomode?game=${encodeURIComponent(matches[0].id)}`
    : undefined;
}
