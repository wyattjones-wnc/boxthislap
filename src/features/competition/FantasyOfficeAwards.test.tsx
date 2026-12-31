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
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FantasyOfficeAwards } from "./FantasyOfficeAwards";

beforeEach(() => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  window.boxThisLapGetManagerAccessToken = async () => "admin";
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const catalog = [
  {
    id: "award-1",
    name: "Academy Awards",
    nominationPoints: 5,
    winnerPoints: 25,
  },
];
const movies = [
  { id: "movie-1", movie: "Alpha", manager: "Manager One" },
  { id: "movie-2", movie: "Beta", manager: "Manager Two" },
];
function renderAwards(
  entries: object[] = [],
  canEdit = true,
  awards = catalog,
  events: import("./FantasyOfficeAwardDates").AwardAnnouncement[] = [],
  undrafted = false,
  comparisonMovies: {
    id: string;
    movie: string;
    manager: string;
    undrafted?: boolean;
  }[] = [],
  year = 2027,
  comparisonEntries: object[] = [],
) {
  const writes: {
    path: string;
    method: string;
    body: Record<string, unknown>;
  }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, options) => {
    if (String(url).includes("/undrafted-movies"))
      return new Response(
        JSON.stringify({ ok: true, movies: comparisonMovies }),
      );
    if (options?.method !== "GET")
      writes.push({
        path: String(url),
        method: options?.method || "GET",
        body: JSON.parse(String(options?.body || "{}")),
      });
    if (String(url).includes("/award-events") && options?.method !== "GET") {
      const body = JSON.parse(String(options?.body || "{}"));
      const id = String(url).split("/").at(-1);
      const existing = events.find((event) => event.id === id);
      if (existing) Object.assign(existing, body);
      else events.push({ id: "saved-date", ...body });
    }
    return new Response(
      JSON.stringify({
        ok: true,
        scope:
          undrafted || String(url).includes("awards?undrafted=1")
            ? "undrafted"
            : "drafted",
        catalog: awards,
        entries:
          !undrafted && String(url).includes("awards?undrafted=1")
            ? comparisonEntries
            : entries,
        events,
      }),
    );
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <FantasyOfficeAwards
        year={year}
        movies={
          undrafted
            ? [{ id: "comparison", movie: "Comparison Film", manager: "" }]
            : movies
        }
        canEdit={canEdit}
        undrafted={undrafted}
      />
    </QueryClientProvider>,
  );
  return writes;
}
it("filters movies and awards, saves immutable IDs, and supports keyboard selection", async () => {
  const user = userEvent.setup();
  const writes = renderAwards();
  await user.click(
    await screen.findByRole("button", { name: "Add nomination" }),
  );
  const movie = screen.getByRole("combobox", { name: "Movie" });
  await user.type(movie, "Alp");
  expect(
    screen.queryByRole("option", { name: "Beta · Manager Two" }),
  ).toBeNull();
  await user.keyboard("{ArrowDown}{Enter}");
  await user.type(screen.getByRole("combobox", { name: "Award" }), "Acad");
  await user.click(screen.getByRole("option", { name: "Academy Awards" }));
  await user.type(
    screen.getByRole("textbox", { name: "Category" }),
    "Best picture",
  );
  await user.click(screen.getByLabelText("Winner"));
  expect(screen.getByText("25 points")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(writes.length).toBe(1));
  expect(writes[0]).toEqual({
    path: expect.stringContaining("/api/admin/seasons/2027/award-entries"),
    method: "POST",
    body: {
      movieId: "movie-1",
      awardId: "award-1",
      category: "Best picture",
      nominee: "",
      winner: true,
    },
  });
});
it("editing a selection as free text cannot save a stale movie ID", async () => {
  const user = userEvent.setup();
  const writes = renderAwards([
    {
      id: "entry-1",
      movieId: "movie-1",
      awardId: "award-1",
      category: "Picture",
      nominee: "",
      winner: false,
      points: 5,
    },
  ]);
  await user.click(await screen.findByLabelText("Academy Awards nominations"));
  await user.click(
    await screen.findByRole("button", { name: "Edit nomination" }),
  );
  await user.clear(screen.getByRole("combobox", { name: "Movie" }));
  await user.type(screen.getByRole("combobox", { name: "Movie" }), "Unknown");
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(writes).toHaveLength(0);
});
it("edits an existing nomination and requires confirmation before deletion", async () => {
  const user = userEvent.setup();
  const writes = renderAwards([
    {
      id: "entry-1",
      movieId: "movie-1",
      awardId: "award-1",
      category: "Picture",
      nominee: "",
      winner: false,
      points: 5,
    },
  ]);
  await user.click(await screen.findByLabelText("Academy Awards nominations"));
  await user.click(
    await screen.findByRole("button", { name: "Edit nomination" }),
  );
  await user.click(screen.getByLabelText("Winner"));
  await user.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0].method).toBe("PUT");
  expect(writes[0].path.endsWith("/entry-1")).toBe(true);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await user.click(screen.getByRole("button", { name: "Edit nomination" }));
  await user.click(screen.getByRole("button", { name: "Delete nomination" }));
  expect(writes).toHaveLength(1);
  await user.click(screen.getByRole("button", { name: "Confirm delete" }));
  await waitFor(() => expect(writes).toHaveLength(2));
  expect(writes[1].method).toBe("DELETE");
});
it("renames an award without changing its ID", async () => {
  const user = userEvent.setup();
  const writes = renderAwards();
  await screen.findByText("No nominations recorded.");
  await user.click(screen.getByRole("button", { name: "Award settings" }));
  await user.click(screen.getByLabelText("Academy Awards awards"));
  await user.click(screen.getByRole("button", { name: "Edit Academy Awards" }));
  const dialog = screen.getByRole("dialog");
  await user.clear(within(dialog).getByLabelText("Organization name"));
  await user.type(within(dialog).getByLabelText("Organization name"), "Oscars");
  await user.click(within(dialog).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0].path.endsWith("/award-types/award-1")).toBe(true);
  expect(writes[0].body.name).toBe("Oscars");
});

