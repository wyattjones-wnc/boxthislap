import { LeagueResultsGate } from "../features/competition/LeagueResultsVisibility";
import { lazy, Suspense, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  AccountSettingsPage,
  ArchivePage,
  LoginPage,
  SiteFooter,
} from "./FoundationPages";
import { AppErrorBoundary } from "./AppErrorBoundary";
import { AppProviders, useAppState } from "./providers";
import { SiteShell } from "./Shell";
import {
  LeagueDraftEntry,
  LeagueDraftNoticeEntry,
  LeaguesEntry,
} from "../features/competition/LeagueDrafts/LeagueDraftEntry";
import {
  DraftListPage,
  FootyPage,
  GuidesPage,
  ManagerAwardsPage,
  ManagerHubPage,
  NextPage,
  RankingsPage,
  TodoPage,
  WantPage,
} from "../features/operational/OperationalPages";
import {
  FootyCustomSchedulePage,
  FootyGoalAssistsPage,
  FootyMissingNotesPage,
  FootyOperationalDialogs,
  FootyPerfectPage,
  FootySeenPage,
  FootyTeamPage,
} from "../features/operational/FootyOperationalPages";
import {
  FantasyCriticPage,
  FantasyOfficePage,
  FormulaOne2025WeeklyPage,
  FormulaOne2026WeeklyPage,
  FormulaOneAdminPage,
  FormulaOneCalculatorPage,
  FormulaOneQuestionsPage,
  FormulaOneResultsPage,
  TodayPage,
  TomorrowPage,
  WorldCupBracketPage,
  WorldCupDraftPage,
  WorldCupMatchesPage,
  WorldCupResultsPage,
  WorldCupRulesPage,
  WorldCupStandingsPage,
  WorldCupTestingPage,
} from "../features/competition/CompetitionPages";
import {
  CollectiblesPage,
  PsnPage,
  TrophyLogPage,
  TrophyStatsPage,
  YouTubePage,
} from "../features/specialist/SpecialistPages";

const PhotomodeFeature = lazy(
  () => import("../features/photomode/PhotomodeFeature"),
);
function DeferredPhotomode({ page }: { page: "profile" | "photomode" }) {
  const { route } = useAppState();
  if (route !== page) return null;
  return (
    <Suspense fallback={<p className="table-message">Loading photos…</p>}>
      <PhotomodeFeature />
    </Suspense>
  );
}

const DatabaseAdminPage = lazy(() =>
  import("../features/specialist/DatabaseAdminPage").then((module) => ({
    default: module.DatabaseAdminPage,
  })),
);

const WatchesFeature = lazy(() =>
  import("../features/specialist/WatchesFeature").then((module) => ({
    default: module.WatchesFeature,
  })),
);
function DeferredWatchesFeature() {
  const { route } = useAppState();
  if (route !== "watches") return null;
  return (
    <Suspense fallback={<p>Loading watches…</p>}>
      <WatchesFeature />
    </Suspense>
  );
}

const MerchandiseFeature = lazy(() =>
  import("../features/specialist/MerchandiseFeature").then((module) => ({
    default: module.MerchandiseFeature,
  })),
);

const AdminHomePage = lazy(() =>
  import("../features/specialist/AdminHomePage").then((module) => ({
    default: module.AdminHomePage,
  })),
);
const ImageBridge = lazy(() => import("../features/images/ImageBridge"));

const MatchImagesFeature = lazy(
  () => import("../features/specialist/MatchImagesFeature"),
);

const WorkoutFeature = lazy(() =>
  import("../features/operational/WorkoutFeature").then((module) => ({
    default: module.WorkoutFeature,
  })),
);

const FantasyOffice2026Page = lazy(() =>
  import("../features/competition/FantasyOffice2026Feature").then((module) => ({
    default: module.FantasyOffice2026Page,
  })),
);

const FormulaOne2026QuestionsPage = lazy(() =>
  import("../features/competition/FormulaOne2026QuestionsFeature").then(
    (module) => ({ default: module.FormulaOne2026QuestionsPage }),
  ),
);

