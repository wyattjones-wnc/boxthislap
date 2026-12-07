import {
  FORMULA_ONE_2026_DRIVERS,
  FORMULA_ONE_2026_TEAMS,
  questionChoiceKey,
} from "../../../modules/formulaOneQuestionRules.js";
import type {
  FormulaOneQuestion,
  SeasonProgress,
} from "./FormulaOne2026QuestionsFeature";

type Fact = Record<string, unknown>;
interface RaceResult {
  driverId: string;
  driver: string;
  team: string;
  position: number | null;
  points: number;
  finished?: boolean;
  status?: string;
  laps?: number | null;
}
interface Round extends Fact {
  id: number;
  name: string;
  complete: boolean;
  race: RaceResult[];
  sprint: RaceResult[];
}
export interface AnswerSpec {
  kind: "choice" | "multiple" | "number" | "text" | "order" | "race-points";
  options: string[];
  separator?: string;
}
const pairs: Record<number, [string, string]> = {
  14: ["Charles Leclerc", "Lewis Hamilton"],
  15: ["Fernando Alonso", "Lance Stroll"],
  16: ["Max Verstappen", "Isack Hadjar"],
  17: ["George Russell", "Oscar Piastri"],
  18: ["Isack Hadjar", "Liam Lawson"],
  19: ["Nico Hulkenberg", "Gabriel Bortoleto"],
  20: ["Nico Hulkenberg", "Gabriel Bortoleto"],
  ...Object.fromEntries(
    Array.from({ length: 11 }, (_, index) => [
      57 + index,
      FORMULA_ONE_2026_DRIVERS.slice(index * 2, index * 2 + 2),
    ]),
  ),
};
const raceNames = [
  "Australian",
  "Chinese",
  "Japanese",
  "Bahrain",
  "Saudi Arabian",
  "Miami",
  "Canadian",
  "Monaco",
  "Barcelona",
  "Austrian",
  "British",
  "Belgian",
  "Hungarian",
  "Dutch",
  "Italian",
  "Spanish",
  "Azerbaijan",
  "Singapore",
  "United States",
  "Mexico City",
  "Brazilian",
  "Las Vegas",
  "Qatar",
  "Abu Dhabi",
].map((name) => `${name} Grand Prix`);
const bool = (value: boolean) => (value ? "True" : "False");
const number = (value: unknown): number | undefined =>
  value !== undefined &&
  value !== null &&
  value !== "" &&
  Number.isFinite(Number(value))
    ? Number(value)
    : undefined;
