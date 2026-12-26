import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { photoImageBlob, PhotoImageError } from "./api";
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
    [failed, setFailed] = useState<Error | null>(null),
    [attempt, setAttempt] = useState(0);
  const thumbnail = useQuery({
    queryKey: [
      "photomode",
      owner ? "owner" : "public",
      "asset",
      photo.id,
      variant,
      attempt,
    ],
    queryFn: ({ signal }) => photoImageBlob(photo.id, variant, signal, owner),
    enabled: variant === "thumb",
    staleTime: Infinity,
    gcTime: 60_000,
    retry: false,
    retryOnMount: false,
  });
  useEffect(() => {
    setFailed(null);
    setSrc("");
    if (variant === "thumb") {
      if (thumbnail.isError) setFailed(thumbnail.error);
      if (!thumbnail.data) return;
      const url = URL.createObjectURL(thumbnail.data);
      setSrc(url);
      return () => URL.revokeObjectURL(url);
    }
    const controller = new AbortController();
    let objectUrl = "";
    void photoImageBlob(photo.id, variant, controller.signal, owner)
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted) setFailed(error);
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [owner, photo.id, variant, attempt, thumbnail.data, thumbnail.isError]);
  if (failed)
    return (
      <span role="status">
        {failed instanceof PhotoImageError && failed.status === 429
          ? "Image usage limit reached"
          : failed.message}{" "}
        {variant === "display" &&
        !(failed instanceof PhotoImageError && failed.status === 429) ? (
          <button
            type="button"
            onClick={() => {
              setFailed(null);
              setAttempt((n) => n + 1);
            }}
          >
            Retry
          </button>
        ) : null}
      </span>
    );
  const source = src;
  return source ? (
    <img
      src={source}
      alt={photo.alt || photo.title || photo.game}
      width={photo.width}
      height={photo.height}
      loading={variant === "thumb" ? "lazy" : "eager"}
      decoding="async"
      onError={() => setFailed(new Error("Photo unavailable"))}
    />
  ) : (
    <span aria-label="Loading photo" />
  );
}
