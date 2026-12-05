import {
  parseAwardCatalogCsv,
  planAwardCatalogImport,
} from "../../../modules/fantasyOfficeAwardCatalog.js";
import { useState, useId, type FormEvent } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ContainedDialog } from "../../components/ContainedDialog/ContainedDialog";
import { FloatingField } from "../../components/FloatingField/FloatingField";
import { FANTASY_OFFICE_ENDPOINT } from "../../../modules/siteConfig.js";
import styles from "./FantasyOfficeAwards.module.css";

interface Movie {
  id: string;
  movie: string;
  manager: string;
}
interface Award {
  id: string;
  name: string;
  nominationPoints?: number;
  winnerPoints?: number;
}
interface Entry {
  id: string;
  movieId: string;
  awardId: string;
  category: string;
  nominee: string;
  winner: boolean;
  points: number;
}
interface AwardsData {
  catalog: Award[];
  entries: Entry[];
}
type Editor =
  { kind: "entry"; entry?: Entry } | { kind: "award"; award?: Award };
async function request<T>(
  year: number,
  path = "awards",
  method = "GET",
  body?: object,
): Promise<T> {
  const token =
    method === "GET" ? "" : await window.boxThisLapGetManagerAccessToken?.();
  if (method !== "GET" && !token)
    throw new Error("Sign in as an administrator to continue.");
  const response = await fetch(
    `${FANTASY_OFFICE_ENDPOINT}/api/${method === "GET" ? "" : "admin/"}seasons/${year}/${path}`,
    {
      method,
      headers: {
        Accept: "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    },
  );
  const value = await response.json();
  if (!response.ok || value.ok === false)
    throw new Error(value.error || "Awards could not be saved.");
  if (
    method === "GET" &&
    (!Array.isArray(value.catalog) || !Array.isArray(value.entries))
  ) {
    throw new Error("Awards could not be loaded.");
  }
  return value as T;
}

export function FantasyOfficeAwards({
  year,
  movies,
  canEdit = false,
}: {
  year: number;
  movies: Movie[];
  canEdit?: boolean;
}) {
  const [editor, setEditor] = useState<Editor | null>(null);
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["fantasy-office-awards", year],
    queryFn: () => request<AwardsData>(year),
  });
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ["fantasy-office-awards", year],
      }),
      queryClient.invalidateQueries({ queryKey: ["fantasy-office", year] }),
    ]);
    setEditor(null);
  };
  const mutation = useMutation({
    mutationFn: ({
      path,
      method,
      body,
    }: {
      path: string;
      method: string;
      body?: object;
    }) => request(year, path, method, body),
    onSuccess: refresh,
  });
  const importMutation = useMutation({
    mutationFn: async (file: File) => {
      const rows = planAwardCatalogImport(
        parseAwardCatalogCsv(await file.text()),
        query.data?.catalog || [],
      );
      for (const row of rows) {
        await request(
          year,
          `award-types${row.id ? `/${encodeURIComponent(row.id)}` : ""}`,
          row.id ? "PUT" : "POST",
          row,
        );
      }
    },
    onSettled: refresh,
  });
  const open = (next: Editor) => {
    mutation.reset();
    setEditor(next);
  };
  const data = query.data;
  return (
    <section className={styles.panel} aria-label="Fantasy Office awards">
      <header className={styles.actions}>
        <h3>Awards</h3>
        {canEdit && (
          <button
            type="button"
            className="action-button"
            onClick={() => open({ kind: "entry" })}
            disabled={!data}
          >
            Add nomination
          </button>
        )}
      </header>
      {query.isPending && <p role="status">Loading awards…</p>}
      {query.error && <p role="alert">{query.error.message}</p>}
      {data && (
        <>
          {!data.entries.length && <p>No nominations recorded.</p>}
          <div className={styles.entries}>
            {data.entries.map((entry) => (
              <article key={entry.id}>
                <strong>
                  {movies.find((movie) => movie.id === entry.movieId)?.movie ||
                    "Movie unavailable"}
                </strong>
                <span>
                  {
                    data.catalog.find((award) => award.id === entry.awardId)
                      ?.name
                  }
                </span>
                <span>
                  {[entry.category, entry.nominee].filter(Boolean).join(" · ")}
                </span>
                <span>
                  {entry.winner ? "Winner" : "Nominated"} · {entry.points}{" "}
                  points
                </span>
                {canEdit && (
                  <button
                    className="action-button secondary-action"
                    type="button"
                    onClick={() => open({ kind: "entry", entry })}
                  >
                    Edit nomination
                  </button>
                )}
              </article>
            ))}
          </div>
          <details>
            <summary>Award catalog</summary>
            {canEdit && (
              <>
                <div className={styles.actions}>
                  <button
                    type="button"
                    className="action-button"
                    onClick={() => open({ kind: "award" })}
                  >
                    Add award
                  </button>
                </div>
                <FloatingField label="Import awards CSV">
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    disabled={importMutation.isPending}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) importMutation.mutate(file);
                      event.target.value = "";
                    }}
                  />
                </FloatingField>
                <p>
                  CSV columns: Award ID, Award, Nomination Points, Winner
                  Points. Leave IDs blank for new awards. Keep existing IDs when
                  renaming.
                </p>
                {importMutation.isPending && (
                  <p role="status">Importing awards…</p>
                )}
                {importMutation.error && (
                  <p role="alert">
                    {importMutation.error.message} Earlier rows may have saved;
                    reimport to continue.
                  </p>
                )}
                {importMutation.isSuccess && (
                  <p role="status">Awards imported.</p>
                )}
              </>
            )}
            <button
              type="button"
              className="action-button secondary-action"
              onClick={() => {
                const csv = [
                  "Award ID,Award,Nomination Points,Winner Points",
                  ...data.catalog.map((award) =>
                    [
                      award.id,
                      award.name,
                      award.nominationPoints ?? "",
                      award.winnerPoints ?? "",
                    ]
                      .map(
                        (value) => `"${String(value).replaceAll('"', '""')}"`,
                      )
                      .join(","),
                  ),
                ].join("\r\n");
                const url = URL.createObjectURL(
                  new Blob([csv], { type: "text/csv" }),
                );
                const link = document.createElement("a");
                link.href = url;
                link.download = `fantasy-office-${year}-awards.csv`;
                link.click();
                URL.revokeObjectURL(url);
              }}
            >
              Export awards CSV
            </button>
            {!data.catalog.length && <p>No awards configured.</p>}
            {data.catalog.map((award) => (
              <div className={styles.catalogRow} key={award.id}>
                <strong>{award.name}</strong>
                <span>
                  {award.nominationPoints === undefined
                    ? "Points not configured for this season"
                    : `${award.nominationPoints} nominated · ${award.winnerPoints} winner`}
                </span>
                {canEdit && (
                  <button
                    type="button"
                    className="action-button secondary-action"
                    onClick={() => open({ kind: "award", award })}
                  >
                    Edit {award.name}
                  </button>
                )}
              </div>
            ))}
          </details>
          {canEdit && editor && (
            <AwardEditor
              key={
                editor.kind === "entry"
                  ? editor.entry?.id || "new-entry"
                  : editor.award?.id || "new-award"
              }
              editor={editor}
              movies={movies}
              data={data}
              close={() => setEditor(null)}
              addAward={() => open({ kind: "award" })}
              pending={mutation.isPending}
              error={mutation.error?.message}
              save={(body) => {
                const id =
                  editor.kind === "entry" ? editor.entry?.id : editor.award?.id;
                const resource =
                  editor.kind === "entry" ? "award-entries" : "award-types";
                mutation.mutate({
                  path: `${resource}${id ? `/${encodeURIComponent(id)}` : ""}`,
                  method: id ? "PUT" : "POST",
                  body,
                });
              }}
              remove={
                editor.kind === "entry" && editor.entry
                  ? () =>
                      mutation.mutate({
                        path: `award-entries/${encodeURIComponent(editor.entry!.id)}`,
                        method: "DELETE",
                      })
                  : undefined
              }
            />
          )}
        </>
      )}
    </section>
  );
}

