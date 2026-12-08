import { useState } from "react";
import styles from "./FantasyOfficeExport.module.css";
export type ExportKind =
  "fantasy-critic" | "formula-one-yearly" | "formula-one-weekly";
declare global {
  interface Window {
    boxThisLapGetLeaguePresentationData?: (options: {
      kind: ExportKind;
      year: number;
    }) => Promise<Record<string, unknown>>;
  }
}
export function LeagueResultExport({
  kind,
  year,
  label = "Export presentation data",
}: {
  kind: ExportKind;
  year: number;
  label?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  return (
    <div className={styles.export} data-presentation-controls>
      <button
        className="league-card-link"
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setMessage("");
          try {
            if (!window.boxThisLapGetLeaguePresentationData)
              throw new Error("The site is still loading. Please try again.");
            const data = await window.boxThisLapGetLeaguePresentationData({
              kind,
              year,
            });
            if (data.year !== year || data.league !== kind)
              throw new Error(
                "Results do not match the requested league and season.",
              );
            const url = URL.createObjectURL(
              new Blob([JSON.stringify(data, null, 2)], {
                type: "application/json",
              }),
            );
            const link = document.createElement("a");
            link.href = url;
            link.download = `${kind}-${year}-presentation-data.json`;
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            setMessage(
              "Downloaded. Attach this file and your design reference to the agent.",
            );
          } catch (error) {
            setMessage(
              error instanceof Error
                ? error.message
                : "Export failed. Please try again.",
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Exporting…" : label}
      </button>
      <p role="status" className={styles.status}>
        {message}
      </p>
    </div>
  );
}
