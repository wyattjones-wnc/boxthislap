// @vitest-environment jsdom
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../app/providers";
import { FantasyOffice2026Page } from "./FantasyOffice2026Feature";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  window.location.hash = "";
});

describe("FantasyOffice2026Page", () => {
  it("renders provisional API standings and metric totals", async () => {
    window.location.hash = "#fantasy-office-2026-results";
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          draft: [],
          generatedAt: "2026-09-25T12:00:00Z",
          latestVerification: "2026-09-25T12:00:00Z",
          movies: [
            {
              active: true,
              awardPoints: 0,
              domesticGross: 10,
              draftNumber: "D1",
              id: "alpha",
              letterboxdRating: 3,
              manager: "Jonathan",
              movie: "Alpha",
              numberOneWeekends: 0,
              score: { points: 10, provisional: false },
              tomatometer: 60,
            },
            {
              active: true,
              awardPoints: 0,
              domesticGross: 20,
              draftNumber: "D2",
              id: "zulu",
              letterboxdRating: 4,
              manager: "Wyatt",
              movie: "Zulu",
              numberOneWeekends: 1,
              score: { points: 20, provisional: false },
              tomatometer: 80,
            },
          ],
          ok: true,
          provisional: true,
          standings: [
            {
              awardPoints: 10,
              boxOfficePoints: 100,
              criticalPoints: 500,
              manager: "Manager One",
              movies: [
                {
                  id: "movie-one",
                  movie: "Movie One",
                  score: { points: 610 },
                },
              ],
              points: 610,
              provisional: true,
              rank: 1,
            },
          ],
        }),
        { headers: { "Content-Type": "application/json" }, status: 200 },
      ),
    );

    render(
      <AppProviders>
        <FantasyOffice2026Page mode="results" />
      </AppProviders>,
    );

    await waitFor(() => expect(screen.getByText("Manager")).toBeTruthy());
    expect(document.querySelector(".manager-chip .manager-dot")).toBeTruthy();
    expect(screen.getByText("610 pts")).toBeTruthy();
    expect(screen.getByText(/Standings are provisional/)).toBeTruthy();
  });

  it("separates pending movies from missing-source failures in Manage", async () => {
    window.location.hash = "#fantasy-office-2026-manage";
    localStorage.setItem(
      "boxThisLapManagerSession",
      JSON.stringify({ isAdmin: true, managerId: "6" }),
    );
    window.boxThisLapGetManagerAccessToken = async () => "admin-token";
    const emptyHealth = {
      domestic_gross: {
        lastAttemptAt: "",
        lastSuccessAt: "",
        status: "not_available",
      },
      letterboxd_rating: {
        lastAttemptAt: "",
        lastSuccessAt: "",
        status: "not_available",
      },
      number_one_weekends: {
        lastAttemptAt: "",
        lastSuccessAt: "",
        status: "not_available",
      },
      tomatometer: {
        lastAttemptAt: "",
        lastSuccessAt: "",
        status: "not_available",
      },
    };
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          draft: [],
          generatedAt: "2026-09-25T12:00:00Z",
          latestVerification: "",
          movies: [
            {
              active: true,
              awardPoints: 0,
              draftNumber: "D1",
              health: emptyHealth,
              id: "movie-one",
              manager: "Manager One",
              movie: "Movie One",
              score: { points: 0 },
            },
          ],
          ok: true,
          provisional: true,
          runs: [],
          standings: [],
        }),
        { headers: { "Content-Type": "application/json" }, status: 200 },
      ),
    );

    render(
      <AppProviders>
        <FantasyOffice2026Page mode="manage" />
      </AppProviders>,
    );

    expect(await screen.findByText("Movie diagnostics")).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Show" })).toBeTruthy();
    expect(
      screen.getByText("Review sources and edit movie").closest("details")
        ?.open,
    ).toBe(false);
    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: "Show" }),
      "attention",
    );
    expect(screen.queryByText("Review sources and edit movie")).toBeNull();
    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: "Show" }),
      "all",
    );
    await userEvent.click(screen.getByText("Review sources and edit movie"));
    expect(screen.getByRole("textbox", { name: "Movie title" })).toBeTruthy();
    expect(
      screen.getByRole("spinbutton", { name: "Award correction points" }),
    ).toBeTruthy();
    expect(screen.getAllByLabelText("Override", { exact: true })).toHaveLength(
      4,
    );
    expect(
      screen.getAllByLabelText("Frozen value", { exact: true }),
    ).toHaveLength(4);
    expect(screen.getByText("1 waiting for first update")).toBeTruthy();
    expect(
      screen.getByText(/waiting for its first automatic update/i),
    ).toBeTruthy();
    delete window.boxThisLapGetManagerAccessToken;
  });

  it("ignores box office warnings for non-theatrical movies and saves the release setting", async () => {
    window.location.hash = "#fantasy-office-2026-manage";
    localStorage.setItem(
      "boxThisLapManagerSession",
      JSON.stringify({ isAdmin: true, managerId: "6" }),
    );
    window.boxThisLapGetManagerAccessToken = async () => "admin-token";
    const healthy = {
      lastAttemptAt: "2026-10-28T00:00:00Z",
      lastSuccessAt: "2026-10-28T00:00:00Z",
      status: "healthy",
    };
    const movie = {
      id: "streaming",
      movie: "Streaming Movie",
      active: true,
      nonTheatrical: true,
      manager: "Manager One",
      draftNumber: "D1",
      awardPoints: 0,
      letterboxdUrl: "https://letterboxd.com/film/streaming/",
      rottenTomatoesUrl: "https://www.rottentomatoes.com/m/streaming",
      health: {
        letterboxd_rating: healthy,
        tomatometer: healthy,
        domestic_gross: { ...healthy, status: "error" },
        number_one_weekends: { ...healthy, status: "error" },
      },
      score: { points: 800 },
    };
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (_url, options) => {
        if (options?.method === "PUT") {
          Object.assign(movie, JSON.parse(String(options.body)));
          return Response.json({ ok: true });
        }
        return Response.json({
          ok: true,
          movies: [movie],
          draft: [],
          standings: [],
          runs: [],
        });
      });
    render(
      <AppProviders>
        <QueryClientProvider
          client={
            new QueryClient({ defaultOptions: { queries: { retry: false } } })
          }
        >
          <FantasyOffice2026Page mode="manage" />
        </QueryClientProvider>
      </AppProviders>,
    );
    expect(
      await screen.findByText(
        "No action needed. Automatic updates are working.",
      ),
    ).toBeTruthy();
    await userEvent.click(screen.getByText("Review sources and edit movie"));
    const releaseOption = screen.getByRole("checkbox", {
      name: "Non-theatrical — no box office",
    }) as HTMLInputElement;
    expect(releaseOption.checked).toBe(true);
    expect(
      (screen.getByLabelText("Box Office Mojo release ID") as HTMLInputElement)
        .disabled,
    ).toBe(true);
    expect(screen.getAllByLabelText("Override", { exact: true })).toHaveLength(
      2,
    );
    await userEvent.click(screen.getByRole("button", { name: "Save movie" }));
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([, options]) => options?.method === "PUT"),
      ).toBe(true),
    );
    const saved = JSON.parse(
      String(
        fetchMock.mock.calls.find(
          ([, options]) => options?.method === "PUT",
        )?.[1]?.body,
      ),
    );
    expect(saved.nonTheatrical).toBe(true);
    expect(saved.overrides.domestic_gross).toBeUndefined();
    expect(saved.boxOfficeMojoUrl).toBeUndefined();
    await userEvent.click(releaseOption);
    expect(
      (screen.getByLabelText("Box Office Mojo release ID") as HTMLInputElement)
        .disabled,
    ).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Save movie" }));
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.filter(([, options]) => options?.method === "PUT"),
      ).toHaveLength(2),
    );
    const restored = fetchMock.mock.calls
      .filter(([, options]) => options?.method === "PUT")
      .at(-1);
    expect(JSON.parse(String(restored?.[1]?.body)).nonTheatrical).toBe(false);
    delete window.boxThisLapGetManagerAccessToken;
  });

  it("sorts the Movies table from every column header", async () => {
    const user = userEvent.setup();
    window.location.hash = "#fantasy-office-2026-movies";
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          draft: [],
          generatedAt: "2026-09-27T12:00:00Z",
          latestVerification: "2026-09-27T12:00:00Z",
          movies: [
            {
              active: true,
              awardPoints: 0,
              domesticGross: 10,
              draftNumber: "D1",
              id: "alpha",
              letterboxdRating: 3,
              manager: "Jonathan",
              movie: "Alpha",
              numberOneWeekends: 0,
              score: {
                points: 10,
                boxOfficePoints: 2,
                criticalPoints: 7,
                awardPoints: 1,
                provisional: false,
              },
              tomatometer: 60,
            },
            {
              active: true,
              awardPoints: 0,
              domesticGross: 20,
              draftNumber: "D2",
              id: "zulu",
              letterboxdRating: 4,
              manager: "Wyatt",
              movie: "Zulu",
              numberOneWeekends: 1,
              score: {
                points: 20,
                boxOfficePoints: 15,
                criticalPoints: 3,
                awardPoints: 2,
                provisional: false,
              },
              tomatometer: 80,
            },
          ],
          ok: true,
          provisional: false,
          standings: [],
        }),
        { headers: { "Content-Type": "application/json" }, status: 200 },
      ),
    );
    render(
      <AppProviders>
        <QueryClientProvider client={new QueryClient()}>
          <FantasyOffice2026Page mode="movies" />
        </QueryClientProvider>
      </AppProviders>,
    );

    let table = await screen.findByRole("table");
    await user.click(screen.getByRole("button", { name: "Sort by Total" }));
    await user.click(
      screen.getByRole("button", {
        name: "Sort by Total, currently ascending",
      }),
    );
    const rows = within(table).getAllByRole("row").slice(1);
    expect(within(rows[0]).getByText("Zulu")).toBeTruthy();
    expect(screen.getAllByRole("columnheader")).toHaveLength(8);
    expect(screen.queryByRole("switch")).toBeNull();
    const filters = screen.getByRole("button", { name: "Movie filters" });
    await user.click(filters);
    expect(filters.getAttribute("aria-expanded")).toBe("true");
    await user.click(screen.getByRole("switch", { name: "Simplify columns" }));
    table = screen.getByRole("table");
    expect(screen.getAllByRole("columnheader")).toHaveLength(6);
    expect(
      screen.queryByRole("button", { name: "Sort by Domestic" }),
    ).toBeNull();
    expect(screen.getByRole("button", { name: "Sort by Total" })).toBeTruthy();
    expect(within(table).getAllByRole("row")[1].textContent).toContain(
      "Jonathan",
    );
    expect(
      within(within(table).getAllByRole("row")[1])
        .getAllByRole("cell")
        .slice(2)
        .map((cell) => cell.textContent),
    ).toEqual(["2", "7", "1", "10"]);
    await user.click(screen.getByRole("button", { name: "Sort by Critical" }));
    expect(within(table).getAllByRole("row")[1].textContent).toContain("Zulu");
    await user.click(screen.getByRole("button", { name: "Sort by Total" }));
    expect(within(table).getAllByRole("row")[1].textContent).toContain("Alpha");
    await user.click(
      screen.getByRole("button", {
        name: "Sort by Total, currently ascending",
      }),
    );
    expect(within(table).getAllByRole("row")[1].textContent).toContain("Zulu");
    await user.click(filters);
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.getAllByRole("columnheader")).toHaveLength(6);
    await user.click(filters);
    await user.click(screen.getByRole("switch", { name: "Simplify columns" }));
    expect(screen.getAllByRole("columnheader")).toHaveLength(8);
  });
});

