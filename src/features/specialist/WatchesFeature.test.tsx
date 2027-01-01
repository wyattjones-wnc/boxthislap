// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import * as Tooltip from "@radix-ui/react-tooltip";
import { WatchesFeature } from "./WatchesFeature";
vi.mock("../../app/providers", () => ({
  useAppState: () => ({ session: { managerId: "6", isAdmin: true } }),
}));
afterEach(() => vi.unstubAllGlobals());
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
            brand: "Example",
            name: "Automatic",
            reference: "123",
            image: "https://cdn.thewatchpages.com/watch.jpg",
            url: "https://www.thewatchpages.com/watches/example",
            price: 1234,
          },
        ],
      });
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
