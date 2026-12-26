// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import {
  QueryClient,
  QueryClientProvider,
  focusManager,
} from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AppProviders } from "../../../app/providers";
import { LeagueDraftNoticeEntry } from "./LeagueDraftEntry";
import { draftEndpoint } from "./api";
import {
  newDraft,
  transition,
  visibleDraft,
} from "../../../../workers/league-drafts/src/model.js";

vi.mock("./api", async (original) => ({
  ...(await original<typeof import("./api")>()),
  draftEndpoint: vi.fn(() => "https://drafts.example"),
}));
const clients: QueryClient[] = [];
function draft() {
  let state = newDraft(
    {
      league: "fantasy-office",
      year: 2027,
      name: "Fantasy Office 2027",
      participants: [
        { id: "5", name: "Sean" },
        { id: "6", name: "Wyatt" },
      ],
      rounds: 4,
      options: [{ id: "movie", name: "A movie" }],
    },
    "6",
  );
  for (const action of ["publish", "start"])
    state = transition(state, action, { revision: state.revision }, "6", true);
  return state;
}
function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  clients.push(client);
  return render(
    <AppProviders>
      <QueryClientProvider client={client}>
        <LeagueDraftNoticeEntry />
      </QueryClientProvider>
    </AppProviders>,
  );
}
function session(id = "5") {
  localStorage.setItem(
    "boxThisLapManagerSession",
    JSON.stringify({ managerId: id }),
  );
}
async function navigate(route: string) {
  await act(async () => {
    window.history.replaceState(null, "", `#${route}`);
    window.dispatchEvent(new Event("hashchange"));
  });
}
beforeEach(() => {
  window.history.replaceState(null, "", "#footy");
  session();
  window.boxThisLapGetManagerAccessToken = async () => "sean-token";
  vi.stubEnv("VITE_LEAGUE_DRAFTS_ENDPOINT", "https://drafts.example");
  vi.mocked(draftEndpoint).mockReturnValue("https://drafts.example");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ drafts: [visibleDraft(draft(), "5")] })),
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  clients.forEach((client) => client.clear());
  clients.length = 0;
  localStorage.clear();
  delete window.boxThisLapGetManagerAccessToken;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  focusManager.setFocused(undefined);
});
it("shows Sean's first turn on Footy without a device subscription and links to the exact draft", async () => {
  const state = draft();
  vi.mocked(fetch).mockResolvedValue(
    Response.json({ drafts: [visibleDraft(state, "5")] }),
  );
  mount();
  expect((await screen.findByRole("status")).textContent).toContain(
    "Fantasy Office 2027 has startedYour turn · Pick #1",
  );
  expect(
    screen.getByRole("link", { name: "Make your pick" }).getAttribute("href"),
  ).toBe(`#fantasy-office-2027-active?draft=${state.id}`);
  expect(fetch).toHaveBeenCalledWith(
    "https://drafts.example/api/me/drafts",
    expect.objectContaining({
      headers: expect.objectContaining({ Authorization: "Bearer sean-token" }),
    }),
  );
});
it("refreshes on navigation and focus with shared cached data", async () => {
  const state = draft();
  const get = vi
    .mocked(fetch)
    .mockImplementation(async () =>
      Response.json({ drafts: [visibleDraft(state, "5")] }),
    );
  mount();
  await screen.findByRole("status");
  await navigate("guides");
  expect(get).toHaveBeenCalledTimes(1);
  const now = Date.now();
  vi.spyOn(Date, "now").mockReturnValue(now + 31_000);
  state.status = "completed";
  await navigate("leagues");
  await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  expect(get).toHaveBeenCalledTimes(2);
  state.status = "active";
  vi.mocked(Date.now).mockReturnValue(now + 62_000);
  await act(async () => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
  expect(
    await screen.findByRole("link", { name: "Make your pick" }),
  ).toBeTruthy();
});
it("waits for the auth bridge before requesting private draft data", async () => {
  delete window.boxThisLapGetManagerAccessToken;
  mount();
  await act(async () => {});
  expect(fetch).not.toHaveBeenCalled();
  await act(async () => {
    window.boxThisLapGetManagerAccessToken = async () => "sean-token";
    window.dispatchEvent(new Event("boxthislap:manager-auth-ready"));
  });
  expect(await screen.findByRole("status")).toBeTruthy();
});
it("does not show another manager's turn banner after switching accounts", async () => {
  mount();
  await screen.findByRole("status");
  await act(async () => {
    session("8");
    window.dispatchEvent(new Event("boxthislap:session-changed"));
  });
  expect(screen.queryByRole("status")).toBeNull();
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole("status")).toBeNull();
});
it("shows other participants who is picking", async () => {
  session("6");
  const state = draft();
  vi.mocked(fetch).mockImplementation(async () =>
    Response.json({ drafts: [visibleDraft(state, "6")] }),
  );
  mount();
  expect((await screen.findByRole("status")).textContent).toContain(
    "Sean is picking",
  );
  expect(screen.getByRole("link", { name: "View draft" })).toBeTruthy();
});
it.each([
  "manager-hub",
  "fantasy-office-2027-active",
  "fantasy-office-2027-draft?draft=test",
  "world-cup-2027-manage",
])("avoids duplicate banners on %s", async (route) => {
  window.history.replaceState(null, "", `#${route}`);
  mount();
  await act(async () => {});
  expect(fetch).not.toHaveBeenCalled();
  expect(screen.queryByRole("status")).toBeNull();
});
it("does not request dev draft data on main or when signed out", async () => {
  vi.mocked(draftEndpoint).mockReturnValue("");
  const view = mount();
  await act(async () => {});
  expect(fetch).not.toHaveBeenCalled();
  view.unmount();
  vi.mocked(draftEndpoint).mockReturnValue("https://drafts.example");
  localStorage.clear();
  mount();
  await act(async () => {});
  expect(fetch).not.toHaveBeenCalled();
});

it("does not poll while a participant stays on the page", async () => {
  mount();
  await screen.findByRole("status");
  vi.useFakeTimers();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(120_000);
  });
  expect(fetch).toHaveBeenCalledTimes(1);
});
