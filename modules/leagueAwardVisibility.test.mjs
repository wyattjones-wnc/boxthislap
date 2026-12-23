import test from "node:test";
import assert from "node:assert/strict";
import { AWARD_DEFINITIONS } from "./siteConfig.js";
import {
  getAwardLeague,
  getLeagueAwardPreviews,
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

test("admin trophies respect audience, result visibility and session changes", () => {
  globalThis.window = new EventTarget();
  const critic = AWARD_DEFINITIONS.find(
    (award) => award.id === "fantasy-critic-2026-winner",
  );
  const settings = {
    "fantasy-critic-2026": "admin",
    "fantasy-critic-2026-awards": "admin",
  };
  setLeagueAwardVisibility(settings, false);
  assert.equal(isLeagueAwardVisible(critic), false);
  setLeagueAwardVisibility(settings, true);
  assert.equal(isLeagueAwardVisible(critic), true);
  setLeagueAwardVisibility(settings, false);
  assert.equal(isLeagueAwardVisible(critic), false);
  setLeagueAwardVisibility(
    { ...settings, "fantasy-critic-2026": "hidden" },
    true,
  );
  assert.equal(isLeagueAwardVisible(critic), false);
  setLeagueAwardVisibility({ "fantasy-critic-2026-awards": "hidden" }, true);
  assert.equal(isLeagueAwardVisible(critic), false);
  setLeagueAwardVisibility(
    { "fantasy-critic-2026": false, "fantasy-critic-2026-awards": true },
    true,
  );
  assert.equal(isLeagueAwardVisible(critic), true);
  setLeagueAwardVisibility(null);
  delete globalThis.window;
});

test("unfinished trophies have an admin preview but never an invented winner", () => {
  globalThis.window = new EventTarget();
  const definitions = AWARD_DEFINITIONS.filter(
    (award) => award.id === "fantasy-critic-2026-winner",
  );
  const settings = { "fantasy-critic-2026-awards": "admin" };
  setLeagueAwardVisibility(settings, true);
  const [preview] = getLeagueAwardPreviews(definitions);
  assert.equal(preview.isPreview, true);
  assert.equal(preview.label, "2026 Fantasy Critic Trophy");
  assert.equal(preview.manager, undefined);
  assert.equal(preview.image, "assets/awards/fantasy-critic-2026.png");
  assert.deepEqual(
    getLeagueAwardPreviews(definitions, [{ id: preview.id }]),
    [],
  );
  setLeagueAwardVisibility(settings, false);
  assert.deepEqual(getLeagueAwardPreviews(definitions), []);
  setLeagueAwardVisibility({ "fantasy-critic-2026-awards": "public" }, false);
  assert.deepEqual(getLeagueAwardPreviews(definitions), []);
  setLeagueAwardVisibility({ "fantasy-critic-2026-awards": "hidden" }, true);
  assert.deepEqual(getLeagueAwardPreviews(definitions), []);
  setLeagueAwardVisibility(null);
  delete globalThis.window;
});
