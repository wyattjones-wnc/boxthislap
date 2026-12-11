# Formula 1

## Entry Points

- React-owned 2026 Questions, queries, filters, and provisional displays: [src/features/competition/FormulaOne2026QuestionsFeature.tsx](../src/features/competition/FormulaOne2026QuestionsFeature.tsx). Its compatibility IDs must not be mutated by the legacy controller.
- Approved season facts, normalization, and explicit 2026 question mappings: [modules/formulaOneProgress.js](../modules/formulaOneProgress.js).
- Archived questions, results, weekly, manage, and calculator surfaces: [src/features/competition/CompetitionPages.tsx](../src/features/competition/CompetitionPages.tsx).
- Public formatting/calculation helpers: [modules/formulaOnePublic.js](../modules/formulaOnePublic.js), [modules/formulaOneCalculator.js](../modules/formulaOneCalculator.js), and [modules/formulaOneQualifying.js](../modules/formulaOneQualifying.js).
- Native final-answer editor and form-rule scoring: [src/features/competition/FormulaOneQuestionVerdict.tsx](../src/features/competition/FormulaOneQuestionVerdict.tsx), [modules/formulaOneQuestions.js](../modules/formulaOneQuestions.js), [modules/formulaOneQuestionRules.js](../modules/formulaOneQuestionRules.js), and [workers/formula-one/src/questions.js](../workers/formula-one/src/questions.js).
- D1 service, provider imports, approvals, manager entries, scoring, and exports: [workers/formula-one/src/index.js](../workers/formula-one/src/index.js) and [workers/formula-one/src/scoring.js](../workers/formula-one/src/scoring.js).
- Migration and seed tools: [scripts/migrate-formula-one-2026.mjs](../scripts/migrate-formula-one-2026.mjs) and [scripts/build-formula-one-seed-sql.mjs](../scripts/build-formula-one-seed-sql.mjs).
- Google Sheets export boundary: [scripts/formula-one-export-webapp.gs](../scripts/formula-one-export-webapp.gs).

- Current/Pretesting datasets and shared-answer rescoring: [modules/formulaOneQuestionContexts.js](../modules/formulaOneQuestionContexts.js), [data/formula-one/2026-pretesting.json](../data/formula-one/2026-pretesting.json), and [src/features/competition/FormulaOneDatasetResults.tsx](../src/features/competition/FormulaOneDatasetResults.tsx).

## Invariants

- Imported sessions enter `needs_review`; admins explicitly approve sessions, and qualifying/race approval gates weekly publication independently.
- Preserve raw session facts and derive standings/scoring outputs. Subjective or unavailable facts remain manual.
- Weekly manager endpoints expose only the signed-in manager's entries; admin reads and exports may include all managers.
- Weekly deadlines use qualifying start and are not guessed when time data is incomplete.
- Pretesting verdicts/skips use their own `(year, context, question_number)` table. Reuse approved factual answers, strip current manager score/bet overrides, and rescore only Pretesting participants. Never merge these standings into Current or Manager Hub.
- Main and Weekly exports are separate full-season operations using year-prefixed tabs. No cron auto-approves data.

## Detailed Reference

- Agent presentation exports: [docs/league-result-exports.md](../docs/league-result-exports.md); shared UI: [src/features/competition/LeagueResultExport.tsx](../src/features/competition/LeagueResultExport.tsx); public-data builder: [modules/leaguePresentationExport.js](../modules/leaguePresentationExport.js).

- Data model, review flow, and rollout: [workers/formula-one/README.md](../workers/formula-one/README.md).
- Frontend ownership rules: [docs/frontend-architecture.md](../docs/frontend-architecture.md).

## Regression Risks

- Publishing unapproved results, overwriting manual facts, or collapsing Q1/Q2/Q3 times.
- Leaking another manager's weekly picks or allowing client flags to grant admin overrides.
- Changing scoring without updating focused scoring and migration fixtures.

## Focused Validation

- `npm run test:formula-one`
- `npx vitest run src/features/competition/CompetitionPages.test.tsx src/features/competition/formulaOnePublic.test.ts src/features/competition/FormulaOne2026QuestionsFeature.test.tsx`
- `npx playwright test --project mobile-chrome --grep "Formula 1 Questions owns"` (against the preview server)
