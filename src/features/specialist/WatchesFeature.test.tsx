// @vitest-environment jsdom
import {
  decodeSeenBits,
  isWatchSeen,
  mergeSeenBits,
} from "../../../modules/watchSeen.mjs";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import * as Tooltip from "@radix-ui/react-tooltip";
import { WatchesFeature } from "./WatchesFeature";
vi.mock("../../app/providers", () => ({
  useAppState: () => ({ session: { managerId: "6", isAdmin: true } }),
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it("shows source images and prices, creates labels, and applies multiple labels", async () => {
  window.boxThisLapGetManagerAccessToken = async () => "token";
  const entries: { labelId: string; watchId: string }[] = [];
  const labels = [
    { id: "a", name: "Favorites" },
    { id: "b", name: "Gift ideas" },
  ];
  const fetcher = vi.fn(async (input: string, init?: RequestInit) => {
    if (input.endsWith("data/watches.json"))
      return Response.json({
        count: 1,
        updatedAt: "2026-01-01",
        items: [
          {
            id: "watch",
            sequence: 1,
            brand: "Example",
            name: "Automatic",
            reference: "123",
            image: "https://cdn.thewatchpages.com/watch.jpg",
            url: "https://www.thewatchpages.com/watches/example",
            price: 1234,
          },
        ],
      });
    if (input.endsWith("/seen"))
      return Response.json({ ok: true, bits: "", revision: 0 });
    if (init?.method === "POST") labels.push({ id: "c", name: "Future" });
    if (init?.method === "PUT")
      entries.push({
        labelId: input.includes("/a/") ? "a" : "b",
        watchId: "watch",
      });
    return Response.json({ ok: true, labels, entries });
  });
  vi.stubGlobal("fetch", fetcher);
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <Tooltip.Provider>
        <WatchesFeature />
      </Tooltip.Provider>
    </QueryClientProvider>,
  );
  expect(await screen.findByText("Example Automatic")).toBeTruthy();
  expect(screen.getByText("$1,234")).toBeTruthy();
  expect(
    screen
      .getByRole("link", { name: "Example Automatic" })
      .getAttribute("href"),
  ).toContain("/watches/example");
  fireEvent.click(screen.getByRole("button", { name: "Filter watches" }));
  fireEvent.click(screen.getByText("Labels (0)"));
  fireEvent.change(screen.getByLabelText("New label"), {
    target: { value: "Future" },
  });
  fireEvent.click(screen.getByText("Create label"));
  await screen.findByRole("checkbox", { name: "Future" });
  fireEvent.click(screen.getByRole("checkbox", { name: "Favorites" }));
  await waitFor(() =>
    expect(
      (screen.getByRole("checkbox", { name: "Favorites" }) as HTMLInputElement)
        .checked,
    ).toBe(true),
  );
  fireEvent.click(screen.getByRole("checkbox", { name: "Gift ideas" }));
  await waitFor(() =>
    expect(
      (screen.getByRole("checkbox", { name: "Gift ideas" }) as HTMLInputElement)
        .checked,
    ).toBe(true),
  );
  expect(entries).toHaveLength(2);
});

it("confirms seen-through across pages and restores saved seen views", async () => {
  window.boxThisLapGetManagerAccessToken = async () => "token";
  let bits = "",
    writes = 0;
  const items = Array.from({ length: 52 }, (_, i) => ({
    id: `watch${i}`,
    sequence: 52 - i,
    brand: "Example",
    name: `Model ${i + 1}`,
    reference: "",
    image: null,
    url: `https://www.thewatchpages.com/watches/watch${i}`,
    price: 100,
  }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      if (input.endsWith("watches.json"))
        return Response.json({ count: 52, updatedAt: "2027-01-01", items });
      if (input.endsWith("/labels"))
        return Response.json({ ok: true, labels: [], entries: [] });
      if (input.endsWith("/seen-through")) {
        writes++;
        bits = mergeSeenBits(bits, JSON.parse(String(init?.body)).bits);
      }
      return Response.json({ ok: true, bits, revision: writes });
    }),
  );
  const draw = () =>
    render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <Tooltip.Provider>
          <WatchesFeature />
        </Tooltip.Provider>
      </QueryClientProvider>,
    );
  draw();
  await screen.findByText("52 results");
  expect(screen.queryByRole("combobox", { name: "View" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^Next$/ }));
  const card = screen.getByText("Example Model 49").closest("article")!;
  fireEvent.click(card.querySelector("button[data-confirming]")!);
  expect(writes).toBe(0);
  expect(screen.getByText("Confirm through here")).toBeTruthy();
  fireEvent.click(screen.getByText("Confirm through here"));
  await screen.findByText("3 results");
  expect(writes).toBe(1);
  expect(isWatchSeen(decodeSeenBits(bits), 4)).toBe(true);
  expect(isWatchSeen(decodeSeenBits(bits), 3)).toBe(false);
  cleanup();
  draw();
  await screen.findByText("3 results");
  fireEvent.click(screen.getByRole("button", { name: "Filter watches" }));
  fireEvent.change(screen.getByLabelText("View", { exact: true }), {
    target: { value: "seen" },
  });
  await screen.findByText("49 results");
  expect(
    screen.queryByRole("button", { name: "Seen through here" }),
  ).toBeNull();
  fireEvent.change(screen.getByLabelText("View", { exact: true }), {
    target: { value: "all" },
  });
  await screen.findByText("52 results");
});
