import { useCallback, useEffect, useRef, useState } from "react";
import {
  type InfiniteData,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Camera, SlidersHorizontal, Upload, X } from "lucide-react";
import { useAppState } from "../../app/providers";
import { IconButton } from "../../components/IconButton/IconButton";
import { FloatingField } from "../../components/FloatingField/FloatingField";
import { ContainedDialog } from "../../components/ContainedDialog/ContainedDialog";
import { publicApi, ownerApi } from "./api";
import {
  galleryHash,
  galleryParams,
  type Collection,
  type Photo,
} from "./model";
import { updateEditedCollection } from "./editCache";
import { PhotoGrid } from "./PhotoGrid";
import { PhotoViewer } from "./PhotoViewer";
import { UploadDialog, type GalleryStatus } from "./UploadDialog";
import styles from "./Photomode.module.css";
import { GameCollections } from "./GameCollections";
import { GamePicker } from "./GamePicker";
import { SearchPicker } from "../../components/SearchPicker/SearchPicker";
import type { GameChoice } from "./games";

export default function PhotomodeFeature() {
  const { route, session } = useAppState();
  const client = useQueryClient();
  const profile = route === "profile";
  const [gameSearch, setGameSearch] = useState<string | null>(null);
  const [params, setParams] = useState(galleryParams),
    [manage, setManage] = useState(false),
    [filters, setFilters] = useState(false),
    [files, setFiles] = useState<File[] | null>(null),
    [selected, setSelected] = useState<Set<string>>(new Set()),
    [action, setAction] = useState(""),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [edit, setEdit] = useState<Photo | null>(null);
  const picker = useRef<HTMLInputElement>(null),
    opener = useRef<HTMLElement | null>(null),
    scroll = useRef(0);
  const canManage = String(session?.managerId) === "6";
  const owner = canManage && manage && !profile;
  const photoId = params.get("photo");
  const gameFilterId = params.get("game");
  const gameHome =
    profile ||
    (!profile &&
      !owner &&
      !["game", "photo", "tag", "orientation", "featured"].some((key) =>
        params.has(key),
      ));
  useEffect(() => setGameSearch(null), [gameFilterId]);
  useEffect(() => {
    const update = () => setParams(galleryParams());
    window.addEventListener("hashchange", update);
    window.addEventListener("popstate", update);
    return () => {
      window.removeEventListener("hashchange", update);
      window.removeEventListener("popstate", update);
    };
  }, []);
  useEffect(() => {
    if (!canManage) {
      setManage(false);
      setSelected(new Set());
      setFiles(null);
      setEdit(null);
      client.removeQueries({
        predicate: (q) =>
          q.queryKey[0] === "photomode" && q.queryKey.includes("owner"),
      });
    }
  }, [canManage, client]);
  const queryParams = new URLSearchParams(params);
  queryParams.delete("photo");
  queryParams.set(
    "sort",
    params.get("sort") === "newest" ? "newest" : "oldest",
  );
  if (owner)
    queryParams.set("visibility", params.get("visibility") || "private");
  else {
    queryParams.delete("visibility");
    queryParams.delete("original");
  }
  if (profile) {
    queryParams.delete("game");
    queryParams.set("featured", "1");
    queryParams.set("limit", "6");
  }
  const filterKey = queryParams.toString();
  const collection = useInfiniteQuery({
    queryKey: [
      "photomode",
      owner ? "owner" : "public",
      profile ? "profile" : "gallery",
      filterKey,
    ],
    initialPageParam: "",
    queryFn: ({ pageParam, signal }) => {
      const q = new URLSearchParams(filterKey);
      if (pageParam) q.set("cursor", pageParam);
      return owner
        ? ownerApi<Collection>(`/photos?${q}`, { signal })
        : publicApi<Collection>(`/photos?${q}`, signal);
    },
    enabled: !gameHome,
    getNextPageParam: (page) => page.next || undefined,
    retry: false,
  });
  const games = useQuery({
    queryKey: ["photomode", owner ? "owner" : "public", "games"],
    queryFn: () =>
      owner
        ? ownerApi<{ games: { id: string; name: string }[] }>("/games")
        : publicApi<{ games: { id: string; name: string }[] }>("/games"),
    enabled: !profile && !gameHome,
    retry: false,
  });
  const status = useQuery({
    queryKey: ["photomode", "owner", "status"],
    queryFn: () => ownerApi<GalleryStatus>("/status"),
    enabled: owner,
    retry: false,
  });
  const budget = status.data?.budget;
  const dailyLimitReached =
    budget?.daily !== undefined &&
    budget.config.dailyLimit !== undefined &&
    budget.daily >= budget.config.dailyLimit;
  const readLimitReached =
    budget?.reads !== undefined &&
    budget.config.readLimit !== undefined &&
    budget.reads >= budget.config.readLimit;
  const pending = useQuery({
    queryKey: ["photomode", "owner", "pending"],
    queryFn: () =>
      ownerApi<{ photos: { id: string; state: string; imported: string }[] }>(
        "/pending",
      ),
    enabled: owner,
    retry: false,
  });
  const photos = [
    ...new Map(
      (collection.data?.pages.flatMap((p) => p.photos) || []).map((p) => [
        p.id,
        p,
      ]),
    ).values(),
  ];
  const allLoadedSelected =
    photos.length > 0 && photos.every((p) => selected.has(p.id));
  const direct = useQuery({
    queryKey: [
      "photomode",
      owner ? "owner" : "public",
      "photo",
      photoId,
      filterKey,
    ],
    queryFn: () =>
      owner
        ? ownerApi<{ photo: Photo; previous?: Photo; next?: Photo }>(
            `/photos/${encodeURIComponent(photoId!)}?${filterKey}`,
          )
        : publicApi<{ photo: Photo; previous?: Photo; next?: Photo }>(
            `/photos/${encodeURIComponent(photoId!)}?${filterKey}`,
          ),
    enabled: Boolean(photoId),
    retry: false,
  });
  const current = photos.find((p) => p.id === photoId) || direct.data?.photo;
  const index = photos.findIndex((p) => p.id === photoId);
  useEffect(() => {
    if (
      photoId &&
      index >= 0 &&
      index === photos.length - 1 &&
      collection.hasNextPage &&
      !collection.isFetchingNextPage &&
      !collection.isFetchNextPageError
    )
      void collection.fetchNextPage();
  }, [
    photoId,
    index,
    photos.length,
    collection.hasNextPage,
    collection.isFetchingNextPage,
    collection.isFetchNextPageError,
    collection.fetchNextPage,
  ]);

  const updateHash = useCallback((next: URLSearchParams, replace = false) => {
    history[replace ? "replaceState" : "pushState"](
      history.state,
      "",
      galleryHash(next),
    );
    setParams(new URLSearchParams(next));
  }, []);
  const open = useCallback(
    (p: Photo) => {
      opener.current = document.activeElement as HTMLElement;
      scroll.current = window.scrollY;
      const next = galleryParams();
      next.set("photo", p.id);
      if (profile) {
        next.set("featured", "1");
        location.hash = galleryHash(next).slice(1);
        return;
      }
      history.pushState(
        { ...history.state, photomodeViewer: true },
        "",
        galleryHash(next),
      );
      setParams(next);
    },
    [profile],
  );
  const navigate = useCallback(
    (p: Photo) => {
      const next = galleryParams();
      next.set("photo", p.id);
      updateHash(next, true);
    },
    [updateHash],
  );
  const close = useCallback(() => {
    if (history.state?.photomodeViewer) history.back();
    else {
      const next = galleryParams();
      next.delete("photo");
      updateHash(next, true);
    }
    requestAnimationFrame(() => {
      window.scrollTo(0, scroll.current);
      opener.current?.focus({ preventScroll: true });
    });
  }, [updateHash]);
  const change = (key: string, value: string) => {
    const next = galleryParams();
    next.delete("photo");
    if (value) next.set(key, value);
    else next.delete(key);
    updateHash(next);
    setSelected(new Set());
  };
  const invalidate = () => {
    void client.invalidateQueries({
      queryKey: ["photomode"],
      predicate: (query) => query.queryKey[2] !== "asset",
    });
  };
  const chooseFiles = (incoming: File[]) => {
    if (!canManage) return;
    const maxFiles = 50,
      maxBytes = 1_000_000_000;
    if (
      incoming.length > maxFiles ||
      incoming.reduce((sum, f) => sum + f.size, 0) > maxBytes
    ) {
      setMessage(`Choose up to ${maxFiles} photos and 1 GB per batch`);
      return;
    }
    if (incoming.length) {
      setManage(true);
      setFiles(incoming);
    }
  };
  const perform = async () => {
    setBusy(true);
    setMessage("");
    const completed: string[] = [];
    try {
      for (const id of selected) {
        await ownerApi(`/photos/${id}`, {
          method: action === "Delete" ? "DELETE" : "PUT",
          body:
            action === "Delete"
              ? undefined
              : JSON.stringify(
                  action === "Favorite"
                    ? { featured: true }
                    : action === "Remove favorite"
                      ? { featured: false }
                      : {
                          state: action === "Publish" ? "published" : "private",
                        },
                ),
        });
        completed.push(id);
      }
      setAction("");
      setSelected(new Set());
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Couldn’t update photos");
      setSelected(
        (s) => new Set([...s].filter((id) => !completed.includes(id))),
      );
    } finally {
      setBusy(false);
      invalidate();
    }
  };
  const filterCount = ["tag", "orientation", "featured"].filter((k) =>
    params.has(k),
  ).length;
  return (
    <section
      className={styles.page}
      onDragOver={(e) => {
        if (canManage) e.preventDefault();
      }}
      onDrop={(e) => {
        if (canManage) {
          e.preventDefault();
          chooseFiles(Array.from(e.dataTransfer.files));
        }
      }}
    >
      <header className={styles.heading}>
        <div>
          {!profile ? (
            <a
              className={styles.profileLink}
              href="#profile"
              data-page-link="profile"
            >
              TheMonsterManiac
            </a>
          ) : null}
          <h1>{profile ? "TheMonsterManiac" : "Photomode"}</h1>
        </div>
        {canManage && !profile ? (
          <div className={styles.actions}>
            <button
              className={styles.primary}
              onClick={() => picker.current?.click()}
            >
              <Upload size={16} />
              Add photos
            </button>
            <button
              type="button"
              aria-pressed={owner}
              onClick={() => {
                setManage((v) => !v);
                const next = galleryParams();
                next.delete("visibility");
                next.delete("original");
                updateHash(next, true);
                setSelected(new Set());
              }}
            >
              {owner ? "View gallery" : "Manage photos"}
            </button>
            <input
              ref={picker}
              hidden
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => {
                chooseFiles(Array.from(e.target.files || []));
                e.target.value = "";
              }}
            />
          </div>
        ) : null}
      </header>
      {!profile && !gameHome && params.has("game") ? (
        <a
          className={styles.profileLink}
          href="#photomode"
          onClick={() => setManage(false)}
        >
          ← Games
        </a>
      ) : null}
      {gameHome ? (
        <GameCollections open={open} />
      ) : (
        <>
          {profile ? (
            <a
              className={styles.explore}
              href="#photomode"
              data-page-link="photomode"
            >
              <Camera size={18} />
              Photomode<span aria-hidden="true">↗</span>
            </a>
          ) : (
            <div className={styles.toolbar}>
              <div className={styles.gameFilter}>
                <SearchPicker
                  label="Game"
                  value={
                    gameSearch ??
                    games.data?.games.find((g) => g.id === params.get("game"))
                      ?.name ??
                    "All games"
                  }
                  options={[
                    { id: "", label: "All games" },
                    ...(games.data?.games || []).map((g) => ({
                      id: g.id,
                      label: g.name,
                    })),
                  ]}
                  input={setGameSearch}
                  change={(option) => {
                    setGameSearch(null);
                    change("game", option.id);
                  }}
                />
              </div>
              <IconButton
                icon={<SlidersHorizontal />}
                label={filterCount ? `Filters (${filterCount})` : "Filters"}
                aria-expanded={filters}
                onClick={() => setFilters((v) => !v)}
              />
              {owner ? (
                <FloatingField label="Status">
                  <select
                    aria-label="Status"
                    value={params.get("visibility") || "private"}
                    onChange={(e) => change("visibility", e.target.value)}
                  >
                    <option value="private">Unpublished</option>
                    <option value="published">Published</option>
                    <option value="all">All photos</option>
                  </select>
                </FloatingField>
              ) : null}
              <FloatingField label="Capture date">
                <select
                  aria-label="Sort"
                  value={params.get("sort") === "newest" ? "newest" : "oldest"}
                  onChange={(e) => change("sort", e.target.value)}
                >
                  <option value="oldest">Earliest first</option>
                  <option value="newest">Newest first</option>
                </select>
              </FloatingField>
            </div>
          )}
          {filters && !profile ? (
            <div className={styles.filters}>
              <FloatingField label="Tag">
                <input
                  defaultValue={params.get("tag") || ""}
                  maxLength={30}
                  onBlur={(e) =>
                    change("tag", e.target.value.trim().toLowerCase())
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                />
              </FloatingField>
              <FloatingField label="Orientation">
                <select
                  aria-label="Orientation"
                  value={params.get("orientation") || ""}
                  onChange={(e) => change("orientation", e.target.value)}
                >
                  <option value="">All</option>
                  <option value="landscape">Landscape</option>
                  <option value="portrait">Portrait</option>
                </select>
              </FloatingField>
              <label>
                <input
                  type="checkbox"
                  checked={params.get("featured") === "1"}
                  onChange={(e) =>
                    change("featured", e.target.checked ? "1" : "")
                  }
                />{" "}
                Favorites
              </label>
            </div>
          ) : null}
          {!profile && (filterCount > 0 || params.has("game")) ? (
            <div className={styles.chips}>
              {["game", "tag", "orientation", "featured"]
                .filter((k) => params.has(k))
                .map((k) => (
                  <button key={k} onClick={() => change(k, "")}>
                    {k === "game"
                      ? games.data?.games.find((g) => g.id === params.get(k))
                          ?.name || "Game"
                      : k === "featured"
                        ? "Favorites"
                        : params.get(k)}
                    <X size={12} />
                  </button>
                ))}
              <button onClick={() => updateHash(new URLSearchParams())}>
                Clear
              </button>
            </div>
          ) : null}
          {owner ? (
            <div className={styles.management}>
              <button
                className={
                  params.get("original") === "missing"
                    ? styles.primary
                    : undefined
                }
                aria-pressed={params.get("original") === "missing"}
                onClick={() => {
                  const next = galleryParams();
                  next.delete("photo");
                  if (next.get("original") === "missing")
                    next.delete("original");
                  else {
                    next.set("original", "missing");
                    next.set("visibility", "all");
                  }
                  setSelected(new Set());
                  updateHash(next);
                }}
              >
                Missing originals
              </button>
              <span>{selected.size} selected</span>
              <button
                disabled={!photos.length}
                aria-pressed={allLoadedSelected}
                onClick={() =>
                  setSelected((current) => {
                    const next = new Set(current);
                    for (const photo of photos) {
                      if (allLoadedSelected) next.delete(photo.id);
                      else next.add(photo.id);
                    }
                    return next;
                  })
                }
              >
                {allLoadedSelected ? "Unselect loaded" : "Select loaded"}
              </button>
              {selected.size === 1 ? (
                <button
                  onClick={() =>
                    setEdit(photos.find((p) => selected.has(p.id)) || null)
                  }
                >
                  Edit
                </button>
              ) : null}
              {selected.size
                ? [
                    "Publish",
                    "Unpublish",
                    "Favorite",
                    "Remove favorite",
                    "Delete",
                  ].map((a) => (
                    <button
                      key={a}
                      onClick={() => setAction(a)}
                      disabled={a === "Publish" && !status.data?.publicEnabled}
                    >
                      {a}
                    </button>
                  ))
                : null}
              {status.data ? (
                <span className={styles.muted}>
                  {(status.data.budget.storage / 1_000_000).toFixed(1)} /{" "}
                  {(status.data.budget.config.storageLimit / 1_000_000).toFixed(
                    0,
                  )}{" "}
                  MB
                </span>
              ) : status.isError ? (
                <button onClick={() => void status.refetch()}>
                  Retry storage check
                </button>
              ) : null}
            </div>
          ) : null}
          {message ? <p role="status">{message}</p> : null}
          {collection.isPending ? (
            <div
              className={styles.skeletons}
              aria-label="Loading photos"
              aria-busy="true"
            >
              {Array.from({ length: 6 }, (_, i) => (
                <span key={i} />
              ))}
            </div>
          ) : null}
          {owner && (dailyLimitReached || readLimitReached) ? (
            <p role="status" className={styles.usageNotice}>
              {dailyLimitReached
                ? `Image loads paused · ${budget!.daily!.toLocaleString()} / ${budget!.config.dailyLimit!.toLocaleString()} daily operations · resets at 00:00 UTC`
                : `Image loads paused · ${budget!.reads!.toLocaleString()} / ${budget!.config.readLimit!.toLocaleString()} reads this billing period`}
            </p>
          ) : null}
          {collection.isError ? (
            <p role="alert">
              Couldn’t load photos{" "}
              <button onClick={() => void collection.refetch()}>Retry</button>
            </p>
          ) : null}
          {!collection.isPending && !collection.isError && !photos.length ? (
            <p className={styles.empty}>
              {filterCount ||
              params.has("game") ||
              (owner && params.has("original"))
                ? "No matches"
                : "No photos yet"}
            </p>
          ) : null}
          <PhotoGrid
            photos={photos}
            owner={owner}
            manage={owner}
            selected={selected}
            toggle={(id) =>
              setSelected((s) => {
                const next = new Set(s);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
              })
            }
            open={open}
            busy={busy}
            favorite={async (photo) => {
              setBusy(true);
              setMessage("");
              try {
                await ownerApi(`/photos/${photo.id}`, {
                  method: "PUT",
                  body: JSON.stringify({ featured: !photo.featured }),
                });
                invalidate();
              } catch (error) {
                setMessage(
                  error instanceof Error
                    ? error.message
                    : "Couldn’t update favorites",
                );
              } finally {
                setBusy(false);
              }
            }}
          />
          {!profile && collection.hasNextPage ? (
            <button
              className={styles.loadMore}
              disabled={collection.isFetchingNextPage}
              onClick={() => void collection.fetchNextPage()}
            >
              {collection.isFetchingNextPage ? "Loading…" : "Load more"}
            </button>
          ) : null}
        </>
      )}
      {owner && pending.data?.photos.length ? (
        <details className={styles.pending}>
          <summary>Incomplete uploads</summary>
          {pending.data.photos.map((p) => (
            <div key={p.id}>
              <span>
                {p.imported.slice(0, 10)} · {p.state}
              </span>
              <button
                onClick={() => {
                  setSelected(new Set([p.id]));
                  setAction("Delete");
                }}
              >
                Remove
              </button>
            </div>
          ))}
        </details>
      ) : null}
      {photoId && current ? (
        <PhotoViewer
          photo={current}
          owner={owner}
          previous={
            direct.data?.previous || (index > 0 ? photos[index - 1] : undefined)
          }
          next={
            direct.data?.next || (index >= 0 ? photos[index + 1] : undefined)
          }
          navigate={navigate}
          close={close}
        />
      ) : photoId && direct.isError ? (
        <ContainedDialog title="Photo unavailable" close={close}>
          <button onClick={close}>Gallery</button>
        </ContainedDialog>
      ) : null}
      {files ? (
        <UploadDialog
          files={files}
          close={() => setFiles(null)}
          finished={(complete, uploaded) => {
            if (uploaded) {
              setManage(true);
              setSelected(new Set());
              updateHash(new URLSearchParams());
            }
            invalidate();
            if (complete) setFiles(null);
          }}
        />
      ) : null}
      {action ? (
        <ContainedDialog
          title={`${action} ${selected.size} photos?`}
          close={() => {
            if (!busy) setAction("");
          }}
          footer={
            <>
              <button disabled={busy} onClick={() => setAction("")}>
                Cancel
              </button>
              <button
                className={styles.primary}
                disabled={busy}
                onClick={() => void perform()}
              >
                {busy ? "Saving…" : action}
              </button>
            </>
          }
        >
          {action === "Delete" || action === "Unpublish" ? (
            <p>Previously downloaded public copies may remain.</p>
          ) : null}
          {message ? <p role="alert">{message}</p> : null}
        </ContainedDialog>
      ) : null}
      {edit ? (
        <EditPhoto
          photo={edit}
          originalLinksEnabled={Boolean(status.data?.originalLinksEnabled)}
          close={() => setEdit(null)}
          saved={async (updated) => {
            if (updated === edit) {
              setEdit(null);
              setSelected(new Set());
              return;
            }
            await client.cancelQueries({
              queryKey: ["photomode", "owner", "gallery", filterKey],
              exact: true,
            });
            // Other views can refresh when opened; saving never refetches them.
            void client.invalidateQueries({
              queryKey: ["photomode"],
              predicate: (query) =>
                [
                  "gallery",
                  "profile",
                  "photo",
                  "collections",
                  "favorites",
                ].includes(String(query.queryKey[2])) ||
                (updated.gameId !== edit?.gameId &&
                  ["games", "game-options"].includes(
                    String(query.queryKey[2]),
                  )),
              refetchType: "none",
            });
            client.setQueryData<InfiniteData<Collection, string>>(
              ["photomode", "owner", "gallery", filterKey],
              (data) => updateEditedCollection(data, updated, queryParams),
            );
            client.setQueryData<{ games: { id: string; name: string }[] }>(
              ["photomode", "owner", "games"],
              (data) =>
                data
                  ? {
                      ...data,
                      games: [
                        ...data.games.filter((g) => g.id !== updated.gameId),
                        { id: updated.gameId, name: updated.game },
                      ].sort((a, b) => a.name.localeCompare(b.name)),
                    }
                  : data,
            );
            setEdit(null);
            setSelected(new Set());
          }}
        />
      ) : null}
    </section>
  );
}
function EditPhoto({
  photo,
  originalLinksEnabled,
  close,
  saved,
}: {
  photo: Photo;
  originalLinksEnabled: boolean;
  close: () => void;
  saved: (photo: Photo) => Promise<void>;
}) {
  const [alt, setAlt] = useState(photo.alt),
    [title, setTitle] = useState(photo.title),
    [originalUrl, setOriginalUrl] = useState(photo.originalUrl || ""),
    [platform, setPlatform] = useState(photo.platform),
    [game, setGame] = useState<GameChoice>({
      name: photo.game,
      id: photo.gameId,
      confirmed: true,
    }),
    [captured, setCaptured] = useState(photo.captured),
    [tags, setTags] = useState(photo.tags.join(", ")),
    [spoiler, setSpoiler] = useState(photo.spoiler),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const save = async () => {
    setBusy(true);
    try {
      const normalizedTags = [
        ...new Set(
          tags
            .split(",")
            .map((tag) => tag.trim().toLowerCase())
            .filter(Boolean),
        ),
      ];
      if (
        alt.trim() === photo.alt &&
        title.trim() === photo.title &&
        platform.trim() === photo.platform &&
        originalUrl.trim() === (photo.originalUrl || "") &&
        game.id === photo.gameId &&
        game.name === photo.game &&
        captured === photo.captured &&
        spoiler === photo.spoiler &&
        JSON.stringify(normalizedTags) === JSON.stringify(photo.tags)
      ) {
        await saved(photo);
        return;
      }
      const result = await ownerApi<{ photo?: Photo }>(`/photos/${photo.id}`, {
        method: "PUT",
        body: JSON.stringify({
          returnPhoto: true,
          alt,
          originalUrl,
          title,
          platform,
          spoiler,
          game: game.name,
          gameId: game.id,
          captured,
          tags: tags
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean),
        }),
      });
      // Older Workers can still provide one point lookup during rollout.
      const updated =
        result.photo ||
        (await ownerApi<{ photo: Photo }>(`/photos/${photo.id}`)).photo;
      await saved(updated);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t save");
    } finally {
      setBusy(false);
    }
  };
  return (
    <ContainedDialog
      title="Edit photo"
      close={() => {
        if (!busy) close();
      }}
      footer={
        <>
          <button disabled={busy} onClick={close}>
            Cancel
          </button>
          <button
            className={styles.primary}
            disabled={busy || !game.confirmed}
            onClick={() => void save()}
          >
            Save
          </button>
        </>
      }
    >
      <div className={styles.importFields}>
        <GamePicker value={game} change={setGame} disabled={busy} />
        <FloatingField label="Captured">
          <input
            type="date"
            value={captured}
            onChange={(e) => setCaptured(e.target.value)}
          />
        </FloatingField>
        <FloatingField label="Tags">
          <input
            value={tags}
            maxLength={300}
            onChange={(e) => setTags(e.target.value)}
          />
        </FloatingField>
        <FloatingField label="Description">
          <textarea
            placeholder="Optional · for screen readers"
            value={alt}
            maxLength={500}
            onChange={(e) => setAlt(e.target.value)}
          />
        </FloatingField>
        {originalLinksEnabled ? (
          <FloatingField label="Original link">
            <input
              type="url"
              placeholder="Optional · iCloud Drive link"
              value={originalUrl}
              maxLength={2048}
              onChange={(e) => setOriginalUrl(e.target.value)}
            />
          </FloatingField>
        ) : null}
        <FloatingField label="Title">
          <input
            placeholder="Optional photo title"
            value={title}
            maxLength={120}
            onChange={(e) => setTitle(e.target.value)}
          />
        </FloatingField>
        <FloatingField label="Platform">
          <input
            placeholder="PC, PS5, Xbox…"
            value={platform}
            maxLength={50}
            onChange={(e) => setPlatform(e.target.value)}
          />
        </FloatingField>
        <label>
          <input
            type="checkbox"
            checked={spoiler}
            onChange={(e) => setSpoiler(e.target.checked)}
          />{" "}
          Spoiler
        </label>
        {error ? <p role="alert">{error}</p> : null}
      </div>
    </ContainedDialog>
  );
}
