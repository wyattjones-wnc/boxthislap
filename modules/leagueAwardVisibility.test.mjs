import test from "node:test";
import assert from "node:assert/strict";
import { AWARD_DEFINITIONS } from "./siteConfig.js";
import {
  getAwardLeague,
  isLeagueAwardVisible,
  setLeagueAwardVisibility,
} from "./leagueAwardVisibility.js";

test("2026 trophies require publication and results visibility, with previous years preserved", () => {
  globalThis.window = new EventTarget();
  const critic = AWARD_DEFINITIONS.find(
    (award) => award.id === "fantasy-critic-2026-winner",
  );
  assert.equal(getAwardLeague(critic), "fantasy-critic-2026");
  assert.equal(isLeagueAwardVisible(critic), false);
  setLeagueAwardVisibility({});
  assert.equal(isLeagueAwardVisible(critic), false);
  for (const award of AWARD_DEFINITIONS.filter(
    (award) => award.year < "2026",
  )) {
    assert.equal(isLeagueAwardVisible(award), true);
  }
  setLeagueAwardVisibility({ "fantasy-critic-2026-awards": true });
  assert.equal(isLeagueAwardVisible(critic), true);
  setLeagueAwardVisibility({
    "fantasy-critic-2026-awards": true,
    "fantasy-critic-2026": false,
  });
  assert.equal(isLeagueAwardVisible(critic), false);
  setLeagueAwardVisibility(null);
  assert.equal(isLeagueAwardVisible(critic), false);
  delete globalThis.window;
});