it.each(["visitor", "manager", "admin"])(
  "opens the Awards page with appropriate controls for %s",
  async (role) => {
    window.location.hash = "#fantasy-office-2026-awards";
    if (role !== "visitor")
      localStorage.setItem(
        "boxThisLapManagerSession",
        JSON.stringify({ managerId: "6", isAdmin: role === "admin" }),
      );
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(
      async (url) =>
        new Response(
          JSON.stringify(
            String(url).endsWith("/awards")
              ? {
                  ok: true,
                  catalog: [
                    {
                      id: "award",
                      name: "Festival",
                      nominationPoints: 5,
                      winnerPoints: 20,
                    },
                  ],
                  entries: [
                    {
                      id: "entry",
                      movieId: "movie",
                      awardId: "award",
                      category: "Picture",
                      nominee: "",
                      winner: true,
                      points: 20,
                    },
                  ],
                }
              : {
                  ok: true,
                  draft: [],
                  movies: [{ id: "movie", movie: "Alpha", manager: "Manager" }],
                  standings: [],
                },
          ),
        ),
    );
    render(
      <AppProviders>
        <QueryClientProvider client={new QueryClient()}>
          <FantasyOffice2026Page mode="awards" />
        </QueryClientProvider>
      </AppProviders>,
    );
    await userEvent
      .setup()
      .click(await screen.findByLabelText("Festival nominations"));
    expect(await screen.findByText("Winner · 20 points")).toBeTruthy();
    expect(screen.getByText("2026 Awards")).toBeTruthy();
    expect(
      Boolean(screen.queryByRole("button", { name: "Add nomination" })),
    ).toBe(role === "admin");
    expect(
      Boolean(screen.queryByRole("button", { name: "Edit nomination" })),
    ).toBe(role === "admin");
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).includes("/api/admin/")),
    ).toBe(false);
  },
);

