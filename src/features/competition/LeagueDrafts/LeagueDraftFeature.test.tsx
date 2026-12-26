// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { AppProviders } from "../../../app/providers";
import {
  newDraft,
  transition,
  visibleDraft,
} from "../../../../workers/league-drafts/src/model.js";
import {
  DraftBanner,
  LeagueDraftHubCard,
  LeagueDraftPage,
} from "./LeagueDraftFeature";
import type { Draft, Pick } from "./types";
import { draftEndpoint, draftPushDeviceEnabled, enableDraftPush } from "./api";
vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  draftEndpoint: vi.fn(() => "https://box-this-lap-league-drafts-dev.example"),
  draftPushDeviceEnabled: vi.fn(async () => false),
  enableDraftPush: vi.fn(async () => {}),
}));

const participants = ["1", "2", "3", "6"].map((id) => ({
  id,
  name: `Manager ${id}`,
}));
const configuration = {
  league: "fantasy-office",
  year: 2027,
  name: "Test office draft",
  resourceLabel: "Movies",
  participants,
  rounds: 2,
  options: Array.from({ length: 10 }, (_, index) => ({
    id: `option-${index}`,
    name: `Movie ${index}`,
  })),
};
function activeState() {
  let state = newDraft(configuration, "6");
  state = transition(state, "publish", { revision: state.revision }, "6", true);
  return transition(state, "start", { revision: state.revision }, "6", true);
}
const clients: QueryClient[] = [];
function wrapper(component: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  clients.push(client);
  return render(
    <AppProviders>
      <QueryClientProvider client={client}>{component}</QueryClientProvider>
    </AppProviders>,
  );
}
beforeEach(() => {
  vi.mocked(draftEndpoint)
    .mockReset()
    .mockReturnValue("https://box-this-lap-league-drafts-dev.example");
  vi.mocked(draftPushDeviceEnabled).mockReset().mockResolvedValue(false);
  vi.mocked(enableDraftPush).mockReset().mockResolvedValue(undefined);
  vi.stubEnv(
    "VITE_LEAGUE_DRAFTS_ENDPOINT",
    "https://box-this-lap-league-drafts-dev.example",
  );
  window.history.replaceState(null, "", "#fantasy-office-2027-draft");
  window.boxThisLapGetManagerAccessToken = async () => "token";
});
afterEach(() => {
  cleanup();
  clients.forEach((client) => client.clear());
  clients.length = 0;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  localStorage.clear();
  sessionStorage.clear();
  delete window.boxThisLapGetManagerAccessToken;
});

