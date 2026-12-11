// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SaveLeagueResults } from "./LeaguePresentations";
import {
  captureResults,
  presentationKey,
  readPresentations,
  resultPages,
} from "./leaguePresentations";

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("league presentations", () => {
  it("captures visible results with table columns and excludes controls and hidden panels", () => {
    const { container } = render(
      <section>
        <h2>2026 Standings</h2>
        <table>
          <tbody>
            <tr>
              <td>Alex</td>
              <td>42</td>
            </tr>
          </tbody>
        </table>
        <div hidden>Hidden season</div>
        <div style={{ display: "none" }}>Inactive tab</div>
        <div data-presentation-controls>Save button</div>
      </section>,
    );
    const text = captureResults(container);
    expect(text).toContain("Alex | 42 |");
    expect(text).not.toMatch(/Hidden|Inactive|Save button/);
  });

  it("updates a source snapshot while keeping its edited title and notes", () => {
    localStorage.setItem(
      presentationKey,
      JSON.stringify([
        {
          route: "formula-1-2026-results",
          title: "Our championship",
          notes: "Discuss tie",
          results: "Old result",
          savedAt: "2026-01-01",
        },
      ]),
    );
    const root = document.createElement("section");
    root.dataset.page = "formula-1-2026-results";
    root.innerHTML = "<h2>Results</h2><p>Alex 42 points</p>";
    render(<SaveLeagueResults root={root} title="Formula 1 2026" />);
    fireEvent.click(screen.getByRole("button"));
    expect(readPresentations()).toHaveLength(1);
    expect(readPresentations()[0]).toMatchObject({
      title: "Our championship",
      notes: "Discuss tie",
      results: "Results\nAlex 42 points",
    });
  });

  it("does not replace a saved snapshot with loading data", () => {
    const root = document.createElement("section");
    root.innerHTML = "<p>Loading results...</p>";
    render(<SaveLeagueResults root={root} title="Formula 1" />);
    fireEvent.click(screen.getByRole("button"));
    expect(readPresentations()).toEqual([]);
    expect(screen.getByRole("status").textContent).toContain(
      "Wait for results",
    );
  });

  it("reports browser storage failures", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const root = document.createElement("section");
    root.innerHTML = "<p>Alex 42 points</p>";
    render(<SaveLeagueResults root={root} title="Formula 1" />);
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByRole("status").textContent).toContain("Could not save");
  });

  it("paginates long standings without losing any result lines", () => {
    const lines = Array.from(
      { length: 31 },
      (_, i) => `Manager ${i}: ${i} points`,
    );
    const pages = resultPages(lines.join("\n"));
    expect(pages).toHaveLength(3);
    expect(pages.join("\n")).toBe(lines.join("\n"));
  });
});
