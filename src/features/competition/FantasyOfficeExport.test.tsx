// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildFantasyOfficeExport,
  type ExportSeason,
} from "./fantasyOfficeExport";
import { FantasyOfficeExport } from "./FantasyOfficeExport";
const data: ExportSeason = {
  ok: true,
  season: { year: 2025, status: "completed" },
  generatedAt: "2025-12-31",
  latestVerification: "2025-12-30",
  provisional: false,
  movies: [
    {
      id: "a",
      movie: "Alpha",
      manager: "Wyatt",
      draftNumber: "#1",
      active: true,
      substitute: false,
      domesticGross: 999999999,
      score: {
        points: 10,
        boxOfficePoints: 3,
        criticalPoints: 5,
        awardPoints: 2,
      },
    },
    {
      id: "b",
      movie: "Beta",
      manager: "Michael",
      draftNumber: "#2",
      active: true,
      substitute: false,
      score: {
        points: 20,
        boxOfficePoints: 3,
        criticalPoints: 10,
        awardPoints: 7,
      },
    },
    {
      id: "c",
      movie: "Inactive",
      manager: "Wyatt",
      draftNumber: "Sub",
      active: false,
      substitute: true,
      score: {
        points: 100,
        boxOfficePoints: 50,
        criticalPoints: 30,
        awardPoints: 20,
      },
    },
  ],
  standings: [
    {
      manager: "Michael",
      rank: 1,
      points: 20,
      boxOfficePoints: 3,
      criticalPoints: 10,
      awardPoints: 7,
    },
    {
      manager: "Wyatt",
      rank: 2,
      points: 10,
      boxOfficePoints: 3,
      criticalPoints: 5,
      awardPoints: 2,
    },
  ],
};
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
describe("Fantasy Office presentation data", () => {
  it("preserves archived scores, excludes inactive picks from ranks and countdown, and keeps tied ranks", () => {
    const result = buildFantasyOfficeExport(
      2025,
      data,
      { catalog: [], entries: [], events: [] },
      "https://example.com/dev/#fantasy-office-2025-results",
    );
    expect(result.movies[0]).toMatchObject({
      score: data.movies[0].score,
      managerColor: "#96df7d",
      ranks: { total: 2, boxOffice: 1, critical: 2, awards: 2 },
    });
    expect(result.movies[2].ranks.total).toBeNull();
    expect(result.activeMovieCount).toBe(2);
    expect(result.movieCountdown).toEqual(["a", "b"]);
    expect(result.managerReveal).toEqual(["Wyatt", "Michael"]);
    expect(result.managers[1].movieIds).toEqual(["a"]);
    expect(result.source.seasonStatus).toBe("completed");
    expect(result.presentationBrief.style).toContain("16:9 slides");
  });
  it("rejects wrong-year, empty and invalid score data rather than exporting misleading results", () => {
    expect(() => buildFantasyOfficeExport(2026, data, null, "")).toThrow();
    expect(() =>
      buildFantasyOfficeExport(2025, { ...data, movies: [] }, null, ""),
    ).toThrow();
    expect(() =>
      buildFantasyOfficeExport(
        2025,
        {
          ...data,
          movies: [
            {
              ...data.movies[0],
              score: { ...data.movies[0].score, points: NaN },
            },
          ],
        },
        null,
        "",
      ),
    ).toThrow();
  });
  it("marks provisional results and missing award details explicitly", () => {
    const result = buildFantasyOfficeExport(
      2025,
      { ...data, provisional: true },
      null,
      "",
    );
    expect(result.warnings.join(" ")).toContain("provisional");
    expect(result.warnings.join(" ")).toContain(
      "nomination details were unavailable",
    );
    expect(result.movies[0].metrics.letterboxdRating).toBeNull();
    expect(result.movies[0].posterUrl).toBeNull();
  });
  it("downloads a self-contained JSON file even when optional award details fail", async () => {
    let downloaded: Blob | undefined;
    const create = vi.fn((blob: Blob) => {
      downloaded = blob;
      return "blob:export";
    });
    vi.stubGlobal(
      "URL",
      class extends URL {
        static createObjectURL = create;
        static revokeObjectURL = vi.fn();
      },
    );
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) =>
      String(url).endsWith("/awards")
        ? new Response("", { status: 503 })
        : Response.json(data),
    );
    render(<FantasyOfficeExport year={2025} />);
    fireEvent.click(
      screen.getByRole("button", { name: "Export presentation data" }),
    );
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect((click.mock.instances[0] as HTMLAnchorElement).download).toBe(
      "fantasy-office-2025-presentation-data.json",
    );
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(downloaded!);
    });
    expect(JSON.parse(text)).toMatchObject({
      schemaVersion: 1,
      year: 2025,
      awards: null,
      movieCountdown: ["a", "b"],
    });
    expect(screen.getByRole("status").textContent).toContain(
      "Award nomination details were unavailable",
    );
  });
  it("shows a retryable error and creates no download when results fail", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("", { status: 503 }),
    );
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    render(<FantasyOfficeExport year={2026} />);
    fireEvent.click(
      screen.getByRole("button", { name: "Export presentation data" }),
    );
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toContain(
        "could not be loaded",
      ),
    );
    expect(click).not.toHaveBeenCalled();
    expect((screen.getByRole("button") as HTMLButtonElement).disabled).toBe(
      false,
    );
  });
});