describe("2027 league drafting", () => {
  it("hides the Manager Hub draft card when drafting is unavailable", () => {
    vi.mocked(draftEndpoint).mockReturnValue("");
    const fetchDrafts = vi.fn();
    vi.stubGlobal("fetch", fetchDrafts);
    const { container } = wrapper(<LeagueDraftHubCard />);
    expect(container.innerHTML).toBe("");
    expect(fetchDrafts).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("lets an admin select managers, seed, publish, start, and make an attributed dev test pick", async () => {
    localStorage.setItem(
      "boxThisLapManagerSession",
      JSON.stringify({ managerId: "6", isAdmin: true }),
    );
    type BackendState = Omit<ReturnType<typeof newDraft>, "picks" | "audit"> & {
      picks: Pick[];
      audit: Array<{ action: string }>;
    };
    let state: BackendState | null = null;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, options) => {
      const url = new URL(String(input));
      if (url.pathname === "/api/managers")
        return Response.json({ managers: participants });
      if (options?.method === "POST") {
        const body = JSON.parse(String(options.body));
        if (url.pathname === "/api/drafts") state = newDraft(body, "6");
        else if (state) {
          const action = url.pathname.split("/").at(-1);
          const next = transition(
            state,
            action === "test-pick" ? "pick" : action,
            body,
            action === "test-pick"
              ? state.schedule[state.picks.length].managerId
              : "6",
            true,
            "6",
          ) as BackendState;
          if (action === "test-pick") {
            next.picks.at(-1)!.adminActor = "6";
            next.audit.at(-1)!.action = "test-pick";
          }
          state = next;
        }
        return Response.json({ draft: visibleDraft(state, "6", true) });
      }
      return Response.json({
        drafts: state ? [visibleDraft(state, "6", true)] : [],
      });
    });
    wrapper(<LeagueDraftPage league="fantasy-office" mode="manage" />);
    await screen.findByRole("checkbox", { name: "Manager 1" });
    expect(
      screen.getByText(
        "Each manager also drafts one sub after the regular rounds.",
      ),
    ).toBeTruthy();
    for (const manager of participants)
      await userEvent.click(
        screen.getByRole("checkbox", { name: manager.name }),
      );
    for (let index = 0; index < 3; index += 1)
      await userEvent.click(
        screen.getByRole("button", { name: "Move Manager 6 earlier" }),
      );
    await userEvent.click(
      screen.getByRole("button", { name: "Fill with sample test options" }),
    );
    await userEvent.click(screen.getByText("Preview pick schedule"));
    expect(
      screen.getByText("Sub: Manager 6 → Manager 1 → Manager 2 → Manager 3"),
    ).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Save setup" }));
    await userEvent.click(
      await screen.findByRole("button", { name: "Publish" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm publish" }),
    );
    await userEvent.click(await screen.findByRole("button", { name: "Start" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm start" }),
    );
    await userEvent.click(await screen.findByRole("tab", { name: "Resource" }));
    const movie = (
      await screen.findByRole("rowheader", { name: "Test Movie 1" })
    ).closest("tr")!;
    expect(screen.getByRole("status").textContent).toContain(
      "Manager 6 is on the clock",
    );
    await userEvent.click(
      within(movie).getByRole("button", { name: "Test select" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm test pick" }),
    );
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toContain(
        "Manager 1 is on the clock",
      ),
    );
    expect(screen.getByText(/Admin test pick/)).toBeTruthy();
  });
  it("directs signed-out managers to login and preserves the return draft", async () => {
    const state = activeState();
    wrapper(
      <DraftBanner draft={visibleDraft(state, "") as Draft} managerId="" />,
    );
    expect(screen.getByText(/Log in to see your position/)).toBeTruthy();
    await userEvent.click(screen.getByRole("link", { name: "Log in" }));
    expect(sessionStorage.getItem("boxThisLapDraftLoginReturn")).toBe(
      "fantasy-office-2027-draft",
    );
  });
  it("counts the remaining schedule and identifies consecutive snake picks", () => {
    let state = activeState();
    for (let index = 0; index < 3; index += 1)
      state = transition(
        state,
        "pick",
        {
          revision: state.revision,
          optionId: `option-${index}`,
          requestId: `request-${index}`,
        },
        state.schedule[state.picks.length].managerId,
        false,
      );
    wrapper(
      <DraftBanner draft={visibleDraft(state, "6") as Draft} managerId="6" />,
    );
    expect(screen.getByRole("status").textContent).toContain(
      "Your turn — round 1, pick #4",
    );
    expect(screen.getByText(/another pick immediately/)).toBeTruthy();
  });
  it("confirms a pick, updates taken resources, and displays the new turn", async () => {
    localStorage.setItem(
      "boxThisLapManagerSession",
      JSON.stringify({ managerId: "1" }),
    );
    let state = activeState();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, options) => {
      const url = String(input);
      if (url.endsWith("/picks")) {
        state = transition(
          state,
          "pick",
          JSON.parse(String(options?.body)),
          "1",
          false,
        );
        return Response.json({ ok: true, draft: visibleDraft(state, "1") });
      }
      return Response.json({ ok: true, drafts: [visibleDraft(state, "1")] });
    });
    wrapper(<LeagueDraftPage league="fantasy-office" mode="active" />);
    await screen.findByRole("status");
    await userEvent.click(await screen.findByRole("tab", { name: "Resource" }));
    const movie = screen.getByText("Movie 0").closest("tr")!;
    await userEvent.click(within(movie).getByRole("button", { name: "Draft" }));
    await userEvent.click(screen.getByRole("button", { name: "Confirm pick" }));
    await waitFor(() =>
      expect(within(movie).getByRole("button", { name: "Taken" })).toBeTruthy(),
    );
    expect(screen.getByRole("status").textContent).toContain(
      "Manager 2 is picking",
    );
    expect(screen.getByRole("status").textContent).toContain("Your pick #8");
    expect(
      (
        within(movie).getByRole("button", {
          name: "Taken",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(state.picks.length).toBe(1);
  });
  it("confirms a sub pick and shows it in the roster after regular picks", async () => {
    localStorage.setItem(
      "boxThisLapManagerSession",
      JSON.stringify({ managerId: "1" }),
    );
    let state = activeState();
    for (let index = 0; index < 8; index += 1) {
      state = transition(
        state,
        "pick",
        {
          revision: state.revision,
          optionId: `option-${index}`,
          requestId: `regular-${index}`,
        },
        state.schedule[index].managerId,
        false,
      );
    }
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, options) => {
      if (String(input).endsWith("/picks")) {
        state = transition(
          state,
          "pick",
          JSON.parse(String(options?.body)),
          "1",
          false,
        );
        return Response.json({ ok: true, draft: visibleDraft(state, "1") });
      }
      return Response.json({ ok: true, drafts: [visibleDraft(state, "1")] });
    });
    const view = wrapper(
      <LeagueDraftPage league="fantasy-office" mode="active" />,
    );
    expect((await screen.findByRole("status")).textContent).toContain(
      "Your turn · Sub pick #9",
    );
    await userEvent.click(screen.getByRole("tab", { name: "Resource" }));
    const movie = screen.getByText("Movie 8").closest("tr")!;
    await userEvent.click(within(movie).getByRole("button", { name: "Draft" }));
    expect(screen.getByText("Movie 8 · sub pick #9")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Confirm pick" }));
    await waitFor(() => expect(state.picks.at(-1)?.substitute).toBe(true));
    expect(state.status).toBe("active");
    view.unmount();
    wrapper(<LeagueDraftPage league="fantasy-office" mode="draft" />);
    const roster = (
      await screen.findByRole("heading", { name: "Manager 1" })
    ).closest("article")!;
    expect(within(roster).getByText("3 / 3")).toBeTruthy();
    expect(
      within(roster).getByText("Sub").closest("li")?.textContent,
    ).toContain("Movie 8");
    expect(within(roster).getAllByText(/^Round /)).toHaveLength(2);
  });

  it("shows conflicts without inventing a successful selection", async () => {
    localStorage.setItem(
      "boxThisLapManagerSession",
      JSON.stringify({ managerId: "1" }),
    );
    const state = activeState();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
      String(input).endsWith("/picks")
        ? Response.json(
            { ok: false, error: "The draft changed. Refresh and try again." },
            { status: 409 },
          )
        : Response.json({ drafts: [visibleDraft(state, "1")] }),
    );
    wrapper(<LeagueDraftPage league="fantasy-office" mode="active" />);
    await userEvent.click(await screen.findByRole("tab", { name: "Resource" }));
    const movie = (await screen.findByText("Movie 0")).closest("tr")!;
    await userEvent.click(within(movie).getByRole("button", { name: "Draft" }));
    await userEvent.click(screen.getByRole("button", { name: "Confirm pick" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(state.picks.length).toBe(0);
  });
  it("uses the same subscription in Manager Hub and the banner, with no automatic push permission request", async () => {
    vi.mocked(draftPushDeviceEnabled).mockResolvedValue(true);
    localStorage.setItem(
      "boxThisLapManagerSession",
      JSON.stringify({ managerId: "1" }),
    );
    let state = activeState();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, options) => {
      if (String(input).endsWith("/preferences")) {
        state = transition(
          state,
          "preferences",
          JSON.parse(String(options?.body)),
          "1",
          false,
        );
        return Response.json({ draft: visibleDraft(state, "1") });
      }
      return Response.json({ drafts: [visibleDraft(state, "1")] });
    });
    const page = wrapper(
      <LeagueDraftPage league="fantasy-office" mode="active" />,
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Enable device alerts" }),
    );
    await screen.findByRole("button", {
      name: "Turn off device alerts",
    });
    expect(state.preferences["1"].push).toBe(true);
    expect(enableDraftPush).toHaveBeenCalled();
    page.unmount();
    wrapper(<LeagueDraftHubCard />);
    expect(
      await screen.findByRole("button", {
        name: "Turn off device alerts",
      }),
    ).toBeTruthy();
    expect(screen.getByText("Your turn · pick #1")).toBeTruthy();
    await userEvent.click(
      screen.getByRole("button", { name: "Turn off device alerts" }),
    );
    await screen.findByRole("button", { name: "Enable device alerts" });
    expect(state.preferences["1"].push).toBe(false);
    expect(screen.getByText("Your turn · pick #1")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /browser push/i })).toBeNull();
  });
  it("does not subscribe when browser permission or registration fails", async () => {
    localStorage.setItem(
      "boxThisLapManagerSession",
      JSON.stringify({ managerId: "1" }),
    );
    vi.mocked(enableDraftPush).mockRejectedValueOnce(
      new Error("Notifications are blocked."),
    );
    const state = activeState();
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () =>
        Response.json({ drafts: [visibleDraft(state, "1")] }),
      );
    wrapper(<LeagueDraftPage league="fantasy-office" mode="active" />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Enable device alerts" }),
    );
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Notifications are blocked.",
    );
    expect(
      fetch.mock.calls.some(([input]) =>
        String(input).endsWith("/preferences"),
      ),
    ).toBe(false);
    expect(screen.queryByRole("link", { name: "Go to drafting" })).toBeNull();
  });
  it("clears the personalized view when the account changes", async () => {
    localStorage.setItem(
      "boxThisLapManagerSession",
      JSON.stringify({ managerId: "1" }),
    );
    const state = activeState();
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      const id =
        JSON.parse(localStorage.getItem("boxThisLapManagerSession") || "{}")
          .managerId || "";
      return Response.json({ drafts: [visibleDraft(state, id)] });
    });
    wrapper(<LeagueDraftPage league="fantasy-office" mode="draft" />);
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toContain("Your turn"),
    );
    await act(async () => {
      localStorage.setItem(
        "boxThisLapManagerSession",
        JSON.stringify({ managerId: "2" }),
      );
      window.dispatchEvent(new Event("boxthislap:session-changed"));
    });
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toContain(
        "Manager 1 is picking",
      ),
    );
    expect(screen.getByRole("status").textContent).not.toContain("Your turn");
  });
  it("drafts an unlisted name and shows it on the manager overview", async () => {
    localStorage.setItem(
      "boxThisLapManagerSession",
      JSON.stringify({ managerId: "1" }),
    );
    let state = activeState();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, options) => {
      if (String(input).endsWith("/picks")) {
        state = transition(
          state,
          "pick",
          JSON.parse(String(options?.body)),
          "1",
          false,
        );
        return Response.json({ draft: visibleDraft(state, "1") });
      }
      return Response.json({ drafts: [visibleDraft(state, "1")] });
    });
    const active = wrapper(
      <LeagueDraftPage league="fantasy-office" mode="active" />,
    );
    await userEvent.type(
      await screen.findByRole("searchbox", { name: "Movie or pick name" }),
      "An Unlisted Film",
    );
    expect(
      screen.getByText("No resource matches. You can still draft this name."),
    ).toBeTruthy();
    await userEvent.click(
      within(
        screen
          .getByRole("searchbox", { name: "Movie or pick name" })
          .closest("form")!,
      ).getByRole("button", { name: "Draft" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Confirm pick" }));
    await waitFor(() =>
      expect(state.picks[0].optionName).toBe("An Unlisted Film"),
    );
    active.unmount();
    wrapper(<LeagueDraftPage league="fantasy-office" mode="draft" />);
    expect(await screen.findByText("An Unlisted Film")).toBeTruthy();
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Turn order" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Selections" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Enable device alerts" }),
    ).toBeNull();
    expect(
      screen.getByRole("link", { name: "Go to drafting" }).getAttribute("href"),
    ).toContain("-active?draft=");
  });
  it("finds previous movie titles, keeps canonical identity, and shows renamed picks with movie credits", async () => {
    localStorage.setItem(
      "boxThisLapManagerSession",
      JSON.stringify({ managerId: "1" }),
    );
    let state = activeState();
    state.options[0].tmdbId = 42;
    state.options[0].previousNames = ["Working title"];
    state.movieResource = {
      source: "tmdb",
      policy: "first-worldwide",
      updatedAt: "2026-10-21T09:00:00.000Z",
      count: 1,
    };
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, options) => {
      if (String(input).endsWith("/picks")) {
        const body = JSON.parse(String(options?.body));
        expect(body.optionId).toBe("option-0");
        state = transition(state, "pick", body, "1", false);
        return Response.json({ draft: visibleDraft(state, "1") });
      }
      return Response.json({ drafts: [visibleDraft(state, "1")] });
    });
    const active = wrapper(
      <LeagueDraftPage league="fantasy-office" mode="active" />,
    );
    await userEvent.type(
      await screen.findByRole("searchbox", { name: "Movie or pick name" }),
      "Working title",
    );
    expect(screen.getByRole("rowheader", { name: "Movie 0" })).toBeTruthy();
    expect(screen.getByText(/Movie data and credits/)).toBeTruthy();
    expect(screen.queryByRole("caption")).toBeNull();
    await userEvent.click(
      within(
        screen
          .getByRole("searchbox", { name: "Movie or pick name" })
          .closest("form")!,
      ).getByRole("button", { name: "Draft" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Confirm pick" }));
    await waitFor(() => expect(state.picks).toHaveLength(1));
    state.options[0].name = "Final movie title";
    active.unmount();
    wrapper(<LeagueDraftPage league="fantasy-office" mode="draft" />);
    expect(await screen.findByText("Final movie title")).toBeTruthy();
    expect(state.picks[0].optionName).toBe("Movie 0");
  });
  it("flags unlisted picks in Manager Hub and lets an admin associate their movie and source links", async () => {
    localStorage.setItem(
      "boxThisLapManagerSession",
      JSON.stringify({ managerId: "6", isAdmin: true }),
    );
    let state = activeState();
    state.options[0].tmdbId = 42;
    state = transition(
      state,
      "pick",
      {
        revision: state.revision,
        optionName: "Working movie title",
        requestId: "unlisted",
      },
      "1",
      false,
    );
    const submittedId = state.picks[0].optionId;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, options) => {
      if (String(input).endsWith("/api/managers"))
        return Response.json({ managers: participants });
      if (String(input).endsWith("/associate-pick")) {
        const body = JSON.parse(String(options?.body));
        expect(body.tmdbReference).toBe("42");
        state = transition(
          state,
          "associate-pick",
          body,
          "6",
          true,
          "6",
          state.options[0],
        );
        return Response.json({ draft: visibleDraft(state, "6", true) });
      }
      return Response.json({ drafts: [visibleDraft(state, "6", true)] });
    });
    const hub = wrapper(<LeagueDraftHubCard />);
    expect(
      await screen.findByRole("link", { name: /unlisted pick.*review/ }),
    ).toBeTruthy();
    hub.unmount();
    wrapper(<LeagueDraftPage league="fantasy-office" mode="manage" />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Review" }),
    );
    await userEvent.type(
      screen.getByRole("textbox", { name: "TMDB movie ID or link" }),
      "42",
    );
    await userEvent.type(
      screen.getByRole("textbox", { name: "Letterboxd link" }),
      "https://letterboxd.com/film/example/",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Save association" }),
    );
    await waitFor(() => expect(state.picks[0].needsReview).toBe(false));
    expect(state.picks[0].optionId).toBe(submittedId);
    expect(state.picks[0].sourceLinks.tmdb).toBe(
      "https://www.themoviedb.org/movie/42",
    );
    expect(state.picks[0].sourceLinks.letterboxd).toContain(
      "letterboxd.com/film/example/",
    );
    expect(
      await screen.findByText("No unlisted picks need review."),
    ).toBeTruthy();
  });
  it("protects manage pages for non-admin managers", () => {
    localStorage.setItem(
      "boxThisLapManagerSession",
      JSON.stringify({ managerId: "1" }),
    );
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({ drafts: [] }),
    );
    wrapper(<LeagueDraftPage league="fantasy-office" mode="manage" />);
    expect(screen.getByText("Administrator access is required.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save setup" })).toBeNull();
  });
});

