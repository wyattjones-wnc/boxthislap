// @vitest-environment jsdom
import { expect, it } from "vitest";
import {
  buildLeagueAwardDefinitions,
  type LeagueRecord,
} from "./leagueRecords";
import { AWARD_DEFINITIONS } from "../../../modules/siteConfig.js";
it("preserves historic award IDs and uses the saved image when supplied", () => {
  const record = {
    ID: "6",
    Name: "2026 Fantasy Critic",
    League: "Fantasy Critic",
    Year: "2026",
    "Award Image": "fantasy-critic-2026.png",
  } as LeagueRecord;
  const definitions = buildLeagueAwardDefinitions([record], AWARD_DEFINITIONS);
  expect(definitions.find((award) => award.draftName === record.Name)?.id).toBe(
    "fantasy-critic-2026-winner",
  );
  expect(definitions).toHaveLength(AWARD_DEFINITIONS.length);
});
it("adds trophies for saved league images without inventing missing artwork", () => {
  const rows = [
    {
      ID: "9",
      Name: "2027 Formula 1 Bets",
      League: "Formula 1",
      Year: "2027",
      "Award Image": "formula-one-2025-bets.png",
    },
    {
      ID: "7",
      Name: "2026 Fantasy Office",
      League: "Fantasy Office",
      Year: "2026",
      "Award Image": "",
    },
  ] as LeagueRecord[];
  const definitions = buildLeagueAwardDefinitions(rows, AWARD_DEFINITIONS);
  expect(
    definitions.find((award) => award.draftName === rows[0].Name),
  ).toMatchObject({
    id: "league-record-9-winner",
    standings: "formula-one-yearly",
    year: "2027",
    competition: "2027 Formula 1",
  });
  expect(definitions.some((award) => award.draftName === rows[1].Name)).toBe(
    false,
  );
});
