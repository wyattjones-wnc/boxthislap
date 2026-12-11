import { useQuery } from "@tanstack/react-query";
import { useAppState } from "../../app/providers";
import { buildQuestionResults } from "../../../modules/formulaOneQuestions.js";
import { loadQuestionDataset } from "./formulaOneQuestionData";
import { questionDatasetKey } from "./formulaOneQuestionDataset";
import styles from "./FormulaOne2026QuestionsFeature.module.css";
export function FormulaOnePretestingResults() {
  const { route } = useAppState();
  const questions = useQuery({
    queryKey: questionDatasetKey("pretesting"),
    queryFn: ({ signal }) => loadQuestionDataset(signal, "pretesting"),
    enabled: route === "formula-1-2026-results",
  });
  const standings = buildQuestionResults(questions.data || [], []).standings;
  return (
    <>
      <div className="table-wrap">
        <table
          aria-label="Pretesting results"
          className={styles.datasetStandings}
        >
          <thead>
            <tr>
              <th scope="col">Rank</th>
              <th scope="col">Manager</th>
              <th scope="col">Points</th>
            </tr>
          </thead>
          <tbody>
            {questions.isPending ? (
              <tr>
                <td colSpan={3}>Loading Pretesting results...</td>
              </tr>
            ) : questions.isError ? (
              <tr>
                <td colSpan={3}>Pretesting results are unavailable.</td>
              </tr>
            ) : (
              standings.map((row) => (
                <tr key={row.manager}>
                  <td>{row.rank}</td>
                  <th scope="row">{row.manager}</th>
                  <td>
                    {Number.isInteger(row.points)
                      ? row.points
                      : row.points.toFixed(2)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {questions.data?.some(
        (question) => !question.answer && !question.verdict,
      ) ? (
        <p className={styles.resultsNote}>
          Scores include finalized questions only. Pending verdicts remain
          unscored.
        </p>
      ) : null}
    </>
  );
}
