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
  it("falls back to the selected file's local date when embedded dates are missing", async () => {
    for (const hour of [0, 23]) {
      const modified = new Date(2018, 8, 10, hour, 47, 55).getTime();
      expect(
        await readCaptureDate(
          fixture("embedded-srgb.jpg"),
          "image/jpeg",
          modified,
        ),
      ).toBe("2018-09-10");
    }
  });
  it("keeps embedded capture dates ahead of file modification dates", async () => {
    expect(
      await readCaptureDate(
        fixture("capture-date.jpg"),
        "image/jpeg",
        new Date(2026, 11, 25).getTime(),
      ),
    ).toBe("2018-11-20");
  });
  it("still uses a valid file date when optional embedded metadata is damaged", async () => {
    expect(
      await readCaptureDate(
        new ArrayBuffer(0),
        "image/jpeg",
        new Date(2018, 8, 10).getTime(),
      ),
    ).toBe("2018-09-10");
  });
  it("ignores missing, invalid, and unset file timestamps", async () => {
    for (const modified of [undefined, 0, -1, NaN, Infinity, 9e15]) {
      expect(
        await readCaptureDate(new ArrayBuffer(0), "image/jpeg", modified),
      ).toBeUndefined();
    }
  });
  for (const [ext, mime] of [
    ["jpg", "image/jpeg"],
    ["png", "image/png"],
    ["webp", "image/webp"],
  ]) {
    it(`reads EXIF from ${ext} without shifting calendar dates`, async () => {
      expect(await readCaptureDate(fixture(`capture-date.${ext}`), mime)).toBe(
        "2018-11-20",
      );
      expect(
        await readCaptureDate(fixture(`embedded-srgb.${ext}`), mime),
      ).toBeUndefined();
    });
  }
  it("reads PNG creation text and XMP original dates ahead of creation dates", async () => {
    expect(
      await readCaptureDate(fixture("capture-text.png"), "image/png"),
    ).toBe("2020-06-05");
    expect(await readCaptureDate(fixture("capture-xmp.png"), "image/png")).toBe(
      "2021-12-31",
    );
  });
  it("reads little-endian TIFF metadata as well as the big-endian fixtures", async () => {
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
    expect(await readCaptureDate(bytes.buffer, "image/webp")).toBe(
      "2017-03-04",
    );
  });
  it("ignores modification-only, invalid, and truncated metadata", async () => {
    expect(
      await readCaptureDate(fixture("capture-invalid.jpg"), "image/jpeg"),
    ).toBeUndefined();
    expect(
      await readCaptureDate(fixture("capture-modified.jpg"), "image/jpeg"),
    ).toBeUndefined();
    const original = new Uint8Array(fixture("capture-date.jpg"));
    for (const size of [0, 2, 8, 16, 32, 64])
      expect(
        await readCaptureDate(original.slice(0, size).buffer, "image/jpeg"),
      ).toBeUndefined();
  });
});

const encode = (value: string) => new TextEncoder().encode(value);
const join = (...parts: Uint8Array[]) => {
  const bytes = new Uint8Array(
    parts.reduce((size, part) => size + part.length, 0),
  );
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
};
const pngText = (kind: string, data: Uint8Array) => {
  const chunk = new Uint8Array(data.length + 12);
  new DataView(chunk.buffer).setUint32(0, data.length);
  chunk.set(encode(kind), 4);
  chunk.set(data, 8);
  return join(new Uint8Array(8), chunk).buffer;
};
const compress = async (value: string) =>
  new Uint8Array(
    await new Response(
      new Blob([value]).stream().pipeThrough(new CompressionStream("deflate")),
    ).arrayBuffer(),
  );
