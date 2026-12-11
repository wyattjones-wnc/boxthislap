// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DraftImageControls } from "./DraftImageControls";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it("previews form images, accepts edge positions, and resets to center", () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const { container } = render(
    <>
      <div id="draft-list-items" />
      <form id="draft-list-item-form">
        <input id="draft-list-item-name" defaultValue="My game" />
        <input id="draft-list-item-release-date" defaultValue="2027-01-02" />
        <input id="draft-list-item-image-url" />
        <DraftImageControls />
      </form>
    </>,
  );
  const input = container.querySelector<HTMLInputElement>(
    "#draft-list-item-image-url",
  )!;
  fireEvent.input(input, {
    target: { value: "https://example.com/image.jpg" },
  });
  expect(container.querySelector("img")?.getAttribute("src")).toBe(input.value);
  fireEvent.input(screen.getByRole("slider", { name: /Horizontal position/ }), {
    target: { value: "0" },
  });
  fireEvent.input(screen.getByRole("slider", { name: /Vertical position/ }), {
    target: { value: "100" },
  });
  expect(container.querySelector("img")?.style.objectPosition).toBe("0% 100%");
  fireEvent.click(screen.getByRole("button", { name: "Center image" }));
  expect(container.querySelector("img")?.style.objectPosition).toBe("50% 50%");
  fireEvent.input(input, { target: { value: "" } });
  expect(container.querySelector("img")).toBeNull();
});
