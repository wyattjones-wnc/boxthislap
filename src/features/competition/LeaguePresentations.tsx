import { useEffect, useState } from "react";
import {
  captureResults,
  exportPresentations,
  presentationKey,
  readPresentations,
  type LeagueSnapshot,
} from "./leaguePresentations";
import styles from "./LeaguePresentations.module.css";

export function SaveLeagueResults({
  root,
  title,
}: {
  root: Element;
  title: string;
}) {
  const [message, setMessage] = useState("");
  return (
    <div data-presentation-controls className={styles.controls}>
      <button
        type="button"
        onClick={() => {
          try {
            const results = captureResults(root);
            if (
              !results ||
              /loading|unable to load|no .* (available|loaded)/i.test(results)
            ) {
              setMessage("Wait for results to load before saving.");
              return;
            }
            const route = root.getAttribute("data-page") || root.id;
            const items = readPresentations();
            const previous = items.find((item) => item.route === route);
            const snapshot = {
              route,
              title: previous?.title || title,
              results,
              notes: previous?.notes || "",
              savedAt: new Date().toISOString(),
            };
            localStorage.setItem(
              presentationKey,
              JSON.stringify([
                ...items.filter((item) => item.route !== route),
                snapshot,
              ]),
            );
            window.dispatchEvent(new Event("league-presentations-changed"));
            setMessage(
              "Results saved. Open Leagues → Saved presentations to review and export.",
            );
          } catch {
            setMessage(
              "Could not save results. Check that browser storage is available.",
            );
          }
        }}
      >
        Save / update results for slides
      </button>
      <p role="status">{message}</p>
    </div>
  );
}

export function LeaguePresentations() {
  const [items, setItems] = useState<LeagueSnapshot[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  function load() {
    try {
      setItems(readPresentations());
    } catch {
      setMessage("Could not read saved presentations. Check browser storage.");
    }
  }
  useEffect(() => {
    window.addEventListener("league-presentations-changed", load);
    return () =>
      window.removeEventListener("league-presentations-changed", load);
  }, []);
  function save(next: LeagueSnapshot[]) {
    try {
      localStorage.setItem(presentationKey, JSON.stringify(next));
      setItems(next);
      setMessage("Changes saved.");
    } catch {
      setMessage("Could not save changes. Check browser storage.");
    }
  }
  return (
    <details
      className={styles.panel}
      onToggle={(event) => {
        if (event.currentTarget.open) load();
      }}
    >
      <summary>Saved presentations</summary>
      <p>
        Open a league results or standings page and choose “Save / update
        results for slides”. Saves stay in this browser. Saving that page again
        replaces its results and keeps your title and notes.
      </p>
      <p>
        Review the captured results below. Export a PowerPoint file, then open
        it in Google Slides using File → Open → Upload. Export again after
        updates; imported decks do not sync automatically.
      </p>
      {!items.length && <p>No saved results yet.</p>}
      {items.map((item, index) => (
        <article key={item.route} className={styles.item}>
          <a href={`#${item.route}`}>Open source results to update</a>
          <p>Saved {new Date(item.savedAt).toLocaleString()}</p>
          {(
            [
              ["title", "Slide title"],
              ["results", "Results"],
              ["notes", "Speaker notes"],
            ] as const
          ).map(([key, label]) => (
            <label key={key}>
              {label}
              <textarea
                rows={key === "results" ? 10 : 2}
                value={item[key]}
                onChange={(event) =>
                  setItems(
                    items.map((entry, i) =>
                      i === index
                        ? { ...entry, [key]: event.target.value }
                        : entry,
                    ),
                  )
                }
              />
            </label>
          ))}
          <button type="button" onClick={() => save(items)}>
            Save edits
          </button>{" "}
          <button
            type="button"
            onClick={() => save(items.filter((_, i) => i !== index))}
          >
            Remove {item.title}
          </button>
        </article>
      ))}
      <button
        type="button"
        disabled={
          busy ||
          !items.length ||
          items.some((item) => !item.results.trim() || !item.title.trim())
        }
        onClick={async () => {
          setBusy(true);
          try {
            await exportPresentations(items);
            setMessage(
              "PowerPoint exported. Upload it in Google Slides to present or edit.",
            );
          } catch {
            setMessage("Export failed. Please try again.");
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Exporting…" : "Export all to PowerPoint / Google Slides"}
      </button>
      <p role="status">{message}</p>
    </details>
  );
}
