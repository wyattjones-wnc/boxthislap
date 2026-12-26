// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AppProviders } from "../../../app/providers";
import FantasyOffice2027Page from "./FantasyOffice2027Page";
import {
  newDraft,
  transition,
  visibleDraft,
} from "../../../../workers/league-drafts/src/model.js";
import type { FantasyOfficeMode } from "../FantasyOffice2026Feature";

const clients: QueryClient[] = [];
function draft(ready = true) {
  let state = newDraft(
    {
      league: "fantasy-office",
      year: 2027,
      name: "Fantasy Office 2027",
      rounds: 1,
      participants: [
        { id: "5", name: "Sean" },
        { id: "6", name: "Wyatt" },
      ],
      options: Array.from({ length: 4 }, (_, i) => ({
        id: `movie-${i}`,
        name: `Movie ${i}`,
      })),
    },
    "6",
  );
  for (const action of ["publish", "start"])
    state = transition(state, action, { revision: state.revision }, "6", true);
  for (let i = 0; i < 4; i++)
    state = transition(
      state,
      "pick",
      {
        revision: state.revision,
        optionId: `movie-${i}`,
        requestId: `pick-${i}`,
      },
      state.schedule[i].managerId,
      false,
    );
  return {
    ...visibleDraft(state, "6", true),
    ...(ready
      ? {
          seasonReady: {
            year: 2027,
            source: "draft",
            preparedAt: "2026-12-26T00:00:00Z",
          },
        }
      : {}),
  };
}
function season() {
  const movies = Array.from({ length: 4 }, (_, i) => ({
    id: `season-movie-${i}`,
    movie: `Movie ${i}`,
    manager: i % 2 ? "Wyatt" : "Sean",
    active: i < 2,
    substitute: i >= 2,
    draftNumber: i >= 2 ? "Sub" : "D1",
    awardPoints: 0,
    domesticGross: null,
    letterboxdRating: null,
    tomatometer: null,
    numberOneWeekends: null,
    score: {
      points: 0,
      boxOfficePoints: 0,
      criticalPoints: 0,
      awardPoints: 0,
      provisional: true,
    },
    health: Object.fromEntries(
      [
        "domestic_gross",
        "letterboxd_rating",
        "tomatometer",
        "number_one_weekends",
      ].map((metric) => [
        metric,
        { status: "not_available", lastAttemptAt: "", lastSuccessAt: "" },
      ]),
    ),
  }));
  return {
    ok: true,
    season: { year: 2027, status: "active" },
    movies,
    draft: ["Sean", "Wyatt"].map((manager) => ({
      manager,
      picks: movies
        .filter((movie) => movie.manager === manager)
        .map((movie) => ({
          id: movie.id,
          movie: movie.movie,
          pick: movie.draftNumber,
          active: movie.active,
          substitute: movie.substitute,
        })),
    })),
    standings: [],
    generatedAt: "2027-01-01T00:00:00Z",
    latestVerification: "",
    provisional: true,
    runs: [],
  };
}
function mount(mode: FantasyOfficeMode) {
  window.history.replaceState(null, "", `#fantasy-office-2027-${mode}`);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  clients.push(client);
  return render(
    <AppProviders>
      <QueryClientProvider client={client}>
        <FantasyOffice2027Page mode={mode} />
      </QueryClientProvider>
    </AppProviders>,
  );
}
beforeEach(() => {
  localStorage.setItem(
    "boxThisLapManagerSession",
    JSON.stringify({ managerId: "6", isAdmin: true }),
  );
  window.boxThisLapGetManagerAccessToken = async () => "admin-token";
  vi.stubEnv("VITE_LEAGUE_DRAFTS_ENDPOINT", "https://drafts.example");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input) => {
      const path = new URL(String(input)).pathname;
      if (path.includes("drafts")) return Response.json({ drafts: [draft()] });
      if (path.endsWith("/awards"))
        return Response.json({
          ok: true,
          year: 2027,
          season: { year: 2027, status: "active" },
          catalog: [],
          entries: [],
          events: [],
        });
      return Response.json(season());
    }),
  );
});
afterEach(() => {
  cleanup();
  clients.forEach((client) => client.clear());
  clients.length = 0;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  localStorage.clear();
  delete window.boxThisLapGetManagerAccessToken;
});
it.each(["draft", "movies", "results", "awards", "manage"] as const)(
  "uses the 2027 season for the completed league's %s page",
  async (mode) => {
    mount(mode);
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        expect.stringMatching(/\/api\/(admin\/)?seasons\/2027$/),
        expect.anything(),
      ),
    );
    expect(
      vi
        .mocked(fetch)
        .mock.calls.some(([url]) => String(url).includes("/seasons/2026")),
    ).toBe(false);
    if (mode === "draft") {
      expect(await screen.findByText("Sean")).toBeTruthy();
      expect(screen.getAllByText("Sub")).toHaveLength(2);
    }
    if (mode === "manage")
      expect(await screen.findByText("Movie diagnostics")).toBeTruthy();
    if (mode === "awards")
      await waitFor(() =>
        expect(fetch).toHaveBeenCalledWith(
          expect.stringContaining("/seasons/2027/awards"),
          expect.anything(),
        ),
      );
  },
);
it("keeps season pages pending until the roster is prepared", async () => {
  vi.mocked(fetch).mockResolvedValue(Response.json({ drafts: [draft(false)] }));
  mount("movies");
  expect(await screen.findByText(/Complete the draft to prepare/)).toBeTruthy();
  expect(
    vi
      .mocked(fetch)
      .mock.calls.some(([url]) => String(url).includes("/seasons/")),
  ).toBe(false);
});
it("prepares an older completed draft through the authenticated action and opens league settings", async () => {
  let current = draft(false);
  vi.mocked(fetch).mockImplementation(async (input, options) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith("/prepare-season")) {
      expect(options?.method).toBe("POST");
      expect(JSON.parse(String(options?.body))).toEqual({
        revision: current.revision,
      });
      current = draft();
      return Response.json({ draft: current });
    }
    return Response.json(
      path.includes("drafts") ? { drafts: [current] } : season(),
    );
  });
  mount("manage");
  await userEvent.click(
    await screen.findByRole("button", { name: "Prepare league" }),
  );
  expect(await screen.findByText("Movie diagnostics")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Prepare league" })).toBeNull();
});
it("saves movie settings to 2027 without changing the 2026 season", async () => {
  mount("manage");
  await userEvent.click(
    (await screen.findAllByText("Review sources and edit movie"))[0],
  );
  const button = screen.getAllByRole("button", { name: "Save movie" })[0];
  await userEvent.click(button);
  await waitFor(() =>
    expect(
      vi
        .mocked(fetch)
        .mock.calls.some(
          ([url, options]) =>
            String(url).includes("/api/admin/seasons/2027/movies/") &&
            options?.method === "PUT",
        ),
    ).toBe(true),
  );
});
