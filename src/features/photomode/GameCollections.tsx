import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { publicApi } from "./api";
import { PhotoImage } from "./PhotoImage";
import { FloatingField } from "../../components/FloatingField/FloatingField";
import type { Photo } from "./model";
import styles from "./GameCollections.module.css";
export interface GameCollection {
  id: string;
  name: string;
  cover: Photo | null;
}
export function GameCollections({ open }: { open: (photo: Photo) => void }) {
  const [search, setSearch] = useState("");
  const games = useQuery({
    queryKey: ["photomode", "public", "collections"],
    queryFn: ({ signal }) =>
      publicApi<{ games: GameCollection[] }>("/collections", signal),
    staleTime: 300_000,
    retry: false,
  });
  const favorites = useQuery({
    queryKey: ["photomode", "public", "favorites"],
    queryFn: ({ signal }) =>
      publicApi<{ photos: Photo[] }>("/favorites", signal),
    staleTime: 300_000,
    retry: false,
  });
  const matches = (games.data?.games || []).filter((g) =>
    g.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  );
  return (
    <div className={styles.collections}>
      <section aria-label="Favorites">
        <h2>Favorites</h2>
        {favorites.isPending ? (
          <p role="status">Loading…</p>
        ) : favorites.isError ? (
          <button onClick={() => void favorites.refetch()}>
            Retry favorites
          </button>
        ) : favorites.data?.photos.length ? (
          <div className={styles.favorites}>
            {favorites.data.photos.map((p) => (
              <button
                className={styles.favorite}
                key={p.id}
                onClick={() => open(p)}
                aria-label={`Open favorite ${p.title || p.game}`}
              >
                <PhotoImage photo={p} />
                <span>{p.game}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className={styles.empty}>No favorites yet</p>
        )}
      </section>
      <section aria-label="Games">
        <div className={styles.heading}>
          <h2>Games</h2>
          <FloatingField label="Find a game">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </FloatingField>
        </div>
        {games.isPending ? (
          <p role="status">Loading games…</p>
        ) : games.isError ? (
          <button onClick={() => void games.refetch()}>Retry games</button>
        ) : !matches.length ? (
          <p className={styles.empty}>
            {search ? "No matches" : "No photos yet"}
          </p>
        ) : (
          <div className={styles.games}>
            {matches.map((g) => (
              <a
                key={g.id}
                className={styles.game}
                href={`#photomode?game=${encodeURIComponent(g.id)}`}
                aria-label={`Photos for ${g.name}`}
              >
                <div className={styles.cover}>
                  {!g.cover || g.cover.spoiler ? (
                    <span className={styles.hiddenCover}>No preview</span>
                  ) : (
                    <PhotoImage photo={g.cover} />
                  )}
                </div>
                <span className={styles.name}>
                  {g.name}
                  <ArrowRight size={16} aria-hidden="true" />
                </span>
              </a>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
