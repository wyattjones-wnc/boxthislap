import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../script.js", import.meta.url), "utf8");
const start = source.indexOf(
  '  view.weeklyForm?.addEventListener("click", (event) => {',
);
const end = source.indexOf(
  '  view.weeklyForm?.addEventListener("submit",',
  start,
);

test("opening the weekly editor uses saved data without fetching provider drivers", async () => {
  /** @typedef {{ target: { closest: () => object } }} WeeklyClickEvent */
  /** @type {{ click?: (event: WeeklyClickEvent) => void }} */
  const handlers = {};
  let loads = 0;
  /** @type {unknown[]} */
  const feedback = [];
  const editing = new Set();
  runInNewContext(source.slice(start, end), {
    view: {
      weeklyForm: {
        /** @param {string} _event @param {(event: WeeklyClickEvent) => void} callback */
        addEventListener: (_event, callback) => {
          handlers.click = callback;
        },
      },
    },
    formulaOneManagerWeeklySelectedRound: "1",
    formulaOneManagerWeeklyEditing: editing,
    isCurrentManagerAdmin: () => true,
    /** @param {unknown} value */
    renderFormulaOneManagerWeeklyEntry: (value) => feedback.push(value),
    ensureFormulaOneAdminData: async () => {
      loads++;
    },
    ensureFormulaOneRoundDrivers: async () => {
      throw new Error("Provider unavailable");
    },
    /** @param {Error} error */
    getErrorMessage: (error) => error.message,
  });
  const { click } = handlers;
  assert.ok(click, "Expected the weekly editor click handler");
  const event = { target: { closest: () => ({}) } };
  click(event);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(loads, 1);
  assert.equal(editing.has("2026:1"), true);
  assert.deepEqual(feedback, [undefined, undefined]);
  click(event);
  assert.equal(editing.has("2026:1"), false);
  assert.equal(loads, 1);
});

for (const view of ["weekly", "weekly-results"]) {
  test(`${view} loads live scored rounds instead of the exported workbook`, async () => {
    const data = {
      managerSession: { managerId: "1" },
      formulaOne2026Weekly: { races: [] },
      formulaOne2026WeeklyResults: { races: [] },
    };
    const races = Array.from({ length: 22 }, (_, index) => ({ id: index + 1 }));
    let managerLoads = 0;
    const load = runInNewContext(
      source.slice(
        source.indexOf("function ensureFormulaOneData("),
        source.indexOf("function ensureFantasyCriticData("),
      ) + "\nensureFormulaOneData;",
      {
        siteData: data,
        activePageName: "formula-1-2026-weekly",
        FORMULA_ONE_ENDPOINT: "https://example.com",
        loadFormulaOnePublicController: async () => {},
        /** @param {string} _key @param {() => Promise<unknown>} loader @param {(data: unknown) => unknown} onLoaded */
        ensureFormulaOneSource: async (_key, loader, onLoaded) =>
          onLoaded(await loader()),
        /** @param {string} url */
        fetch: async (url) => {
          assert.equal(url, "https://example.com/api/seasons/2026/weekly");
          return {
            ok: true,
            json: async () => ({
              races,
              standings: [{ managerId: "1", points: 100 }],
            }),
          };
        },
        ensureFormulaOneManagerWeeklyData: async () => {
          managerLoads++;
        },
        refreshFormulaOnePage: () => {},
      },
    );
    await load("2026", view);
    assert.equal(data.formulaOne2026Weekly.races.length, 22);
    assert.equal(data.formulaOne2026Weekly, data.formulaOne2026WeeklyResults);
    assert.equal(managerLoads, view === "weekly" ? 1 : 0);
  });
}
