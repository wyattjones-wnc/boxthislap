import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { IconButton } from "../../components/IconButton/IconButton";
import { useQuery } from "@tanstack/react-query";
import { ContainedDialog } from "../../components/ContainedDialog/ContainedDialog";
import { FloatingField } from "../../components/FloatingField/FloatingField";
import { ownerApi } from "./api";
import { preparePhoto } from "./prepare";
import type { PreparedPhoto } from "./prepare";
import styles from "./Photomode.module.css";
import { GamePicker } from "./GamePicker";
import type { GameChoice } from "./games";
export interface GalleryStatus {
  uploadsEnabled: boolean;
  originalLinksEnabled?: boolean;
  publicEnabled: boolean;
  budget: {
    storage: number;
    reads?: number;
    daily?: number;
    config: {
      enabled: boolean;
      initialized: boolean;
      storageLimit: number;
      readLimit?: number;
      dailyLimit?: number;
    };
  };
}
type Item = {
  key: number;
  file: File;
  prepared?: PreparedPhoto;
  preview?: string;
  alt: string;
  captured?: string;
  originalUrl: string;
  status: string;
  id?: string;
  done?: boolean;
};
export function UploadDialog({
  files,
  close,
  finished,
}: {
  files: File[];
  close: () => void;
  finished: (complete: boolean, uploaded: boolean) => void;
}) {
  const [items, setItems] = useState<Item[]>(() =>
    files.map((file, key) => ({
      key,
      file,
      alt: "",
      originalUrl: "",
      status: "Preparing",
    })),
  );
  const [game, setGame] = useState<GameChoice>({ name: "", confirmed: false }),
    [tags, setTags] = useState(""),
    [spoiler, setSpoiler] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const cancelled = useRef(false),
    urls = useRef(new Map<number, string>()),
    removed = useRef(new Set<number>());
  const status = useQuery({
    queryKey: ["photomode", "status"],
    queryFn: () => ownerApi<GalleryStatus>("/status"),
    retry: false,
  });
  useEffect(() => {
    let alive = true;
    void (async () => {
      for (let i = 0; i < files.length; i++) {
        if (!alive) break;
        if (removed.current.has(i)) continue;
        try {
          const prepared = await preparePhoto(files[i]);
          if (!alive) break;
          if (removed.current.has(i)) continue;
          const preview = URL.createObjectURL(prepared.thumb);
          urls.current.set(i, preview);
          setItems((rows) =>
            rows.map((r) =>
              i === r.key ? { ...r, prepared, preview, status: "Ready" } : r,
            ),
          );
        } catch (e) {
          if (alive)
            setItems((rows) =>
              rows.map((r) =>
                i === r.key
                  ? {
                      ...r,
                      status:
                        e instanceof Error
                          ? e.message
                          : "Couldn’t prepare photo",
                    }
                  : r,
              ),
            );
        }
      }
    })();
    const current = urls.current;
    return () => {
      alive = false;
      cancelled.current = true;
      current.forEach((url) => URL.revokeObjectURL(url));
      current.clear();
    };
  }, [files]);
  const bytes = items.reduce(
    (sum, i) =>
      sum +
      (i.done
        ? 0
        : (i.prepared?.thumb.size || 0) + (i.prepared?.display.size || 0)),
    0,
  );
  const captured = items.length === 1 ? items[0]?.captured || "" : "";
  const automaticDate = items[0]?.prepared?.captured;
  const setCaptured = (value: string) =>
    setItems((rows) => rows.map((row) => ({ ...row, captured: value })));
  const budget = status.data?.budget;
  const fits = Boolean(
    budget?.config.enabled &&
    budget.config.initialized &&
    budget.storage + bytes <= budget.config.storageLimit &&
    status.data?.uploadsEnabled,
  );
  const upload = async () => {
    setBusy(true);
    setError("");
    cancelled.current = false;
    const completed = new Set(
      items.flatMap((item) => (item.done ? [item.key] : [])),
    );
    let uploaded = false;
    for (let index = 0; index < items.length; index++) {
      const item = items[index],
        p = item.prepared;
      if (cancelled.current) break;
      if (!p || item.done) continue;
      const update = (patch: Partial<Item>) =>
        setItems((rows) =>
          rows.map((r) => (r.key === item.key ? { ...r, ...patch } : r)),
        );
      try {
        update({ status: "Uploading" });
        const reserved = await ownerApi<{
          id: string;
          state: string;
          duplicate: boolean;
        }>("/photos", {
          method: "POST",
          body: JSON.stringify({
            game: game.name,
            gameId: game.id,
            alt: item.alt,
            originalUrl: item.originalUrl,
            captured: item.captured || p.captured || undefined,
            tags: tags
              .split(",")
              .map((t) => t.trim())
              .filter(Boolean),
            spoiler,
            hash: p.hash,
            width: p.width,
            height: p.height,
            thumbBytes: p.thumb.size,
            displayBytes: p.display.size,
          }),
        });
        update({ id: reserved.id });
        if (["private", "published"].includes(reserved.state)) {
          update({ status: "Already imported", done: true });
          completed.add(item.key);
          uploaded = true;
          continue;
        }
        const form = new FormData();
        form.set(
          "thumb",
          p.thumb,
          `thumb.${p.thumb.type === "image/jpeg" ? "jpg" : "webp"}`,
        );
        form.set(
          "display",
          p.display,
          `display.${p.display.type === "image/jpeg" ? "jpg" : "webp"}`,
        );
        await ownerApi(`/photos/${reserved.id}/assets`, {
          method: "PUT",
          body: form,
        });
        update({ status: "Private", done: true });
        completed.add(item.key);
        uploaded = true;
      } catch (e) {
        update({ status: e instanceof Error ? e.message : "Upload failed" });
      }
    }
    setBusy(false);
    const complete = completed.size === items.length && !cancelled.current;
    finished(complete, uploaded);
    if (!complete) void status.refetch();
  };
  return (
    <ContainedDialog
      title="Add photos"
      close={() => {
        if (busy) {
          cancelled.current = true;
          setError("Stopping after the current photo");
        } else close();
      }}
      footer={
        <>
          <span role="status">{error}</span>
          <button
            className="action-button"
            disabled={
              busy ||
              !game.confirmed ||
              !fits ||
              items.some((i) => i.status === "Preparing") ||
              !items.some((i) => i.prepared && !i.done)
            }
            onClick={() => void upload()}
          >
            {busy ? "Uploading…" : "Upload"}
          </button>
        </>
      }
    >
      <div className={styles.importFields}>
        <GamePicker value={game} change={setGame} disabled={busy} />
        {items.length === 1 ? (
          <>
            <FloatingField label="Captured">
              <input
                type="date"
                value={captured || automaticDate || ""}
                disabled={busy}
                onChange={(e) => setCaptured(e.target.value)}
              />
            </FloatingField>
            {items[0]?.prepared && !automaticDate && !captured ? (
              <small className={styles.muted}>Capture date missing</small>
            ) : null}
            {captured && automaticDate ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => setCaptured("")}
              >
                Use photo date
              </button>
            ) : null}
          </>
        ) : null}
        <FloatingField label="Tags">
          <input
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            maxLength={300}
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
      </div>
      <p className={styles.muted}>
        {items.length} photos · {(bytes / 1_000_000).toFixed(1)} MB · Private
      </p>
      {status.isError ? (
        <p role="alert">
          Couldn’t check storage{" "}
          <button onClick={() => void status.refetch()}>Retry</button>
        </p>
      ) : status.isPending ? (
        <p>Checking storage…</p>
      ) : !fits ? (
        <p role="status">Uploads unavailable or storage budget full</p>
      ) : (
        <p className={styles.muted}>
          {((budget!.storage + bytes) / 1_000_000).toFixed(1)} /{" "}
          {(budget!.config.storageLimit / 1_000_000).toFixed(0)} MB
        </p>
      )}
      <div className={styles.importList}>
        {items.map((item) => (
          <div
            className={styles.importItem}
            data-has-preview={Boolean(item.preview)}
            key={item.key}
          >
            {item.preview ? <img src={item.preview} alt="" /> : null}
            <div>
              <div className={styles.importName}>
                <span className={styles.filename} title={item.file.name}>
                  {item.file.name}
                </span>
                {!item.done ? (
                  <IconButton
                    icon={<X size={16} />}
                    label={`Remove ${item.file.name}`}
                    disabled={busy}
                    onClick={() => {
                      removed.current.add(item.key);
                      const url = urls.current.get(item.key);
                      if (url) URL.revokeObjectURL(url);
                      urls.current.delete(item.key);
                      setItems((rows) =>
                        rows.filter((row) => row.key !== item.key),
                      );
                      if (items.length === 1) close();
                    }}
                  />
                ) : null}
              </div>
              <FloatingField label="Description">
                <input
                  placeholder="Optional · for screen readers"
                  value={item.alt}
                  maxLength={500}
                  disabled={busy || item.done}
                  onChange={(e) =>
                    setItems((rows) =>
                      rows.map((r) =>
                        item.key === r.key ? { ...r, alt: e.target.value } : r,
                      ),
                    )
                  }
                />
              </FloatingField>
              {status.data?.originalLinksEnabled ? (
                <FloatingField label="Original link">
                  <input
                    type="url"
                    placeholder="Optional · iCloud Drive link"
                    value={item.originalUrl}
                    maxLength={2048}
                    disabled={busy || item.done}
                    onChange={(e) =>
                      setItems((rows) =>
                        rows.map((r) =>
                          item.key === r.key
                            ? { ...r, originalUrl: e.target.value }
                            : r,
                        ),
                      )
                    }
                  />
                </FloatingField>
              ) : null}
              <small role="status">{item.status}</small>
              {items.length > 1 && item.prepared ? (
                <>
                  <FloatingField label="Captured">
                    <input
                      type="date"
                      aria-label={`Captured for ${item.file.name}`}
                      value={item.captured || item.prepared.captured || ""}
                      disabled={busy || item.done}
                      onChange={(e) =>
                        setItems((rows) =>
                          rows.map((row) =>
                            row.key === item.key
                              ? { ...row, captured: e.target.value }
                              : row,
                          ),
                        )
                      }
                    />
                  </FloatingField>
                  {!item.captured && !item.prepared.captured ? (
                    <small className={styles.muted}>Capture date missing</small>
                  ) : null}
                  {item.captured && item.prepared.captured ? (
                    <button
                      type="button"
                      disabled={busy || item.done}
                      onClick={() =>
                        setItems((rows) =>
                          rows.map((row) =>
                            row.key === item.key
                              ? { ...row, captured: undefined }
                              : row,
                          ),
                        )
                      }
                    >
                      Use photo date
                    </button>
                  ) : null}
                </>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </ContainedDialog>
  );
}