const metric = (row: Fact, name: string) => number(row[name]);
const roundsOf = (season?: SeasonProgress) => (season?.rounds || []) as Round[];
function unique(question: FormulaOneQuestion, values: string[]) {
  const seen = new Set<string>();
  return values.filter((value) => {
    const key = questionChoiceKey(question, value);
    if (!value || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
export function verdictAnswerSpec(
  question: FormulaOneQuestion,
  season?: SeasonProgress,
  managerBet = false,
): AnswerSpec {
  const n = question.number;
  const drivers = unique({ ...question, number: 1 }, [
    ...FORMULA_ONE_2026_DRIVERS,
    ...(season?.drivers || []).map((driver) => String(driver.name || "")),
  ]);
  const teams = unique({ ...question, number: 22 }, [
    ...FORMULA_ONE_2026_TEAMS,
    ...(season?.constructors || []).map((team) => String(team.name || "")),
  ]);
  const races = unique({ ...question, number: 13 }, [
    ...roundsOf(season).map((round) => round.name),
    ...raceNames,
  ]);
  if ([11, 12].includes(n))
    return {
      kind: managerBet ? "multiple" : "race-points",
      options: races,
      separator: ", ",
    };
  if (n === 13) return { kind: "multiple", options: races, separator: ", " };
  if ([14, 15, 16, 20, 25, 28, 29].includes(n))
    return { kind: "number", options: [] };
  if (n === 21)
    return {
      kind: "choice",
      options: [
        "First Third (Rounds 1 - 8)",
        "Middle Third (Rounds 9 - 16)",
        "Last Third (Rounds 17 - 24)",
      ],
    };
  if (n === 5 || n === 6)
    return {
      kind: "choice",
      options: Array.from({ length: 11 }, (_, index) =>
        FORMULA_ONE_2026_DRIVERS.slice(index * 2, index * 2 + 2).join(" and "),
      ),
    };
  if ([22, 23, 24, 26, 27].includes(n))
    return {
      kind: !managerBet && [26, 27].includes(n) ? "multiple" : "choice",
      options: teams,
      separator: "\n",
    };
  if (n === 17 || (n >= 30 && n <= 56))
    return { kind: "choice", options: ["True", "False"] };
  if (n === 10)
    return {
      kind: "order",
      options: season?.drivers.some((driver) => driver.starting)
        ? season.drivers
            .filter((driver) => driver.starting)
            .map((driver) => String(driver.name))
        : [...FORMULA_ONE_2026_DRIVERS],
      separator: ", ",
    };
  if ([1, 2, 3, 4, 7, 8, 9, 18, 19].includes(n) || pairs[n])
    return {
      kind:
        n === 2 || (!managerBet && [3, 7, 8].includes(n))
          ? "multiple"
          : "choice",
      options:
        pairs[n] && n >= 18
          ? [...pairs[n], ...(!managerBet ? ["Tie"] : [])]
          : drivers,
      separator: n === 2 ? ", " : "\n",
    };
  return { kind: "text", options: [] };
}
export function suggestedVerdictAnswer(
  question: FormulaOneQuestion,
  season?: SeasonProgress,
): string | undefined {
  if (!season) return undefined;
  const n = question.number,
    drivers = season.drivers,
    teams = season.constructors;
  const rounds = roundsOf(season),
    completed = rounds.filter((round) => round.complete);
  const known = completed.length > 0 || season.completedRounds > 0;
  const find = (name: string) =>
    drivers.find(
      (driver) =>
        questionChoiceKey({ number: 1 }, String(driver.name)) ===
        questionChoiceKey({ number: 1 }, name),
    );
  const names = (rows: Fact[]) =>
    rows.map((row) => String(row.name)).join("\n");
  const best = (rows: Fact[], key: string, lowest = false) => {
    const available = rows.filter((row) => metric(row, key) !== undefined);
    if (!available.length) return undefined;
    const target = (lowest ? Math.min : Math.max)(
      ...available.map((row) => metric(row, key)!),
    );
    return names(available.filter((row) => metric(row, key) === target));
  };
  const ranked = (rows: Fact[]) =>
    rows
      .filter((row) => metric(row, "rank") !== undefined)
      .sort((a, b) => Number(a.rank) - Number(b.rank));
  if (n === 1)
    return (
      names(ranked(drivers).filter((driver) => driver.rank === 1)) || undefined
    );
  if (n === 2)
    return (
      Object.entries(season.counts.podiums || {})
        .filter(([, count]) => count > 0)
        .map(([name]) => name)
        .join(", ") || undefined
    );
  if (n === 3 || n === 7) {
    const values =
      season.counts[n === 3 ? "driverOfTheDay" : "adjustedSprintPoints"] || {};
    const max = Math.max(...Object.values(values));
    return max > 0
      ? Object.keys(values)
          .filter((name) => values[name] === max)
          .join("\n")
      : undefined;
  }
  if (n === 4)
    return (
      names(ranked(drivers.filter((driver) => driver.starting)).slice(-1)) ||
      undefined
    );
  if (n === 5 || n === 6) {
    const key = n === 5 ? "adjusted" : "racePositions";
    const comparisons = season.teammatePairs
      .filter(
        (pair) => Array.isArray(pair[key]) && (pair[key] as number[]).length,
      )
      .map((pair) => ({
        names: pair.names as string[],
        average:
          (pair[key] as number[]).reduce((a, b) => a + b, 0) /
          (pair[key] as number[]).length,
      }));
    if (!comparisons.length) return undefined;
    const minimum = Math.min(...comparisons.map((pair) => pair.average));
    const winners = comparisons.filter((pair) => pair.average === minimum);
    return winners.length === 1 ? winners[0].names.join(" and ") : undefined;
  }
  if (n === 9 && known)
    return best(
      drivers.filter((driver) => driver.starting),
      "laps",
      true,
    );
  if (n === 10)
    return (
      names(ranked(drivers.filter((driver) => driver.starting))) || undefined
    );
  if (n === 11 || n === 12) {
    const driver = find(n === 11 ? "Valtteri Bottas" : "Isack Hadjar");
    return driver
      ? completed
          .filter((round) =>
            round.race.some((row) => row.driverId === driver.id),
          )
          .map(
            (round) =>
              `${round.name}: ${round.race.find((row) => row.driverId === driver.id)!.points}`,
          )
          .join("\n") || undefined
      : undefined;
  }
  if (n === 13) {
    const available = completed.filter(
      (round) => number(round.dnfCount) !== undefined,
    );
    if (available.length < 3) return undefined;
    const cutoff = available
      .map((round) => Number(round.dnfCount))
      .sort((a, b) => b - a)[2];
    return available
      .filter((round) => Number(round.dnfCount) >= cutoff)
      .map((round) => round.name)
      .join(", ");
  }
  if (pairs[n]) {
    const pair = pairs[n].map(find);
    if (pair.some((driver) => !driver)) return undefined;
    const [first, second] = pair as Fact[];
    if (n === 15 || n === 16) {
      if (!Number(first.qualifyingCount) || !Number(second.qualifyingCount))
        return undefined;
      return String(
        Number(
          Math.abs(
            Number(first.qualifyingSum) / Number(first.qualifyingCount) -
              Number(second.qualifyingSum) / Number(second.qualifyingCount),
          ).toFixed(12),
        ),
      );
    }
    const key =
      n === 18
        ? "pointsFinishes"
        : n === 19
          ? "q3"
          : n === 20
            ? "rank"
            : "points";
    const a = metric(first, key),
      b = metric(second, key);
    if (a === undefined || b === undefined) return undefined;
    if (n === 14 || n === 20) return String(Math.abs(a - b));
    if (n === 17) return bool(a > b);
    if (a === b) return n === 19 ? "Tie" : undefined;
    return String(a > b ? first.name : second.name);
  }
  if (n === 21) {
    const driver = find("Isack Hadjar");
    if (!driver || !completed.length) return undefined;
    const totals = [0, 1, 2].map((third) =>
      completed
        .filter((round) => Math.floor((round.id - 1) / 8) === third)
        .reduce(
          (total, round) =>
            total +
            (round.race.find((row) => row.driverId === driver.id)?.points || 0),
          0,
        ),
    );
    const max = Math.max(...totals);
    const winners = totals
      .map((total, index) => (total === max ? index : -1))
      .filter((index) => index >= 0);
    return winners.length === 1
      ? verdictAnswerSpec(question, season).options[winners[0]]
      : undefined;
  }
  if (n === 22 || n === 23)
    return (
      names(n === 22 ? ranked(teams).slice(0, 1) : ranked(teams).slice(-1)) ||
      undefined
    );
  if (n === 25 && known && teams.length)
    return String(teams.filter((team) => Number(team.points) < 20).length);
  if (n === 27) {
    const pits = completed.filter(
      (round) => Number(round.fastestPitTime) > 0 && round.fastestPitTeam,
    );
    const minimum = Math.min(
      ...pits.map((round) => Number(round.fastestPitTime)),
    );
    return (
      [
        ...new Set(
          pits
            .filter((round) => Number(round.fastestPitTime) === minimum)
            .map((round) => String(round.fastestPitTeam)),
        ),
      ].join("\n") || undefined
    );
  }
  if (n === 28) {
    const eligible = completed.filter((round) =>
      round.sprint?.some((row) => row.position === 1),
    );
    return eligible.length
      ? String(
          eligible.filter(
            (round) =>
              round.sprint.find((row) => row.position === 1)?.driverId ===
              round.race.find((row) => row.position === 1)?.driverId,
          ).length,
        )
      : undefined;
  }
  if (n === 29) {
    const valid = completed.filter((round) =>
      /^(yes|no|true|false|1|0)$/i.test(String(round.safetyCar)),
    );
    return valid.length && valid.length === completed.length
      ? String(
          valid.filter((round) =>
            /^(yes|true|1)$/i.test(String(round.safetyCar)),
          ).length,
        )
      : undefined;
  }
  if (!known) return undefined;
  if (n === 30 && teams.length)
    return bool(teams.every((team) => Number(team.points) > 0));
  if ([31, 52].includes(n)) {
    const leader = ranked(teams)[0];
    const wins = leader && metric(leader, "wins");
    return wins !== undefined
      ? bool(n === 31 ? wins <= 10 : wins >= 20)
      : undefined;
  }
  if (n === 34) {
    const driver = find("Lando Norris");
    return driver?.rank ? bool(Number(driver.rank) <= 3) : undefined;
  }
  if (n === 35 || n === 36) {
    const pair = (
      n === 35
        ? ["Carlos Sainz", "Lewis Hamilton"]
        : ["Liam Lawson", "Isack Hadjar"]
    ).map(find);
    if (pair.some((driver) => !driver) || !completed.length) return undefined;
    return bool(
      completed.some((round) => {
        const a = round.race.find((row) => row.driverId === pair[0]!.id),
          b = round.race.find((row) => row.driverId === pair[1]!.id);
        return (
          a?.finished &&
          b?.finished &&
          a.team === (n === 35 ? "Williams" : "Racing Bulls") &&
          b.team === (n === 35 ? "Ferrari" : "Red Bull Racing") &&
          Number(a.position) < Number(b.position)
        );
      }),
    );
  }
  const winNames: Record<number, string> = {
    37: "Lewis Hamilton",
    38: "Charles Leclerc",
    39: "Aston Martin",
    40: "Lando Norris",
    41: "Oscar Piastri",
    42: "George Russell",
    43: "Andrea Kimi Antonelli",
    44: "Max Verstappen",
    45: "Isack Hadjar",
  };
  if (winNames[n]) {
    const row =
      n === 39
        ? teams.find((team) => team.name === winNames[n])
        : find(winNames[n]);
    const wins = row && metric(row, "wins");
    return wins !== undefined ? bool(wins > 0) : undefined;
  }
  if (n === 46 && completed.length)
    return bool(
      completed.some((round) =>
        round.race.some(
          (row) =>
            row.position === 1 &&
            !["McLaren", "Mercedes", "Ferrari", "Red Bull Racing"].includes(
              row.team,
            ),
        ),
      ),
    );
  if (n === 47) {
    const last = rounds.find(
      (round) => round.id === Math.max(...rounds.map((entry) => entry.id)),
    );
    const starters = drivers.filter((driver) => driver.starting);
    if (!last?.complete || !starters.length) return undefined;
    if (
      starters.some(
        (driver) => !last.race.some((row) => row.driverId === driver.id),
      )
    )
      return "True";
    if (!last.race.every((row) => row.status)) return undefined;
    return bool(
      last.race.some((row) => /did not start|dns/i.test(row.status || "")),
    );
  }
  if (n === 48) {
    const team = teams.find((team) => team.name === "Williams");
    const podiums = team && metric(team, "podiums");
    return podiums !== undefined ? bool(podiums > 0) : undefined;
  }
  if (n === 49)
    return drivers.some((driver) => metric(driver, "wins") !== undefined)
      ? bool(drivers.filter((driver) => Number(driver.wins) > 0).length > 4)
      : undefined;
  if (n === 50) {
    const winner = completed
      .find((round) => round.id === 3)
      ?.race.find((row) => row.position === 1);
    const max = find("Max Verstappen");
    return winner && max ? bool(winner.driverId === max.id) : undefined;
  }
  if (n === 51 && teams.some((team) => metric(team, "poles") !== undefined))
    return bool(teams.some((team) => Number(team.poles) >= 22));
  if (n === 53) {
    const driver = find("Lewis Hamilton");
    const thirds = driver && metric(driver, "thirdPlaces");
    return thirds !== undefined ? bool(40 + thirds > 45) : undefined;
  }
  if (n === 54) {
    const team = teams.find((team) => team.name === "Aston Martin");
    const podiums = team && metric(team, "podiums"),
      wins = team && metric(team, "wins");
    return podiums !== undefined && wins !== undefined
      ? bool(9 + podiums >= 13 && wins === 0)
      : undefined;
  }
  if (n === 55 || n === 56) {
    const rows = ranked(n === 55 ? drivers : teams);
    return rows.length >= 2
      ? bool(
          Number(rows[0].points) - Number(rows[1].points) <
            (n === 55 ? 67 : 296),
        )
      : undefined;
  }
  return undefined;
}
