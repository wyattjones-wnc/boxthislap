import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as Tooltip from "@radix-ui/react-tooltip";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  FootyPage,
  ManagerHubPage,
  NextPage,
  RankingsPage,
  TodoPage,
  WantPage,
} from "./OperationalPages";
import {
  FootyCustomSchedulePage,
  FootyTeamPage,
} from "./FootyOperationalPages";

afterEach(() => {
  cleanup();
  delete window.__boxThisLapNextListView;
  delete window.__boxThisLapSetNextListView;
  delete window.__boxThisLapTodoListView;
  delete window.__boxThisLapWantListView;
  delete window.__boxThisLapRankingListViews;
});

function renderWithTooltips(
  component: React.ReactNode,
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  return render(
    <QueryClientProvider client={client}>
      <Tooltip.Provider>{component}</Tooltip.Provider>
    </QueryClientProvider>,
  );
}

describe("operational React pages", () => {
  it("places Next filters before the floating Search field", () => {
    renderWithTooltips(<NextPage />);
    const filters = document.querySelector("#next-filters");
    const search = screen.getByRole("searchbox", { name: "Search" });
    expect(filters?.compareDocumentPosition(search)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(search.closest("[data-floating-field]")).not.toBeNull();
    expect(document.querySelector(".toggle-state")).toBeNull();
  });

  it("places Daily Workouts first in the Manager Hub actions", () => {
    renderWithTooltips(<ManagerHubPage />);
    const actions = document.querySelector(".manager-hub-actions");
    expect(actions?.firstElementChild?.getAttribute("aria-label")).toBe(
      "Open Daily Workouts",
    );
    expect(actions?.firstElementChild?.getAttribute("href")).toBe("#workouts");
  });

  it("keeps the Ranking heading actions grouped for consistent sizing", () => {
    renderWithTooltips(<RankingsPage />);

    const compareButton = screen.getByRole("button", { name: "Compare" });
    const filterButton = screen.getByRole("button", { name: "Show filters" });
    const actions = compareButton.closest(".heading-actions");

    expect(compareButton.classList.contains("ranking-compare-button")).toBe(
      true,
    );
    expect(actions?.contains(filterButton)).toBe(true);
  });

  it("renders live Next view updates from the transition data bridge", async () => {
    renderWithTooltips(<NextPage />);

    window.dispatchEvent(
      new CustomEvent("boxthislap:next-list", {
        detail: {
          activeItemId: "",
          editMode: false,
          emptyLabel: "No upcoming Next items found.",
          items: [
            {
              completed: false,
              dateLabel: "Jan 2, 2099",
              id: "next-1",
              imageUrl: "https://example.com/next.jpg",
              imagePositionX: 20,
              imagePositionY: 80,
              isPast: false,
              passed: false,
              thing: "React-owned Next card",
              timeLabel: "8:00 PM EST",
            },
          ],
          previousItems: [],
        },
      }),
    );

    expect(await screen.findByText("React-owned Next card")).not.toBeNull();
    expect(screen.getByText("Jan 2, 2099")).not.toBeNull();
    expect(
      document.querySelector<HTMLImageElement>("[data-next-card-image]")?.style
        .objectPosition,
    ).toBe("20% 80%");
  });

  it("uses accessible Lucide actions for the Footy surface", () => {
    renderWithTooltips(<FootyPage />);

    expect(
      screen.getByRole("link", { name: "Create a custom Footy schedule" }),
    ).not.toBeNull();
    expect(screen.getByRole("button", { name: "Show filters" })).not.toBeNull();
    const kitSelect =
      document.querySelector<HTMLSelectElement>("#footy-note-kit");
    expect(kitSelect?.closest("label")?.textContent).toContain(
      "Followed Team Kit",
    );
    expect(
      Array.from(kitSelect?.options || []).map((option) => option.textContent),
    ).toEqual(["Not set", "Home", "Away", "Third"]);
  });

  it("keeps Custom Schedule navigation and filters clear", () => {
    renderWithTooltips(<FootyCustomSchedulePage />);

    expect(screen.getByRole("link", { name: "Footy" })).not.toBeNull();
    expect(screen.queryByText(/last only while this page is open/i)).toBeNull();
    expect(
      screen.queryByRole("button", { name: /custom schedule filters/i }),
    ).toBeNull();
    expect(document.querySelector("#footy-custom-filters")).not.toBeNull();
  });

  it("uses the icon library for the Footy team back link", () => {
    renderWithTooltips(<FootyTeamPage />);

    const backLink = screen.getByRole("link", { name: "Footy" });
    expect(backLink.querySelector(".lucide-chevron-left")).not.toBeNull();
  });

  it("renders To Do and Want list updates as React cards", async () => {
    renderWithTooltips(
      <>
        <TodoPage />
        <WantPage />
      </>,
    );

    expect(
      screen
        .getByRole("button", { name: "Show Want filters" })
        .parentElement?.classList.contains("heading-actions"),
    ).toBe(true);

    window.dispatchEvent(
      new CustomEvent("boxthislap:todo-list", {
        detail: {
          emptyLabel: "No To Do items.",
          items: [
            {
              children: [],
              deleted: false,
              draggable: true,
              expanded: false,
              guideLinks: [],
              hourLabel: "2 hours",
              id: "todo-1",
              meta: ["Games"],
              name: "React To Do card",
              orderLabel: "1",
              started: true,
              statusChips: [],
            },
            {
              children: [],
              deleted: false,
              draggable: true,
              expanded: false,
              guideLinks: [],
              hourLabel: "4 hours",
              id: "todo-2",
              meta: ["Movies"],
              name: "Second React To Do card",
              orderLabel: "2",
              started: false,
              statusChips: [],
            },
          ],
        },
      }),
    );
    window.dispatchEvent(
      new CustomEvent("boxthislap:want-list", {
        detail: {
          emptyLabel: "No Want items.",
          items: [
            {
              archived: false,
              completed: false,
              deleted: false,
              draggable: true,
              expanded: false,
              id: "want-1",
              imageUrl: "https://example.com/want.jpg",
              meta: ["Games"],
              name: "React Want card",
              orderLabel: "1",
              priceLabel: "$20.00",
            },
          ],
        },
      }),
    );

    expect(await screen.findByText("React To Do card")).not.toBeNull();
    expect(await screen.findByText("React Want card")).not.toBeNull();
    expect(
      document.querySelector<HTMLImageElement>("[data-want-id] img")?.src,
    ).toBe("https://example.com/want.jpg");
    expect(
      screen.getByRole("button", { name: "Edit React To Do card" }),
    ).not.toBeNull();
    expect(
      screen.getByRole("button", { name: "Edit React Want card" }),
    ).not.toBeNull();

    const reordered = new Promise<CustomEvent<{ itemIds: string[] }>>(
      (resolve) =>
        window.addEventListener(
          "boxthislap:todo-reorder",
          (event) => resolve(event as CustomEvent<{ itemIds: string[] }>),
          { once: true },
        ),
    );
    fireEvent.keyDown(
      screen.getByRole("button", { name: "Reorder React To Do card" }),
      { key: "ArrowDown" },
    );
    expect((await reordered).detail.itemIds).toEqual(["todo-2", "todo-1"]);
    expect(
      screen
        .getAllByRole("heading", { level: 2 })
        .map((heading) => heading.textContent),
    ).toEqual([
      "Second React To Do card",
      "React To Do card",
      "React Want card",
    ]);
  });

  it("renders ranking bridge updates with React actions", async () => {
    renderWithTooltips(<RankingsPage />);
    expect(screen.getByRole("tab", { name: "TV" })).not.toBeNull();
    expect(screen.queryByRole("tab", { name: "Tv" })).toBeNull();
    window.dispatchEvent(
      new CustomEvent("boxthislap:ranking-list:games", {
        detail: {
          canAdd: true,
          emptyLabel: "No game rankings.",
          itemLabel: "game",
          loading: false,
          messages: [],
          rows: [
            {
              archived: false,
              canEdit: true,
              canArchive: true,
              draggable: true,
              guideLinks: [],
              id: "game-1",
              meta: ["2026"],
              movement: "+1",
              name: "React ranking card",
              rankLabel: "1",
            },
          ],
        },
      }),
    );

    expect(await screen.findByText("React ranking card")).not.toBeNull();
    expect(screen.getByText("+1")).not.toBeNull();
    expect(
      screen.queryByRole("button", { name: "Exclude React ranking card" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Edit React ranking card" }),
    ).not.toBeNull();
    expect(
      screen.getByRole("button", { name: "Archive React ranking card" }),
    ).not.toBeNull();
    expect(screen.queryByText("Exclude", { selector: "button" })).toBeNull();
  });

  it("offers manager archive and restore actions for the shared MCU catalog", async () => {
    renderWithTooltips(<RankingsPage />);
    const row = {
      archived: false,
      canEdit: false,
      canArchive: true,
      draggable: false,
      guideLinks: [],
      id: "mcu-1",
      meta: [],
      movement: "",
      name: "Shared MCU movie",
      rankLabel: "1",
    };
    const update = (archived: boolean) =>
      window.dispatchEvent(
        new CustomEvent("boxthislap:ranking-list:mcu", {
          detail: {
            canAdd: false,
            emptyLabel: "No MCU rankings.",
            itemLabel: "MCU",
            loading: false,
            messages: [],
            rows: [{ ...row, archived }],
          },
        }),
      );

    update(false);
    expect(
      await screen.findByRole("button", { name: "Archive Shared MCU movie" }),
    ).not.toBeNull();
    expect(
      screen.queryByRole("button", { name: "Edit Shared MCU movie" }),
    ).toBeNull();

    update(true);
    const restore = await screen.findByRole("button", {
      name: "Restore Shared MCU movie",
    });
    expect(restore.getAttribute("data-ranking-archive")).toBe("mcu-1");
    expect(
      restore.closest("[data-ranking-kind]")?.getAttribute("data-ranking-kind"),
    ).toBe("mcu");
    expect(screen.getByText("Archived", { selector: "small" })).not.toBeNull();
    expect(document.querySelector("#ranking-show-excluded-toggle")).toBeNull();
    expect(
      document
        .querySelector("#ranking-show-archived-toggle")
        ?.getAttribute("role"),
    ).toBe("switch");
  });
});
// @vitest-environment jsdom

it("links ranked games to public photo collections by title rather than manager-local IDs", () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(["photomode", "public", "games"], {
    games: [{ id: "saved-rdr2", name: "Red Dead Redemption II" }],
  });
  const row = {
    archived: false,
    canEdit: false,
    canArchive: false,
    draggable: false,
    guideLinks: [],
    id: "same-id",
    meta: [],
    movement: "",
    name: "  RED DEAD  REDEMPTION II ",
    rankLabel: "1",
  };
  const list = {
    canAdd: false,
    emptyLabel: "",
    itemLabel: "game",
    loading: false,
    messages: [],
    rows: [row, { ...row, id: "other", name: "Red Dead Redemption" }],
  };
  window.__boxThisLapRankingListViews = {
    games: list,
    movies: { ...list, rows: [{ ...row, name: "Red Dead Redemption II" }] },
  };
  renderWithTooltips(<RankingsPage />, client);
  const links = screen.getAllByRole("link", { name: /Photos for/ });
  expect(links).toHaveLength(1);
  expect(links[0].getAttribute("href")).toBe("#photomode?game=saved-rdr2");
});
