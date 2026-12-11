import styles from "./LeagueResultsSettings.module.css";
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
      className={`account-settings-card account-settings-card--stacked ${styles.settings}`}
      aria-labelledby="league-results-heading"
    >
      <h2 id="league-results-heading">League results</h2>
      {settings && !query.isError && (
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
              <label className={`toggle-control ${styles.row}`} key={id}>
                <span>{label}</span>
                <input
                  type="checkbox"
                  aria-label={`Show ${label} results`}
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
                />
              </label>
            ))}
          </fieldset>
          <div className={styles.actions}>
            <button
              type="submit"
              className="action-button"
              disabled={!draft || busy || !isOnline}
            >
              {busy ? "Saving…" : "Save results visibility"}
            </button>
            {draft && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setDraft(undefined);
                  setMessage("");
                }}
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      )}
      {query.isLoading && <p role="status">Loading settings…</p>}
      {query.isError && (
        <div className={styles.error}>
          <p role="alert">{query.error.message}</p>
          <button
            className="action-button"
            type="button"
            onClick={() => {
              setDraft(undefined);
              setMessage("");
              void query.refetch();
            }}
          >
            Retry
          </button>
        </div>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
