import { RANKINGS_ENDPOINT } from "../../../modules/siteConfig.js";
export type LeagueRecord = Record<string, string> & {
  ID: string;
  Name: string;
  League: string;
  Year: string;
  DraftCompleted: string;
  IsCompleted: string;
  "Winner Manager ID": string;
  "Award Image": string;
};
export interface LeagueRecordState {
  records: LeagueRecord[];
  revision: number;
  initialized: boolean;
}
export const leagueRecordsChannel = location.pathname.split("/").includes("dev")
  ? "dev"
  : "main";
let current: LeagueRecordState | undefined;
let pending: Promise<LeagueRecordState> | undefined;
export async function requestLeagueRecords(
  body?: LeagueRecordState,
): Promise<LeagueRecordState> {
  const token = body ? await window.boxThisLapGetManagerAccessToken?.() : "";
  if (body && !token) throw new Error("Sign in as an administrator to save.");
  const response = await fetch(
    `${RANKINGS_ENDPOINT}/api/${body ? "admin/" : ""}league-records?channel=${leagueRecordsChannel}`,
    {
      method: body ? "PUT" : "GET",
      cache: "no-store",
      ...(body
        ? {
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              records: body.records,
              expectedRevision: body.revision,
            }),
          }
        : {}),
    },
  );
  const data = await response.json().catch(() => ({}));
  if (response.status >= 500)
    throw new Error("League details are unavailable. Please try again later.");
  if (
    !response.ok ||
    !Array.isArray(data.records) ||
    !Number.isSafeInteger(data.revision) ||
    !data.initialized
  ) {
    throw new Error(
      response.status === 404 || (!data.initialized && response.ok)
        ? "League details are not available yet. The data service needs updating."
        : data.error || "League details are unavailable.",
    );
  }
  if (!current || data.revision >= current.revision) {
    current = data;
    window.dispatchEvent(
      new CustomEvent("league-records-changed", { detail: current }),
    );
  }
  return current!;
}
export function loadLeagueRecords() {
  if (!pending)
    pending = requestLeagueRecords().finally(() => {
      pending = undefined;
    });
  return pending;
}
export interface LeagueAwardDefinition {
  id: string;
  abbreviation: string;
  competition: string;
  draftName: string;
  image: string;
  label: string;
  standings: string;
  year: string;
}
export function buildLeagueAwardDefinitions(
  records: LeagueRecord[],
  configured: LeagueAwardDefinition[],
) {
  const definitions = configured.map((definition) => {
    const record = records.find(
      (row) =>
        row.Name === definition.draftName && row.Year === definition.year,
    );
    return record?.["Award Image"]
      ? { ...definition, image: `assets/awards/${record["Award Image"]}` }
      : definition;
  });
  for (const record of records) {
    if (
      !record["Award Image"] ||
      definitions.some(
        (definition) =>
          definition.draftName === record.Name &&
          definition.year === record.Year,
      )
    )
      continue;
    const standings =
      record.League === "Fantasy Critic"
        ? "fantasy-critic"
        : record.League === "Fantasy Office"
          ? "fantasy-office"
          : record.League === "Formula 1"
            ? /weekly/i.test(record.Name)
              ? "formula-one-weekly"
              : "formula-one-yearly"
            : record.League === "World Cup"
              ? /players/i.test(record.Name)
                ? "players"
                : "nations"
              : "";
    if (!standings) continue;
    definitions.push({
      id: `league-record-${record.ID}-winner`,
      abbreviation:
        record.League === "Formula 1"
          ? "F1"
          : record.League === "Fantasy Critic"
            ? "FC"
            : record.League === "Fantasy Office"
              ? "FO"
              : "WC",
      competition: `${record.Year} ${record.League}`,
      draftName: record.Name,
      image: `assets/awards/${record["Award Image"]}`,
      label: `${record.Name} Winner`,
      standings,
      year: record.Year,
    });
  }
  return definitions;
}
