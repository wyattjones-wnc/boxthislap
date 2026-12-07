import { FloatingField } from "../../components/FloatingField/FloatingField";
import { questionChoiceKey } from "../../../modules/formulaOneQuestionRules.js";
import type {
  FormulaOneQuestion,
  SeasonProgress,
} from "./FormulaOne2026QuestionsFeature";
import { verdictAnswerSpec } from "./formulaOneVerdictModel";
import styles from "./FormulaOne2026QuestionsFeature.module.css";

export function FormulaOneVerdictChoice({
  question,
  season,
  value,
  onChange,
  label,
  managerBet = false,
}: {
  question: FormulaOneQuestion;
  season?: SeasonProgress;
  value: string;
  onChange: (value: string) => void;
  label: string;
  managerBet?: boolean;
}) {
  const spec = verdictAnswerSpec(question, season, managerBet);
  const key = (value: string) => questionChoiceKey(question, value);
  const canonical = (value: string) =>
    spec.options.find((option) => key(option) === key(value)) || value;
  if (spec.kind === "multiple" || spec.kind === "order") {
    const selected = value
      .split(/[,;\n]/)
      .map((part) => part.trim())
      .filter((part) => spec.kind === "order" || Boolean(part))
      .map(canonical);
    const options = [
      ...spec.options,
      ...selected.filter((option) => option && !spec.options.includes(option)),
    ];
    if (spec.kind === "order")
      return (
        <fieldset className={styles.choiceList}>
          <legend>{label}</legend>
          {spec.options.map((_, index) => (
            <FloatingField key={index}>
              <span>Position {index + 1}</span>
              <select
                aria-label={`${label}: position ${index + 1}`}
                value={selected[index] || ""}
                onChange={(event) => {
                  const next = [...selected];
                  next[index] = event.target.value;
                  onChange(next.join(spec.separator));
                }}
              >
                <option value="">Choose driver</option>
                {options.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </FloatingField>
          ))}
        </fieldset>
      );
    return (
      <fieldset className={styles.choiceList}>
        <legend>{label}</legend>
        {options.map((option) => (
          <label key={option}>
            <input
              type="checkbox"
              checked={selected.includes(option)}
              disabled={
                managerBet &&
                [11, 12, 13].includes(question.number) &&
                !selected.includes(option) &&
                selected.length >= (question.number === 13 ? 3 : 4)
              }
              onChange={(event) =>
                onChange(
                  (event.target.checked
                    ? [...selected, option]
                    : selected.filter((entry) => entry !== option)
                  ).join(spec.separator || "\n"),
                )
              }
            />
            {option}
          </label>
        ))}
      </fieldset>
    );
  }
  if (spec.kind === "race-points") {
    const points = Object.fromEntries(
      value.split(/\r?\n/).flatMap((line) => {
        const match = line.match(/^(.+):\s*([^:]+)$/);
        return match ? [[key(match[1]), match[2]]] : [];
      }),
    );
    return (
      <fieldset className={styles.choiceList}>
        <legend>{label}</legend>
        {spec.options.map((race) => (
          <FloatingField key={race}>
            <span>{race}</span>
            <input
              aria-label={`Points at ${race}`}
              type="number"
              step="any"
              value={points[key(race)] ?? ""}
              onChange={(event) => {
                const next = { ...points, [key(race)]: event.target.value };
                onChange(
                  spec.options
                    .filter(
                      (option) =>
                        next[key(option)] !== undefined &&
                        next[key(option)] !== "",
                    )
                    .map((option) => `${option}: ${next[key(option)]}`)
                    .join("\n"),
                );
              }}
            />
          </FloatingField>
        ))}
      </fieldset>
    );
  }
  return (
    <FloatingField>
      <span>{label}</span>
      {spec.kind === "choice" ? (
        <select
          value={canonical(value)}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">Choose answer</option>
          {value &&
          !spec.options.some((option) => key(option) === key(value)) ? (
            <option value={value}>{value}</option>
          ) : null}
          {spec.options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      ) : spec.kind === "number" ? (
        <input
          type="number"
          step="any"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <textarea
          value={value}
          maxLength={4000}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </FloatingField>
  );
}