it("imports sheet point values and preserves award IDs on rename", async () => {
  const user = userEvent.setup();
  const writes = renderAwards();
  await screen.findByText("No nominations recorded.");
  await user.click(screen.getByRole("button", { name: "Award settings" }));
  await user.click(screen.getByText("Import / export"));
  const file = new File(
    ["Award ID,Award,Nomination Points,Winner Points\naward-1,Oscars,10,50"],
    "awards.csv",
    { type: "text/csv" },
  );
  // jsdom does not implement Blob.text in all supported runtimes.
  Object.defineProperty(file, "text", {
    value: async () =>
      "Award ID,Award,Nomination Points,Winner Points\naward-1,Oscars,10,50",
  });
  await user.upload(screen.getByLabelText("Import awards CSV"), file);
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0].path.endsWith("/award-types/award-1")).toBe(true);
  expect(writes[0].body).toMatchObject({
    name: "Oscars",
    nominationPoints: 10,
    winnerPoints: 50,
  });
});

it("shows nominations, winners, and points without editing controls for visitors", async () => {
  const writes = renderAwards(
    [
      {
        id: "entry-1",
        movieId: "movie-1",
        awardId: "award-1",
        category: "Best picture",
        nominee: "Producer",
        winner: true,
        points: 25,
      },
    ],
    false,
  );
  expect(await screen.findByText("Alpha")).toBeTruthy();
  expect(screen.getByText("Winner · 25 points")).toBeTruthy();
  expect(screen.getByText("Best picture · Producer")).toBeTruthy();

  expect(screen.queryByRole("button", { name: "Add nomination" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Missing winners" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Edit nomination" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Add award" })).toBeNull();
  expect(
    screen.queryByRole("button", { name: "Edit Academy Awards" }),
  ).toBeNull();
  expect(screen.queryByLabelText("Import awards CSV")).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(writes).toHaveLength(0);
});

it("opens Add nomination for an empty catalog and offers first-award setup", async () => {
  const user = userEvent.setup();
  const writes = renderAwards([], true, []);
  await screen.findByText("No nominations recorded.");
  await user.click(screen.getByRole("button", { name: "Add nomination" }));
  const nomination = screen.getByRole("dialog", { name: "Nomination" });
  expect(
    within(nomination).getByText(
      "Add an award and its point values before recording a nomination.",
    ),
  ).toBeTruthy();
  expect(
    (
      within(nomination).getByRole("button", {
        name: "Save",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  await user.click(
    within(nomination).getByRole("button", { name: "Add organization" }),
  );
  const award = screen.getByRole("dialog", { name: "Organization" });
  await user.type(
    within(award).getByLabelText("Organization name"),
    "Festival",
  );

  await user.click(within(award).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0].path.endsWith("/award-types")).toBe(true);
  expect(writes[0].body).toEqual({
    name: "Festival",
    nominationPoints: 0,
    winnerPoints: 0,
    nomineeDate: "",
    winnerDate: "",
  });
});

it("groups nominations by giver in collapsed expandable lists", async () => {
  const user = userEvent.setup();
  renderAwards([
    {
      id: "one",
      movieId: "movie-1",
      awardId: "award-1",
      category: "Picture",
      nominee: "Producer",
      winner: true,
      points: 25,
    },
    {
      id: "two",
      movieId: "movie-2",
      awardId: "award-1",
      category: "Acting",
      nominee: "Actor",
      winner: false,
      points: 5,
    },
  ]);
  const summary = await screen.findByLabelText("Academy Awards nominations");
  expect(screen.getByText("2 nominations · 1 winner · 30 points")).toBeTruthy();
  expect((summary.closest("details") as HTMLDetailsElement).open).toBe(false);
  await user.click(summary);
  expect(
    screen.getAllByRole("button", { name: "Edit nomination" }),
  ).toHaveLength(2);
  await user.click(summary);
  expect((summary.closest("details") as HTMLDetailsElement).open).toBe(false);
});

it("reveals filters, combines them, and restores groups when cleared", async () => {
  const user = userEvent.setup();
  renderAwards(
    [
      {
        id: "one",
        movieId: "movie-1",
        awardId: "award-1",
        category: "Picture",
        nominee: "Producer",
        winner: true,
        points: 25,
      },
      {
        id: "two",
        movieId: "movie-2",
        awardId: "award-2",
        category: "Acting",
        nominee: "Actor",
        winner: false,
        points: 5,
      },
    ],
    false,
    [
      ...catalog,
      {
        id: "award-2",
        name: "Festival",
        nominationPoints: 5,
        winnerPoints: 20,
      },
    ],
  );
  await screen.findByLabelText("Academy Awards nominations");
  expect(screen.queryByRole("combobox", { name: "Award giver" })).toBeNull();
  const toggle = screen.getByRole("button", { name: "Filters" });
  await user.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Status" }),
    "winner",
  );
  expect(screen.queryByLabelText("Festival nominations")).toBeNull();
  expect(screen.getByText("1 of 2 nominations")).toBeTruthy();
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Manager" }),
    "Manager Two",
  );
  expect(screen.getByText("No nominations match these filters.")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Clear filters" }));
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Award giver" }),
    "award-2",
  );
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Movie" }),
    "movie-2",
  );
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Category" }),
    "Acting",
  );
  await user.type(screen.getByRole("searchbox", { name: "Search" }), "Actor");
  expect(screen.getByLabelText("Festival nominations")).toBeTruthy();
  expect(screen.queryByLabelText("Academy Awards nominations")).toBeNull();
  await user.click(toggle);
  expect(screen.queryByRole("combobox", { name: "Status" })).toBeNull();
  expect(screen.getByText("1 of 2 nominations")).toBeTruthy();
  await user.click(toggle);
  await user.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(screen.getByLabelText("Academy Awards nominations")).toBeTruthy();
  expect(screen.getByLabelText("Festival nominations")).toBeTruthy();
});

it("searches imported categories and saves category IDs with the correct points", async () => {
  const user = userEvent.setup();
  const awards = [
    {
      ...catalog[0],
      nominationPoints: 0,
      winnerPoints: 0,
      categories: [
        {
          id: "picture",
          name: "Best Picture",
          pointClass: "A",
          nominationPoints: 50,
          winnerPoints: 100,
        },
        {
          id: "sound",
          name: "Best Sound",
          pointClass: "C",
          nominationPoints: 15,
          winnerPoints: 50,
        },
      ],
    },
  ];
  const writes = renderAwards([], true, awards);
  await screen.findByText("No nominations recorded.");
  await user.click(screen.getByRole("button", { name: "Add nomination" }));
  await user.type(screen.getByRole("combobox", { name: "Movie" }), "Alpha");
  await user.click(screen.getByRole("option", { name: "Alpha · Manager One" }));
  await user.type(screen.getByRole("combobox", { name: "Award" }), "Acad");
  await user.click(screen.getByRole("option", { name: "Academy Awards" }));
  await user.type(
    screen.getByRole("combobox", { name: "Category" }),
    "Picture",
  );
  expect(screen.queryByRole("option", { name: "Best Sound" })).toBeNull();
  await user.click(screen.getByRole("option", { name: "Best Picture" }));
  expect(screen.getByText("50 points")).toBeTruthy();
  await user.click(screen.getByLabelText("Winner"));
  expect(screen.getByText("100 points")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0].body).toMatchObject({
    awardId: "award-1",
    categoryId: "picture",
    category: "Best Picture",
    winner: true,
  });
});

it("sets winner-only categories to the supported outcome", async () => {
  const user = userEvent.setup();
  const awards = [
    {
      ...catalog[0],
      categories: [
        {
          id: "film",
          name: "Best Film",
          pointClass: "A",
          nominationPoints: null,
          winnerPoints: 20,
        },
      ],
    },
  ];
  renderAwards([], true, awards);
  await screen.findByText("No nominations recorded.");
  await user.click(screen.getByRole("button", { name: "Add nomination" }));
  await user.type(screen.getByRole("combobox", { name: "Award" }), "Acad");
  await user.click(screen.getByRole("option", { name: "Academy Awards" }));
  await user.type(screen.getByRole("combobox", { name: "Category" }), "Film");
  await user.click(screen.getByRole("option", { name: "Best Film" }));
  const winner = screen.getByLabelText("Winner") as HTMLInputElement;
  expect(winner.checked).toBe(true);
  expect(winner.disabled).toBe(true);
  expect(screen.getByText("20 points")).toBeTruthy();
});

it("uses icon-only nomination actions and opens editable award settings", async () => {
  const user = userEvent.setup();
  const awards = [
    {
      ...catalog[0],
      categories: [
        {
          id: "picture",
          name: "Best Picture",
          pointClass: "A",
          nominationPoints: 50,
          winnerPoints: 100,
        },
      ],
    },
  ];
  const writes = renderAwards(
    [
      {
        id: "entry",
        movieId: "movie-1",
        awardId: "award-1",
        category: "Best Picture",
        categoryId: "picture",
        nominee: "",
        winner: false,
        points: 50,
      },
    ],
    true,
    awards,
  );
  const add = await screen.findByRole("button", { name: "Add nomination" });
  expect(add.textContent).toBe("");
  expect(add.querySelector("svg")).toBeTruthy();
  await user.click(await screen.findByLabelText("Academy Awards nominations"));
  const edit = screen.getByRole("button", { name: "Edit nomination" });
  expect(edit.textContent).toBe("");
  expect(edit.querySelector("svg")).toBeTruthy();
  const settings = screen.getByRole("button", { name: "Award settings" });
  expect(settings.closest("header")).toBe(add.closest("header"));
  await user.click(settings);
  expect(screen.getByText("2027 Awards Settings")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Add nomination" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Missing winners" })).toBeNull();
  await user.click(screen.getByLabelText("Academy Awards awards"));
  await user.click(screen.getByRole("button", { name: "Edit Best Picture" }));
  const dialog = screen.getByRole("dialog", { name: "Award settings" });
  await user.clear(within(dialog).getByLabelText("Award name"));
  await user.type(
    within(dialog).getByLabelText("Award name"),
    "Picture renamed",
  );
  await user.clear(within(dialog).getByLabelText("Winner points"));
  await user.type(within(dialog).getByLabelText("Winner points"), "125");
  await user.click(within(dialog).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0].path.endsWith("/award-categories/picture")).toBe(true);
  expect(writes[0].body).toEqual({
    awardId: "award-1",
    name: "Picture renamed",
    nominationPoints: 50,
    winnerPoints: 125,
    nomineeDate: "",
    winnerDate: "",
  });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await user.click(screen.getByRole("button", { name: "Back to awards" }));
  expect(screen.getByRole("button", { name: "Add nomination" })).toBeTruthy();
});