function AwardEditor({
  editor,
  movies,
  data,
  close,
  addAward,
  save,
  remove,
  pending,
  error,
}: {
  editor: Editor;
  movies: Movie[];
  data: AwardsData;
  close: () => void;
  addAward: () => void;
  save: (body: object) => void;
  remove?: () => void;
  pending: boolean;
  error?: string;
}) {
  const formId = useId();
  const [message, setMessage] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [movieId, setMovieId] = useState(
    editor.kind === "entry" ? editor.entry?.movieId || "" : "",
  );
  const [awardId, setAwardId] = useState(
    editor.kind === "entry" ? editor.entry?.awardId || "" : "",
  );
  const [winner, setWinner] = useState(
    editor.kind === "entry" && Boolean(editor.entry?.winner),
  );
  const selectedAward = data.catalog.find((award) => award.id === awardId);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMessage("");
    const form = new FormData(event.currentTarget);
    if (editor.kind === "award") {
      save({
        name: form.get("name"),
        nominationPoints: Number(form.get("nominationPoints")),
        winnerPoints: Number(form.get("winnerPoints")),
      });
    } else {
      if (!movieId || !awardId) {
        setMessage("Select a drafted movie and an award from the options.");
        return;
      }
      save({
        movieId,
        awardId,
        category: form.get("category"),
        nominee: form.get("nominee"),
        winner,
      });
    }
  };
  return (
    <ContainedDialog
      title={editor.kind === "award" ? "Award" : "Nomination"}
      close={close}
      footer={
        <div className={styles.actions}>
          {remove && (
            <button
              type="button"
              disabled={pending}
              className="action-button secondary-action"
              onClick={() =>
                confirmDelete ? remove() : setConfirmDelete(true)
              }
            >
              {confirmDelete ? "Confirm delete" : "Delete nomination"}
            </button>
          )}
          <button
            type="submit"
            form={formId}
            disabled={
              pending ||
              (editor.kind === "entry" &&
                !data.catalog.some(
                  (award) => award.nominationPoints !== undefined,
                ))
            }
            className="action-button"
          >
            {pending ? "Saving…" : "Save"}
          </button>
        </div>
      }
    >
      <form id={formId} className={styles.form} onSubmit={submit}>
        {editor.kind === "award" ? (
          <>
            <FloatingField label="Award name">
              <input
                name="name"
                required
                maxLength={200}
                defaultValue={editor.award?.name || ""}
              />
            </FloatingField>
            <FloatingField label="Nomination points">
              <input
                name="nominationPoints"
                type="number"
                min={0}
                max={1000000}
                step="any"
                required
                defaultValue={editor.award?.nominationPoints}
              />
            </FloatingField>
            <FloatingField label="Winner points">
              <input
                name="winnerPoints"
                type="number"
                min={0}
                max={1000000}
                step="any"
                required
                defaultValue={editor.award?.winnerPoints}
              />
            </FloatingField>
            <p>
              Winner points are the total for a winning entry, replacing
              nomination points.
            </p>
          </>
        ) : (
          <>
            {!data.catalog.some(
              (award) => award.nominationPoints !== undefined,
            ) && (
              <div>
                <p>
                  Add an award and its point values before recording a
                  nomination.
                </p>
                <button
                  type="button"
                  className="action-button"
                  onClick={addAward}
                >
                  Add award
                </button>
              </div>
            )}
            <SearchPicker
              label="Movie"
              options={movies.map((movie) => ({
                id: movie.id,
                label: `${movie.movie} · ${movie.manager}`,
              }))}
              value={movieId}
              change={setMovieId}
            />
            <SearchPicker
              label="Award"
              options={data.catalog
                .filter((award) => award.nominationPoints !== undefined)
                .map((award) => ({ id: award.id, label: award.name }))}
              value={awardId}
              change={setAwardId}
            />
            <FloatingField label="Category">
              <input
                name="category"
                maxLength={200}
                defaultValue={editor.entry?.category || ""}
              />
            </FloatingField>
            <FloatingField label="Nominee">
              <input
                name="nominee"
                maxLength={200}
                defaultValue={editor.entry?.nominee || ""}
              />
            </FloatingField>
            <label>
              <input
                type="checkbox"
                checked={winner}
                onChange={(event) => setWinner(event.target.checked)}
              />{" "}
              Winner
            </label>
            {selectedAward && (
              <p>
                {winner
                  ? selectedAward.winnerPoints
                  : selectedAward.nominationPoints}{" "}
                points
              </p>
            )}
          </>
        )}
        {(error || message) && <p role="alert">{error || message}</p>}
      </form>
    </ContainedDialog>
  );
}

