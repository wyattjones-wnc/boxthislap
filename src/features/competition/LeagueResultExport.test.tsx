// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LeagueResultExport } from "./LeagueResultExport";
afterEach(() => {
  cleanup();
  delete window.boxThisLapGetLeaguePresentationData;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it("requests the exact competition and year and downloads a separate weekly JSON file", async () => {
  const read = vi.fn(async () => ({
    league: "formula-one-weekly",
    year: 2026,
    standings: [{ points: 10 }],
  }));
  window.boxThisLapGetLeaguePresentationData = read;
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = vi.fn(() => "blob:export");
      static revokeObjectURL = vi.fn();
    },
  );
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(() => {});
  render(
    <LeagueResultExport
      kind="formula-one-weekly"
      year={2026}
      label="Export weekly results"
    />,
  );
  fireEvent.click(screen.getByRole("button"));
  await waitFor(() => expect(click).toHaveBeenCalledOnce());
  expect(read).toHaveBeenCalledWith({ kind: "formula-one-weekly", year: 2026 });
  expect((click.mock.instances[0] as HTMLAnchorElement).download).toBe(
    "formula-one-weekly-2026-presentation-data.json",
  );
});
it("shows a useful message while the compatibility loader is unavailable", async () => {
  render(<LeagueResultExport kind="fantasy-critic" year={2025} />);
  fireEvent.click(screen.getByRole("button"));
  expect(screen.getByRole("status").textContent).toContain(
    "site is still loading",
  );
});
it("rejects wrong-year responses and allows retry after loading failure", async () => {
  window.boxThisLapGetLeaguePresentationData = async () => ({
    league: "formula-one-yearly",
    year: 2025,
  });
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(() => {});
  render(<LeagueResultExport kind="formula-one-yearly" year={2026} />);
  fireEvent.click(screen.getByRole("button"));
  await waitFor(() =>
    expect(screen.getByRole("status").textContent).toContain("do not match"),
  );
  expect(click).not.toHaveBeenCalled();
  expect((screen.getByRole("button") as HTMLButtonElement).disabled).toBe(
    false,
  );
});
