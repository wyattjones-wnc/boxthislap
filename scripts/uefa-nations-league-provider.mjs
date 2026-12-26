// UEFA identifies each biennial Nations League edition by its odd ending year.
export async function loadUefaNationsLeagueFixtures({ seasonStartYear, loadJson }) {
  const seasonYear = seasonStartYear % 2 === 0 ? seasonStartYear + 1 : seasonStartYear;
  const fixtures = [];
  const limit = 100;

  for (let offset = 0; ; offset += limit) {
    const url = `https://match.uefa.com/v5/matches?competitionId=2014&seasonYear=${seasonYear}&limit=${limit}&offset=${offset}`;
    const matches = await loadJson(url);
    if (!Array.isArray(matches)) throw new Error("UEFA.com returned an invalid match response.");
    fixtures.push(...parseUefaNationsLeagueMatches(matches));
    if (matches.length < limit) break;
  }

  return fixtures;
}

export function parseUefaNationsLeagueMatches(matches) {
  return matches.flatMap((match) => {
    const home = match.homeTeam?.internationalName;
    const away = match.awayTeam?.internationalName;
    const timestamp = match.kickOffTime?.dateTime;
    if (String(match.competition?.id) !== "2014" || !match.id || !home || !away || !timestamp || Number.isNaN(Date.parse(timestamp))) return [];
    const score = match.score?.total;
    const date = new Date(timestamp).toISOString();
    return [{
      away,
      awayBadge: match.awayTeam.logoUrl || "",
      date: date.slice(0, 10),
      home,
      homeBadge: match.homeTeam.logoUrl || "",
      id: String(match.id),
      isCompetitionFixture: true,
      league: "UEFA Nations League",
      leagueId: "4490",
      round: match.group?.metaData?.groupName || match.round?.metaData?.name || "",
      score: Number.isFinite(score?.home) && Number.isFinite(score?.away) ? `${score.home}-${score.away}` : "",
      source: "UEFA.com",
      sourceIds: { "UEFA.com": String(match.id) },
      sources: ["UEFA.com"],
      status: { UPCOMING: "SCHEDULED", CANCELED: "CANCELLED" }[match.status] || match.status || "SCHEDULED",
      time: date.slice(11, 19),
      timestamp: date,
      venue: match.stadium?.translations?.name?.EN || "",
    }];
  });
}
