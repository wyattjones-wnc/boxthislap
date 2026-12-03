import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export async function selectPublishedFootySchedule(root) {
  const paths = ["data/footy-schedule.json", "dev/data/footy-schedule.json"]
    .map((name) => path.join(root, name));
  const candidates = await Promise.all(paths.map(async (file) => {
    const text = await readFile(file, "utf8");
    const payload = JSON.parse(text);
    const timestamp = Date.parse(payload.generatedAt);
    if (!Number.isFinite(timestamp) || !Array.isArray(payload.teamSchedules) ||
        !Array.isArray(payload.competitionSchedules)) {
      throw new Error(`Invalid Footy schedule: ${file}`);
    }
    return { text, timestamp, file };
  }));
  const newest = candidates.reduce((a, b) => b.timestamp > a.timestamp ? b : a);
  for (const file of paths) await writeFile(file, newest.text, "utf8");
  console.log(`Published shared Footy schedule from ${newest.file}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await selectPublishedFootySchedule(process.argv[2] || "_site");
}
