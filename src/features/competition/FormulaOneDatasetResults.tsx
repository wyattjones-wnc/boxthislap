import { lazy, Suspense, type ReactNode } from "react";
import { FormulaOneDatasetSelect } from "./FormulaOneDatasetSelect";
import { useQuestionDataset } from "./formulaOneQuestionDataset";
import styles from "./FormulaOne2026QuestionsFeature.module.css";
const PretestingResults = lazy(() =>
  import("./FormulaOnePretestingResults").then((module) => ({
    default: module.FormulaOnePretestingResults,
  })),
);
export function FormulaOneDatasetResults({
  heading,
  children,
}: {
  heading: ReactNode;
  children: ReactNode;
}) {
  const context = useQuestionDataset();
  return (
    <>
      {heading}
      <div className={`formula-one-controls ${styles.datasetResultsControls}`}>
        <FormulaOneDatasetSelect />
      </div>
      <div hidden={context !== "main"}>{children}</div>
      {context === "pretesting" ? (
        <Suspense fallback={<p>Loading Pretesting results...</p>}>
          <PretestingResults />
        </Suspense>
      ) : null}
    </>
  );
}