function DeferredFormulaOne2026QuestionsPage() {
  const { route } = useAppState();
  if (route !== "formula-1-2026-questions") return null;
  return (
    <Suspense
      fallback={<p className="table-message">Loading Formula 1 questions...</p>}
    >
      <FormulaOne2026QuestionsPage />
    </Suspense>
  );
}

const ElectionPage = lazy(() => import("../features/election/ElectionPage"));

function DeferredElectionPage() {
  const { route } = useAppState();
  return route === "election" ? (
    <Suspense fallback={<p>Loading election results…</p>}>
      <ElectionPage />
    </Suspense>
  ) : null;
}

const HelpPage = lazy(() => import("./HelpPage"));

function DeferredFantasyOffice2026Page({
  mode,
  year = 2026,
}: {
  mode: "draft" | "manage" | "movies" | "results" | "awards";
  year?: number;
}) {
  const { route } = useAppState();
  if (route !== `fantasy-office-${year}-${mode}`) return null;
  return (
    <Suspense
      fallback={<p className="table-message">Loading Fantasy Office…</p>}
    >
      <FantasyOffice2026Page mode={mode} year={year} />
    </Suspense>
  );
}

function DeferredWorkoutFeature() {
  const [active, setActive] = useState(
    () => window.location.hash.split("?")[0] === "#workouts",
  );
  useEffect(() => {
    const update = (event?: Event) => {
      const shownPage =
        event instanceof CustomEvent
          ? String(event.detail?.pageName || "")
          : window.location.hash.slice(1).split("?")[0];
      setActive(shownPage === "workouts");
    };
    window.addEventListener("hashchange", update);
    window.addEventListener("boxthislap:page-shown", update);
    return () => {
      window.removeEventListener("hashchange", update);
      window.removeEventListener("boxthislap:page-shown", update);
    };
  }, []);
  if (!active) return null;
  return (
    <Suspense fallback={<p className="table-message">Loading Workouts…</p>}>
      <WorkoutFeature />
    </Suspense>
  );
}

export function DeferredDatabaseAdminPage() {
  const [active, setActive] = useState(
    () => window.location.hash.split("?")[0] === "#database-admin",
  );
  useEffect(() => {
    const update = (event?: Event) => {
      const shownPage =
        event instanceof CustomEvent
          ? String(event.detail?.pageName || "")
          : window.location.hash.slice(1).split("?")[0];
      setActive(shownPage === "database-admin");
    };
    window.addEventListener("hashchange", update);
    window.addEventListener("boxthislap:page-shown", update);
    return () => {
      window.removeEventListener("hashchange", update);
      window.removeEventListener("boxthislap:page-shown", update);
    };
  }, []);
  if (!active) return null;
  return (
    <Suspense
      fallback={<p className="table-message">Loading Database Explorer…</p>}
    >
      <DatabaseAdminPage />
    </Suspense>
  );
}

function DeferredMerchandiseFeature() {
  const { route } = useAppState();
  if (route !== "merchandise") return null;
  return (
    <Suspense fallback={<p className="table-message">Loading Merchandise…</p>}>
      <MerchandiseFeature />
    </Suspense>
  );
}

function DeferredMatchImagesFeature() {
  const { route } = useAppState();
  if (route !== "match-images") return null;
  return (
    <Suspense fallback={<p className="table-message">Loading Match Images…</p>}>
      <MatchImagesFeature />
    </Suspense>
  );
}

export interface SpecialistRoots {
  profile?: Element;
  photomode?: Element;
  adminHome: Element;
  collectibles: Element;
  databaseAdmin: Element;
  watches: Element;
  merchandise: Element;
  matchImages: Element;
  imageEditor?: Element;
  psn: Element;
  trophyLog: Element;
  trophyStats: Element;
  youtube: Element;
}

