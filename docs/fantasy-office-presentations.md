# Fantasy Office presentations

Use **Leagues → Fantasy Office → Results & presentation data**, then **Export presentation data**. The 2025 and 2026 Results pages download `fantasy-office-YEAR-presentation-data.json`. Attach that file and last year's reference PDF to an agent, and ask:

> Create an editable PowerPoint for Google Slides using this results file and the reference PDF. Match its black/pink/purple style, serif titles, poster scorecards, movie countdown, manager totals and circular final reveal. Preserve the exported scores and ties. Ask about missing posters or editorial choices.

The JSON includes a reusable presentation brief, source and export timestamps, provisional status, movie IDs/titles/picks, active and substitute status, score breakdowns, category ranks, manager standings/colors and reveal ordering. All picks remain available for context; only active picks enter movie countdowns and rank denominators. Equal scores share competition ranks. Official archived scores and manager totals come directly from the public results API; the exporter never derives new scoring rules from raw metrics. Missing metrics and posters remain null.

Awards include the catalog, entered nominations/winners and announcement dates when available. If that optional endpoint fails, the file still includes award scores and a warning that nomination details are missing. Failed/empty season results or a wrong season prevent download. A fresh export fetches fresh public data, making the file a dated, portable snapshot, rather than a live connection to Google Slides.

No full slide editor, server-side presentation storage, Worker deployment, migration or new schedule is needed. Each click makes two public read requests (results and awards). Existing generic browser snapshots remain available for other leagues; Fantasy Office uses the structured export.
