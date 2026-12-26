import { lazy, Suspense } from "react";
import { useAppState } from "../../../app/providers";
import type { League } from "./types";
import { draftEndpoint } from "./api";

const Page = lazy(() =>
  import("./LeagueDraftFeature").then((module) => ({
    default: module.LeagueDraftPage,
  })),
);
const Office = lazy(() => import("./FantasyOffice2027Page"));
const Hub = lazy(() =>
  import("./LeagueDraftFeature").then((module) => ({
    default: module.LeagueDraftHubCard,
  })),
);

export function LeagueDraftEntry({
  league,
  mode,
}: {
  league: League;
  mode: "draft" | "active" | "manage" | "movies" | "results" | "awards";
}) {
  const { route } = useAppState();
  if (route.split("?")[0] !== `${league}-2027-${mode}`) return null;
  return (
    <Suspense fallback={<p>Loading…</p>}>
      {league === "fantasy-office" ? (
        <Office mode={mode} />
      ) : (
        <Page league={league} mode={mode as "draft" | "active" | "manage"} />
      )}
    </Suspense>
  );
}

export function LeagueDraftHubEntry() {
  const { route } = useAppState();
  if (route !== "manager-hub") return null;
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Hub />
    </Suspense>
  );
}

const Leagues = lazy(() =>
  import("../LeaguesFeature").then((module) => ({
    default: module.LeaguesPage,
  })),
);
export function LeaguesEntry() {
  const { route } = useAppState();
  if (route !== "leagues") return null;
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Leagues />
    </Suspense>
  );
}

const Notice = lazy(() => import("./LeagueDraftNotice"));
export function LeagueDraftNoticeEntry() {
  const { route, session } = useAppState();
  const page = route.split("?")[0];
  if (
    !session?.managerId ||
    !draftEndpoint() ||
    page === "manager-hub" ||
    /^(fantasy-office|world-cup)-2027-(draft|active|manage|movies|results|awards)$/.test(
      page,
    )
  )
    return null;
  return (
    <Suspense fallback={null}>
      <Notice key={route} />
    </Suspense>
  );
}