export interface CompetitionRoots {
  fantasyOffice2027Draft: Element;
  fantasyOffice2027Active: Element;
  fantasyOffice2027Movies: Element;
  fantasyOffice2027Results: Element;
  fantasyOffice2027Awards: Element;
  fantasyOffice2027Manage: Element;
  worldCup2027Draft: Element;
  worldCup2027Active: Element;
  worldCup2027Manage: Element;
  bracket: Element;
  draft: Element;
  fantasyCritic2025: Element;
  fantasyCritic2026: Element;
  fantasyOffice2025Draft: Element;
  fantasyOffice2025Movies: Element;
  fantasyOffice2025Results: Element;
  fantasyOffice2026Draft: Element;
  fantasyOffice2026Movies: Element;
  fantasyOffice2026Results: Element;
  fantasyOffice2026Awards: Element;
  fantasyOffice2025Manage: Element;
  fantasyOffice2026Manage: Element;
  formulaOne2024Questions: Element;
  formulaOne2024Results: Element;
  formulaOne2025Questions: Element;
  formulaOne2025Results: Element;
  formulaOne2025Weekly: Element;
  formulaOne2026Calculator: Element;
  formulaOne2026Manage: Element;
  formulaOne2026Questions: Element;
  formulaOne2026Results: Element;
  formulaOne2026Review: Element;
  formulaOne2026Weekly: Element;
  leagues: Element;
  matches: Element;
  results: Element;
  rules: Element;
  standings: Element;
  testing: Element;
  today: Element;
  tomorrow: Element;
}

export interface OperationalRoots {
  election: Element;
  draftList: Element;
  footy: Element;
  footyCustomSchedule: Element;
  footyDialogs: Element;
  footyGoalAssists: Element;
  footyMissingNotes: Element;
  footyPerfect: Element;
  footySeen: Element;
  footyTeam: Element;
  guides: Element;
  managerAwards: Element;
  managerHub: Element;
  next: Element;
  rankings: Element;
  todo: Element;
  want: Element;
  workouts: Element;
}

interface AppProps {
  accountRoot: Element;
  draftNoticeRoot: Element;
  competitionRoots: CompetitionRoots;
  footerRoot: Element;
  archiveRoot: Element;
  helpRoot: Element;
  loginRoot: Element;
  operationalRoots: OperationalRoots;
  specialistRoots: SpecialistRoots;
}

