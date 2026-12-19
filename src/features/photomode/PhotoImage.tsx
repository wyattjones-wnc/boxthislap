import { useQuery } from "@tanstack/react-query";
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
  const thumbnail = useQuery({
    queryKey: ["photomode", "owner", "asset", photo.id, variant, attempt],
    queryFn: ({ signal }) => privateImage(photo.id, variant, signal),
    enabled: owner && variant === "thumb",
    staleTime: Infinity,
    gcTime: 60_000,
    retry: false,
  });
  useEffect(() => {
    setFailed(false);
    setSrc("");
    if (!owner) return;
    if (variant === "thumb") {
      if (thumbnail.isError) setFailed(true);
      if (!thumbnail.data) return;
      const url = URL.createObjectURL(thumbnail.data);
      setSrc(url);
      return () => URL.revokeObjectURL(url);
    }
    const controller = new AbortController();
    let objectUrl = "";
    void privateImage(photo.id, variant, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [owner, photo.id, variant, attempt, thumbnail.data, thumbnail.isError]);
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