it("keeps editable settings unavailable to visitors", async () => {
  renderAwards([], false);
  await screen.findByText("No nominations recorded.");
  expect(screen.queryByRole("button", { name: "Award settings" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Add organization" })).toBeNull();
});

it("searches the movie picker by title without matching manager names", async () => {
  const user = userEvent.setup();
  renderAwards();
  await screen.findByText("No nominations recorded.");
  await user.click(screen.getByRole("button", { name: "Add nomination" }));
  const movie = screen.getByRole("combobox", { name: "Movie" });
  await user.type(movie, "Manager One");
  expect(
    screen.queryByRole("option", { name: "Alpha · Manager One" }),
  ).toBeNull();
  expect(screen.getByText("No matches")).toBeTruthy();
  await user.clear(movie);
  await user.type(movie, "alp");
  expect(
    screen.getByRole("option", { name: "Alpha · Manager One" }),
  ).toBeTruthy();
});

it("blocks an exact nomination duplicate while allowing a different nominee", async () => {
  const user = userEvent.setup();
  const writes = renderAwards([
    {
      id: "existing",
      movieId: "movie-1",
      awardId: "award-1",
      category: "Acting",
      nominee: "Actor One",
      winner: false,
      points: 5,
    },
  ]);
  await screen.findByLabelText("Academy Awards nominations");
  await user.click(screen.getByRole("button", { name: "Add nomination" }));
  await user.type(screen.getByRole("combobox", { name: "Movie" }), "Alpha");
  await user.click(screen.getByRole("option", { name: "Alpha · Manager One" }));
  await user.type(screen.getByRole("combobox", { name: "Award" }), "Acad");
  await user.click(screen.getByRole("option", { name: "Academy Awards" }));
  await user.type(screen.getByRole("textbox", { name: "Category" }), "Acting");
  await user.type(screen.getByLabelText("Nominee"), " actor   ONE ");
  await user.click(screen.getByLabelText("Winner"));
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("alert")).toHaveProperty(
    "textContent",
    expect.stringContaining("already exists"),
  );
  expect(writes).toHaveLength(0);
  await user.clear(screen.getByLabelText("Nominee"));
  await user.type(screen.getByLabelText("Nominee"), "Actor Two");
  await user.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(writes).toHaveLength(1));
});

it("adds manual announcement dates and persists admin completion checkboxes", async () => {
  const user = userEvent.setup();
  const writes = renderAwards();
  await screen.findByText("No nominations recorded.");
  const list = screen.getByRole("button", { name: "Announcement dates" });
  await user.click(list);
  expect(list.getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByText("No announcement dates have been set.")).toBeTruthy();
  await user.click(
    screen.getByRole("button", { name: "Add announcement date" }),
  );
  const dialog = screen.getByRole("dialog", { name: "Announcement date" });
  await user.selectOptions(
    within(dialog).getByRole("combobox", { name: "Organization" }),
    "award-1",
  );
  await user.selectOptions(
    within(dialog).getByRole("combobox", { name: "Announcement type" }),
    "winner",
  );
  await user.type(
    within(dialog).getByLabelText("Announcement date"),
    "2028-01-10",
  );
  await user.click(within(dialog).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(writes[0].path.endsWith("/seasons/2027/award-events")).toBe(true);
  expect(writes[0].body).toMatchObject({
    awardId: "award-1",
    eventType: "winner",
    eventDate: "2028-01-10",
    completed: false,
  });
  const entered = await screen.findByRole("checkbox", {
    name: "Academy Awards winner announcement entered",
  });
  await user.click(entered);
  await waitFor(() => expect(writes).toHaveLength(2));
  expect(writes[1].body).toEqual({ completed: true });
  await waitFor(() =>
    expect(
      screen.queryByRole("checkbox", {
        name: "Academy Awards winner announcement entered",
      }),
    ).toBeNull(),
  );
  await user.click(screen.getByRole("button", { name: "Filters" }));
  const showCompleted = screen.getByRole("checkbox", {
    name: "Show completed",
  });
  expect((showCompleted as HTMLInputElement).checked).toBe(false);
  await user.click(showCompleted);
  expect(
    (
      (await screen.findByRole("checkbox", {
        name: "Academy Awards winner announcement entered",
      })) as HTMLInputElement
    ).checked,
  ).toBe(true);
  await user.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(
    screen.queryByRole("checkbox", {
      name: "Academy Awards winner announcement entered",
    }),
  ).toBeNull();
  expect((showCompleted as HTMLInputElement).checked).toBe(false);
});

it("keeps date-list filters behind the filter button when switching views", async () => {
  const user = userEvent.setup();
  renderAwards();
  await screen.findByText("No nominations recorded.");
  await user.click(screen.getByRole("button", { name: "Filters" }));
  expect(screen.getByRole("group", { name: "Award filters" })).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Announcement dates" }));
  expect(screen.queryByRole("group", { name: "Award filters" })).toBeNull();
  expect(
    screen
      .getByRole("button", { name: "Filters" })
      .getAttribute("aria-expanded"),
  ).toBe("false");
  await user.click(screen.getByRole("button", { name: "Filters" }));
  expect(
    screen.getByRole("combobox", { name: "Announcement type" }),
  ).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Filters" }));
  expect(
    screen.queryByRole("combobox", { name: "Announcement type" }),
  ).toBeNull();
});

it("adds awards from the separate undrafted panel and refreshes comparison scores", async () => {
  const user = userEvent.setup();
  const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries");
  const writes = renderAwards([], true, catalog, [], true);
  await user.click(
    await screen.findByRole("button", { name: "Add nomination" }),
  );
  expect(screen.queryByRole("button", { name: "Award settings" })).toBeNull();
  expect(
    screen.queryByRole("button", { name: "Announcement dates" }),
  ).toBeNull();
  expect(
    vi
      .mocked(fetch)
      .mock.calls.some(([url]) => String(url).includes("awards?undrafted=1")),
  ).toBe(true);
  await user.type(screen.getByRole("combobox", { name: "Movie" }), "Comp");
  await user.click(
    screen.getByRole("option", { name: "Comparison Film · Undrafted" }),
  );
  await user.type(screen.getByRole("combobox", { name: "Award" }), "Acad");
  await user.click(screen.getByRole("option", { name: "Academy Awards" }));
  await user.type(screen.getByRole("textbox", { name: "Category" }), "Picture");
  await user.click(screen.getByLabelText("Winner"));
  await user.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0].body.movieId).toBe("comparison");
  expect(writes[0].body.winner).toBe(true);
  await waitFor(() =>
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ["fantasy-office-undrafted", 2027],
    }),
  );
});
it("keeps comparison award editing disabled until the backend supports isolated lists", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(
      JSON.stringify({ ok: true, catalog, entries: [], events: [] }),
    ),
  );
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <FantasyOfficeAwards year={2026} movies={movies} canEdit undrafted />
    </QueryClientProvider>,
  );
  await screen.findByText("Undrafted awards are not available yet.");
  expect(
    (
      screen.getByRole("button", {
        name: "Add nomination",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
});

it("finds Josephine from the year-scoped undrafted list in the regular nomination dialog", async () => {
  const user = userEvent.setup();
  const writes = renderAwards(
    [],
    true,
    catalog,
    [],
    false,
    [
      {
        id: "josephine-2026",
        movie: "Josephine",
        manager: "",
        undrafted: true,
      },
    ],
    2026,
  );
  await user.click(
    await screen.findByRole("button", { name: "Add nomination" }),
  );
  await user.type(screen.getByRole("combobox", { name: "Movie" }), "josephine");
  await user.click(
    await screen.findByRole("option", { name: "Josephine · Undrafted" }),
  );
  await user.type(screen.getByRole("combobox", { name: "Award" }), "Acad");
  await user.click(screen.getByRole("option", { name: "Academy Awards" }));
  await user.type(screen.getByRole("textbox", { name: "Category" }), "Picture");
  await user.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0].body.movieId).toBe("josephine-2026");
  expect(
    vi
      .mocked(fetch)
      .mock.calls.some(([url]) =>
        String(url).endsWith("/api/seasons/2026/undrafted-movies"),
      ),
  ).toBe(true);
  expect(
    await screen.findByText("Award saved for Josephine · Undrafted."),
  ).toBeTruthy();
});
it("refreshes comparison choices when the nomination dialog is reopened", async () => {
  const user = userEvent.setup();
  const additions: {
    id: string;
    movie: string;
    manager: string;
    undrafted?: boolean;
  }[] = [];
  renderAwards([], true, catalog, [], false, additions, 2026);
  await user.click(
    await screen.findByRole("button", { name: "Add nomination" }),
  );
  await user.type(screen.getByRole("combobox", { name: "Movie" }), "Josephine");
  await screen.findByText("No matches");
  await user.click(screen.getByRole("button", { name: "Close Nomination" }));
  additions.push({
    id: "josephine",
    movie: "Josephine",
    manager: "",
    undrafted: true,
  });
  await user.click(screen.getByRole("button", { name: "Add nomination" }));
  await user.type(screen.getByRole("combobox", { name: "Movie" }), "Josephine");
  expect(
    await screen.findByRole("option", { name: "Josephine · Undrafted" }),
  ).toBeTruthy();
});
it("reports undrafted lookup failures instead of claiming no movie matches", async () => {
  const user = userEvent.setup();
  let attempts = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    if (String(url).includes("/undrafted-movies")) {
      attempts++;
      return new Response(
        JSON.stringify(
          attempts === 1
            ? { ok: false, error: "Unavailable" }
            : {
                ok: true,
                movies: [{ id: "j", movie: "Josephine", manager: "" }],
              },
        ),
        { status: attempts === 1 ? 503 : 200 },
      );
    }
    return new Response(
      JSON.stringify({ ok: true, catalog, entries: [], events: [] }),
    );
  });
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <FantasyOfficeAwards year={2026} movies={movies} canEdit />
    </QueryClientProvider>,
  );
  await user.click(
    await screen.findByRole("button", { name: "Add nomination" }),
  );
  await user.type(screen.getByRole("combobox", { name: "Movie" }), "Josephine");
  expect(
    await screen.findByText("Undrafted movies could not be loaded."),
  ).toBeTruthy();
  expect(screen.queryByText("No matches")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Retry" }));
  expect(
    await screen.findByRole("option", { name: "Josephine · Undrafted" }),
  ).toBeTruthy();
});

