const kinds = {
  "fantasy-critic": [2025, 2026],
  "formula-one-yearly": [2024, 2025, 2026],
  "formula-one-weekly": [2025, 2026],
};
const pickKeys = ["p1", "p2", "p3", "wildcard"];
const pointKeys = ["p1", "p2", "p3", "wildcardQualifying", "wildcardRace"];

function number(value) {
  if (value === null || value === undefined || String(value).trim() === "")
    return null;
  const parsed = Number(String(value).replace(/[$,]/g, ""));
  return Number.isFinite(parsed) ? parsed : null;
}
function text(value) {
  return value === null || value === undefined ? "" : String(value);
}
function scores(values = {}, keys = pointKeys) {
  return Object.fromEntries(keys.map((key) => [key, number(values[key])]));
}
function names(values = {}, keys = pickKeys) {
  return Object.fromEntries(keys.map((key) => [key, text(values[key])]));
}
function requireRows(value, name) {
  if (!Array.isArray(value) || !value.length)
    throw new Error(
      `${name} are not available to export. Wait for results to load, then try again.`,
    );
  return value;
}
function manager(entry, resolveManager) {
  const found = resolveManager(entry) || {};
  const name = found.displayName || found.name || entry.manager || "";
  const id = text(found.id || entry.managerId || entry.manager_id);
  if (!name && !id)
    throw new Error("A result is missing its manager identity.");
  return {
    id: id || null,
    name: text(name || `Manager ${id}`),
    color: text(found.color) || null,
  };
}
function standings(rows, resolveManager) {
  return requireRows(rows, "Standings").map((entry) => {
    if (!entry || number(entry.points) === null || number(entry.rank) === null)
      throw new Error("Standings contain an incomplete score or rank.");
    return {
      manager: manager(entry, resolveManager),
      rank: number(entry.rank),
      points: number(entry.points),
    };
  });
}
function bet(entry, resolveManager) {
  return {
    manager: manager(entry, resolveManager),
    prediction: text(entry.bet),
    points: number(entry.points),
  };
}
function weeklyEntry(entry, resolveManager) {
  return {
    manager: manager(entry, resolveManager),
    picks: names(entry.picks),
    positions: names(entry.positions, pointKeys),
    points: scores(entry.points),
    total: number(entry.total),
  };
}

