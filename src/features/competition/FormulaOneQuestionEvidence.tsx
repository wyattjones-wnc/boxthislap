import { getFormulaOneQuestionProgress } from "../../../modules/formulaOneProgress.js";
import type {
  FormulaOneQuestion,
  SeasonProgress,
  QuestionProgress,
  ProgressSection,
} from "./FormulaOne2026QuestionsFeature";
import styles from "./FormulaOne2026QuestionsFeature.module.css";

function EvidenceTable({ label, entries, unit }: ProgressSection) {
  if (!entries.length) return null;
  return (
    <table className={styles.evidenceTable}>
      <caption>{label}</caption>
      <thead>
        <tr>
          <th scope="col">Name</th>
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
}: {
  question: FormulaOneQuestion;
  season?: SeasonProgress;
  loading?: boolean;
}) {
  // Saved answers still need evidence when an administrator revisits a verdict.
  const progress = season
    ? (getFormulaOneQuestionProgress(
        { ...question, answer: "" },
        season,
      ) as QuestionProgress | null)
    : null;
  return (
    <section className={styles.evidence} aria-label="Supporting data">
      <h3>Supporting data</h3>
      {loading ? (
        <p role="status">Loading approved results...</p>
      ) : progress ? (
        <>
          <p>
            Approved results · {season?.completedRounds || 0} Grand Prix
            completed
          </p>
          <EvidenceTable {...progress} />
          {progress.sections?.map((section, index) => (
            <EvidenceTable key={index} {...section} />
          ))}
          {progress.details?.map((detail, index) => (
            <p key={index}>{detail}</p>
          ))}
        </>
      ) : (
        <p>
          No supporting results are available for this question. Verify the
          answer manually or skip for now.
        </p>
      )}
    </section>
  );
}
