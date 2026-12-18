import { useState } from "react";
import { getFormulaOneQuestionProgress } from "../../../modules/formulaOneProgress.js";
import type {
  FormulaOneQuestion,
  SeasonProgress,
  QuestionProgress,
  ProgressSection,
} from "./FormulaOne2026QuestionsFeature";
import styles from "./FormulaOne2026QuestionsFeature.module.css";

function EvidenceTable({
  label,
  entries,
  unit,
  nameLabel = "Name",
}: ProgressSection & { nameLabel?: string }) {
  if (!entries.length) return null;
  return (
    <table className={styles.evidenceTable}>
      <caption>{label}</caption>
      <thead>
        <tr>
          <th scope="col">{nameLabel}</th>
          <th scope="col">
            {unit === "appearances" ? "Count" : unit || "Result"}
          </th>
        </tr>
      </thead>
      <tbody>
        {entries.map(([name, value], index) => (
          <tr key={`${name}:${index}`}>
            <th scope="row">{name}</th>
            <td>{value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
export function FormulaOneQuestionEvidence({
  question,
  season,
  loading,
  error,
  onRetry,
  heading = true,
}: {
  question: FormulaOneQuestion;
  season?: SeasonProgress;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
  heading?: boolean;
}) {
  // Evidence remains available after a question has a saved final answer.
  const progress = season
    ? (getFormulaOneQuestionProgress(
        { ...question, answer: "" },
        season,
      ) as QuestionProgress | null)
    : null;
  return (
    <section className={styles.evidence} aria-label="Supporting data">
      {heading ? <h3>Supporting data</h3> : null}
      {loading ? (
        <p role="status">Loading approved results...</p>
      ) : error ? (
        <>
          <p role="status">Supporting data could not be loaded.</p>
          {onRetry ? (
            <button className="footer-copy-link" onClick={onRetry}>
              Retry supporting data
            </button>
          ) : null}
        </>
      ) : progress ? (
        <>
          <p>
            Approved results · {season?.completedRounds || 0} Grand Prix
            completed
          </p>
          <EvidenceTable
            {...progress}
            nameLabel={
              [11, 12, 13].includes(question.number) ? "Grand Prix" : "Name"
            }
          />
          {progress.sections?.map((section, index) => (
            <EvidenceTable key={index} {...section} />
          ))}
          {progress.details?.map((detail, index) => (
            <p key={index}>{detail}</p>
          ))}
        </>
      ) : (
        <p>No supporting results are available for this question.</p>
      )}
    </section>
  );
}

export function FormulaOneQuestionDataDisclosure(
  props: Omit<Parameters<typeof FormulaOneQuestionEvidence>[0], "heading">,
) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className={styles.evidenceDisclosure}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>Supporting data</summary>
      {open ? <FormulaOneQuestionEvidence {...props} heading={false} /> : null}
    </details>
  );
}
