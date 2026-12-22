import {
  normalizeFormulaOneName,
  normalizeFormulaOneConstructor,
  normalizeFormulaOneRoundName,
} from "./formulaOneProgress.js";

// Source: the 2026 prediction form supplied by the league administrator.
export const FORMULA_ONE_QUESTION_RULES_SOURCE =
  "https://docs.google.com/forms/d/e/1FAIpQLScRTMhTHMH_jtZssZxaok05DDwf34nXs1e9d_GPC76LfKMUrA/viewform";
export const FORMULA_ONE_2026_DRIVERS = [
  "Lando Norris",
  "Oscar Piastri",
  "George Russell",
  "Andrea Kimi Antonelli",
  "Max Verstappen",
  "Isack Hadjar",
  "Charles Leclerc",
  "Lewis Hamilton",
  "Alexander Albon",
  "Carlos Sainz",
  "Liam Lawson",
  "Arvid Lindblad",
  "Fernando Alonso",
  "Lance Stroll",
  "Esteban Ocon",
  "Oliver Bearman",
  "Nico Hulkenberg",
  "Gabriel Bortoleto",
  "Pierre Gasly",
  "Franco Colapinto",
  "Valtteri Bottas",
  "Sergio Perez",
];
const driverNames = FORMULA_ONE_2026_DRIVERS;
export const FORMULA_ONE_2026_TEAMS = [
  "McLaren",
  "Mercedes",
  "Red Bull Racing",
  "Ferrari",
  "Williams",
  "Racing Bulls",
  "Aston Martin",
  "Haas F1 Team",
  "Audi",
  "Alpine",
  "Cadillac",
];
function driverKey(value) {
  const key = normalizeFormulaOneName(value.replace(/\([^)]*\)/g, ""));
  const candidates = driverNames.filter((name) => {
    const words = normalizeFormulaOneName(name).split(" ");
    return (
      words.join(" ") === key ||
      words[0] === key ||
      words.at(-1) === key ||
      (key === "kimi antonelli" && words.at(-1) === "antonelli") ||
      (key === "kimi" && words.at(-1) === "antonelli") ||
      (key === "alex albon" && words.at(-1) === "albon") ||
      (key === "alex" && words.at(-1) === "albon") ||
      (key === "esterban ocon" && words.at(-1) === "ocon")
    );
  });
  return candidates.length === 1 ? normalizeFormulaOneName(candidates[0]) : key;
}
export function questionChoiceKey(question, value) {
  const number = Number(question.number);
  const key = normalizeFormulaOneName(value);
  if ([11, 12, 13].includes(number))
    return normalizeFormulaOneRoundName(
      value.replace(/^USA\s*\(([^)]+)\)$/i, "$1"),
    );
  if (number === 5 || number === 6)
    return value
      .split(/\s+and\s+|\s*&\s*/i)
      .map(driverKey)
      .sort()
      .join(" and ");
  if ([22, 23, 24, 26, 27].includes(number))
    return normalizeFormulaOneName(normalizeFormulaOneConstructor(value));
  if (number === 21) {
    if (/\b(first|opening)\b/.test(key)) return "first";
    if (/\b(middle|second)\b/.test(key)) return "middle";
    if (/\b(last|final|third)\b/.test(key)) return "last";
  }
  if (["true", "yes"].includes(key)) return "true";
  if (["false", "no"].includes(key)) return "false";
  return driverKey(value);
}
export function defaultQuestionVerdict(question) {
  const number = Number(question.number);
  const base = { answer: question.answer || "", overrides: {} };
  if (/bold prediction/i.test(question.question))
    return { ...base, mode: "manual" };
  if (number === 2) return { ...base, mode: "podium" };
  if (number === 10) return { ...base, mode: "championship" };
  if (number === 11 || number === 12) return { ...base, mode: "race-points" };
  if (number === 13) return { ...base, mode: "dnf" };
  if (number === 14)
    return { ...base, mode: "numeric", maximum: 60, penalty: 1, minimum: null };
  if ([15, 16, 20].includes(number)) return { ...base, mode: "rounded" };
  if (number === 29)
    return { ...base, mode: "numeric", maximum: 25, penalty: 5, minimum: 0 };
  return {
    ...base,
    mode: "exact",
    correct: number === 1 ? 50 : 25,
    incorrect: 0,
  };
}
export function questionRuleDescription(question) {
  const number = Number(question.number);
  if (/bold prediction/i.test(question.question))
    return "50 points if correct, subject to the group verdict.";
  if (number === 1) return "50 points for the correct champion.";
  if (number === 2)
    return "+10 per correct driver; −5 per missed podium driver or incorrect choice.";
  if (number === 10)
    return "25 points per driver shared between the closest championship-order predictions. Enter the complete final driver order, one driver per line, excluding replacements.";
  if ([11, 12].includes(number))
    return "Sum the driver's Grand Prix points at the four chosen races. Enter race: points, one race per line.";
  if (number === 13)
    return "10 points per correct race. Enter the eligible Grand Prix, separated by commas or lines.";
  if (number === 14)
    return "60 points for exact; lose 1 point for every point away.";
  if ([15, 16, 20].includes(number))
    return "25 for the correctly rounded answer, 18 for rounding the other way, 12 for one removed from either. Enter the unrounded difference.";
  if ([18, 19].includes(number) || (number >= 57 && number <= 67))
    return "25 for the correct driver; no points for a tie.";
  if (number === 26)
    return "25 points; tied constructors are both correct. Enter accepted answers on separate lines.";
  if (number === 29)
    return "25 for exact, then 20 / 15 / 10 / 5 for one / two / three / four away.";
  return "25 points for a correct answer.";
}
