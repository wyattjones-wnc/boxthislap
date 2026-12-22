import { describe, expect, it } from "vitest";
import { updateEditedCollection } from "./editCache";
import type { Photo } from "./model";
const make = (id: string, captured = "2026-01-01"): Photo => ({
  id,
  captured,
  gameId: "game",
  game: "Game",
  title: "",
  alt: "",
  platform: "",
  tags: ["city"],
  spoiler: false,
  featured: false,
  state: "private",
  width: 1600,
  height: 900,
  bytes: 100,
});
const a = make("a"),
  b = make("b"),
  c = make("c");
const data = {
  pages: [
    { photos: [c, b], next: "cursor-1" },
    { photos: [a], next: "cursor-2" },
  ],
  pageParams: ["", "cursor-1"],
};
describe("local edit cache", () => {
  it("updates metadata without changing pagination or unaffected photos", () => {
    const result = updateEditedCollection(
      data,
      { ...b, title: "Updated" },
      new URLSearchParams(),
    );
    expect(result?.pages[0].photos[1].title).toBe("Updated");
    expect(result?.pages[0].photos[0]).toBe(a);
    expect(result?.pages.map((p) => p.next)).toEqual(["cursor-1", "cursor-2"]);
    expect(result?.pageParams).toBe(data.pageParams);
  });
  it.each([
    ["original=missing", { originalUrl: "https://www.icloud.com/example" }],
    ["game=game", { gameId: "other" }],
    ["tag=city", { tags: [] }],
    ["visibility=published", { state: "private" }],
    ["featured=1", { featured: false }],
  ])(
    "removes photos that leave %s without fetching replacement pages",
    (filter, patch) => {
      const result = updateEditedCollection(
        data,
        { ...b, ...patch },
        new URLSearchParams(filter),
      );
      expect(result?.pages.flatMap((p) => p.photos).map((p) => p.id)).toEqual([
        "a",
        "c",
      ]);
      expect(result?.pages.map((p) => p.next)).toEqual([
        "cursor-1",
        "cursor-2",
      ]);
    },
  );
  it("honors an explicit newest-first selection", () => {
    const result = updateEditedCollection(
      data,
      { ...a, captured: "2026-02-01" },
      new URLSearchParams("sort=newest"),
    );
    expect(
      result?.pages.flatMap((page) => page.photos).map((photo) => photo.id),
    ).toEqual(["a", "c", "b"]);
  });
  it("reorders a capture-date edit while retaining server cursor boundaries", () => {
    const result = updateEditedCollection(
      data,
      { ...a, captured: "2026-02-01" },
      new URLSearchParams(),
    );
    expect(result?.pages.flatMap((p) => p.photos).map((p) => p.id)).toEqual([
      "b",
      "c",
      "a",
    ]);
    expect(result?.pages[1].next).toBe("cursor-2");
  });
});
