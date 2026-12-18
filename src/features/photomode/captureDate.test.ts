import { describe, expect, it } from "vitest";
import { readCaptureDate } from "./captureDate";
const fixtures = import.meta.glob<string>(
  "../../../tests/fixtures/photomode/*.{jpg,png,webp}",
  { eager: true, query: "?inline", import: "default" },
);
const fixture = (name: string) => {
  const data = fixtures[`../../../tests/fixtures/photomode/${name}`];
  return Uint8Array.from(atob(data.slice(data.indexOf(",") + 1)), (char) =>
    char.charCodeAt(0),
  ).buffer;
};
describe("capture-date metadata", () => {
  for (const [ext, mime] of [
    ["jpg", "image/jpeg"],
    ["png", "image/png"],
    ["webp", "image/webp"],
  ]) {
    it(`reads EXIF from ${ext} without shifting calendar dates`, () => {
      expect(readCaptureDate(fixture(`capture-date.${ext}`), mime)).toBe(
        "2018-11-20",
      );
      expect(
        readCaptureDate(fixture(`embedded-srgb.${ext}`), mime),
      ).toBeUndefined();
    });
  }
  it("reads PNG creation text and XMP original dates ahead of creation dates", () => {
    expect(readCaptureDate(fixture("capture-text.png"), "image/png")).toBe(
      "2020-06-05",
    );
    expect(readCaptureDate(fixture("capture-xmp.png"), "image/png")).toBe(
      "2021-12-31",
    );
  });
  it("reads little-endian TIFF metadata as well as the big-endian fixtures", () => {
    const bytes = new Uint8Array(84);
    const view = new DataView(bytes.buffer);
    const write = (offset: number, value: string) =>
      bytes.set(new TextEncoder().encode(value), offset);
    write(0, "RIFF");
    view.setUint32(4, 76, true);
    write(8, "WEBPEXIF");
    view.setUint32(16, 64, true);
    const base = 20;
    write(base, "II");
    view.setUint16(base + 2, 42, true);
    view.setUint32(base + 4, 8, true);
    view.setUint16(base + 8, 1, true);
    view.setUint16(base + 10, 0x8769, true);
    view.setUint16(base + 12, 4, true);
    view.setUint32(base + 14, 1, true);
    view.setUint32(base + 18, 26, true);
    view.setUint16(base + 26, 1, true);
    view.setUint16(base + 28, 0x9003, true);
    view.setUint16(base + 30, 2, true);
    view.setUint32(base + 32, 20, true);
    view.setUint32(base + 36, 44, true);
    write(base + 44, "2017:03:04 23:59:00\0");
    expect(readCaptureDate(bytes.buffer, "image/webp")).toBe("2017-03-04");
  });
  it("ignores modification-only, invalid, and truncated metadata", () => {
    expect(
      readCaptureDate(fixture("capture-invalid.jpg"), "image/jpeg"),
    ).toBeUndefined();
    expect(
      readCaptureDate(fixture("capture-modified.jpg"), "image/jpeg"),
    ).toBeUndefined();
    const original = new Uint8Array(fixture("capture-date.jpg"));
    for (const size of [0, 2, 8, 16, 32, 64])
      expect(
        readCaptureDate(original.slice(0, size).buffer, "image/jpeg"),
      ).toBeUndefined();
  });
});
