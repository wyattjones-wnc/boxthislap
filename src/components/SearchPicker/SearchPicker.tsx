import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { FloatingField } from "../FloatingField/FloatingField";
import styles from "./SearchPicker.module.css";
export interface SearchOption {
  id: string;
  label: string;
}
export function SearchPicker({
  label,
  value,
  options,
  change,
  input,
  create,
  loading = false,
  error,
  retry,
  disabled = false,
  maxLength = 180,
  filterOptions = true,
  renderOption,
}: {
  filterOptions?: boolean;
  renderOption?: (option: SearchOption) => ReactNode;
  label: string;
  value: string;
  options: SearchOption[];
  change: (option: SearchOption) => void;
  input: (text: string) => void;
  create?: (name: string) => void;
  loading?: boolean;
  error?: string;
  retry?: () => void;
  disabled?: boolean;
  maxLength?: number;
}) {
  const id = useId(),
    container = useRef<HTMLDivElement>(null);
  const [searching, setSearching] = useState(false);
  const [expanded, setExpanded] = useState(false),
    [active, setActive] = useState(-1);
  const normalize = (s: string) =>
    s.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
  const exact = options.some((o) => normalize(o.label) === normalize(value));
  const matches = options
    .filter(
      (o) =>
        !filterOptions ||
        (!searching && exact) ||
        normalize(o.label).includes(normalize(value)),
    )
    .slice(0, 40);
  const canCreate = Boolean(
    create && value.trim() && !exact && !loading && !error,
  );
  const total = matches.length + (canCreate ? 1 : 0);
  const select = (index: number) => {
    if (index === matches.length && canCreate) create?.(value.trim());
    else if (matches[index]) change(matches[index]);
    setExpanded(false);
    setSearching(false);
    setActive(-1);
  };
  useEffect(() => {
    if (expanded && active >= 0)
      document
        .getElementById(`${id}-${active}`)
        ?.scrollIntoView?.({ block: "nearest" });
  }, [expanded, active, id]);
  return (
    <div
      ref={container}
      className={styles.picker}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          setExpanded(false);
          setActive(-1);
        }
      }}
    >
      <FloatingField label={label}>
        <input
          aria-label={label}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={id}
          aria-activedescendant={
            expanded && active >= 0 && active < total
              ? `${id}-${active}`
              : undefined
          }
          autoComplete="off"
          maxLength={maxLength}
          disabled={disabled}
          value={value}
          onFocus={() => setExpanded(true)}
          onChange={(e) => {
            input(e.target.value);
            setSearching(true);
            setExpanded(true);
            setActive(-1);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape" && expanded) {
              e.preventDefault();
              e.stopPropagation();
              setExpanded(false);
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setExpanded(true);
              setActive((i) =>
                Math.max(
                  0,
                  Math.min(total - 1, i + (e.key === "ArrowDown" ? 1 : -1)),
                ),
              );
            }
            if (e.key === "Enter" && expanded) {
              e.preventDefault();
              if (total) select(active >= 0 ? active : 0);
            }
          }}
        />
      </FloatingField>
      {expanded ? (
        <div className={styles.dropdown}>
          <div id={id} role="listbox" aria-label={`${label} options`}>
            {matches.map((option, i) => (
              <button
                id={`${id}-${i}`}
                type="button"
                tabIndex={-1}
                role="option"
                aria-selected={active === i}
                key={option.id}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => select(i)}
              >
                {renderOption ? renderOption(option) : option.label}
              </button>
            ))}
            {canCreate ? (
              <button
                id={`${id}-${matches.length}`}
                type="button"
                tabIndex={-1}
                role="option"
                aria-selected={active === matches.length}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => select(matches.length)}
              >
                Add “{value.trim()}”
              </button>
            ) : null}
          </div>
          {loading ? (
            <span role="status">Loading…</span>
          ) : error ? (
            <span role="status">
              {error}{" "}
              {retry ? (
                <button type="button" onClick={retry}>
                  Retry
                </button>
              ) : null}
            </span>
          ) : !total ? (
            <span>No matches</span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
