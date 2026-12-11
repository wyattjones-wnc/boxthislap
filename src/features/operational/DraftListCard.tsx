import { useState, type ReactNode } from "react";
import { ExternalLink, Pencil, Plus } from "lucide-react";
import type { DraftOption } from "../competition/LeagueDrafts/types";
export interface MovieCardData {
  option?: DraftOption;
  rank?: number;
  status: string;
  canPick: boolean;
  choose: () => void;
}
export interface DraftListItemView {
  archived: boolean;
  dataUrl: string;
  drafted: boolean;
  id: string;
  imageUrl: string;
  imagePositionX?: number;
  imagePositionY?: number;
  name: string;
  rank: number;
  releaseLabel: string;
  sheetId: string;
  unavailable: boolean;
}

export function DraftListCard({
  dragging,
  item,
  rank,
  handle,
  movie,
  preview = false,
}: {
  dragging: boolean;
  item: DraftListItemView;
  rank: number;
  handle: ReactNode;
  movie?: MovieCardData;
  preview?: boolean;
}) {
  const [failedImage, setFailedImage] = useState("");
  const showImage = Boolean(item.imageUrl) && failedImage !== item.imageUrl;
  const flags = [
    item.archived && "Archived",
    item.drafted && "Drafted",
    item.unavailable && "Unavailable",
  ].filter(Boolean) as string[];
  return (
    <article
      className={`draft-list-item${showImage ? " has-image" : ""}${dragging ? " is-dragging" : ""}`}
      data-draft-list-item-id={preview ? undefined : item.id}
      data-draft-list-sheet-id={item.sheetId}
      data-sortable-id={preview ? undefined : item.id}
      data-sortable-kind="draft-list"
    >
      {showImage ? (
        <div className="draft-list-item-image">
          <img
            src={item.imageUrl}
            alt=""
            loading="lazy"
            decoding="async"
            data-draft-list-image
            style={{
              objectPosition: `${item.imagePositionX ?? 50}% ${item.imagePositionY ?? 50}%`,
            }}
            onError={() => setFailedImage(item.imageUrl)}
          />
        </div>
      ) : null}
      <span className="draft-list-rank">{rank}</span>
      <div className="draft-list-item-main">
        <h2>{movie?.option?.name || item.name}</h2>
        <p className="draft-list-item-date">
          {movie?.option
            ? movie.option.releaseDate
              ? new Date(
                  `${movie.option.releaseDate}T00:00:00Z`,
                ).toLocaleDateString("en-US", {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                  timeZone: "UTC",
                })
              : "North America: TBA"
            : item.releaseLabel}
        </p>
        {movie && (
          <p className="draft-list-item-date">
            {movie.rank ? `Movie rank #${movie.rank} · ` : ""}
            {movie.status}
          </p>
        )}
        {flags.length ? (
          <div className="draft-list-item-flags">
            {flags.map((flag) => (
              <span key={flag}>{flag}</span>
            ))}
          </div>
        ) : null}
      </div>
      <div className="draft-list-item-actions">
        {movie && (
          <button
            type="button"
            className="icon-action-button draft-list-item-action"
            aria-label={`Draft ${item.name}`}
            title={movie.canPick ? `Draft ${item.name}` : movie.status}
            disabled={!movie.canPick}
            onClick={movie.choose}
          >
            <Plus aria-hidden="true" />
          </button>
        )}
        {item.dataUrl ? (
          <a
            className="icon-action-button draft-list-item-action"
            href={item.dataUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Open data page for ${item.name}`}
            title="Open data page"
          >
            <ExternalLink aria-hidden="true" />
          </a>
        ) : null}
        <button
          className="icon-action-button draft-list-item-action"
          type="button"
          data-draft-list-edit={preview ? undefined : item.id}
          aria-label={`Edit ${item.name}`}
          title="Edit item"
        >
          <Pencil aria-hidden="true" />
        </button>
      </div>
      {handle}
    </article>
  );
}
