import { useState, type ReactNode } from "react";
import { useAppState } from "../../app/providers";
import {
  DraftListCard,
  type DraftListItemView,
  type MovieCardData,
} from "./DraftListCard";
export type { DraftListItemView } from "./DraftListCard";
import {
  useDrafts,
  useDraftAction,
} from "../competition/LeagueDrafts/LeagueDraftFeature";
import {
  draftEndpoint,
  draftLink,
  managerName,
} from "../competition/LeagueDrafts/api";
import {
  eligibleMovies,
  movieRanks,
  tmdbMovieId,
} from "../competition/LeagueDrafts/movieDraftList";
import type { Draft, DraftOption } from "../competition/LeagueDrafts/types";
import { ContainedDialog } from "../../components/ContainedDialog/ContainedDialog";
import { FloatingField } from "../../components/FloatingField/FloatingField";
import styles from "../competition/LeagueDrafts/LeagueDrafts.module.css";
interface CardsProps {
  items: DraftListItemView[];
  sheetId: string;
  draggingId: string;
  renderHandle: (item: DraftListItemView) => ReactNode;
}
export default function DraftListCards(props: CardsProps) {
  const { route } = useAppState();
  if (route.split("?")[0] !== "draft-list") return null;
  return props.sheetId === "fantasy-office" && draftEndpoint() ? (
    <LinkedCards {...props} />
  ) : (
    <Cards {...props} />
  );
}
function Cards(props: CardsProps & { movies?: Map<string, MovieCardData> }) {
  return (
    <>
      {props.items.map((item, index) => (
        <DraftListCard
          key={item.id}
          item={item}
          rank={index + 1}
          dragging={props.draggingId === item.id}
          handle={props.renderHandle(item)}
          movie={props.movies?.get(item.id)}
        />
      ))}
    </>
  );
}
function LinkedCards(props: CardsProps) {
  const query = useDrafts("fantasy-office");
  const [chosenId, setChosenId] = useState("");
  const [selected, setSelected] = useState<{
    draftId: string;
    optionId: string;
    requestId: string;
  } | null>(null);
  const drafts = (query.data?.drafts || []).filter(
    (d) => d.year === 2027 && !["setup", "cancelled"].includes(d.status),
  );
  const participating = drafts.filter((d) =>
    d.participants.some((p) => p.id === query.managerId),
  );
  const draft =
    drafts.find((d) => d.id === chosenId) ||
    participating.find((d) => ["active", "paused"].includes(d.status)) ||
    drafts[0];
  const available = draft ? eligibleMovies(draft) : [];
  const ranks = movieRanks(available);
  const movies = new Map<string, MovieCardData>();
  if (draft)
    for (const item of props.items) {
      const id = tmdbMovieId(item.dataUrl);
      if (!id) continue;
      const option = draft.options.find((o) => o.tmdbId === id);
      const pick = draft.picks.find(
        (p) => p.tmdbId === id || (option && p.optionId === option.id),
      );
      const eligible = option && available.some((o) => o.id === option.id);
      const myTurn =
        draft.status === "active" &&
        draft.schedule[draft.picks.length]?.managerId === query.managerId;
      const status = pick
        ? `Taken by ${managerName(draft, pick.managerId)}`
        : !eligible
          ? "Outside the current resource"
          : draft.status === "paused"
            ? "Draft paused"
            : draft.status === "completed"
              ? "Draft completed"
              : myTurn
                ? "Your turn"
                : "Waiting for your turn";
      movies.set(item.id, {
        option,
        rank: option ? ranks.get(option.id) : undefined,
        status,
        canPick: Boolean(
          eligible &&
          myTurn &&
          !pick &&
          !item.archived &&
          !item.unavailable &&
          !item.drafted,
        ),
        choose: () => {
          if (option)
            setSelected({
              draftId: draft.id,
              optionId: option.id,
              requestId: crypto.randomUUID(),
            });
        },
      });
    }
  const selectedDraft = drafts.find((d) => d.id === selected?.draftId);
  const selectedOption = selectedDraft?.options.find(
    (o) => o.id === selected?.optionId,
  );
  return (
    <>
      <div className={styles.savedListTools}>
        {drafts.length > 1 ? (
          <FloatingField>
            <span>2027 draft</span>
            <select
              value={draft?.id || ""}
              onChange={(event) => setChosenId(event.target.value)}
            >
              {drafts.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </FloatingField>
        ) : (
          draft && <span>2027 · {draft.name}</span>
        )}
        <a
          href={
            draft
              ? `${draftLink(draft, "active")}&view=resource`
              : "#fantasy-office-2027-draft"
          }
        >
          Browse movies
        </a>
      </div>
      {query.error && (
        <p role="alert">
          Live draft availability could not be loaded. Your saved list is still
          available.
        </p>
      )}
      <Cards {...props} movies={movies} />
      {selected && selectedDraft && selectedOption && (
        <SavedPick
          draft={selectedDraft}
          option={selectedOption}
          managerId={query.managerId}
          requestId={selected.requestId}
          close={() => setSelected(null)}
        />
      )}
    </>
  );
}
function SavedPick({
  draft,
  option,
  managerId,
  requestId,
  close,
}: {
  draft: Draft;
  option: DraftOption;
  managerId: string;
  requestId: string;
  close: () => void;
}) {
  const mutation = useDraftAction(draft);
  const taken = draft.picks.some(
    (p) => p.optionId === option.id || p.tmdbId === option.tmdbId,
  );
  const canPick =
    draft.status === "active" &&
    draft.schedule[draft.picks.length]?.managerId === managerId &&
    !taken &&
    eligibleMovies(draft).some((o) => o.id === option.id);
  return (
    <ContainedDialog
      title="Confirm your selection"
      description={`${option.name} · ${draft.schedule[draft.picks.length]?.substitute ? "sub pick" : "pick"} #${draft.picks.length + 1}`}
      close={() => {
        if (!mutation.isPending) close();
      }}
      footer={
        <div className={styles.actions}>
          <button
            type="button"
            disabled={!canPick || mutation.isPending}
            onClick={() =>
              mutation.mutate(
                { action: "picks", body: { optionId: option.id, requestId } },
                { onSuccess: close },
              )
            }
          >
            {mutation.isPending ? "Saving…" : "Confirm pick"}
          </button>
          <button type="button" disabled={mutation.isPending} onClick={close}>
            Cancel
          </button>
        </div>
      }
    >
      <p>{option.releaseDate || "North America release: TBA"}</p>
      {!canPick && (
        <p role="alert">
          This movie is no longer available to draft on your turn.
        </p>
      )}
      {mutation.error && <p role="alert">{mutation.error.message}</p>}
    </ContainedDialog>
  );
}
