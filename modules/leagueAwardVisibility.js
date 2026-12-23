let visibility = null;
let administrator = false;
export function visibilityMode(
  value,
  fallback = true,
  legacyAdminOnly = false,
) {
  if (["public", "admin", "hidden"].includes(value)) return value;
  const enabled = value ?? fallback;
  return enabled ? "public" : legacyAdminOnly ? "admin" : "hidden";
}
export function canViewLeagueSetting(
  value,
  admin,
  fallback = true,
  legacyAdminOnly = false,
) {
  const mode = visibilityMode(value, fallback, legacyAdminOnly);
  return mode === "public" || (mode === "admin" && admin);
}
export function setLeagueAwardVisibility(value, admin = false) {
  if (visibility === value && administrator === admin) return;
  administrator = admin;
  visibility = value;
  window.dispatchEvent(new Event("league-awards-visibility"));
}
export function getAwardLeague(definition) {
  if (["players", "nations"].includes(definition.standings)) return "world-cup";
  const league = definition.standings.startsWith("formula-one")
    ? "formula-1"
    : definition.standings;
  return `${league}-${definition.year}`;
}
export function isLeagueAwardVisible(definition) {
  if (!visibility) return false;
  const league = getAwardLeague(definition);
  return (
    canViewLeagueSetting(visibility[league], administrator, true, true) &&
    canViewLeagueSetting(
      visibility[`${league}-awards`],
      administrator,
      String(definition.year) < "2026",
    )
  );
}

export function getLeagueAwardPreviews(definitions, earnedAwards = []) {
  if (!administrator) return [];
  return definitions
    .filter(
      (definition) =>
        isLeagueAwardVisible(definition) &&
        !earnedAwards.some((award) => award.id === definition.id),
    )
    .map((definition) => ({
      ...definition,
      label: definition.label.replace(/Winner$/, "Trophy"),
      isPreview: true,
    }));
}