it("summarizes status and turn once while retaining distinct Hub notices", async () => {
  localStorage.setItem(
    "boxThisLapManagerSession",
    JSON.stringify({ managerId: "1", isAdmin: true }),
  );
  const draft = visibleDraft(activeState(), "1", true);
  draft.notifications = [
    {
      id: "start",
      type: "started",
      title: "Draft started",
      body: draft.name,
      createdAt: "2026-11-08T00:00:00Z",
    },
    {
      id: "turn",
      type: "turn",
      title: "Your turn to draft",
      body: `${draft.name}: round 1, pick #1.`,
    },
    {
      id: "notice",
      title: "Resource updated",
      body: "New movies available.",
      createdAt: "2026-11-08T00:01:00Z",
    },
    {
      id: "notice-copy",
      title: "Resource updated",
      body: "New movies available.",
      createdAt: "2026-11-08T00:02:00Z",
    },
  ];
  vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json({ drafts: [draft] }),
  );
  wrapper(<LeagueDraftHubCard />);
  expect(await screen.findByRole("img", { name: "Draft active" })).toBeTruthy();
  expect(screen.getAllByText("Your turn · pick #1")).toHaveLength(1);
  expect(screen.queryByText(/Draft started:/)).toBeNull();
  expect(screen.queryByText(/Your turn to draft:/)).toBeNull();
  await userEvent.click(screen.getByText("Alerts (1)"));
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
  expect(
    screen.getByText("Resource updated: New movies available."),
  ).toBeTruthy();
});
