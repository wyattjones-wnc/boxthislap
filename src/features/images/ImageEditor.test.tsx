// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ImageEditor } from "./ImageEditor";

vi.mock("./model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./model")>()),
  renderProject: vi.fn(async () => document.createElement("canvas")),
}));

beforeEach(() => {
  vi.stubGlobal("PointerEvent", MouseEvent);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 200,
    bottom: 200,
    width: 200,
    height: 200,
    toJSON: () => ({}),
  });
  Element.prototype.setPointerCapture = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setupLayers() {
  render(<ImageEditor width={200} height={200} />);
  fireEvent.click(screen.getByRole("button", { name: "Paint layer" }));
  fireEvent.change(screen.getByLabelText("Layer name"), {
    target: { value: "Small lower image" },
  });
  fireEvent.change(screen.getByLabelText("Image width (px)"), {
    target: { value: "50" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Paint layer" }));
  fireEvent.change(screen.getByLabelText("Layer name"), {
    target: { value: "Large upper image" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Small lower image" }));
}

function drag(element: Element, from = [20, 20], to = [40, 40]) {
  fireEvent.pointerDown(element, { clientX: from[0], clientY: from[1] });
  fireEvent.pointerMove(element, { clientX: to[0], clientY: to[1] });
  fireEvent.pointerUp(element);
}

function value(label: string) {
  return (screen.getByLabelText(label) as HTMLInputElement).value;
}

describe("selected image layer gestures", () => {
  it("moves the selected lower layer through an overlapping larger layer and supports undo", () => {
    setupLayers();
    drag(screen.getByLabelText("Image canvas"));
    expect(value("Layer name")).toBe("Small lower image");
    expect(value("X")).toBe("20");
    expect(value("Y")).toBe("20");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(value("X")).toBe("0");
    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(value("X")).toBe("20");
    fireEvent.click(screen.getByRole("button", { name: "Large upper image" }));
    expect(value("X")).toBe("0");
    expect(value("Y")).toBe("0");
  });

  it.each(["canvas", "corner", "rotation"])(
    "keeps the lower layer selected when transforming with %s",
    (control) => {
      setupLayers();
      fireEvent.click(screen.getByRole("button", { name: "Resize layer" }));
      const element = screen.getByLabelText(
        control === "canvas"
          ? "Image canvas"
          : control === "corner"
            ? "Resize layer corner 4"
            : "Rotate layer",
      );
      drag(element, [50, 50], [75, 50]);
      expect(value("Layer name")).toBe("Small lower image");
      if (control === "rotation")
        expect(Number(value("Rotation (degrees)"))).not.toBe(0);
      else expect(Number(value("Image width (px)"))).toBeGreaterThan(50);
      fireEvent.click(
        screen.getByRole("button", { name: "Large upper image" }),
      );
      expect(value("Image width (px)")).toBe("200");
      expect(value("Rotation (degrees)")).toBe("0");
    },
  );
});
