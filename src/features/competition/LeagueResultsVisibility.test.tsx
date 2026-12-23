// @vitest-environment jsdom
import { LeagueResultsSettings } from "./LeagueResultsSettings";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { LeagueResultsGate } from "./LeagueResultsVisibility";
const app = { session: null as { isAdmin: boolean } | null, isOnline: true };
vi.mock("../../app/providers", () => ({ useAppState: () => app }));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  app.session = null;
});
function setup(admin = false, shown = false, unavailable = false) {
  app.session = admin ? { isAdmin: true } : null;
  window.boxThisLapGetManagerAccessToken = async () => "admin";
  const writes: unknown[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, options) => {
    if (unavailable)
      return Response.json({ error: "Not found." }, { status: 404 });
    if (options?.method === "PUT") {
      const body = JSON.parse(String(options.body));
      writes.push(body);
      return Response.json({ visibility: body.visibility, revision: 2 });
    }
    return Response.json({
      visibility: { "fantasy-critic-2026": shown },
      revision: 1,
    });
  });
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <LeagueResultsSettings />
      <LeagueResultsGate league="fantasy-critic-2026">
        <span>Critic scores</span>
      </LeagueResultsGate>
      <LeagueResultsGate league="fantasy-office-2026">
        <span>Office scores</span>
      </LeagueResultsGate>
    </QueryClientProvider>,
  );
  return writes;
}
it("hides only the selected league for visitors", async () => {
  setup();
  await screen.findByText(/hidden until an administrator/);
  expect(screen.getByText("Critic scores").parentElement?.hidden).toBe(true);
  expect(screen.getByText("Office scores").parentElement?.hidden).toBe(false);
  expect(screen.queryByRole("checkbox")).toBeNull();
});
it("shows published results to visitors", async () => {
  setup(false, true);
  await waitFor(() =>
    expect(screen.getByText("Critic scores").parentElement?.hidden).toBe(false),
  );
});
it("lets admins view hidden results and publish a specific league", async () => {
  const writes = setup(true);
  const user = userEvent.setup();
  const flag = await screen.findByRole("checkbox", {
    name: "Show Fantasy Critic 2026 results",
  });
  await waitFor(() => expect((flag as HTMLInputElement).disabled).toBe(false));
  expect(screen.getByText("Critic scores").parentElement?.hidden).toBe(false);
  await user.click(flag);
  await user.click(
    screen.getByRole("button", { name: "Save results visibility" }),
  );
  await waitFor(() =>
    expect(writes).toEqual([
      { visibility: { "fantasy-critic-2026": true }, expectedRevision: 1 },
    ]),
  );
});

it("shows an unavailable-service message and retry without guessed switches", async () => {
  setup(true, false, true);
  expect(await screen.findByRole("alert")).toHaveProperty(
    "textContent",
    "League results settings are not available yet. The settings service needs updating.",
  );
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
});

it("filters settings by year and preserves trophy edits across years", async () => {
  const writes = setup(true);
  const user = userEvent.setup();
  const trophy = await screen.findByRole("checkbox", {
    name: "Show Fantasy Critic 2026 winners and trophies",
  });
  expect((trophy as HTMLInputElement).checked).toBe(false);
  expect(
    screen.queryByRole("checkbox", { name: "Show Formula 1 2024 results" }),
  ).toBeNull();
  await user.click(trophy);
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Year" }),
    "2025",
  );
  expect(
    screen.queryByRole("checkbox", {
      name: "Show Fantasy Critic 2026 results",
    }),
  ).toBeNull();
  expect(
    (
      screen.getByRole("checkbox", {
        name: "Show Fantasy Critic 2025 winners and trophies",
      }) as HTMLInputElement
    ).checked,
  ).toBe(true);
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Year" }),
    "all",
  );
  expect(
    (
      screen.getByRole("checkbox", {
        name: "Show Fantasy Critic 2026 winners and trophies",
      }) as HTMLInputElement
    ).checked,
  ).toBe(true);
  await user.click(
    screen.getByRole("button", { name: "Save results visibility" }),
  );
  await waitFor(() =>
    expect(writes).toEqual([
      {
        visibility: {
          "fantasy-critic-2026": false,
          "fantasy-critic-2026-awards": true,
        },
        expectedRevision: 1,
      },
    ]),
  );
});
