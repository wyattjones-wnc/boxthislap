/** CSV columns: Award ID (optional for new awards), Award, Nomination Points, Winner Points. */
export function parseAwardCatalogCsv(csv) {
  const rows = [];
  let row = [],
    cell = "",
    quoted = false;
  for (let index = 0; index < csv.length; index++) {
    const char = csv[index];
    if (char === '"') {
      if (quoted && csv[index + 1] === '"') {
        cell += '"';
        index++;
      } else quoted = !quoted;
    } else if (!quoted && (char === "," || char === "\n" || char === "\r")) {
      row.push(cell.trim());
      cell = "";
      if (char !== ",") {
        if (char === "\r" && csv[index + 1] === "\n") index++;
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else cell += char;
  }
  if (quoted) throw new Error("CSV contains an unclosed quote.");
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  const headers = (rows.shift() || []).map((header) =>
    header.replace(/^\uFEFF/, "").toLowerCase(),
  );
  const field = (name) => headers.indexOf(name);
  if (
    ["award", "nomination points", "winner points"].some(
      (name) => field(name) < 0,
    )
  )
    throw new Error(
      "Use CSV columns: Award ID, Award, Nomination Points, Winner Points.",
    );
  const seen = new Set();
  const ids = new Set();
  const awards = rows.map((row) => {
    const name = row[field("award")];
    const id = row[field("award id")] || "";
    const number = (column) => {
      const raw = row[field(column)];
      if (
        !raw ||
        !Number.isFinite(Number(raw)) ||
        Number(raw) < 0 ||
        Number(raw) > 1000000
      )
        throw new Error(`Invalid ${column}: ${name}`);
      return Number(raw);
    };
    if (
      !name ||
      name.length > 200 ||
      seen.has(name.toLowerCase()) ||
      (id && ids.has(id))
    )
      throw new Error("Award names and IDs must be unique.");
    seen.add(name.toLowerCase());
    if (id) ids.add(id);
    return {
      id,
      name,
      nominationPoints: number("nomination points"),
      winnerPoints: number("winner points"),
    };
  });
  if (!awards.length || awards.length > 200)
    throw new Error("Import between 1 and 200 awards at a time.");
  return awards;
}

export function planAwardCatalogImport(rows, catalog) {
  return rows.map((row) => {
    const existing = row.id
      ? catalog.find((award) => award.id === row.id)
      : catalog.find(
          (award) => award.name.toLowerCase() === row.name.toLowerCase(),
        );
    if (row.id && !existing)
      throw new Error(
        `Unknown Award ID for ${row.name}. Leave it blank for a new award.`,
      );
    return { ...row, id: existing?.id || "" };
  });
}
