import { describe, expect, it } from "vitest";
import { galleryHash, galleryParams, justifiedRows, type Photo } from "./model";
describe("gallery layout and URLs", () => {
  it("preserves composition and keeps rows inside the container at 5,000 photos", () => {
    const photos = Array.from(
      { length: 5000 },
      (_, i) =>
        ({
          id: String(i),
          width: i % 3 ? 3840 : 2160,
          height: i % 3 ? 2160 : 3840,
        }) as Photo,
    );
    for (const width of [288, 343, 704, 1376]) {
      const rows = justifiedRows(photos, width, width < 450 ? 165 : 250, 8);
      expect(rows.flatMap((r) => r.photos).map((p) => p.id)).toEqual(
        photos.map((p) => p.id),
      );
      for (const row of rows) {
        expect(
          row.widths.reduce((s, w) => s + w, 0) + 8 * (row.photos.length - 1),
        ).toBeLessThanOrEqual(width + 0.001);
        for (let i = 0; i < row.photos.length; i++)
          expect(row.widths[i] / row.height).toBeCloseTo(
            row.photos[i].width / row.photos[i].height,
          );
      }
    }
  });
  it("encodes filter values separately from the hash route", () => {
    const params = new URLSearchParams({
      game: "a game & another",
      photo: "photo-id",
    });
    expect(galleryParams(galleryHash(params)).get("game")).toBe(
      "a game & another",
    );
    expect(galleryHash(new URLSearchParams())).toBe("#photomode");
  });
});