it("includes both undrafted nominations beside drafted awards only when the filter toggle is on", async () => {
  const user = userEvent.setup();
  const drafted = {
    id: "d",
    movieId: "movie-1",
    awardId: "award-1",
    category: "Picture",
    nominee: "",
    winner: false,
    points: 5,
  };
  const comparisons = [
    {
      id: "u1",
      movieId: "j",
      awardId: "award-1",
      category: "Picture",
      nominee: "",
      winner: true,
      points: 25,
    },
    {
      id: "u2",
      movieId: "q",
      awardId: "award-1",
      category: "Acting",
      nominee: "Actor",
      winner: false,
      points: 5,
    },
  ];
  renderAwards(
    [drafted],
    false,
    catalog,
    [],
    false,
    [
      { id: "j", movie: "Josephine", manager: "", undrafted: true },
      { id: "q", movie: "Undrafted Two", manager: "", undrafted: true },
    ],
    2026,
    comparisons,
  );
  await user.click(await screen.findByLabelText("Academy Awards nominations"));
  expect(screen.getByText("Alpha")).toBeTruthy();
  expect(screen.queryByText("Josephine")).toBeNull();
  expect(
    vi
      .mocked(fetch)
      .mock.calls.some(([url]) => String(url).includes("undrafted-movies")),
  ).toBe(false);
  await user.click(screen.getByRole("button", { name: "Filters" }));
  const toggle = screen.getByRole("switch", { name: "Undrafted movies" });
  expect((toggle as HTMLInputElement).checked).toBe(false);
  await user.click(toggle);
  expect(await screen.findByText("Josephine")).toBeTruthy();
  expect(screen.getByText("Undrafted Two")).toBeTruthy();
  expect(screen.getByText("Alpha")).toBeTruthy();
  expect(screen.getByText(/3 nominations · 1 winner · 35 points/)).toBeTruthy();
  expect(screen.getAllByText("Undrafted")).toHaveLength(2);
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Movie" }),
    "j",
  );
  expect(
    screen.queryByText("Undrafted Two", { selector: "strong" }),
  ).toBeNull();
  expect(screen.getByText("Josephine", { selector: "strong" })).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Clear filters" }));
  expect((toggle as HTMLInputElement).checked).toBe(false);
  expect(screen.queryByText("Josephine", { selector: "strong" })).toBeNull();
  expect(screen.getByText("Alpha")).toBeTruthy();
});
it("keeps drafted awards visible and offers retry when the undrafted awards lookup fails", async () => {
  const user = userEvent.setup();
  let attempts = 0;
  const official = {
    id: "d",
    movieId: "movie-1",
    awardId: "award-1",
    category: "Picture",
    nominee: "",
    winner: false,
    points: 5,
  };
  const comparison = {
    id: "j-entry",
    movieId: "j",
    awardId: "award-1",
    category: "Picture",
    nominee: "",
    winner: false,
    points: 5,
  };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    if (String(url).includes("/undrafted-movies"))
      return new Response(
        JSON.stringify({
          ok: true,
          movies: [
            { id: "j", movie: "Josephine", manager: "", undrafted: true },
          ],
        }),
      );
    if (String(url).includes("awards?undrafted=1")) {
      attempts++;
      return new Response(
        JSON.stringify(
          attempts === 1
            ? { ok: false, error: "Unavailable" }
            : { ok: true, scope: "undrafted", catalog, entries: [comparison] },
        ),
        { status: attempts === 1 ? 503 : 200 },
      );
    }
    return new Response(
      JSON.stringify({
        ok: true,
        scope: "drafted",
        catalog,
        entries: [official],
      }),
    );
  });
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <FantasyOfficeAwards year={2026} movies={movies} />
    </QueryClientProvider>,
  );
  await user.click(await screen.findByLabelText("Academy Awards nominations"));
  await user.click(screen.getByRole("button", { name: "Filters" }));
  await user.click(screen.getByRole("switch", { name: "Undrafted movies" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.getByText("Alpha", { selector: "strong" })).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Retry" }));
  expect(
    await screen.findByText("Josephine", { selector: "strong" }),
  ).toBeTruthy();
  expect(screen.getByText("Alpha", { selector: "strong" })).toBeTruthy();
});

