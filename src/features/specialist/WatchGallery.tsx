import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { IconButton } from "../../components/IconButton/IconButton";
import styles from "./WatchesFeature.module.css";

type GalleryProps = {
  name: string;
  image: string | null;
  slug: string;
  load: (slug: string) => Promise<{ images: string[] }>;
};
function Photo({ src, name }: { src: string | null; name: string }) {
  const [failed, setFailed] = useState(false);
  return src && !failed ? (
    <img
      src={src}
      alt={name}
      draggable={false}
      loading="lazy"
      width="280"
      height="280"
      onError={() => setFailed(true)}
    />
  ) : (
    <span className={styles.imageFallback}>Image unavailable</span>
  );
}
export function WatchGallery({ name, image, slug, load }: GalleryProps) {
  const [requested, setRequested] = useState(false);
  const [index, setIndex] = useState(0);
  const start = useRef<{ x: number; y: number } | null>(null);
  const gallery = useQuery({
    queryKey: ["watch-gallery", slug],
    queryFn: () => load(slug),
    enabled: requested,
    staleTime: 86400000,
    gcTime: 86400000,
    retry: false,
  });
  const images = gallery.data?.images.length
    ? gallery.data.images
    : image
      ? [image]
      : [];
  const current = Math.min(index, Math.max(0, images.length - 1));
  const move = (direction: number) => {
    if (gallery.isFetching) return;
    if (!gallery.data) {
      setIndex(direction > 0 ? 1 : Number.MAX_SAFE_INTEGER);
      setRequested(true);
      if (requested) void gallery.refetch();
      return;
    }
    setIndex(
      (current + direction + images.length) % Math.max(1, images.length),
    );
  };
  const single = Boolean(gallery.data && images.length <= 1);
  return (
    <div
      className={styles.gallery}
      role="region"
      aria-roledescription="carousel"
      aria-label={`${name} photos`}
    >
      <div
        className={styles.photo}
        tabIndex={0}
        aria-label="Swipe or use arrow keys to browse photos"
        onKeyDown={(event) => {
          if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
            event.preventDefault();
            move(event.key === "ArrowRight" ? 1 : -1);
          }
        }}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return;
          start.current = { x: event.clientX, y: event.clientY };
          event.currentTarget.setPointerCapture?.(event.pointerId);
        }}
        onPointerUp={(event) => {
          const origin = start.current;
          start.current = null;
          if (!origin) return;
          const dx = event.clientX - origin.x,
            dy = event.clientY - origin.y;
          if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.5)
            move(dx < 0 ? 1 : -1);
        }}
        onPointerCancel={() => {
          start.current = null;
        }}
      >
        <Photo
          key={images[current] || "missing"}
          src={images[current] || null}
          name={`${name}, photo ${current + 1}`}
        />
      </div>
      <div className={styles.galleryControls}>
        <IconButton
          icon={<ChevronLeft />}
          label={`Previous photo of ${name}`}
          disabled={gallery.isFetching || single}
          onClick={() => move(-1)}
        />
        <span className={styles.photoCount} aria-live="polite">
          {gallery.isFetching
            ? "Loading…"
            : gallery.data
              ? `${current + 1} / ${Math.max(1, images.length)}`
              : "Photos"}
        </span>
        <IconButton
          icon={<ChevronRight />}
          label={`Next photo of ${name}`}
          disabled={gallery.isFetching || single}
          onClick={() => move(1)}
        />
      </div>
      {gallery.isError && (
        <div className={styles.galleryError} role="status">
          Photos unavailable.{" "}
          <button
            type="button"
            onClick={() => {
              void gallery.refetch();
            }}
          >
            Retry photos
          </button>
        </div>
      )}
    </div>
  );
}