export function buildLeaguePresentationExport({
  kind,
  year,
  data,
  resolveManager = (entry) => ({ name: entry.manager }),
  sourceUrl = "",
  awards = [],
  exportedAt = new Date().toISOString(),
}) {
  year = Number(year);
  if (!kinds[kind]?.includes(year))
    throw new Error("This league or season does not support a results export.");
  if (
    !data ||
    data.ok === false ||
    (data.year !== undefined && Number(data.year) !== year)
  )
    throw new Error("Results do not match the requested season.");
  const ranked = standings(data.standings, resolveManager);
  const result = {
    format: "box-this-lap.league-presentation",
    schemaVersion: 1,
    league: kind,
    year,
    exportedAt,
    scope: "full-season",
    source: {
      url: sourceUrl,
      dataSourceUrl: text(data.sourceUrl) || null,
      description:
        "Snapshot of the same public results loaded by the site; page filters do not limit this file.",
    },
    standings: ranked,
    managerReveal: [...ranked]
      .sort(
        (a, b) =>
          b.rank - a.rank || a.manager.name.localeCompare(b.manager.name),
      )
      .map((entry) => entry.manager),
    awards: awards.map((award) => ({
      label: text(award.label),
      winnerName: text(
        award.manager?.displayName ||
          award.manager?.name ||
          award.winnerName ||
          award.entityName,
      ),
      year: Number(award.year),
      competition: text(award.competition),
      image: text(award.image) || null,
    })),
    presentationBrief: {
      prompt:
        "Create an editable PowerPoint for Google Slides from this results file and any supplied design reference. Preserve published scores, rankings and ties; distinguish pending results and projections from final scores. Ask about artwork and editorial choices.",
      sequence: [
        "Season title",
        "Results and score breakdowns",
        "Manager countdown",
        "Final standings",
      ],
      notes: [
        "Do not recalculate season totals from detail rows or treat missing data as zero.",
        "Keep yearly and weekly Formula 1 competitions separate.",
      ],
    },
    warnings: [],
  };
  if (kind === "fantasy-critic") {
    result.publishers = data.standings.map((entry) => ({
      manager: manager(entry, resolveManager),
      publisher: text(entry.publisher),
      rank: number(entry.rank),
      points: number(entry.points),
      projectedPoints: number(entry.projected),
      budget: number(entry.budget),
      released: number(entry.released),
      expected: number(entry.expecting),
      games: (Array.isArray(entry.roster)
        ? entry.roster
        : (() => {
            throw new Error("Publisher rosters are unavailable.");
          })()
      )
        .filter((row) => !row[3]?.isBlank)
        .map((row) => ({
          title: text(row[0]),
          criticScore: number(row[1]),
          points: number(row[2]),
          counterPick: Boolean(row[3]?.isCounterPick),
        })),
      openSlots: entry.roster
        .filter((row) => row[3]?.isBlank)
        .map((row) => ({
          label: text(row[0]),
          counterPick: Boolean(row[3]?.isCounterPick),
        })),
    }));
    result.finality = "not-declared-by-source";
    result.warnings.push(
      "Projected points are forecasts, not final points. Empty draft slots and missing critic scores are not zero-scoring games.",
    );
  } else if (kind === "formula-one-yearly") {
    result.questions = requireRows(data.questions, "Yearly questions").map(
      (question) => ({
        id: text(question.id),
        number: number(question.number),
        question: text(question.question),
        answer: text(question.answer),
        status: question.verdictConflict
          ? "conflict"
          : question.skipped
            ? "skipped"
            : question.verdict || question.answer
              ? "finalized"
              : question.bets?.some((entry) => number(entry.points))
                ? "source-scored"
                : "pending",
        bets: (question.bets || []).map((entry) => bet(entry, resolveManager)),
      }),
    );
    result.finality = result.questions.every(
      (question) =>
        question.status === "finalized" || question.status === "source-scored",
    )
      ? "source-scored"
      : "in-progress";
    result.warnings.push(
      "Unanswered, skipped or conflicting questions are not final verdicts. Scores are the published source values, not provisional prediction calculations.",
    );
  } else {
    result.races = requireRows(data.races, "Published weekly rounds").map(
      (race) => ({
        round: number(race.id),
        name: text(race.name),
        entries: requireRows(race.entries, "Published round entries").map(
          (entry) => weeklyEntry(entry, resolveManager),
        ),
        optimal: race.optimal
          ? {
              picks: names(race.optimal.picks),
              positions: names(race.optimal.positions, pointKeys),
              points: scores(race.optimal.points),
              total: number(race.optimal.total),
            }
          : null,
      }),
    );
    result.standings = ranked.map((entry, index) => ({
      ...entry,
      blocks: (data.standings[index].blockTotals || []).map((block) => ({
        block: number(block.block),
        points: number(block.points),
        countedRounds: (block.countedRounds || []).map(number),
      })),
    }));
    result.finality = "published-rounds-only";
    result.warnings.push(
      "Only data from public results is included. Unpublished rounds and private picks are not part of this file.",
      "Season totals may count selected rounds within blocks. Preserve source totals instead of summing every race.",
    );
  }
  return result;
}

export function createLeaguePresentationExporter(dependencies) {
  return async ({ kind, year }) => {
    year = Number(year);
    if (!kinds[kind]?.includes(year))
      throw new Error(
        "This league or season does not support a results export.",
      );
    let data;
    if (kind === "fantasy-critic") {
      await dependencies.ensureFantasyCriticData(String(year));
      data = dependencies.getFantasyCriticLeague(String(year));
    } else {
      const weekly = kind === "formula-one-weekly";
      const results = await dependencies.ensureFormulaOneData(
        String(year),
        weekly ? "weekly-results" : "questions",
      );
      const target = results?.[weekly && year === 2025 ? 1 : 0];
      if (target?.status === "rejected") throw target.reason;
      data = weekly
        ? dependencies.getFormulaOneWeeklyData(String(year))
        : dependencies.getFormulaOneData(String(year));
    }
    return buildLeaguePresentationExport({
      kind,
      year,
      data,
      resolveManager: dependencies.resolveManager,
      sourceUrl: dependencies.sourceUrl(kind, year),
      awards: dependencies.getAwards(kind, year),
    });
  };
}
