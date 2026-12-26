# Login, Administration, and Manager Hub

## Entry Points

- Manager Hub and account-facing React structure: [src/features/operational/OperationalPages.tsx](../src/features/operational/OperationalPages.tsx) and [src/features/specialist/SpecialistPages.tsx](../src/features/specialist/SpecialistPages.tsx).
- Browser session compatibility, login flow, workflow cards, summaries, and awards: [script.js](../script.js). Locate the relevant symbol with `rg` and read only its surrounding range.
- Access/refresh tokens, Manager Portal validation, followed teams, and manager-owned data: [workers/rankings/src/index.js](../workers/rankings/src/index.js).
- Manager Portal Apps Script boundary: [scripts/manager-portal-webapp.gs](../scripts/manager-portal-webapp.gs).
- The dev participant banner lives in [LeagueDraftNotice.tsx](../src/features/competition/LeagueDrafts/LeagueDraftNotice.tsx), mounted above page content through [LeagueDraftEntry.tsx](../src/features/competition/LeagueDrafts/LeagueDraftEntry.tsx). It waits for manager auth, shares the personal draft query cache, and refreshes on navigation/focus/reconnect without polling. Draft pages and Manager Hub keep their existing status views; main never reads dev drafts.
- The 2027 League Drafts card is a lazy React feature in [src/features/competition/LeagueDrafts/LeagueDraftFeature.tsx](../src/features/competition/LeagueDrafts/LeagueDraftFeature.tsx), loading independently from portal workflows. See [workers/league-drafts/README.md](../workers/league-drafts/README.md) for notification setup and dev testing.
- Endpoint and manager/league metadata: [modules/siteConfig.js](../modules/siteConfig.js).

## Invariants

- Manager identity for authenticated APIs comes from the signed access token, never a client-supplied manager ID alone.
- Access tokens are short-lived; refresh tokens remain manager-scoped. Normal login revalidates through Manager Portal.
- Admin-only controls and routes must remain hidden and rejected server-side for non-admin managers.
- Signed-out, login-only, and admin-only route protection must survive React migrations.
- Manager Hub aggregates existing subsystem state; it must not become a second source of truth.
- Daily Workouts uses the shared `ContainedDialog` component for React dialogs. Wyatt (manager `6`, configured by `DEFAULT_MORNING_MANAGER_ID`) owns one Morning Stretch routine, which is the fallback for managers without their own routine. Each other manager may save one override and can delete it with “Restore default” to return to Wyatt's current routine. When a manager without an override opens the editor, start with a blank builder rather than copying Wyatt's steps. Non-admin managers can mutate only their own routine. Do not create a separate admin-default routine or invent routine content. Starting a day snapshots the effective routine so later edits only affect future days.

## Detailed Reference

- Shared authentication and persistence: [workers/rankings/README.md](../workers/rankings/README.md).
- Manager team preferences: [docs/manager-team-following.md](../docs/manager-team-following.md).
- React/compatibility boundaries: [docs/frontend-architecture.md](../docs/frontend-architecture.md).

## Regression Risks

- Trusting manager or admin identity from request bodies.
- Persisting mismatched tokens after a manager switch or exposing one manager's summaries to another.
- Adding new structural UI ownership to `script.js` instead of the React feature.

## Focused Validation

- `node --test workers/rankings/test/manager-login.test.mjs`
- `npx vitest run src/features/operational/OperationalPages.test.tsx src/features/specialist/SpecialistPages.test.tsx`
