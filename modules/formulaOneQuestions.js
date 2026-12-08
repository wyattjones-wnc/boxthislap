import { questionChoiceKey } from "./formulaOneQuestionRules.js";
import { parseCsvRows } from "../dataLoader.js";
import { normalizeFormulaOneQuestionText } from "./formulaOneProgress.js";

export function parseFormulaOneQuestions(csv, year = 2026) {
  const rows = parseCsvRows(csv).filter((row) =>
    row.some((value) => value.trim()),
  );
  if (rows[1]?.[0] !== "Question" || rows[1]?.[1] !== "Answer")
    throw new Error("Formula 1 questions could not be read.");
  const managers = (rows[0] || [])
    .map((name, column) => ({ name: name.trim(), column }))
    .filter(({ name, column }) => name && column >= 2);
  return rows
    .slice(2)
    .filter((row) => row[0]?.trim().toLowerCase() !== "total")
    .map((row, index) => {
      const question = {
        id: `question-${index + 1}`,
        number: index + 1,
        question: row[0]?.trim() || "",
        answer: row[1]?.trim() || "",
        bets: managers.map(({ name, column }) => {
          const raw = row[column + 1]?.trim() || "";
          return {
            manager: name,
            bet: row[column]?.trim() || "",
            points: raw && Number.isFinite(Number(raw)) ? Number(raw) : raw,
          };
        }),
      };
      return {
        ...question,
        question: normalizeFormulaOneQuestionText(question, String(year)),
      };
    })
    .filter((question) => question.question);
}

export function questionSource(question) {
  return JSON.stringify({
    question: question.question,
    bets: question.bets.map(({ manager, bet, originalBet }) => ({
      manager,
      bet: originalBet ?? bet,
    })),
  });
}

function finite(value, label) {
  if (
    (typeof value !== "number" && typeof value !== "string") ||
    String(value).trim() === "" ||
    !Number.isFinite(Number(value)) ||
    Math.abs(Number(value)) > 1e6
  )
    throw new Error(`${label} must be a number between -1000000 and 1000000.`);
  return Number(value);
}
const list = (question, value) => [
  ...new Set(
    String(value)
      .split(/[,;\n]/)
      .map((entry) => entry.trim())
      .filter(Boolean)
      .map((entry) => questionChoiceKey(question, entry)),
  ),
];

