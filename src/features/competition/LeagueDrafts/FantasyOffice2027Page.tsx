import { useAppState } from "../../../app/providers";
import {
  FantasyOfficeSeasonPage,
  type FantasyOfficeMode,
} from "../FantasyOffice2026Feature";
import { draftEndpoint, draftLink } from "./api";
import {
  LeagueDraftPage,
  useDraftAction,
  useDrafts,
} from "./LeagueDraftFeature";
import type { Draft } from "./types";

export default function FantasyOffice2027Page({
  mode,
}: {
  mode: FantasyOfficeMode | "active";
}) {
  const { session } = useAppState();
  const query = useDrafts("fantasy-office");
  const requested = new URLSearchParams(
    window.location.hash.split("?")[1] || "",
  ).get("draft");
  const drafts = query.data?.drafts || [];
  const draft = requested
    ? drafts.find((entry) => entry.id === requested)
    : drafts.find((entry) => entry.seasonReady) ||
      drafts.find((entry) => entry.status !== "cancelled") ||
      drafts[0];
  if (!draftEndpoint())
    return <p>2027 league drafting is currently available on dev.</p>;
  if (draft?.seasonReady && mode !== "active")
    return <FantasyOfficeSeasonPage year={2027} mode={mode} />;
  if (["draft", "active", "manage"].includes(mode))
    return (
      <>
        {mode === "manage" &&
          draft?.status === "completed" &&
          !draft.seasonReady &&
          (session?.isAdmin || session?.manager?.isAdmin) && (
            <PrepareLeague draft={draft} />
          )}
        <LeagueDraftPage
          league="fantasy-office"
          mode={mode as "draft" | "active" | "manage"}
        />
      </>
    );
  return (
    <>
      <div className="league-detail-heading">
        <h2>Fantasy Office 2027</h2>
      </div>
      {query.isLoading ? (
        <p>Loading league…</p>
      ) : query.error ? (
        <p role="alert">{query.error.message}</p>
      ) : (
        <p>
          Complete the draft to prepare the league roster, movies, results, and
          awards.
        </p>
      )}
      <a
        className="action-button"
        href={draft ? draftLink(draft) : "#fantasy-office-2027-draft"}
      >
        Open draft
      </a>
    </>
  );
}
function PrepareLeague({ draft }: { draft: Draft }) {
  const mutation = useDraftAction(draft);
  return (
    <section>
      <p>
        The draft is complete. Prepare the league roster and carry forward the
        2026 award scoring rules.
      </p>
      <button
        className="action-button"
        disabled={mutation.isPending}
        onClick={() => mutation.mutate({ action: "prepare-season" })}
      >
        {mutation.isPending ? "Preparing…" : "Prepare league"}
      </button>
      {mutation.error && <p role="alert">{mutation.error.message}</p>}
    </section>
  );
}
