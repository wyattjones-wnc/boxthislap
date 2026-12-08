# League results for agent-created presentations

Use the export buttons on each league page to download a structured JSON file, then attach it and a design reference to an agent. Ask for an editable PowerPoint that can be opened in Google Slides. Preserve the file's scores, ranks, ties and pending-result labels.

| League           | Location                                  | Seasons          | Download                                                       |
| ---------------- | ----------------------------------------- | ---------------- | -------------------------------------------------------------- |
| Fantasy Critic   | League page → Export presentation data    | 2025, 2026       | `fantasy-critic-YEAR-presentation-data.json`                   |
| Formula 1 Yearly | Results → Export yearly results           | 2024, 2025, 2026 | `formula-one-yearly-YEAR-presentation-data.json`               |
| Formula 1 Weekly | Results or Weekly → Export weekly results | 2025, 2026       | `formula-one-weekly-YEAR-presentation-data.json`               |
| Fantasy Office   | Results → Export presentation data        | 2025, 2026       | See [Fantasy Office workflow](fantasy-office-presentations.md) |

Fantasy Critic includes publisher standings, manager identity/colors, rosters, counterpicks, open slots, critic scores, actual/projected points and budgets. Missing scores remain null. Formula 1 Yearly includes published manager standings, questions, predictions, source points and unresolved/skipped/conflicting verdict status. Weekly includes public full-season standings, round picks, result positions, per-pick scores, optimal picks when provided, and source counted-round/block totals when available. It preserves published season totals rather than summing all race scores.

Weekly and Yearly are separate exports. Page search, selected questions, rounds and block filters do not restrict either file. Weekly exports use the existing public results loader, never private `/weekly/me` or administrator endpoints. Current 2026 results omit unpublished or unscored entries at the service boundary; archived 2025 exports contain the historical public workbook data. Unavailable/empty results or failed loads prevent download rather than silently substituting another season or old data. Yearly pending predictions are not promoted to final answers; Fantasy Critic projections are not final scores.

The file records an export timestamp, source page, scope, data warnings and a presentation brief. Exports snapshot the public data loaded by the site, loading it on demand if necessary. They reuse the same parsers/normalization and preserve scores and ranks. No database writes, service deployments, new polling or scheduled jobs are required. Poster/artwork choices and slide design remain with the agent; Google Slides copies do not synchronize automatically.

Implementation: `LeagueResultExport.tsx` calls the compatibility bridge `window.boxThisLapGetLeaguePresentationData`. The bridge uses `createLeaguePresentationExporter` in `modules/leaguePresentationExport.js`, with whitelisted public payload fields. Fantasy Critic headings/controls are React-owned; the legacy controller owns only the existing result-content mount.