it("adds several nominations while keeping the award and category and clearing nominee-specific fields", async () => {
  const user = userEvent.setup();
  const batchCatalog = [
    {
      ...catalog[0],
      categories: [
        {
          id: "picture",
          name: "Best Picture",
          nominationPoints: 5,
          winnerPoints: 25,
        },
      ],
    },
  ];
  const writes = renderAwards([], true, batchCatalog);
  await user.click(
    await screen.findByRole("button", { name: "Add nomination" }),
  );
  await user.click(screen.getByRole("combobox", { name: "Award" }));
  await user.click(screen.getByRole("option", { name: "Academy Awards" }));
  await user.click(screen.getByRole("combobox", { name: "Category" }));
  await user.click(screen.getByRole("option", { name: "Best Picture" }));
  await user.click(screen.getByRole("combobox", { name: "Movie" }));
  await user.click(screen.getByRole("option", { name: "Alpha · Manager One" }));
  await user.type(
    screen.getByLabelText("Nominee", { exact: true }),
    "Producer One",
  );
  await user.click(screen.getByLabelText("Winner"));
  await user.click(
    screen.getByRole("button", { name: "Save and add another" }),
  );
  await screen.findByText("Saved nomination for Alpha.");
  expect(
    (screen.getByRole("combobox", { name: "Award" }) as HTMLInputElement).value,
  ).toBe("Academy Awards");
  expect(
    (screen.getByRole("combobox", { name: "Category" }) as HTMLInputElement)
      .value,
  ).toBe("Best Picture");
  expect(
    (screen.getByRole("combobox", { name: "Movie" }) as HTMLInputElement).value,
  ).toBe("");
  expect(
    (screen.getByLabelText("Nominee", { exact: true }) as HTMLInputElement)
      .value,
  ).toBe("");
  expect((screen.getByLabelText("Winner") as HTMLInputElement).checked).toBe(
    false,
  );
  await user.click(screen.getByRole("combobox", { name: "Movie" }));
  await user.click(screen.getByRole("option", { name: "Beta · Manager Two" }));
  await user.click(screen.getByRole("button", { name: /^Save$/ }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await user.click(screen.getByRole("button", { name: "Add nomination" }));
  expect(
    (screen.getByRole("combobox", { name: "Award" }) as HTMLInputElement).value,
  ).toBe("Academy Awards");
  expect(
    (screen.getByRole("combobox", { name: "Category" }) as HTMLInputElement)
      .value,
  ).toBe("Best Picture");
  expect(
    writes.map(({ body }) => [
      body.movieId,
      body.awardId,
      body.categoryId,
      body.winner,
    ]),
  ).toEqual([
    ["movie-1", "award-1", "picture", true],
    ["movie-2", "award-1", "picture", false],
  ]);
});

it("keeps all inputs on a failed add-another save so it can be retried", async () => {
  const user = userEvent.setup();
  renderAwards();
  const original = vi.mocked(globalThis.fetch).getMockImplementation()!;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, options) =>
    options?.method === "POST"
      ? new Response(JSON.stringify({ error: "Save unavailable" }), {
          status: 503,
        })
      : original(url, options),
  );
  await user.click(
    await screen.findByRole("button", { name: "Add nomination" }),
  );
  await user.click(screen.getByRole("combobox", { name: "Movie" }));
  await user.click(screen.getByRole("option", { name: "Alpha · Manager One" }));
  await user.click(screen.getByRole("combobox", { name: "Award" }));
  await user.click(screen.getByRole("option", { name: "Academy Awards" }));
  await user.type(screen.getByRole("textbox", { name: "Category" }), "Acting");
  await user.type(
    screen.getByLabelText("Nominee", { exact: true }),
    "Actor One",
  );
  await user.click(
    screen.getByRole("button", { name: "Save and add another" }),
  );
  await screen.findByRole("alert");
  expect(
    (screen.getByRole("combobox", { name: "Movie" }) as HTMLInputElement).value,
  ).toBe("Alpha · Manager One");
  expect(
    (screen.getByLabelText("Nominee", { exact: true }) as HTMLInputElement)
      .value,
  ).toBe("Actor One");
  expect(screen.queryByText("Saved nomination for Alpha.")).toBeNull();
});