const iptcJpeg = (value: string, dataset = 55) => {
  const record = join(
    new Uint8Array([0x1c, 2, dataset, 0, value.length]),
    encode(value),
  );
  const resource = new Uint8Array(12 + record.length + (record.length % 2));
  resource.set(encode("8BIM"));
  const view = new DataView(resource.buffer);
  view.setUint16(4, 0x0404);
  view.setUint32(8, record.length);
  resource.set(record, 12);
  const data = join(encode("Photoshop 3.0\0"), resource);
  const marker = new Uint8Array([0xff, 0xed, 0, 0]);
  new DataView(marker.buffer).setUint16(2, data.length + 2);
  return join(
    new Uint8Array([0xff, 0xd8]),
    marker,
    data,
    new Uint8Array([0xff, 0xd9]),
  ).buffer;
};
describe("additional embedded capture date formats", () => {
  it("reads IPTC DateCreated and DigitalCreationDate in Photoshop APP13 resources", async () => {
    expect(await readCaptureDate(iptcJpeg("20170430"), "image/jpeg")).toBe(
      "2017-04-30",
    );
    expect(await readCaptureDate(iptcJpeg("20190402", 62), "image/jpeg")).toBe(
      "2019-04-02",
    );
    expect(
      await readCaptureDate(iptcJpeg("20170230"), "image/jpeg"),
    ).toBeUndefined();
    expect(
      await readCaptureDate(iptcJpeg("20170430", 30), "image/jpeg"),
    ).toBeUndefined();
    expect(
      await readCaptureDate(iptcJpeg("20170430").slice(0, 28), "image/jpeg"),
    ).toBeUndefined();
  });
  it("reads original XMP dates with alternate prefixes ahead of creation dates", async () => {
    const xml =
      '<rdf:Description xmp:CreateDate="2024-01-01" camera:DateTimeOriginal="2018-11-20T23:59:00-08:00" />';
    expect(
      await readCaptureDate(
        pngText(
          "iTXt",
          join(encode("XML:com.adobe.xmp\0"), new Uint8Array(4), encode(xml)),
        ),
        "image/png",
      ),
    ).toBe("2018-11-20");
    expect(
      await readCaptureDate(
        pngText(
          "iTXt",
          join(
            encode("XML:com.adobe.xmp\0"),
            new Uint8Array(4),
            encode(
              "<camera:DateTimeOriginal>2019-12-31T23:59:00-08:00</camera:DateTimeOriginal>",
            ),
          ),
        ),
        "image/png",
      ),
    ).toBe("2019-12-31");
  });
  it("reads compressed PNG creation text with RFC timestamps without timezone shifts", async () => {
    const data = join(
      encode("Creation Time\0"),
      new Uint8Array([0]),
      await compress("Tue, 20 Nov 2018 23:59:00 -0800"),
    );
    expect(await readCaptureDate(pngText("zTXt", data), "image/png")).toBe(
      "2018-11-20",
    );
  });
  it("reads compressed PNG XMP and ignores modification-only XMP", async () => {
    const data = join(
      encode("XML:com.adobe.xmp\0"),
      new Uint8Array([1, 0, 0, 0]),
      await compress(
        "<camera:DateTimeOriginal>2021-12-31T23:59:00-08:00</camera:DateTimeOriginal>",
      ),
    );
    expect(await readCaptureDate(pngText("iTXt", data), "image/png")).toBe(
      "2021-12-31",
    );
    const modified = join(
      encode("XML:com.adobe.xmp\0"),
      new Uint8Array([1, 0, 0, 0]),
      await compress('<rdf:Description xmp:ModifyDate="2021-12-31" />'),
    );
    expect(
      await readCaptureDate(pngText("iTXt", modified), "image/png"),
    ).toBeUndefined();
  });
  it("ignores broken compressed metadata and caps decompressed size", async () => {
    expect(
      await readCaptureDate(
        pngText(
          "zTXt",
          join(encode("Creation Time\0"), new Uint8Array([0, 1, 2, 3])),
        ),
        "image/png",
      ),
    ).toBeUndefined();
    expect(
      await readCaptureDate(
        pngText(
          "zTXt",
          join(
            encode("Creation Time\0"),
            new Uint8Array([0]),
            await compress("2018-11-20 " + "x".repeat(1_000_000)),
          ),
        ),
        "image/png",
      ),
    ).toBeUndefined();
  });
});
