import { LeagueRecordsSettings } from "./LeagueRecordsSettings";
import { visibilityMode } from "../../../modules/leagueAwardVisibility.js";
import { FloatingField } from "../../components/FloatingField/FloatingField";
import styles from "./LeagueResultsSettings.module.css";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAppState } from "../../app/providers";
import {
  resultLeagues,
  type VisibilityKey,
  type VisibilityMode,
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
  const [year, setYear] = useState("2026");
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
            <FloatingField label="Year">
              <select
                aria-label="Year"
                value={year}
                onChange={(event) => setYear(event.target.value)}
              >
                <option value="all">All years</option>
                {[
                  ...new Set(
                    Object.values(resultLeagues).map((label) =>
                      label.slice(-4),
                    ),
                  ),
                ]
                  .sort()
                  .reverse()
                  .map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
              </select>
            </FloatingField>
            {Object.entries(resultLeagues)
              .filter(([, label]) => year === "all" || label.endsWith(year))
              .map(([id, label]) => (
                <div key={id} className={styles.league}>
                  <h3>{label}</h3>
                  {(["results", "awards"] as const).map((kind) => {
                    const key = (
                      kind === "awards" ? `${id}-awards` : id
                    ) as VisibilityKey;
                    const labelText =
                      kind === "awards" ? "Winners and trophies" : "Results";
                    return (
                      <FloatingField key={kind} label={labelText}>
                        <select
                          aria-label={`${label} ${labelText.toLowerCase()} visibility`}
                          value={visibilityMode(
                            settings.visibility[key],
                            kind === "results" || label.slice(-4) < "2026",
                            kind === "results",
                          )}
                          onChange={(event) =>
                            setDraft({
                              ...settings,
                              visibility: {
                                ...settings.visibility,
                                [key]: event.target.value as VisibilityMode,
                              },
                            })
                          }
                        >
                          <option value="public">Everyone</option>
                          <option value="admin">Admin only</option>
                          <option value="hidden">Hidden</option>
                        </select>
                      </FloatingField>
                    );
                  })}
                </div>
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
      <LeagueRecordsSettings year={year} />
    </section>
  );
}