it("opens a missing-winner checklist with drafted and undrafted records and prefills winner entry", async () => {
  const user = userEvent.setup();
  const awards = [
    {
      ...catalog[0],
      categories: [
        {
          id: "picture",
          name: "Picture",
          nominationPoints: 5,
          winnerPoints: 25,
        },
        { id: "acting", name: "Acting", nominationPoints: 5, winnerPoints: 25 },
        {
          id: "empty",
          name: "No nominees yet",
          nominationPoints: 5,
          winnerPoints: 25,
        },
      ],
    },
  ];
  const draftEntry = {
    id: "d",
    movieId: "movie-1",
    awardId: "award-1",
    categoryId: "picture",
    category: "Picture",
    nominee: "Producer",
    winner: false,
    points: 5,
  };
  const writes = renderAwards(
    [draftEntry],
    true,
    awards,
    [],
    false,
    [{ id: "u", movie: "Josephine", manager: "", undrafted: true }],
    2027,
    [
      {
        ...draftEntry,
        id: "u-win",
        movieId: "u",
        categoryId: "acting",
        category: "Acting",
        winner: true,
      },
    ],
  );
  await user.click(
    await screen.findByRole("button", { name: "Missing winners" }),
  );
  await screen.findByRole("region", { name: "Winner checklist" });
  await user.click(screen.getByLabelText("Academy Awards missing winners"));
  expect(screen.queryByRole("heading", { name: "Acting" })).toBeNull();
  expect(screen.getByRole("heading", { name: "No nominees yet" })).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Mark winner" }));
  expect((screen.getByLabelText("Winner") as HTMLInputElement).checked).toBe(
    true,
  );
  expect(
    (screen.getByRole("combobox", { name: "Movie" }) as HTMLInputElement).value,
  ).toBe("Alpha · Manager One");
  await user.click(screen.getByRole("button", { name: /^Save$/ }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(writes[0].method).toBe("PUT");
  expect(writes[0].body).toMatchObject({
    movieId: "movie-1",
    categoryId: "picture",
    nominee: "Producer",
    winner: true,
  });
  await user.click(screen.getAllByRole("button", { name: "Add winner" })[0]);
  expect((screen.getByLabelText("Winner") as HTMLInputElement).checked).toBe(
    true,
  );
  expect(
    (screen.getByRole("combobox", { name: "Award" }) as HTMLInputElement).value,
  ).toBe("Academy Awards");
  expect(
    (screen.getByRole("combobox", { name: "Category" }) as HTMLInputElement)
      .value,
  ).toBe("No nominees yet");
});

it("does not guess missing winners when comparison awards fail and offers retry", async () => {
  const user = userEvent.setup();
  renderAwards();
  const original = vi.mocked(globalThis.fetch).getMockImplementation()!;
  let fail = true;
  vi.mocked(globalThis.fetch).mockImplementation(async (url, options) =>
    fail && String(url).includes("awards?undrafted=1")
      ? new Response(JSON.stringify({ error: "Unavailable" }), { status: 503 })
      : original(url, options),
  );
  await user.click(
    await screen.findByRole("button", { name: "Missing winners" }),
  );
  await screen.findByText(
    "The winner checklist could not load all movie records.",
  );
  expect(screen.queryByRole("region", { name: "Winner checklist" })).toBeNull();
  fail = false;
  await user.click(screen.getByRole("button", { name: "Retry checklist" }));
  await screen.findByRole("region", { name: "Winner checklist" });
});

it("requires confirmation to delete a category and uses the year-scoped category endpoint", async () => {
  const user = userEvent.setup();
  const awards = [
    {
      ...catalog[0],
      categories: [
        {
          id: "picture",
          name: "Best Picture",
          nominationPoints: 5,
          winnerPoints: 25,
        },
      ],
    },
  ];
  const writes = renderAwards([], true, awards);
  await user.click(
    await screen.findByRole("button", { name: "Award settings" }),
  );
  await user.click(screen.getByLabelText("Academy Awards awards"));
  await user.click(screen.getByRole("button", { name: "Edit Best Picture" }));
  await user.click(screen.getByRole("button", { name: "Delete category" }));
  expect(writes).toHaveLength(0);
  expect(
    screen.getByText(/Delete this category and its announcement dates/),
  ).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Confirm delete" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({ method: "DELETE" });
  expect(writes[0].path).toContain(
    "/admin/seasons/2027/award-categories/picture",
  );
});

it("preserves the category editor and displays the reason when deletion is blocked", async () => {
  const user = userEvent.setup();
  const awards = [
    {
      ...catalog[0],
      categories: [
        {
          id: "picture",
          name: "Best Picture",
          nominationPoints: 5,
          winnerPoints: 25,
        },
      ],
    },
  ];
  renderAwards([], true, awards);
  const original = vi.mocked(globalThis.fetch).getMockImplementation()!;
  vi.mocked(globalThis.fetch).mockImplementation(async (url, options) =>
    options?.method === "DELETE"
      ? new Response(
          JSON.stringify({
            error:
              "This category has nominations. Remove its nominations first.",
          }),
          { status: 409 },
        )
      : original(url, options),
  );
  await user.click(
    await screen.findByRole("button", { name: "Award settings" }),
  );
  await user.click(screen.getByLabelText("Academy Awards awards"));
  await user.click(screen.getByRole("button", { name: "Edit Best Picture" }));
  await user.click(screen.getByRole("button", { name: "Delete category" }));
  await user.click(screen.getByRole("button", { name: "Confirm delete" }));
  expect(await screen.findByRole("alert")).toHaveProperty(
    "textContent",
    "This category has nominations. Remove its nominations first.",
  );
  expect(screen.getByRole("dialog", { name: "Award settings" })).toBeTruthy();
});
