import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FloatingField } from "../../components/FloatingField/FloatingField";
import { useAppState } from "../../app/providers";
import {
  AWARD_DEFINITIONS,
  RANKINGS_ENDPOINT,
} from "../../../modules/siteConfig.js";
import {
  leagueRecordsChannel,
  loadLeagueRecords,
  requestLeagueRecords,
  type LeagueRecordState,
  type LeagueRecord,
} from "./leagueRecords";
import styles from "./LeagueResultsSettings.module.css";
export function LeagueRecordsSettings({ year }: { year: string }) {
  const { session, isOnline } = useAppState();
  const admin = Boolean(session?.isAdmin || session?.manager?.isAdmin);
  const client = useQueryClient();
  const key = ["league-records", leagueRecordsChannel];
  const query = useQuery({
    queryKey: key,
    queryFn: loadLeagueRecords,
    enabled: admin && leagueRecordsChannel === "dev",
    retry: false,
    staleTime: 300000,
  });
  const managers = useQuery({
    queryKey: ["league-record-managers"],
    queryFn: async () => {
      const response = await fetch(`${RANKINGS_ENDPOINT}/api/managers`);
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.managers))
        throw new Error("Managers are unavailable.");
      return data.managers as {
        id: string;
        name: string;
        displayName?: string;
      }[];
    },
    enabled: admin && leagueRecordsChannel === "dev",
    retry: false,
    staleTime: 300000,
  });
  const [draft, setDraft] = useState<LeagueRecordState>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  if (!admin || leagueRecordsChannel !== "dev") return null;
  const state = draft || query.data;
  const update = (id: string, field: string, value: string) => {
    if (state)
      setDraft({
        ...state,
        records: state.records.map((record) =>
          record.ID === id ? { ...record, [field]: value } : record,
        ),
      });
  };
  const reload = () => {
    setDraft(undefined);
    setMessage("");
    void query.refetch();
    void managers.refetch();
  };
  const images = [
    ...new Set(
      AWARD_DEFINITIONS.map((award) => award.image.split("/").at(-1)!),
    ),
  ];
  const imageLabel = (image: string) => {
    const award = AWARD_DEFINITIONS.find((definition) =>
      definition.image.endsWith(`/${image}`),
    );
    if (!award) return "Custom trophy";
    const names: Record<string, string> = {
      players: "World Cup Players",
      nations: "World Cup Nations",
      "fantasy-critic": "Fantasy Critic",
      "fantasy-office": "Fantasy Office",
      "formula-one-weekly": "F1 Weekly",
      "formula-one-yearly": "F1 Bets",
    };
    return `${award.year} ${names[award.standings] || award.abbreviation}`;
  };
  const renderRecord = (record: LeagueRecord) => (
    <fieldset
      className={styles.record}
      key={record.ID}
      disabled={busy || !isOnline}
    >
      <legend>{record.Name}</legend>
      {(
        [
          ["DraftCompleted", "Draft complete"],
          ["IsCompleted", "League complete"],
        ] as const
      ).map(([field, label]) => (
        <label className={`toggle-control ${styles.toggle}`} key={field}>
          <span>{label}</span>
          <input
            type="checkbox"
            aria-label={`${record.Name} ${label.toLowerCase()}`}
            checked={record[field] === "TRUE"}
            onChange={(event) =>
              update(record.ID, field, event.target.checked ? "TRUE" : "FALSE")
            }
          />
        </label>
      ))}
      <FloatingField label="Winner">
        <select
          aria-label={`${record.Name} winner`}
          value={record["Winner Manager ID"] || ""}
          disabled={!managers.data}
          onChange={(event) =>
            update(record.ID, "Winner Manager ID", event.target.value)
          }
        >
          <option value="">Not set</option>
          {record["Winner Manager ID"] &&
            !managers.data?.some(
              (manager) => manager.id === record["Winner Manager ID"],
            ) && (
              <option
                value={record["Winner Manager ID"]}
              >{`Manager ${record["Winner Manager ID"]}`}</option>
            )}
          {managers.data?.map((manager) => (
            <option key={manager.id} value={manager.id}>
              {manager.displayName || manager.name}
            </option>
          ))}
        </select>
      </FloatingField>
      <FloatingField label="Winning entry">
        <input
          aria-label={`${record.Name} winning entry`}
          value={record.Winner || ""}
          onChange={(event) => update(record.ID, "Winner", event.target.value)}
          maxLength={1500}
        />
      </FloatingField>
      <FloatingField label="Trophy image">
        <select
          aria-label={`${record.Name} trophy image`}
          value={record["Award Image"] || ""}
          onChange={(event) =>
            update(record.ID, "Award Image", event.target.value)
          }
        >
          <option value="">
            {AWARD_DEFINITIONS.some(
              (award) =>
                award.draftName === record.Name && award.year === record.Year,
            )
              ? "Default trophy"
              : "Not set"}
          </option>
          {record["Award Image"] && !images.includes(record["Award Image"]) && (
            <option value={record["Award Image"]}>
              {imageLabel(record["Award Image"])}
            </option>
          )}
          {images.map((image) => (
            <option key={image} value={image}>
              {imageLabel(image)}
            </option>
          ))}
        </select>
      </FloatingField>
      <FloatingField label="Due date">
        <input
          aria-label={`${record.Name} due date`}
          value={record["Due Date"] || ""}
          onChange={(event) =>
            update(record.ID, "Due Date", event.target.value)
          }
          maxLength={50}
        />
      </FloatingField>
    </fieldset>
  );
  return (
    <section
      className={styles.details}
      aria-labelledby="league-details-heading"
    >
      <h3 id="league-details-heading">League details</h3>
      {query.isLoading && <p role="status">Loading league details…</p>}
      {query.isError && (
        <div className={styles.error}>
          <p role="alert">{query.error.message}</p>
          <button className="action-button" type="button" onClick={reload}>
            Retry league details
          </button>
        </div>
      )}
      {managers.isError && (
        <div className={styles.error}>
          <p role="alert">{managers.error.message}</p>
          <button
            className="action-button"
            type="button"
            onClick={() => void managers.refetch()}
          >
            Retry managers
          </button>
        </div>
      )}
      {state && !query.isError && (
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            if (!draft) return;
            setBusy(true);
            setMessage("");
            try {
              const saved = await requestLeagueRecords(draft);
              client.setQueryData(key, saved);
              setDraft(undefined);
              setMessage("League details saved.");
            } catch (error) {
              setMessage((error as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {state.records
            .filter((record) => year === "all" || record.Year === year)
            .map(renderRecord)}
          <div className={styles.actions}>
            <button
              className="action-button"
              type="submit"
              disabled={!draft || busy || !isOnline}
            >
              {busy ? "Saving…" : "Save league details"}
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
                Cancel details
              </button>
            )}
          </div>
        </form>
      )}
      {message && <p role="status">{message}</p>}
      {message && draft && (
        <button type="button" disabled={busy} onClick={reload}>
          Reload league details
        </button>
      )}
    </section>
  );
}