function SearchPicker({
  label,
  options,
  value,
  change,
}: {
  label: string;
  options: { id: string; label: string }[];
  value: string;
  change: (id: string) => void;
}) {
  const listId = useId();
  const [search, setSearch] = useState(
    options.find((option) => option.id === value)?.label || "",
  );
  const [expanded, setExpanded] = useState(false);
  const [active, setActive] = useState(-1);
  const matches = options.filter((option) =>
    option.label.toLowerCase().includes(search.toLowerCase()),
  );
  const select = (option: { id: string; label: string }) => {
    setSearch(option.label);
    change(option.id);
    setExpanded(false);
    setActive(-1);
  };
  return (
    <div
      className={styles.picker}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          setExpanded(false);
      }}
    >
      <FloatingField label={label}>
        <input
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={listId}
          aria-activedescendant={
            expanded && active >= 0 && matches[active]
              ? `${listId}-${active}`
              : undefined
          }
          value={search}
          required
          autoComplete="off"
          onFocus={() => setExpanded(true)}
          onChange={(event) => {
            setSearch(event.target.value);
            change("");
            setExpanded(true);
            setActive(-1);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              setExpanded(false);
            }
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setExpanded(true);
              setActive((index) =>
                Math.max(
                  0,
                  Math.min(
                    matches.length - 1,
                    index + (event.key === "ArrowDown" ? 1 : -1),
                  ),
                ),
              );
            }
            if (event.key === "Enter" && expanded) {
              event.preventDefault();
              if (matches[active]) select(matches[active]);
            }
          }}
        />
      </FloatingField>
      {expanded && (
        <div
          id={listId}
          role="listbox"
          aria-label={`${label} options`}
          className={styles.options}
        >
          {matches.map((option, index) => (
            <button
              id={`${listId}-${index}`}
              type="button"
              role="option"
              aria-selected={index === active}
              key={option.id}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => select(option)}
            >
              {option.label}
            </button>
          ))}
          {!matches.length && <span>No matches</span>}
        </div>
      )}
    </div>
  );
}
