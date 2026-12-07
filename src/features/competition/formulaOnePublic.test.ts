// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import { createFormulaOnePublicController } from "../../../modules/formulaOnePublic.js";

describe("Formula One public standings", () => {
  it("makes Manager Championship rows expandable like Results rows", () => {
    document.body.innerHTML = `
      <select id="round"><option value="">All rounds</option></select>
      <div id="weekly-list"></div>
      <table><tbody id="manager-rows"></tbody></table>
    `;
    const view = {
      weeklyList: document.querySelector("#weekly-list"),
      weeklyManagers: document.querySelector("#manager-rows"),
      weeklyRoundSelect: document.querySelector("#round"),
    };
    const controller = createFormulaOnePublicController({
      escapeHtml: (value: unknown) => String(value),
      formatPoints: (value: unknown) => String(value),
      formatRankDisplay: (_entry: unknown, index: number) => String(index + 1),
      getAwardsForManager: () => [],
      getField: () => "",
      getManagerById: (id: string) => (id ? { name: `Manager ${id}` } : null),
      getManagerByName: (name: string) => ({ name }),
      getResolvedAwards: () => [],
      getView: () => view,
      normalizeLookupName: (value: unknown) => String(value).toLowerCase(),
      parseCsvMatrix: () => [],
      rankRows: (rows: unknown[]) => rows,
      renderAwardBadges: () => "",
      renderAwardCard: () => "",
      renderManagerChip: (manager: { name: string }) => manager.name,
      shouldRenderPageSection: () => true,
    });

    controller.renderWeeklyPage("2026", {
      races: Array.from({ length: 22 }, (_, index) => ({
        id: index + 1,
        name: index === 21 ? "Qatar Grand Prix" : `Round ${index + 1}`,
        entries: ["1", "2"].map((managerId) => ({
          managerId,
          picks: {
            p1: "Driver A",
            p2: "Driver B",
            p3: "Driver C",
            wildcard: "Driver D",
          },
          positions: {},
          points: {},
          total: 12,
        })),
      })),
      standings: [{ managerId: "1", points: 12, rank: 1 }],
    });

    const row = view.weeklyManagers?.querySelector<HTMLElement>(
      "[data-formula-one-weekly-standing-row]",
    );
    const detail = row?.nextElementSibling as HTMLElement | null;
    expect(view.weeklyRoundSelect?.querySelectorAll("option")).toHaveLength(23);
    expect(
      view.weeklyList?.querySelectorAll(".formula-one-weekly-card"),
    ).toHaveLength(22);
    expect(row?.textContent).toContain("Manager 1");
    expect(detail?.querySelectorAll("li")).toHaveLength(22);
    expect(detail?.textContent).toContain("Qatar Grand Prix");
    expect(row?.getAttribute("role")).toBe("button");
    expect(row?.tabIndex).toBe(0);
    expect(detail?.hidden).toBe(true);

    controller.toggleWeeklyStandingRow(view.weeklyManagers, row);

    expect(row?.getAttribute("aria-expanded")).toBe("true");
    expect(detail?.hidden).toBe(false);
  });
});