export function scoreQuestionVerdict(question, input) {
  if (
    !input ||
    ![
      "exact",
      "numeric",
      "manual",
      "podium",
      "dnf",
      "rounded",
      "race-points",
      "championship",
    ].includes(input.mode)
  )
    throw new Error("Choose a scoring method.");
  const answer = String(input.answer || "").trim();
  if ((input.mode !== "manual" && !answer) || answer.length > 4000)
    throw new Error("Enter a final answer or verdict (up to 4000 characters).");
  const betOverrides = input.betOverrides || {};
  if (typeof betOverrides !== "object" || Array.isArray(betOverrides))
    throw new Error("Invalid manager choices.");
  for (const [manager, bet] of Object.entries(betOverrides)) {
    if (
      !question.bets.some((entry) => entry.manager === manager) ||
      typeof bet !== "string" ||
      bet.length > 4000
    )
      throw new Error("Choose a valid response for an existing manager.");
    if (bet.trim() && [11, 12, 13].includes(Number(question.number))) {
      const required = Number(question.number) === 13 ? 3 : 4;
      if (list(question, bet).length !== required)
        throw new Error(`Choose ${required} races for ${manager}.`);
    }
  }
  question = {
    ...question,
    bets: question.bets.map((bet) => {
      const original = bet.originalBet ?? bet.bet;
      return Object.hasOwn(betOverrides, bet.manager)
        ? {
            ...bet,
            originalBet: original,
            bet: betOverrides[bet.manager].trim(),
          }
        : { ...bet, bet: original };
    }),
  };
  const overrides = input.overrides || {};
  if (typeof overrides !== "object" || Array.isArray(overrides))
    throw new Error("Invalid manager scores.");
  for (const manager of Object.keys(overrides)) {
    if (!question.bets.some((bet) => bet.manager === manager && bet.bet.trim()))
      throw new Error("Scores must belong to managers with a choice.");
  }
  const verdict = { mode: input.mode, answer, overrides: {} };
  if (Object.keys(betOverrides).length)
    verdict.betOverrides = { ...betOverrides };
  let correct, incorrect, target, maximum, penalty, minimum;
  if (input.mode === "exact") {
    correct = finite(input.correct, "Correct points");
    incorrect = finite(input.incorrect, "Incorrect points");
    Object.assign(verdict, { correct, incorrect });
  }
  if (input.mode === "numeric") {
    target = finite(answer, "Final answer");
    maximum = finite(input.maximum, "Exact points");
    penalty = finite(input.penalty, "Points lost per unit");
    if (penalty < 0)
      throw new Error("Points lost per unit cannot be negative.");
    minimum =
      input.minimum === "" || input.minimum == null
        ? null
        : finite(input.minimum, "Minimum points");
    if (minimum != null && minimum > maximum)
      throw new Error("Minimum points cannot exceed exact points.");
    Object.assign(verdict, { maximum, penalty, minimum });
  }
  if (input.mode === "rounded")
    target = finite(answer, "Unrounded final difference");
  const racePoints = new Map();
  if (input.mode === "race-points") {
    for (const line of answer.split(/\r?\n/).filter((line) => line.trim())) {
      const match = line.match(/^(.+):\s*([^:]+)$/);
      if (!match) throw new Error("Enter race: points on each line.");
      const key = questionChoiceKey(question, match[1]);
      if (racePoints.has(key))
        throw new Error("Each race must appear only once.");
      racePoints.set(key, finite(match[2], "Race points"));
    }
  }
  const championshipScores = new Map();
  if (input.mode === "championship") {
    const actual = list(question, answer);
    const contenders = question.bets
      .filter((bet) => bet.bet.trim())
      .map((bet) => ({ manager: bet.manager, picks: list(question, bet.bet) }));
    for (const contender of contenders) {
      if (
        contender.picks.length !== actual.length ||
        !contender.picks.every((pick) => actual.includes(pick))
      )
        throw new Error(
          `Enter the complete championship order for ${contender.manager}, or use points per manager.`,
        );
      championshipScores.set(contender.manager, 0);
    }
    actual.forEach((driver, position) => {
      const distances = contenders.map((contender) => ({
        ...contender,
        distance: Math.abs(contender.picks.indexOf(driver) - position),
      }));
      const closest = Math.min(...distances.map((entry) => entry.distance));
      const winners = distances.filter((entry) => entry.distance === closest);
      for (const winner of winners)
        championshipScores.set(
          winner.manager,
          championshipScores.get(winner.manager) + 25 / winners.length,
        );
    });
  }
  const bets = question.bets.map((bet) => {
    if (!bet.bet.trim()) return { ...bet, points: 0 };
    let points;
    if (
      Object.hasOwn(overrides, bet.manager) &&
      overrides[bet.manager] !== ""
    ) {
      points = finite(overrides[bet.manager], `${bet.manager}'s points`);
      verdict.overrides[bet.manager] = points;
    } else if (input.mode === "manual") {
      throw new Error(`Enter points for ${bet.manager}.`);
    } else if (input.mode === "exact") {
      points = answer
        .split(/\r?\n/)
        .some(
          (value) =>
            questionChoiceKey(question, value) ===
            questionChoiceKey(question, bet.bet),
        )
        ? correct
        : incorrect;
    } else if (input.mode === "podium" || input.mode === "dnf") {
      const actual = list(question, answer);
      const picked = list(question, bet.bet);
      const matches = picked.filter((pick) => actual.includes(pick)).length;
      points =
        input.mode === "dnf"
          ? matches * 10
          : matches * 10 - (actual.length + picked.length - matches * 2) * 5;
    } else if (input.mode === "race-points") {
      points = list(question, bet.bet).reduce((total, race) => {
        if (!racePoints.has(race))
          throw new Error(`Enter points for ${race}, or a manager override.`);
        return total + racePoints.get(race);
      }, 0);
    } else if (input.mode === "championship") {
      points = championshipScores.get(bet.manager) || 0;
    } else if (input.mode === "rounded") {
      const guess = finite(bet.bet, `${bet.manager}'s choice`);
      const rounded = Math.round(target);
      const other =
        rounded === Math.floor(target) ? Math.ceil(target) : Math.floor(target);
      points =
        guess === rounded
          ? 25
          : guess === other
            ? 18
            : Math.abs(guess - rounded) === 1 || Math.abs(guess - other) === 1
              ? 12
              : 0;
    } else {
      const guess = finite(
        bet.bet,
        `${bet.manager}'s choice (or enter a score override)`,
      );
      points = maximum - penalty * Math.abs(guess - target);
      if (minimum != null) points = Math.max(minimum, points);
    }
    points = Math.round(points * 1e6) / 1e6;
    return { ...bet, points };
  });
  return { verdict, bets };
}

export function buildQuestionResults(questions, records) {
  const byNumber = new Map(
    records.map((record) => [Number(record.question_number), record]),
  );
  const resolved = questions.map((question) => {
    const record = byNumber.get(question.number);
    const base = {
      ...question,
      revision: Number(record?.revision) || 0,
      betEditingAvailable: true,
      skipReviewAvailable: true,
      skipped: false,
      verdict: null,
      verdictConflict: false,
    };
    if (!record?.verdict_json) return base;
    if (record.source_json !== questionSource(question))
      return { ...base, verdictConflict: true };
    const stored = JSON.parse(record.verdict_json);
    if (stored.skipped === true) return { ...base, skipped: true };
    const result = scoreQuestionVerdict(question, stored);
    return {
      ...base,
      answer: result.verdict.answer,
      bets: result.bets,
      verdict: result.verdict,
    };
  });
  const totals = new Map();
  for (const question of resolved)
    for (const bet of question.bets) {
      const previous = totals.get(bet.manager) || {
        manager: bet.manager,
        points: 0,
        questions: 0,
        scored: 0,
      };
      previous.points += Number(bet.points) || 0;
      previous.questions++;
      if (Number(bet.points)) previous.scored++;
      totals.set(bet.manager, previous);
    }
  let previousPoints, rank;
  const standings = [...totals.values()]
    .map((entry) => ({
      ...entry,
      points: Math.round(entry.points * 1e6) / 1e6,
    }))
    .sort((a, b) => b.points - a.points || a.manager.localeCompare(b.manager))
    .map((entry, index) => {
      if (entry.points !== previousPoints) rank = index + 1;
      previousPoints = entry.points;
      return { ...entry, points: Math.round(entry.points * 1e6) / 1e6, rank };
    });
  return { questions: resolved, standings };
}
