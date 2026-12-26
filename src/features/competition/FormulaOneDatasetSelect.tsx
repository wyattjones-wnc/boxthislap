import { FloatingField } from "../../components/FloatingField/FloatingField";
import {
  setQuestionDataset,
  useQuestionDataset,
  type FormulaOneQuestionDataset,
} from "./formulaOneQuestionDataset";
export function FormulaOneDatasetSelect() {
  const selected = useQuestionDataset();
  return (
    <FloatingField className="select-control">
      <span>Predictions</span>
      <select
        value={selected}
        onChange={(event) =>
          setQuestionDataset(event.target.value as FormulaOneQuestionDataset)
        }
      >
        <option value="main">Current</option>
        <option value="pretesting">Pretesting</option>
      </select>
    </FloatingField>
  );
}
