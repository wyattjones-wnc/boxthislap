// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { LeagueRecordsSettings } from "./LeagueRecordsSettings";
import type { LeagueRecordState } from "./leagueRecords";
const app = { session: { isAdmin: true }, isOnline: true };
const api = vi.hoisted(() => ({ load: vi.fn(), save: vi.fn() }));
vi.mock("../../app/providers", () => ({ useAppState: () => app }));
vi.mock("./leagueRecords", () => ({
  leagueRecordsChannel: "main",
  loadLeagueRecords: api.load,
  requestLeagueRecords: api.save,
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});
function setup() {
  const state = {
    initialized: true,
    revision: 1,
    records: [
      {
        ID: "2",
        Name: "2025 Fantasy Critic",
        Year: "2025",
        League: "Fantasy Critic",
        DraftCompleted: "TRUE",
        IsCompleted: "TRUE",
        "Winner Manager ID": "6",
        "Award Image": "fantasy-critic-2025.png",
      },
      {
        ID: "6",
        Name: "2026 Fantasy Critic",
        Year: "2026",
        League: "Fantasy Critic",
        DraftCompleted: "TRUE",
        IsCompleted: "FALSE",
        "Winner Manager ID": "",
        "Award Image": "",
        "Due Date": "12/31/25",
      },
    ],
  } as LeagueRecordState;
  api.load.mockResolvedValue(state);
  api.save.mockImplementation(async (data: LeagueRecordState) => ({
    ...data,
    revision: 2,
  }));
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({
      managers: [
        { id: "6", name: "Wyatt" },
        { id: "2", name: "Sean" },
      ],
    }),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <LeagueRecordsSettings year="2026" />
    </QueryClientProvider>,
  );
  return state;
}
it("leaves unknown fields blank and saves completion and winner while preserving historic rows", async () => {
  const before = setup();
  const user = userEvent.setup();
  const winner = await screen.findByRole("combobox", {
    name: "2026 Fantasy Critic winner",
  });
  await waitFor(() => expect(winner).toHaveProperty("disabled", false));
  expect(winner).toHaveProperty("value", "");
  expect(
    screen.getByRole("checkbox", {
      name: "2026 Fantasy Critic league complete",
    }),
  ).toHaveProperty("checked", false);
  await user.selectOptions(winner, "2");
  await user.click(
    screen.getByRole("checkbox", {
      name: "2026 Fantasy Critic league complete",
    }),
  );
  await user.selectOptions(
    screen.getByRole("combobox", { name: "2026 Fantasy Critic trophy image" }),
    "fantasy-critic-2026.png",
  );
  await user.click(screen.getByRole("button", { name: "Save league details" }));
  await screen.findByText("League details saved.");
  const saved = api.save.mock.calls[0][0] as LeagueRecordState;
  expect(saved.revision).toBe(1);
  expect(saved.records[0]).toEqual(before.records[0]);
  expect(saved.records[1]).toMatchObject({
    IsCompleted: "TRUE",
    "Winner Manager ID": "2",
    "Award Image": "fantasy-critic-2026.png",
  });
});
it("keeps edits after a revision conflict and offers an explicit reload", async () => {
  setup();
  api.save.mockRejectedValue(
    new Error(
      "League details changed in another session. Reload before saving again.",
    ),
  );
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole("checkbox", {
      name: "2026 Fantasy Critic league complete",
    }),
  );
  await user.click(screen.getByRole("button", { name: "Save league details" }));
  await screen.findByText(/changed in another session/);
  expect(
    screen.getByRole("checkbox", {
      name: "2026 Fantasy Critic league complete",
    }),
  ).toHaveProperty("checked", true);
  expect(
    screen.getByRole("button", { name: "Reload league details" }),
  ).toBeTruthy();
});
