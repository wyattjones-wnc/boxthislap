import { useState } from "react";
import { FANTASY_OFFICE_ENDPOINT } from "../../../modules/siteConfig.js";
import type { ExportSeason, ExportAwards } from "./fantasyOfficeExport";
import styles from "./FantasyOfficeExport.module.css";
async function read<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok)
    throw new Error("Results could not be loaded. Please try again.");
  const data = await response.json();
  if (data.ok === false)
    throw new Error(data.error || "Results could not be loaded.");
  return data;
}
export function FantasyOfficeExport({ year }: { year: 2025 | 2026 }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  return (
    <section
      data-presentation-controls
      className={styles.export}
      aria-label="Presentation data export"
    >
      <div>
        <h3>Presentation data</h3>
        <p>Download results for an agent to use with your reference deck.</p>
      </div>
      <button
        type="button"
        className="league-card-link"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setMessage("");
          try {
            const base = `${FANTASY_OFFICE_ENDPOINT}/api/seasons/${year}`;
            const [season, awards] = await Promise.allSettled([
              read<ExportSeason>(base),
              read<ExportAwards>(`${base}/awards`),
            ]);
            if (season.status === "rejected") throw season.reason;
            const awardData =
              awards.status === "fulfilled" &&
              Array.isArray(awards.value.catalog) &&
              Array.isArray(awards.value.entries) &&
              Array.isArray(awards.value.events)
                ? {
                    catalog: awards.value.catalog,
                    entries: awards.value.entries,
                    events: awards.value.events,
                  }
                : null;
            const { buildFantasyOfficeExport } =
              await import("./fantasyOfficeExport");
            const data = buildFantasyOfficeExport(
              year,
              season.value,
              awardData,
              new URL(`#fantasy-office-${year}-results`, location.href).href,
            );
            const url = URL.createObjectURL(
              new Blob([JSON.stringify(data, null, 2)], {
                type: "application/json",
              }),
            );
            const link = document.createElement("a");
            link.href = url;
            link.download = `fantasy-office-${year}-presentation-data.json`;
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            setMessage(
              awardData
                ? "Downloaded. Attach this file and your reference PDF to the agent."
                : "Downloaded with scores. Award nomination details were unavailable.",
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
        {busy ? "Exporting…" : "Export presentation data"}
      </button>
      <p role="status" className={styles.status}>
        {message}
      </p>
    </section>
  );
}
