import { useState } from "react";
import { FloatingField } from "../../components/FloatingField/FloatingField";
import type { Award, Entry, Movie } from "./FantasyOfficeAwards";
import type { AwardAnnouncement } from "./FantasyOfficeAwardDates";
import styles from "./FantasyOfficeAwards.module.css";

const normalized = (value: string) => value.trim().toLowerCase();
export function missingWinnerGroups(catalog: Award[], entries: Entry[]) {
  return [...catalog]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((award) => {
      const awardEntries = entries.filter(
        (entry) => entry.awardId === award.id,
      );
      const categories = award.categories?.length
        ? award.categories
        : [...new Set(awardEntries.map((entry) => entry.category))].map(
            (name) => ({ id: "", name, winnerPoints: award.winnerPoints }),
          );
      const missing = categories
        .filter(
          (category) =>
            category.winnerPoints !== null &&
            category.winnerPoints !== undefined,
        )
        .map((category) => ({
          ...category,
          entries: awardEntries.filter((entry) =>
            category.id && entry.categoryId
              ? entry.categoryId === category.id
              : normalized(entry.category) === normalized(category.name),
          ),
        }))
        .filter((category) => !category.entries.some((entry) => entry.winner))
        .sort((a, b) => a.name.localeCompare(b.name));
      return { award, missing };
    })
    .filter((group) => group.missing.length);
}

export function FantasyOfficeWinnerChecklist({
  catalog,
  pending,
  entries,
  movies,
  events,
  choose,
  add,
}: {
  catalog: Award[];
  pending: boolean;
  entries: Entry[];
  movies: Movie[];
  events: AwardAnnouncement[];
  choose: (entry: Entry) => void;
  add: (awardId: string, categoryId: string, category: string) => void;
}) {
  const [awardId, setAwardId] = useState("");
  const [search, setSearch] = useState("");
  const groups = missingWinnerGroups(catalog, entries);
  const shown = groups
    .filter((group) => !awardId || group.award.id === awardId)
    .map((group) => ({
      ...group,
      missing: group.missing.filter((category) =>
        `${group.award.name} ${category.name}`
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
      ),
    }))
    .filter((group) => group.missing.length);
  const moviesById = new Map(movies.map((movie) => [movie.id, movie]));
  return (
    <section className={styles.panel} aria-label="Winner checklist">
      <p>
        Categories with no recorded winner, including undrafted movies. Winners
        outside the saved movie list may be unrecorded.
      </p>
      <div className={styles.filters}>
        <FloatingField label="Award giver">
          <select
            value={awardId}
            onChange={(event) => setAwardId(event.target.value)}
          >
            <option value="">All award givers</option>
            {catalog.map((award) => (
              <option key={award.id} value={award.id}>
                {award.name}
              </option>
            ))}
          </select>
        </FloatingField>
        <FloatingField label="Search categories">
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </FloatingField>
      </div>
      <p role="status">
        {shown.reduce((sum, group) => sum + group.missing.length, 0)} categories
        missing a winner
      </p>
      {!shown.length && (
        <p>
          {groups.length
            ? "No categories match these filters."
            : "No categories are missing a recorded winner."}
        </p>
      )}
      {shown.map(({ award, missing }) => (
        <details
          className={styles.group}
          key={award.id}
          open={Boolean(awardId)}
        >
          <summary aria-label={`${award.name} missing winners`}>
            <strong>{award.name}</strong>
            <span>{missing.length} missing</span>
          </summary>
          <div className={styles.entries}>
            {missing.map((category) => {
              const date =
                events.find(
                  (event) =>
                    event.awardId === award.id &&
                    event.eventType === "winner" &&
                    event.categoryId === category.id,
                )?.eventDate ||
                events.find(
                  (event) =>
                    event.awardId === award.id &&
                    event.eventType === "winner" &&
                    !event.categoryId,
                )?.eventDate;
              return (
                <article
                  className={styles.winnerCategory}
                  key={category.id || category.name}
                >
                  <h3>{category.name || "General award"}</h3>
                  {date && (
                    <p>
                      Winner announcement: <time dateTime={date}>{date}</time>
                    </p>
                  )}
                  {category.entries.length ? (
                    category.entries.map((entry) => {
                      const movie = moviesById.get(entry.movieId);
                      return (
                        <div className={styles.winnerNominee} key={entry.id}>
                          <span>
                            <strong>
                              {movie?.movie || "Movie unavailable"}
                            </strong>
                            {movie?.undrafted && " · Undrafted"}
                            {entry.nominee && ` · ${entry.nominee}`}
                          </span>
                          <button
                            type="button"
                            className="action-button secondary-action"
                            disabled={pending}
                            onClick={() => choose(entry)}
                          >
                            Mark winner
                          </button>
                        </div>
                      );
                    })
                  ) : (
                    <p>No nominations recorded.</p>
                  )}
                  <button
                    type="button"
                    className="action-button secondary-action"
                    disabled={pending}
                    onClick={() => add(award.id, category.id, category.name)}
                  >
                    Add winner
                  </button>
                </article>
              );
            })}
          </div>
        </details>
      ))}
    </section>
  );
}
