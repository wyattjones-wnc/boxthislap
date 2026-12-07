import { defaultQuestionVerdict } from "../../../modules/formulaOneQuestionRules.js";
import { scoreQuestionVerdict } from "../../../modules/formulaOneQuestions.js";
import { describe, expect, it } from "vitest";
import {
  suggestedVerdictAnswer,
  verdictAnswerSpec,
} from "./formulaOneVerdictModel";
import type {
  FormulaOneQuestion,
  SeasonProgress,
} from "./FormulaOne2026QuestionsFeature";
const q = (number: number): FormulaOneQuestion => ({
  number,
  id: `question-${number}`,
  question: "Question",
  answer: "",
  bets: [],
});
const season: SeasonProgress = {
  completedRounds: 3,
  counts: {
    podiums: { "Max Verstappen": 2, "Lando Norris": 1 },
    driverOfTheDay: { "Max Verstappen": 2 },
  },
  drivers: [
    {
      id: "max",
      name: "Max Verstappen",
      starting: true,
      rank: 1,
      points: 120,
      wins: 3,
      laps: 100,
    },
    {
      id: "lando",
      name: "Lando Norris",
      starting: true,
      rank: 2,
      points: 80,
      wins: 0,
      laps: 150,
    },
    {
      id: "hadjar",
      name: "Isack Hadjar",
      starting: true,
      rank: 3,
      points: 60,
      wins: 0,
      laps: 140,
    },
    {
      id: "lewis",
      name: "Lewis Hamilton",
      starting: true,
      rank: 4,
      points: 0,
      wins: 0,
      thirdPlaces: 0,
    },
    {
      id: "charles",
      name: "Charles Leclerc",
      starting: true,
      rank: 5,
      points: 10,
      wins: 0,
    },
  ],
  constructors: [
    { name: "Red Bull Racing", rank: 1, points: 180, wins: 3, poles: 3 },
    { name: "McLaren", rank: 2, points: 80, wins: 0 },
  ],
  teammatePairs: [],
  rounds: [
    {
      id: 1,
      name: "Australian Grand Prix",
      complete: true,
      dnfCount: 2,
      safetyCar: "No",
      race: [
        {
          driverId: "max",
          driver: "Max Verstappen",
          team: "Red Bull Racing",
          position: 1,
          points: 25,
        },
        {
          driverId: "hadjar",
          driver: "Isack Hadjar",
          team: "Red Bull Racing",
          position: 2,
          points: 10,
        },
      ],
      sprint: [],
    },
    {
      id: 9,
      name: "British Grand Prix",
      complete: true,
      dnfCount: 3,
      safetyCar: "No",
      race: [{ driverId: "hadjar", position: 1, points: 25 }],
      sprint: [{ driverId: "hadjar", position: 1, points: 8 }],
    },
    {
      id: 17,
      name: "Singapore Grand Prix",
      complete: true,
      dnfCount: 1,
      safetyCar: "No",
      race: [{ driverId: "hadjar", position: 1, points: 18 }],
      sprint: [{ driverId: "hadjar", position: 1, points: 100 }],
    },
  ],
};
describe("verdict answer model", () => {
  it("prefills known driver, team, list, numeric and boolean answers from approved facts", () => {
    expect(suggestedVerdictAnswer(q(1), season)).toBe("Max Verstappen");
    expect(suggestedVerdictAnswer(q(22), season)).toBe("Red Bull Racing");
    expect(suggestedVerdictAnswer(q(2), season)).toBe(
      "Max Verstappen, Lando Norris",
    );
    expect(suggestedVerdictAnswer(q(14), season)).toBe("10");
    expect(suggestedVerdictAnswer(q(29), season)).toBe("0");
    expect(suggestedVerdictAnswer(q(37), season)).toBe("False");
    expect(suggestedVerdictAnswer(q(44), season)).toBe("True");
    expect(suggestedVerdictAnswer(q(21), season)).toBe(
      "Middle Third (Rounds 9 - 16)",
    );
    expect(suggestedVerdictAnswer(q(12), season)).toContain(
      "British Grand Prix: 25",
    );
  });
  it("includes zero points for approved races without Hadjar while keeping incomplete races pending", () => {
    const completed = [
      {
        id: 12,
        name: "Dutch Grand Prix",
        complete: true,
        race: [{ driverId: "lawson", points: 6 }],
        sprint: [],
      },
      {
        id: 13,
        name: "Italian Grand Prix",
        complete: true,
        race: [{ driverId: "lawson", points: 0 }],
        sprint: [],
      },
      {
        id: 14,
        name: "Spanish Grand Prix",
        complete: true,
        race: [{ driverId: "lawson", points: 8 }],
        sprint: [],
      },
    ];
    const snapshot = {
      ...season,
      rounds: [
        season.rounds[0],
        ...completed,
        {
          id: 23,
          name: "Abu Dhabi Grand Prix",
          complete: false,
          race: [],
          sprint: [],
        },
      ],
    };
    const question = {
      ...q(12),
      bets: [
        {
          manager: "Manager",
          bet: "Netherlands, Italy, Spain, Australia",
          points: 0,
        },
      ],
    };
    const answer = suggestedVerdictAnswer(question, snapshot)!;
    expect(answer).toContain("Dutch Grand Prix: 0");
    expect(answer).toContain("Italian Grand Prix: 0");
    expect(answer).toContain("Spanish Grand Prix: 0");
    expect(answer).not.toContain("Abu Dhabi Grand Prix");
    expect(
      scoreQuestionVerdict(question, {
        ...defaultQuestionVerdict(question),
        answer,
      }).bets[0].points,
    ).toBe(10);
  });

  it("keeps exact rounding boundaries stable for qualifying differences", () => {
    expect(
      suggestedVerdictAnswer(q(15), {
        ...season,
        drivers: [
          { name: "Fernando Alonso", qualifyingSum: 13, qualifyingCount: 6 },
          { name: "Lance Stroll", qualifyingSum: 5, qualifyingCount: 3 },
        ],
      }),
    ).toBe("0.5");
  });
  it("does not fabricate unknown subjective, external, missing or unplayed answers", () => {
    for (const number of [8, 24, 26, 32, 33, 68])
      expect(suggestedVerdictAnswer(q(number), season)).toBeUndefined();
    expect(suggestedVerdictAnswer(q(1))).toBeUndefined();
    expect(
      suggestedVerdictAnswer(q(37), {
        ...season,
        drivers: [],
        completedRounds: 0,
        rounds: [],
      }),
    ).toBeUndefined();
    expect(
      suggestedVerdictAnswer(q(29), {
        ...season,
        rounds: [...season.rounds, { complete: true, id: 18 }],
      }),
    ).toBeUndefined();
  });
  it("offers known drivers, constructors, races and true/false choices with numeric controls only for numbers", () => {
    expect(verdictAnswerSpec(q(1), season).options).toContain("Max Verstappen");
    expect(verdictAnswerSpec(q(24), season).options).toContain("Ferrari");
    expect(verdictAnswerSpec(q(37), season)).toEqual({
      kind: "choice",
      options: ["True", "False"],
    });
    expect(verdictAnswerSpec(q(14), season).kind).toBe("number");
    expect(verdictAnswerSpec(q(2), season).kind).toBe("multiple");
    expect(verdictAnswerSpec(q(11), season, true).kind).toBe("multiple");
    expect(verdictAnswerSpec(q(11), season).kind).toBe("race-points");
    expect(verdictAnswerSpec(q(68), season).kind).toBe("text");
  });
});
