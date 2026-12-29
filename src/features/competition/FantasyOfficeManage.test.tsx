// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import ManageView from "./FantasyOfficeManage";
import type { FantasyOfficeMovie } from "./FantasyOffice2026Feature";
vi.mock("../../app/providers", () => ({
  useAppState: () => ({ isOnline: true }),
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete window.boxThisLapGetManagerAccessToken;
});
function movie(
  id: string,
  title: string,
  undrafted = false,
): FantasyOfficeMovie {
  const health = {
    lastAttemptAt: "",
    lastSuccessAt: "",
    status: "not_available",
  };
  return {
    id,
    movie: title,
    manager: undrafted ? "" : "Manager",
    undrafted,
    active: true,
    nonTheatrical: false,
    awardPoints: 0,
    domesticGross: null,
    draftNumber: "D1",
    health: {
      domestic_gross: health,
      letterboxd_rating: health,
      tomatometer: health,
      number_one_weekends: health,
    },
    letterboxdRating: null,
    numberOneWeekends: null,
    tomatometer: null,
    substitute: false,
    score: {
      points: 0,
      boxOfficePoints: 0,
      criticalPoints: 0,
      awardPoints: 0,
      provisional: true,
    },
  };
}
function setup(year = 2026) {
  window.boxThisLapGetManagerAccessToken = async () => "admin";
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ManageView
        year={year}
        data={{
          ok: true,
          movies: [movie("drafted", "Drafted Alpha")],
          draft: [],
          standings: [],
          generatedAt: "",
          latestVerification: "",
          provisional: false,
        }}
      />
    </QueryClientProvider>,
  );
}
it("switches diagnostics and editable source controls to undrafted movies only", async () => {
  const user = userEvent.setup();
  const writes: Record<string, unknown>[] = [];
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (_url, options) => {
      if (options?.method === "PUT") {
        writes.push(JSON.parse(String(options.body)));
        return Response.json({ ok: true, movie: { id: "u" } });
      }
      return Response.json({
        ok: true,
        movies: [movie("u", "Josephine", true)],
      });
    });
  setup();
  expect(
    screen.getAllByRole("heading", { name: "Drafted Alpha" }),
  ).toBeTruthy();
  expect(fetcher).not.toHaveBeenCalled();
  const toggle = screen.getByRole("switch", { name: "Undrafted movies" });
  await user.click(toggle);
  expect(
    await screen.findAllByRole("heading", { name: "Josephine" }),
  ).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Drafted Alpha" })).toBeNull();
  expect(screen.getByRole("button", { name: "Add movie" })).toBeTruthy();
  expect(screen.queryByText("Automatic update history")).toBeNull();
  expect(String(fetcher.mock.calls[0][0])).toContain(
    "/api/admin/seasons/2026/undrafted-movies",
  );
  await user.click(screen.getByText("Review sources and edit movie"));
  await user.click(
    screen.getAllByLabelText("Non-theatrical — no box office")[1],
  );
  await user.click(screen.getByRole("button", { name: "Save movie" }));
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0].nonTheatrical).toBe(true);
  expect(
    fetcher.mock.calls.some(
      ([url, options]) =>
        String(url).endsWith("/api/admin/seasons/2026/movies/u") &&
        options?.method === "PUT",
    ),
  ).toBe(true);
  await user.click(toggle);
  expect(
    screen.getAllByRole("heading", { name: "Drafted Alpha" }),
  ).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Josephine" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Add movie" })).toBeNull();
});
it("shows errors and retries without falling back to drafted editors", async () => {
  const user = userEvent.setup();
  let attempts = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
    attempts++;
    return attempts === 1
      ? Response.json({ ok: false, error: "Unavailable" }, { status: 503 })
      : Response.json({ ok: true, movies: [movie("u", "Josephine", true)] });
  });
  setup();
  await user.click(screen.getByRole("switch", { name: "Undrafted movies" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Drafted Alpha" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Add movie" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Retry" }));
  expect(
    await screen.findAllByRole("heading", { name: "Josephine" }),
  ).toBeTruthy();
});
it("keeps archived drafted records read-only while allowing comparison management", async () => {
  const user = userEvent.setup();
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({ ok: true, movies: [movie("u", "Josephine", true)] }),
  );
  setup(2025);
  expect(
    screen.getByText("Archived drafted movies are read-only."),
  ).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Drafted Alpha" })).toBeNull();
  await user.click(screen.getByRole("switch", { name: "Undrafted movies" }));
  expect(
    await screen.findAllByRole("heading", { name: "Josephine" }),
  ).toBeTruthy();
  expect(screen.getByRole("button", { name: "Add movie" })).toBeTruthy();
});
