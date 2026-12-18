import { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Info,
  ExternalLink,
  Share2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { ContainedDialog } from "../../components/ContainedDialog/ContainedDialog";
import { IconButton } from "../../components/IconButton/IconButton";
import { PhotoImage } from "./PhotoImage";
import type { Photo } from "./model";
import styles from "./Photomode.module.css";
export function PhotoViewer({
  photo,
  owner,
  previous,
  next,
  navigate,
  close,
}: {
  photo: Photo;
  owner: boolean;
  previous?: Photo;
  next?: Photo;
  navigate: (p: Photo) => void;
  close: () => void;
}) {
  const [info, setInfo] = useState(false),
    [zoom, setZoom] = useState(false),
    [revealed, setRevealed] = useState(!photo.spoiler),
    [message, setMessage] = useState("");
  const start = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    setZoom(false);
    setRevealed(!photo.spoiler);
    setMessage("");
  }, [photo.id, photo.spoiler]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        zoom
      )
        return;
      if (e.key === "ArrowLeft" && previous) {
        e.preventDefault();
        navigate(previous);
      }
      if (e.key === "ArrowRight" && next) {
        e.preventDefault();
        navigate(next);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [previous, next, navigate, zoom]);
  const share = async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      setMessage("Link copied");
    } catch {
      setMessage("Couldn’t copy link");
    }
  };
  return (
    <ContainedDialog
      title="Photomode"
      presentation="media"
      close={close}
      footer={
        <div className={styles.viewerControls}>
          <div>
            <IconButton
              icon={<ChevronLeft />}
              label="Previous photo"
              disabled={!previous}
              onClick={() => previous && navigate(previous)}
            />
            <IconButton
              icon={<ChevronRight />}
              label="Next photo"
              disabled={!next}
              onClick={() => next && navigate(next)}
            />
          </div>
          {photo.originalUrl &&
          revealed &&
          /^https:\/\//i.test(photo.originalUrl) ? (
            <a
              className={styles.originalLink}
              href={photo.originalUrl}
              target="_blank"
              rel="noopener noreferrer"
              referrerPolicy="no-referrer"
            >
              View original <ExternalLink size={16} aria-hidden="true" />
            </a>
          ) : null}
          <span role="status">{message}</span>
          <div>
            <IconButton
              icon={zoom ? <ZoomOut /> : <ZoomIn />}
              label={zoom ? "Fit photo" : "Zoom photo"}
              disabled={!revealed}
              onClick={() => setZoom((v) => !v)}
            />
            <IconButton
              icon={<Info />}
              label="Photo details"
              aria-expanded={info}
              onClick={() => setInfo((v) => !v)}
            />
            {!owner ? (
              <IconButton
                icon={<Share2 />}
                label="Share photo"
                onClick={() => void share()}
              />
            ) : null}
          </div>
        </div>
      }
    >
      <div
        className={`${styles.stage} ${zoom ? styles.zoom : ""}`}
        onTouchStart={(e) => {
          start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        }}
        onTouchEnd={(e) => {
          if (!start.current || zoom) return;
          const dx = e.changedTouches[0].clientX - start.current.x,
            dy = e.changedTouches[0].clientY - start.current.y;
          start.current = null;
          if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) {
            if (dx < 0 && next) navigate(next);
            if (dx > 0 && previous) navigate(previous);
          }
        }}
      >
        {revealed ? (
          <PhotoImage
            key={photo.id}
            photo={photo}
            variant="display"
            owner={owner}
          />
        ) : (
          <button onClick={() => setRevealed(true)}>Spoiler · Reveal</button>
        )}
      </div>
      {info ? (
        <dl className={styles.details}>
          <dt>Game</dt>
          <dd>{photo.game}</dd>
          {photo.title ? (
            <>
              <dt>Title</dt>
              <dd>{photo.title}</dd>
            </>
          ) : null}
          {photo.platform ? (
            <>
              <dt>Platform</dt>
              <dd>{photo.platform}</dd>
            </>
          ) : null}
          <dt>Captured</dt>
          <dd>{photo.captured}</dd>
          {photo.tags.length ? (
            <>
              <dt>Tags</dt>
              <dd>{photo.tags.join(" · ")}</dd>
            </>
          ) : null}
        </dl>
      ) : null}
    </ContainedDialog>
  );
}
