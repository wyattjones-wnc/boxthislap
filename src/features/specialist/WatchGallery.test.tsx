// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as Tooltip from "@radix-ui/react-tooltip";
import { afterEach, expect, it, vi } from "vitest";
import { WatchGallery } from "./WatchGallery";
afterEach(cleanup);
const main = "https://cdn.thewatchpages.com/watch.jpg";
const side = "https://cdn.thewatchpages.com/watch-side.jpg";
function setup(load: () => Promise<{ images: string[] }>) {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <Tooltip.Provider>
        <WatchGallery
          name="Example Watch"
          image={main}
          slug="example-watch"
          load={load}
        />
      </Tooltip.Provider>
    </QueryClientProvider>,
  );
}
it("loads only on interaction, advances and wraps through actual gallery photos", async () => {
  const load = vi.fn(async () => ({ images: [main, side] }));
  setup(load);
  expect(load).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole("button", { name: "Next photo of Example Watch" }),
  );
  const photo = await screen.findByRole("img", {
    name: "Example Watch, photo 2",
  });
  expect(photo.getAttribute("src")).toBe(side);
  expect(screen.getByText("2 / 2")).toBeTruthy();
  fireEvent.click(
    screen.getByRole("button", { name: "Next photo of Example Watch" }),
  );
  expect(screen.getByRole("img").getAttribute("src")).toBe(main);
  const surface = screen.getByLabelText(
    "Swipe or use arrow keys to browse photos",
  );
  fireEvent.keyDown(surface, { key: "ArrowLeft" });
  expect(screen.getByRole("img").getAttribute("src")).toBe(side);
  expect(load).toHaveBeenCalledTimes(1);
});
it("preserves main image on failure and retries gallery loading", async () => {
  const load = vi
    .fn()
    .mockRejectedValueOnce(new Error("Unavailable"))
    .mockResolvedValueOnce({ images: [main, side] });
  setup(load);
  fireEvent.click(
    screen.getByRole("button", { name: "Next photo of Example Watch" }),
  );
  fireEvent.click(await screen.findByText("Retry photos"));
  await screen.findByText("2 / 2");
  expect(load).toHaveBeenCalledTimes(2);
});
it("handles single-image watches and failed image downloads", async () => {
  setup(async () => ({ images: [main] }));
  fireEvent.click(
    screen.getByRole("button", { name: "Next photo of Example Watch" }),
  );
  await screen.findByText("1 / 1");
  expect(
    (
      screen.getByRole("button", {
        name: "Next photo of Example Watch",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  fireEvent.error(screen.getByRole("img"));
  await waitFor(() =>
    expect(screen.getByText("Image unavailable")).toBeTruthy(),
  );
});
