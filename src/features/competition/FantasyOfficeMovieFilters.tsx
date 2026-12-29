import { useId, useState } from "react";
import { Filter } from "lucide-react";
import styles from "./FantasyOffice2026Feature.module.css";

export function FantasyOfficeMovieFilters({
  simplified,
  onSimplifiedChange,
  undrafted = false,
  onUndraftedChange,
}: {
  undrafted?: boolean;
  onUndraftedChange?: (value: boolean) => void;
  simplified: boolean;
  onSimplifiedChange: (value: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className={styles.movieFilters}>
      <button
        className="icon-action-button"
        type="button"
        aria-label="Movie filters"
        title="Movie filters"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <Filter aria-hidden="true" />
      </button>
      <div id={id} hidden={!open}>
        {onUndraftedChange && (
          <label className={styles.filterRow}>
            <span>Undrafted movies</span>
            <input
              type="checkbox"
              role="switch"
              checked={undrafted}
              onChange={(event) => onUndraftedChange(event.target.checked)}
            />
          </label>
        )}
        <label className={styles.filterRow}>
          <span>Simplify columns</span>
          <input
            type="checkbox"
            role="switch"
            checked={simplified}
            onChange={(event) => onSimplifiedChange(event.target.checked)}
          />
        </label>
      </div>
    </div>
  );
}
