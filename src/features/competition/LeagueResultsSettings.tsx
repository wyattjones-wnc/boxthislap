import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAppState } from "../../app/providers";
import {
  resultLeagues,
  type League,
  type Settings,
  channel,
  request,
  useSettings,
} from "./LeagueResultsVisibility";
export function LeagueResultsSettings() {
  const { session, isOnline } = useAppState();
  const query = useSettings();
  const client = useQueryClient();
  const [draft, setDraft] = useState<Settings>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  if (!session?.isAdmin && !session?.manager?.isAdmin) return null;
  const settings = draft || query.data;
  return (
    <section
      className="account-settings-card account-settings-card--stacked"
      aria-labelledby="league-results-heading"
    >
      <h2 id="league-results-heading">League results</h2>
      <p>
        Choose which league results everyone can see. Administrators can always
        view hidden results.
      </p>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (!draft) return;
          setBusy(true);
          setMessage("");
          try {
            const saved = await request(draft);
            client.setQueryData(["league-results", channel], saved);
            setDraft(undefined);
            setMessage("League results settings saved.");
            await client.invalidateQueries({
              queryKey: ["league-results", channel],
            });
          } catch (error) {
            setMessage((error as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <fieldset disabled={!settings || query.isError || busy || !isOnline}>
          {Object.entries(resultLeagues).map(([id, label]) => (
            <label className="toggle-control" key={id}>
              <input
                type="checkbox"
                checked={settings?.visibility[id as League] !== false}
                onChange={(event) => {
                  if (settings)
                    setDraft({
                      ...settings,
                      visibility: {
                        ...settings.visibility,
                        [id]: event.target.checked,
                      },
                    });
                }}
              />{" "}
              Show {label} results
            </label>
          ))}
          <button type="submit" className="action-button" disabled={!draft}>
            {busy ? "Saving…" : "Save results visibility"}
          </button>
        </fieldset>
      </form>
      {(draft || query.isError) && (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setDraft(undefined);
            setMessage("");
            void query.refetch();
          }}
        >
          Reload results settings
        </button>
      )}
      {query.isError && <p role="alert">{query.error.message}</p>}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
