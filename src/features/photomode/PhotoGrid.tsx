import { useEffect, useMemo, useRef, useState } from "react";
import { justifiedRows, type Photo } from "./model";
import { Star } from "lucide-react";
import { PhotoImage } from "./PhotoImage";
import styles from "./Photomode.module.css";
function Row({
  photos,
  height,
  widths,
  owner,
  manage,
  selected,
  toggle,
  open,
  favorite,
  busy = false,
}: {
  photos: Photo[];
  height: number;
  widths: number[];
  owner: boolean;
  manage: boolean;
  selected: Set<string>;
  toggle: (id: string) => void;
  open: (p: Photo) => void;
  favorite?: (p: Photo) => void;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(
    () => !("IntersectionObserver" in window),
  );
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  useEffect(() => {
    const node = ref.current;
    if (!node || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(
      ([entry]) =>
        setVisible(
          entry.isIntersecting || node.contains(document.activeElement),
        ),
      { rootMargin: "800px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref} className={styles.row} style={{ height }}>
      {visible
        ? photos.map((p, i) => (
            <div
              key={p.id}
              className={styles.tile}
              style={{ width: widths[i], height }}
            >
              {p.spoiler && !revealed.has(p.id) ? (
                <button
                  className={styles.spoiler}
                  onClick={() => setRevealed((s) => new Set([...s, p.id]))}
                >
                  Spoiler · Reveal
                </button>
              ) : (
                <>
                  <button
                    className={styles.photoButton}
                    onClick={() => open(p)}
                    aria-label={`Open ${p.title || p.game}`}
                    data-photo-id={p.id}
                  >
                    <PhotoImage photo={p} owner={owner} />
                    <span className={styles.caption}>{p.game}</span>
                  </button>
                </>
              )}
              {manage ? (
                <span className={styles.visibility}>
                  {p.state === "published" ? "Published" : "Private"}
                </span>
              ) : null}
              {manage && favorite ? (
                <button
                  type="button"
                  className={styles.favoriteToggle}
                  aria-label={`${p.featured ? "Remove favorite" : "Favorite"} ${p.title || p.game}`}
                  aria-pressed={p.featured}
                  disabled={
                    busy ||
                    (!p.featured && (p.state !== "published" || p.spoiler))
                  }
                  onClick={() => favorite(p)}
                >
                  <Star size={16} fill={p.featured ? "currentColor" : "none"} />
                </button>
              ) : null}
              {manage ? (
                <label className={styles.select}>
                  <input
                    type="checkbox"
                    aria-label={`Select ${p.title || p.game}`}
                    checked={selected.has(p.id)}
                    onChange={() => toggle(p.id)}
                  />
                </label>
              ) : null}
            </div>
          ))
        : null}
    </div>
  );
}
export function PhotoGrid({
  photos,
  owner = false,
  manage = false,
  selected = new Set<string>(),
  toggle = () => {},
  open,
  favorite,
  busy = false,
}: {
  photos: Photo[];
  owner?: boolean;
  manage?: boolean;
  selected?: Set<string>;
  toggle?: (id: string) => void;
  open: (p: Photo) => void;
  favorite?: (p: Photo) => void;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const update = () => setWidth(node.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const rows = useMemo(
    () =>
      justifiedRows(
        photos,
        width,
        width < 450 ? 165 : width < 800 ? 200 : 250,
        width < 450 ? 6 : 8,
      ),
    [photos, width],
  );
  return (
    <div className={styles.grid} ref={ref}>
      {rows.map((row) => (
        <Row
          key={row.photos[0].id}
          {...row}
          owner={owner}
          manage={manage}
          selected={selected}
          toggle={toggle}
          open={open}
          favorite={favorite}
          busy={busy}
        />
      ))}
    </div>
  );
}
