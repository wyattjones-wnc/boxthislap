import { useSyncExternalStore } from "react";
export type FormulaOneQuestionDataset = "main" | "pretesting";
let selected: FormulaOneQuestionDataset = "main";
const listeners = new Set<() => void>();
export const questionDatasetKey = (dataset: FormulaOneQuestionDataset) =>
  ["formula-one", 2026, "questions", dataset] as const;
export function setQuestionDataset(dataset: FormulaOneQuestionDataset) {
  selected = dataset;
  listeners.forEach((listener) => listener());
}
export function useQuestionDataset() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => selected,
    () => "main" as const,
  );
}
