import { useEffect, useState } from "react";
import { endpoint, privateImage } from "./api";
import type { Photo } from "./model";
export function PhotoImage({
  photo,
  variant = "thumb",
  owner = false,
}: {
  photo: Photo;
  variant?: "thumb" | "display";
  owner?: boolean;
}) {
  const [src, setSrc] = useState(""),
    [failed, setFailed] = useState(false),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setFailed(false);
    setSrc("");
    if (!owner) return;
    const controller = new AbortController();
    let objectUrl = "";
    void privateImage(photo.id, variant, controller.signal)
      .then((url) => {
        objectUrl = url;
        if (controller.signal.aborted) URL.revokeObjectURL(url);
        else setSrc(url);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [owner, photo.id, variant, attempt]);
  if (failed)
    return (
      <span role="status">
        Photo unavailable{" "}
        {variant === "display" ? (
          <button
            type="button"
            onClick={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          >
            Retry
          </button>
        ) : null}
      </span>
    );
  const source = owner
    ? src
    : `${endpoint}/media/photomode/${photo.id}/${variant}${attempt ? `?retry=${attempt}` : ""}`;
  return source ? (
    <img
      src={source}
      alt={photo.alt || photo.title || photo.game}
      width={photo.width}
      height={photo.height}
      loading={variant === "thumb" ? "lazy" : "eager"}
      decoding="async"
      onError={() => setFailed(true)}
    />
  ) : (
    <span aria-label="Loading photo" />
  );
}