it("shows active and reserve Subs and excludes inactive points on Results", async () => {
  window.location.hash = "#fantasy-office-2026-results";
  const movie = (
    id: string,
    manager: string,
    active: boolean,
    substitute = false,
  ) => ({
    id,
    manager,
    movie: id,
    active,
    substitute,
    draftNumber: substitute ? "Sub" : "D1",
    score: { points: 50 },
  });
  const activeSub = movie("Active replacement", "Alpha", true, true);
  const inactiveMain = movie("Delayed main", "Alpha", false);
  const reserve = movie("Reserve replacement", "Bravo", false, true);
  const main = movie("Regular main", "Bravo", true);
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async () =>
      new Response(
        JSON.stringify({
          ok: true,
          movies: [activeSub, inactiveMain, reserve, main],
          draft: [],
          standings: [
            {
              manager: "Alpha",
              rank: 1,
              points: 50,
              boxOfficePoints: 0,
              criticalPoints: 50,
              awardPoints: 0,
              movies: [activeSub],
            },
            {
              manager: "Bravo",
              rank: 1,
              points: 50,
              boxOfficePoints: 0,
              criticalPoints: 50,
              awardPoints: 0,
              movies: [main],
            },
          ],
        }),
      ),
  );
  render(
    <AppProviders>
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <FantasyOffice2026Page mode="results" />
      </QueryClientProvider>
    </AppProviders>,
  );
  await screen.findByText("Sub · Active · Counts in total");
  const reserveRow = screen.getByText("Reserve replacement").closest("li")!;
  expect(
    within(reserveRow).getByText("Sub · Reserve · Not counted"),
  ).toBeTruthy();
  expect(within(reserveRow).getByText("—")).toBeTruthy();
  expect(within(reserveRow).queryByText("50")).toBeNull();
  const inactiveRow = screen.getByText("Delayed main").closest("li")!;
  expect(within(inactiveRow).getByText("Inactive · Not counted")).toBeTruthy();
  expect(within(inactiveRow).getByText("—")).toBeTruthy();
  const activeRow = screen.getByText("Active replacement").closest("li")!;
  expect(within(activeRow).getByText("50")).toBeTruthy();
  expect(screen.getAllByText("50 pts")).toHaveLength(2);
});
