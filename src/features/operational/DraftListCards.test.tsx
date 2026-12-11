// @vitest-environment jsdom
import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DraftListCard, type DraftListItemView } from "./DraftListCard";

describe("Draft List images", () => {
  it("shows added and replacement images and applies saved positions", () => {
    const item: DraftListItemView = {
      id: "one",
      sheetId: "test",
      name: "One",
      imageUrl: "",
      releaseLabel: "Date TBD",
      dataUrl: "",
      rank: 1,
      archived: false,
      drafted: false,
      unavailable: false,
    };
    const card = (updates: Partial<DraftListItemView>) => (
      <DraftListCard
        item={{ ...item, ...updates }}
        dragging={false}
        rank={1}
        handle={null}
      />
    );
    const view = render(card({}));
    expect(view.container.querySelector("img")).toBeNull();
    view.rerender(
      card({
        imageUrl: "https://example.com/one.jpg",
        imagePositionX: 0,
        imagePositionY: 85,
      }),
    );
    const image = view.container.querySelector("img")!;
    expect(image.style.objectPosition).toBe("0% 85%");
    fireEvent.error(image);
    expect(view.container.querySelector("img")).toBeNull();
    expect(view.container.querySelector(".has-image")).toBeNull();
    view.rerender(card({ imageUrl: "https://example.com/two.jpg" }));
    expect(view.container.querySelector("img")?.style.objectPosition).toBe(
      "50% 50%",
    );
    view.rerender(card({}));
    expect(view.container.querySelector("img")).toBeNull();
  });
});
