import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { parseCsvMatrix } from "./import-fantasy-office-2026.mjs";

export const SOURCE_URL =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vSYSfJjflJkmjJBmS5zr08qfr0Ul3DdjUk4ER988JtWz5jy5P5-z7v4E4tMQzW6K06IswWas8CRl7Yn/pub?gid=1203728662&single=true&output=csv";
export function parseAwardRules(csv, previous = []) {
  const rows = parseCsvMatrix(csv).map((row) => row.map((cell) => cell.trim()));
  const classes = new Map();
  const value = (raw) => {
    if (raw === "N/A") return null;
    if (!raw || !Number.isFinite(Number(raw)) || Number(raw) < 0)
      throw new Error(`Invalid rule points: ${raw}`);
    return Number(raw);
  };
  for (const row of rows) {
    if (!row[4] || !/^[A-D]$/.test(row[5])) continue;
    const key = `${row[4]}\0${row[5]}`;
    const rule = {
      nominationPoints: value(row[6]),
      winnerPoints: value(row[7]),
    };
    if (
      classes.has(key) &&
      JSON.stringify(classes.get(key)) !== JSON.stringify(rule)
    )
      throw new Error(`Conflicting rule: ${key}`);
    classes.set(key, rule);
  }
  const catalog = new Map();
  for (const row of rows) {
    const rule = classes.get(`${row[0]}\0${row[2]}`);
    if (!rule || !row[1]) continue;
    const previousAward = previous.find((award) => award.name === row[0]);
    const award = catalog.get(row[0]) || {
      id: previousAward?.id || randomUUID(),
      name: row[0],
      categories: [],
    };
    const category = {
      id:
        previousAward?.categories.find((category) => category.name === row[1])
          ?.id || randomUUID(),
      name: row[1],
      pointClass: row[2],
      ...rule,
    };
    const duplicate = award.categories.find(
      (entry) => entry.name === category.name,
    );
    if (duplicate && duplicate.pointClass !== category.pointClass)
      throw new Error(`Conflicting category: ${row[1]}`);
    if (!duplicate) award.categories.push(category);
    catalog.set(award.name, award);
  }
  if (!catalog.size) throw new Error("No award rules were found.");
  for (const key of classes.keys())
    if (!catalog.has(key.split("\0")[0]))
      throw new Error(`Missing categories: ${key}`);
  return [...catalog.values()].sort((a, b) => a.name.localeCompare(b.name));
}
const sql = (value) =>
  value === null
    ? "NULL"
    : typeof value === "number"
      ? String(value)
      : `'${String(value).replaceAll("'", "''")}'`;
export function buildAwardImportSql(catalog, year) {
  if (!Number.isInteger(year) || year < 2025 || year > 2100)
    throw new Error("Invalid season.");
  const statements = [
    "-- Reviewed published award definitions only. Existing nominations and movie scores are not rewritten.",
  ];
  for (const award of catalog) {
    statements.push(
      `INSERT INTO fantasy_office_award_types (id, name) VALUES (${sql(award.id)}, ${sql(award.name)}) ON CONFLICT(id) DO NOTHING;`,
    );
    statements.push(
      `INSERT INTO fantasy_office_award_rules (year, award_id, nomination_points, winner_points) VALUES (${year}, ${sql(award.id)}, 0, 0) ON CONFLICT(year, award_id) DO NOTHING;`,
    );
    for (const category of award.categories) {
      statements.push(
        `INSERT INTO fantasy_office_award_categories (id, award_id, name) VALUES (${sql(category.id)}, ${sql(award.id)}, ${sql(category.name)}) ON CONFLICT(id) DO NOTHING;`,
      );
      statements.push(
        `INSERT INTO fantasy_office_award_category_rules (year, category_id, point_class, nomination_points, winner_points) VALUES (${year}, ${sql(category.id)}, ${sql(category.pointClass)}, ${sql(category.nominationPoints)}, ${sql(category.winnerPoints)}) ON CONFLICT(year, category_id) DO NOTHING;`,
      );
    }
  }
  statements.push(
    `INSERT INTO fantasy_office_audit_log (year, actor_manager_id, action, details_json) VALUES (${year}, 'sheet-import', 'import_award_definitions', ${sql(JSON.stringify({ source: SOURCE_URL, givers: catalog.length, categories: catalog.reduce((n, a) => n + a.categories.length, 0) }))});`,
  );
  return statements.join("\n") + "\n";
}
async function main() {
  const directory = "data/fantasy-office/awards";
  const existing = await readFile(`${directory}/catalog.json`, "utf8")
    .then(JSON.parse)
    .catch((error) => {
      if (error.code === "ENOENT") return { catalog: [] };
      throw error;
    });
  const catalog = parseAwardRules(
    await readFile(`${directory}/rules.csv`, "utf8"),
    existing.catalog,
  );
  await writeFile(
    `${directory}/catalog.json`,
    JSON.stringify(
      { sourceUrl: SOURCE_URL, sourceSeason: 2025, catalog },
      null,
      2,
    ) + "\n",
  );
  await writeFile(
    `${directory}/import-2026.sql`,
    buildAwardImportSql(catalog, 2026),
  );
  console.log(
    `Prepared ${catalog.length} award givers and ${catalog.reduce((n, a) => n + a.categories.length, 0)} categories. No remote changes made.`,
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main();
