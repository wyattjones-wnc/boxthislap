// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { FantasyOfficeMovies } from "./FantasyOffice2026Feature";
import ManageView from "./FantasyOfficeManage";
const app = { session: null as null | { isAdmin: boolean }, isOnline: true };
vi.mock("../../app/providers", () => ({ useAppState: () => app }));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  app.session = null;
  delete window.boxThisLapGetManagerAccessToken;
});
function setup(year = 2026, manage = false) {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      {manage ? (
        <ManageView
          year={year}
          data={{
            ok: true,
            movies: [],
            draft: [],
            standings: [],
            generatedAt: "",
            latestVerification: "",
            provisional: false,
          }}
        />
      ) : (
        <FantasyOfficeMovies year={year}>
          <div data-testid="archive">Drafted archive</div>
        </FantasyOfficeMovies>
      )}
    </QueryClientProvider>,
  );
}
it("loads a separate year-scoped list only after the filter is enabled and preserves archived content", async () => {
  const user = userEvent.setup();
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json({ ok: true, movies: [] }));
  setup(2025);
  expect(fetcher).not.toHaveBeenCalled();
  const archive = screen.getByTestId("archive");
  await user.click(screen.getByRole("button", { name: "Movie filters" }));
  const toggle = screen.getByRole("switch", { name: "Undrafted movies" });
  await user.click(toggle);
  expect(
    await screen.findByText("No undrafted movies have been added."),
  ).toBeTruthy();
  expect(String(fetcher.mock.calls[0][0])).toContain(
    "/api/seasons/2025/undrafted-movies",
  );
  expect(screen.queryByRole("button", { name: "Add movie" })).toBeNull();
  expect(archive.isConnected).toBe(true);
  expect(archive.parentElement?.hidden).toBe(true);
  await user.click(toggle);
  expect(archive.isConnected).toBe(true);
  expect(archive.parentElement?.hidden).toBe(false);
});
it("lets admins add a movie to the selected year's comparison list", async () => {
  const user = userEvent.setup();
  app.session = { isAdmin: true };
  window.boxThisLapGetManagerAccessToken = async () => "admin";
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (_url, options) =>
      Response.json(
        options?.method === "POST"
          ? { ok: true, movie: { id: "new" } }
          : {
              ok: true,
              movies: String(_url).includes("movie-search")
                ? [
                    {
                      tmdbId: 42,
                      title: "An Undrafted Movie",
                      releaseDate: "2026-06-01",
                      posterPath: "",
                    },
                  ]
                : [],
            },
      ),
    );
  setup(2026, true);
  await user.click(screen.getByRole("switch", { name: "Undrafted movies" }));
  await screen.findByText("No undrafted movies have been added.");
  await user.type(screen.getByLabelText("Movie title"), "An Undrafted Movie");
  await user.click(
    await screen.findByRole("option", { name: /An Undrafted Movie/ }),
  );
  await user.click(screen.getByRole("button", { name: "Add movie" }));
  await waitFor(() =>
    expect(
      fetcher.mock.calls.some(([, options]) => options?.method === "POST"),
    ).toBe(true),
  );
  const [url, options] = fetcher.mock.calls.find(
    ([, options]) => options?.method === "POST",
  )!;
  expect(String(url)).toContain("/api/admin/seasons/2026/undrafted-movies");
  expect(JSON.parse(String(options?.body))).toEqual({
    tmdbId: 42,
    allYears: false,
    nonTheatrical: false,
  });
  await waitFor(() =>
    expect(
      (screen.getByLabelText("Movie title") as HTMLInputElement).value,
    ).toBe(""),
  );
});
it("shows a recoverable service error without mixing in the draft", async () => {
  const user = userEvent.setup();
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({ ok: false, error: "Not found." }, { status: 404 }),
  );
  setup();
  await user.click(screen.getByRole("button", { name: "Movie filters" }));
  await user.click(screen.getByRole("switch", { name: "Undrafted movies" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
});

it("keeps movie management off the Movies page for administrators", async () => {
  app.session = { isAdmin: true };
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({ ok: true, movies: [] }),
  );
  setup();
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Movie filters" }));
  await user.click(screen.getByRole("switch", { name: "Undrafted movies" }));
  await screen.findByText("No undrafted movies have been added.");
  expect(screen.queryByRole("button", { name: "Add movie" })).toBeNull();
  expect(screen.queryByLabelText("Movie title")).toBeNull();
});
