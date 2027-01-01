export type NavScope =
  | "home"
  | "photography"
  | "the-monster-maniac"
  | "world-cup"
  | "formula-one-2024"
  | "formula-one-2025"
  | "formula-one-2026"
  | "fantasy-critic-2025"
  | "fantasy-critic-2026"
  | "fantasy-office-2025"
  | "fantasy-office-2026"
  | "fantasy-office-2027"
  | "world-cup-2027";

export interface NavItem {
  iconOnly?: boolean;
  adminOnly?: boolean;
  label: string;
  loginOnly?: boolean;
  route: string;
  testOnly?: boolean;
}

function draftNavigation(league: "fantasy-office" | "world-cup"): NavItem[] {
  const prefix = `${league}-2027`;
  return [
    { label: "Draft", route: `${prefix}-draft` },
    { label: "Active", route: `${prefix}-active` },
    { label: "Manage", route: `${prefix}-manage`, adminOnly: true },
    { label: "Leagues", route: "leagues" },
  ];
}

export const navItems: Record<NavScope, NavItem[]> = {
  photography: [
    { label: "Overview", route: "profile" },
    { label: "Photomode", route: "photomode" },
  ],
  "fantasy-office-2027": [
    { label: "Draft", route: "fantasy-office-2027-draft" },
    { label: "Active", route: "fantasy-office-2027-active" },
    { label: "Movies", route: "fantasy-office-2027-movies" },
    { label: "Results", route: "fantasy-office-2027-results" },
    { label: "Awards", route: "fantasy-office-2027-awards" },
    { label: "Manage", route: "fantasy-office-2027-manage", adminOnly: true },
    { label: "Leagues", route: "leagues" },
  ],
  "world-cup-2027": draftNavigation("world-cup"),
  home: [
    { iconOnly: true, label: "Footy", route: "footy" },
    { iconOnly: true, label: "Next", route: "next" },
    { iconOnly: true, label: "Rankings", loginOnly: true, route: "rankings" },
    { iconOnly: true, label: "Leagues", route: "leagues" },
  ],
  "the-monster-maniac": [
    { label: "Home", route: "the-monster-maniac" },
    { label: "To Do", route: "todo" },
    { label: "Want", route: "want" },
    { label: "YouTube", route: "youtube" },
  ],
  "world-cup": [
    { label: "Results", route: "results" },
    { label: "Bracket", route: "bracket" },
    { label: "Standings", route: "standings" },
    { label: "Rules", route: "rules", testOnly: true },
    { label: "Leagues", route: "leagues" },
  ],
  "formula-one-2024": [
    { label: "Questions", route: "formula-1-2024-questions" },
    { label: "Results", route: "formula-1-2024-results" },
    { label: "Leagues", route: "leagues" },
  ],
  "formula-one-2025": [
    { label: "Questions", route: "formula-1-2025-questions" },
    { label: "Weekly", route: "formula-1-2025-weekly" },
    { label: "Results", route: "formula-1-2025-results" },
    { label: "Leagues", route: "leagues" },
  ],
  "formula-one-2026": [
    { label: "Questions", route: "formula-1-2026-questions" },
    { label: "Weekly", route: "formula-1-2026-weekly" },
    { label: "Results", route: "formula-1-2026-results" },
    { label: "Leagues", route: "leagues" },
  ],
  "fantasy-critic-2025": [{ label: "Leagues", route: "leagues" }],
  "fantasy-critic-2026": [{ label: "Leagues", route: "leagues" }],
  "fantasy-office-2025": [
    { label: "Draft", route: "fantasy-office-2025-draft" },
    { label: "Movies", route: "fantasy-office-2025-movies" },
    { label: "Results", route: "fantasy-office-2025-results" },
    { label: "Manage", route: "fantasy-office-2025-manage", adminOnly: true },
    { label: "Leagues", route: "leagues" },
  ],
  "fantasy-office-2026": [
    { label: "Draft", route: "fantasy-office-2026-draft" },
    { label: "Movies", route: "fantasy-office-2026-movies" },
    { label: "Results", route: "fantasy-office-2026-results" },
    { label: "Awards", route: "fantasy-office-2026-awards" },
    { adminOnly: true, label: "Manage", route: "fantasy-office-2026-manage" },
    { label: "Leagues", route: "leagues" },
  ],
};

const personalRoutes = new Set([
  "the-monster-maniac",
  "psn",
  "trophy-stats",
  "trophy-log",
  "todo",
  "want",
  "youtube",
  "collectibles",
  "database-admin",
  "watches",
  "merchandise",
  "match-images",
  "image-editor",
]);

const worldCupRoutes = new Set([
  "today",
  "tomorrow",
  "results",
  "draft",
  "standings",
  "rules",
  "matches",
  "bracket",
  "testing",
]);

export function readRoute(): string {
  return window.location.hash.replace(/^#/, "").split("?")[0] || "footy";
}

export function getNavScope(route: string): NavScope {
  if (["profile", "photomode"].includes(route.split("?")[0]))
    return "photography";
  if (route.startsWith("fantasy-office-2027-")) return "fantasy-office-2027";
  if (route.startsWith("world-cup-2027-")) return "world-cup-2027";
  if (personalRoutes.has(route)) return "the-monster-maniac";
  if (worldCupRoutes.has(route)) return "world-cup";
  if (route.startsWith("formula-1-2024")) return "formula-one-2024";
  if (route.startsWith("formula-1-2025")) return "formula-one-2025";
  if (route.startsWith("formula-1-2026")) return "formula-one-2026";
  if (route.startsWith("fantasy-critic-2025")) return "fantasy-critic-2025";
  if (route.startsWith("fantasy-critic-2026")) return "fantasy-critic-2026";
  if (route.startsWith("fantasy-office-2025")) return "fantasy-office-2025";
  if (route.startsWith("fantasy-office-2026")) return "fantasy-office-2026";
  return "home";
}
