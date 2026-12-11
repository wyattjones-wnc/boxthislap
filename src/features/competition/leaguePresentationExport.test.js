import { describe, expect, it, vi } from "vitest";
import {
  buildLeaguePresentationExport,
  createLeaguePresentationExporter,
} from "../../../modules/leaguePresentationExport.js";
const resolveManager = (entry) => ({
  id: entry.managerId || "6",
  displayName: entry.manager || "Wyatt",
  color: "#96df7d",
  accessToken: "SECRET",
});
const common = {
  resolveManager,
  sourceUrl: "https://example.test/dev/#results",
  exportedAt: "2026-12-08T12:00:00Z",
};
const ranked = [{ manager: "Wyatt", rank: 1, points: 12 }];
const yearly = {
  year: 2026,
  standings: ranked,
  questions: [
    {
      id: "q1",
      number: 1,
      question: "Champion?",
      answer: "Max",
      bets: [{ manager: "Wyatt", bet: "Max", points: 12, auth: "SECRET" }],
    },
    {
      id: "q2",
      number: 2,
      question: "A pending question",
      answer: "",
      bets: [{ manager: "Wyatt", bet: "Lando", points: 0 }],
    },
  ],
};
const weekly = {
  year: 2026,
  standings: [
    {
      managerId: "6",
      rank: 1,
      points: 10,
      blockTotals: [{ block: 1, points: 10, countedRounds: [1] }],
      token: "SECRET",
    },
  ],
  races: [
    {
      id: 1,
      name: "Australia",
      entries: [
        {
          managerId: "6",
          picks: {
            p1: "Max",
            p2: "Lando",
            p3: "Oscar",
            wildcard: "Alex",
            privateToken: "SECRET",
          },
          positions: { p1: 1 },
          points: { p1: 10 },
          total: 10,
          accessToken: "SECRET",
        },
      ],
    },
    {
      id: 2,
      name: "China",
      entries: [
        {
          managerId: "6",
          picks: { p1: "Max" },
          positions: {},
          points: { p1: 0 },
          total: 0,
        },
      ],
    },
  ],
  privateEntries: [{ secret: "SECRET" }],
};
describe("public league presentation exports", () => {
  it("exports Fantasy Critic publishers, negative counterpicks, open slots and unknown ratings distinctly", () => {
    const data = {
      year: "2025",
      standings: [
        {
          ...ranked[0],
          points: "1,234.56",
          publisher: "Studio",
          projected: "1,500.5",
          budget: "$42",
          released: "2",
          expecting: "--",
          roster: [
            ["Game A", "85", "12", {}],
            ["Counterpick", "", "-5", { isCounterPick: true }],
            ["Open slot", "", "", { isBlank: true }],
          ],
        },
      ],
    };
    const result = buildLeaguePresentationExport({
      ...common,
      kind: "fantasy-critic",
      year: 2025,
      data,
    });
    expect(result.standings[0].points).toBe(1234.56);
    expect(result.publishers[0]).toMatchObject({
      projectedPoints: 1500.5,
      budget: 42,
      expected: null,
      games: [
        { title: "Game A", criticScore: 85, points: 12, counterPick: false },
        {
          title: "Counterpick",
          criticScore: null,
          points: -5,
          counterPick: true,
        },
      ],
      openSlots: [{ label: "Open slot", counterPick: false }],
    });
    expect(JSON.stringify(result)).not.toContain("SECRET");
  });
  it("preserves yearly source scores, ties, and unresolved/skipped/conflicting question states", () => {
    const data = structuredClone(yearly);
    data.standings.push({ manager: "Michael", rank: 1, points: 12 });
    data.questions.push(
      { ...data.questions[1], id: "q3", skipped: true },
      { ...data.questions[1], id: "q4", verdictConflict: true },
    );
    const result = buildLeaguePresentationExport({
      ...common,
      kind: "formula-one-yearly",
      year: 2026,
      data,
    });
    expect(result.standings.map((r) => r.rank)).toEqual([1, 1]);
    expect(result.questions.map((q) => q.status)).toEqual([
      "finalized",
      "pending",
      "skipped",
      "conflict",
    ]);
    expect(result.questions[0].bets[0].points).toBe(12);
    expect(result.finality).toBe("in-progress");
    expect(JSON.stringify(result)).not.toContain("SECRET");
  });
  it("keeps full-season weekly totals and counted rounds without re-summing them or leaking unrelated data", () => {
    const result = buildLeaguePresentationExport({
      ...common,
      kind: "formula-one-weekly",
      year: 2026,
      data: weekly,
    });
    expect(result.scope).toBe("full-season");
    expect(result.races).toHaveLength(2);
    expect(result.standings[0]).toMatchObject({
      points: 10,
      blocks: [{ block: 1, points: 10, countedRounds: [1] }],
    });
    expect(result.races[0].entries[0]).toMatchObject({
      points: { p1: 10, p2: null },
      positions: { p1: "1", p2: "" },
    });
    expect(result.races[1].entries[0].total).toBe(0);
    expect(JSON.stringify(result)).not.toContain("SECRET");
  });
  it("fails closed for unsupported seasons, mixed seasons, and empty or incomplete results", () => {
    for (const options of [
      { kind: "formula-one-weekly", year: 2024, data: weekly },
      { kind: "formula-one-yearly", year: 2025, data: yearly },
      { kind: "fantasy-critic", year: 2025, data: { standings: [] } },
      {
        kind: "formula-one-yearly",
        year: 2026,
        data: {
          ...yearly,
          standings: [{ manager: "Wyatt", rank: 1, points: "--" }],
        },
      },
      {
        kind: "formula-one-weekly",
        year: 2026,
        data: { ...weekly, races: [] },
      },
    ])
      expect(() =>
        buildLeaguePresentationExport({ ...common, ...options }),
      ).toThrow();
  });
  it("uses the public weekly loader and ignores unrelated yearly-load failure in the 2025 archive", async () => {
    const deps = {
      ensureFormulaOneData: vi.fn(async () => [
        { status: "rejected", reason: new Error("yearly unavailable") },
        { status: "fulfilled" },
      ]),
      getFormulaOneWeeklyData: vi.fn(() => ({ ...weekly, year: 2025 })),
      getFormulaOneData: vi.fn(() => {
        throw new Error("wrong data accessed");
      }),
      resolveManager,
      getAwards: () => [],
      sourceUrl: () => "",
    };
    const result = await createLeaguePresentationExporter(deps)({
      kind: "formula-one-weekly",
      year: 2025,
    });
    expect(deps.ensureFormulaOneData).toHaveBeenCalledWith(
      "2025",
      "weekly-results",
    );
    expect(deps.getFormulaOneData).not.toHaveBeenCalled();
    expect(result.year).toBe(2025);
  });
  it("rejects failed loads instead of exporting stale data", async () => {
    const deps = {
      ensureFormulaOneData: async () => [
        { status: "rejected", reason: new Error("service down") },
      ],
      getFormulaOneData: vi.fn(() => yearly),
      getAwards: () => [],
      sourceUrl: () => "",
    };
    await expect(
      createLeaguePresentationExporter(deps)({
        kind: "formula-one-yearly",
        year: 2026,
      }),
    ).rejects.toThrow("service down");
    expect(deps.getFormulaOneData).not.toHaveBeenCalled();
  });
});