export function App({
  accountRoot,
  draftNoticeRoot,
  competitionRoots,
  footerRoot,
  archiveRoot,
  helpRoot,
  loginRoot,
  operationalRoots,
  specialistRoots,
}: AppProps) {
  return (
    <AppProviders>
      <AppErrorBoundary>
        <SiteShell />
        {createPortal(<LeagueDraftNoticeEntry />, draftNoticeRoot)}
        {specialistRoots.profile
          ? createPortal(
              <DeferredPhotomode page="profile" />,
              specialistRoots.profile,
            )
          : null}
        {specialistRoots.photomode
          ? createPortal(
              <DeferredPhotomode page="photomode" />,
              specialistRoots.photomode,
            )
          : null}
        <Suspense fallback={null}>
          <ImageBridge root={specialistRoots.imageEditor} />
        </Suspense>
        {createPortal(<ArchivePage />, archiveRoot)}
        {createPortal(<LoginPage />, loginRoot)}
        {createPortal(<AccountSettingsPage />, accountRoot)}
        {createPortal(
          <Suspense
            fallback={<p className="table-message">Loading Site Guide…</p>}
          >
            <HelpPage />
          </Suspense>,
          helpRoot,
        )}
        {createPortal(<DeferredElectionPage />, operationalRoots.election)}
        {createPortal(<NextPage />, operationalRoots.next)}
        {createPortal(<RankingsPage />, operationalRoots.rankings)}
        {createPortal(<TodoPage />, operationalRoots.todo)}
        {createPortal(<WantPage />, operationalRoots.want)}
        {createPortal(<GuidesPage />, operationalRoots.guides)}
        {createPortal(<DraftListPage />, operationalRoots.draftList)}
        {createPortal(<FootyPage />, operationalRoots.footy)}
        {createPortal(
          <FootyCustomSchedulePage />,
          operationalRoots.footyCustomSchedule,
        )}
        {createPortal(
          <FootyGoalAssistsPage />,
          operationalRoots.footyGoalAssists,
        )}
        {createPortal(
          <FootyMissingNotesPage />,
          operationalRoots.footyMissingNotes,
        )}
        {createPortal(<FootyPerfectPage />, operationalRoots.footyPerfect)}
        {createPortal(<FootySeenPage />, operationalRoots.footySeen)}
        {createPortal(<FootyTeamPage />, operationalRoots.footyTeam)}
        {createPortal(
          <FootyOperationalDialogs />,
          operationalRoots.footyDialogs,
        )}
        {createPortal(<ManagerHubPage />, operationalRoots.managerHub)}
        {createPortal(<ManagerAwardsPage />, operationalRoots.managerAwards)}
        {createPortal(<DeferredWorkoutFeature />, operationalRoots.workouts)}
        {createPortal(
          <Suspense fallback={<p>Loading Admin Home…</p>}>
            <AdminHomePage />
          </Suspense>,
          specialistRoots.adminHome,
        )}
        {createPortal(<PsnPage />, specialistRoots.psn)}
        {createPortal(<TrophyStatsPage />, specialistRoots.trophyStats)}
        {createPortal(<DeferredWatchesFeature />, specialistRoots.watches)}
        {createPortal(<CollectiblesPage />, specialistRoots.collectibles)}
        {createPortal(
          <DeferredDatabaseAdminPage />,
          specialistRoots.databaseAdmin,
        )}
        {createPortal(
          <DeferredMerchandiseFeature />,
          specialistRoots.merchandise,
        )}
        {createPortal(
          <DeferredMatchImagesFeature />,
          specialistRoots.matchImages,
        )}
        {createPortal(<TrophyLogPage />, specialistRoots.trophyLog)}
        {createPortal(<YouTubePage />, specialistRoots.youtube)}
        {createPortal(<TodayPage />, competitionRoots.today)}
        {createPortal(<TomorrowPage />, competitionRoots.tomorrow)}
        {createPortal(
          <LeagueResultsGate league="world-cup">
            <WorldCupResultsPage />
          </LeagueResultsGate>,
          competitionRoots.results,
        )}
        {createPortal(<WorldCupDraftPage />, competitionRoots.draft)}
        {createPortal(
          <LeagueResultsGate league="world-cup">
            <WorldCupStandingsPage />
          </LeagueResultsGate>,
          competitionRoots.standings,
        )}
        {createPortal(<WorldCupRulesPage />, competitionRoots.rules)}
        {createPortal(<WorldCupMatchesPage />, competitionRoots.matches)}
        {createPortal(
          <LeagueResultsGate league="world-cup">
            <WorldCupBracketPage />
          </LeagueResultsGate>,
          competitionRoots.bracket,
        )}
        {createPortal(<WorldCupTestingPage />, competitionRoots.testing)}
        {createPortal(<LeaguesEntry />, competitionRoots.leagues)}
        {(
          [
            [
              "fantasy-office",
              "draft",
              competitionRoots.fantasyOffice2027Draft,
            ],
            [
              "fantasy-office",
              "active",
              competitionRoots.fantasyOffice2027Active,
            ],
            [
              "fantasy-office",
              "manage",
              competitionRoots.fantasyOffice2027Manage,
            ],
            [
              "fantasy-office",
              "movies",
              competitionRoots.fantasyOffice2027Movies,
            ],
            [
              "fantasy-office",
              "results",
              competitionRoots.fantasyOffice2027Results,
            ],
            [
              "fantasy-office",
              "awards",
              competitionRoots.fantasyOffice2027Awards,
            ],
            ["world-cup", "draft", competitionRoots.worldCup2027Draft],
            ["world-cup", "active", competitionRoots.worldCup2027Active],
            ["world-cup", "manage", competitionRoots.worldCup2027Manage],
          ] as const
        ).map(([league, mode, root]) =>
          createPortal(
            <LeagueDraftEntry league={league} mode={mode} />,
            root,
            `${league}-${mode}`,
          ),
        )}
        {createPortal(
          <LeagueResultsGate league="fantasy-critic-2025">
            <FantasyCriticPage year={2025} />
          </LeagueResultsGate>,
          competitionRoots.fantasyCritic2025,
        )}
        {createPortal(
          <LeagueResultsGate league="fantasy-critic-2026">
            <FantasyCriticPage year={2026} />
          </LeagueResultsGate>,
          competitionRoots.fantasyCritic2026,
        )}
        {createPortal(
          <FormulaOneQuestionsPage year={2024} />,
          competitionRoots.formulaOne2024Questions,
        )}
        {createPortal(
          <LeagueResultsGate league="formula-1-2024">
            <FormulaOneResultsPage year={2024} />
          </LeagueResultsGate>,
          competitionRoots.formulaOne2024Results,
        )}
        {createPortal(
          <FormulaOneQuestionsPage year={2025} />,
          competitionRoots.formulaOne2025Questions,
        )}
        {createPortal(
          <LeagueResultsGate league="formula-1-2025">
            <FormulaOneResultsPage year={2025} />
          </LeagueResultsGate>,
          competitionRoots.formulaOne2025Results,
        )}
        {createPortal(
          <LeagueResultsGate league="formula-1-2025">
            <FormulaOne2025WeeklyPage />
          </LeagueResultsGate>,
          competitionRoots.formulaOne2025Weekly,
        )}
        {createPortal(
          <DeferredFormulaOne2026QuestionsPage />,
          competitionRoots.formulaOne2026Questions,
        )}
        {createPortal(
          <LeagueResultsGate league="formula-1-2026">
            <FormulaOneResultsPage year={2026} />
          </LeagueResultsGate>,
          competitionRoots.formulaOne2026Results,
        )}
        {createPortal(
          <LeagueResultsGate league="formula-1-2026">
            <FormulaOne2026WeeklyPage />
          </LeagueResultsGate>,
          competitionRoots.formulaOne2026Weekly,
        )}
        {createPortal(
          <FormulaOneAdminPage mode="manage" />,
          competitionRoots.formulaOne2026Manage,
        )}
        {createPortal(
          <FormulaOneAdminPage mode="review" />,
          competitionRoots.formulaOne2026Review,
        )}
        {createPortal(
          <FormulaOneCalculatorPage />,
          competitionRoots.formulaOne2026Calculator,
        )}
        {createPortal(
          <FantasyOfficePage year={2025} mode="draft" />,
          competitionRoots.fantasyOffice2025Draft,
        )}
        {createPortal(
          <FantasyOfficePage year={2025} mode="movies" />,
          competitionRoots.fantasyOffice2025Movies,
        )}
        {createPortal(
          <LeagueResultsGate league="fantasy-office-2025">
            <FantasyOfficePage year={2025} mode="results" />
          </LeagueResultsGate>,
          competitionRoots.fantasyOffice2025Results,
        )}
        {createPortal(
          <DeferredFantasyOffice2026Page year={2025} mode="manage" />,
          competitionRoots.fantasyOffice2025Manage,
        )}
        {createPortal(
          <DeferredFantasyOffice2026Page mode="draft" />,
          competitionRoots.fantasyOffice2026Draft,
        )}
        {createPortal(
          <DeferredFantasyOffice2026Page mode="movies" />,
          competitionRoots.fantasyOffice2026Movies,
        )}
        {createPortal(
          <LeagueResultsGate league="fantasy-office-2026">
            <DeferredFantasyOffice2026Page mode="results" />
          </LeagueResultsGate>,
          competitionRoots.fantasyOffice2026Results,
        )}
        {createPortal(
          <LeagueResultsGate league="fantasy-office-2026">
            <DeferredFantasyOffice2026Page mode="awards" />
          </LeagueResultsGate>,
          competitionRoots.fantasyOffice2026Awards,
        )}
        {createPortal(
          <DeferredFantasyOffice2026Page mode="manage" />,
          competitionRoots.fantasyOffice2026Manage,
        )}
        {createPortal(<SiteFooter />, footerRoot)}
      </AppErrorBoundary>
    </AppProviders>
  );
}
