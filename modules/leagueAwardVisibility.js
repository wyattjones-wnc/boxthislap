let visibility = null;
export function setLeagueAwardVisibility(value) {
  if (visibility === value) return;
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
    visibility[league] !== false &&
    (visibility[`${league}-awards`] ?? String(definition.year) < "2026")
  );
}
