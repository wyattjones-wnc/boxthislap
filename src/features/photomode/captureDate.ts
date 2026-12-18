/** Read capture dates locally; malformed or unsupported metadata is optional. */
export function readCaptureDate(
  buffer: ArrayBuffer,
  mime: string,
): string | undefined {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let original: string | undefined, created: string | undefined;
  const text = (data: Uint8Array) =>
    new TextDecoder().decode(data).replace(/\0+$/, "");
  const date = (value: string) => {
    const match = value
      .trim()
      .match(/^(\d{4})[:-](\d{2})[:-](\d{2})(?:[ T]|$)/);
    if (!match) return;
    const day = `${match[1]}-${match[2]}-${match[3]}`;
    const time = Date.parse(`${day}T00:00:00Z`);
    return Number.isFinite(time) &&
      new Date(time).toISOString().slice(0, 10) === day
      ? day
      : undefined;
  };
  const xmp = (data: Uint8Array) => {
    if (data.length > 1_000_000) return;
    const xml = text(data);
    for (const key of [
      "exif:DateTimeOriginal",
      "photoshop:DateCreated",
      "xmp:CreateDate",
    ]) {
      const value =
        xml.match(new RegExp(`${key}\\s*=\\s*["']([^"']+)["']`))?.[1] ||
        xml.match(new RegExp(`<${key}(?:\\s[^>]*)?>([^<]+)</${key}>`))?.[1];
      if (value) {
        if (key === "exif:DateTimeOriginal") original ||= date(value);
        else created ||= date(value);
      }
    }
  };
  const exif = (data: Uint8Array) => {
    try {
      if (text(data.subarray(0, 6)) === "Exif") data = data.subarray(6);
      if (data.length < 8 || data.length > 1_000_000) return;
      const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
      const order = text(data.subarray(0, 2));
      if (order !== "II" && order !== "MM") return;
      const little = order === "II";
      if (v.getUint16(2, little) !== 42) return;
      const directory = (offset: number) => {
        const result = new Map<
          number,
          { type: number; count: number; entry: number }
        >();
        if (offset < 8 || offset + 2 > data.length) return result;
        const count = v.getUint16(offset, little);
        if (count > 512 || offset + 2 + count * 12 > data.length) return result;
        for (let i = 0; i < count; i++) {
          const entry = offset + 2 + i * 12;
          result.set(v.getUint16(entry, little), {
            type: v.getUint16(entry + 2, little),
            count: v.getUint32(entry + 4, little),
            entry,
          });
        }
        return result;
      };
      const root = directory(v.getUint32(4, little));
      const pointer = root.get(0x8769);
      const details =
        pointer?.type === 4 && pointer.count === 1
          ? directory(v.getUint32(pointer.entry + 8, little))
          : root;
      const value = (tag: number) => {
        const field = details.get(tag) || root.get(tag);
        if (!field || field.type !== 2 || field.count < 10 || field.count > 128)
          return;
        const offset =
          field.count <= 4
            ? field.entry + 8
            : v.getUint32(field.entry + 8, little);
        if (offset + field.count > data.length) return;
        return date(text(data.subarray(offset, offset + field.count)));
      };
      original ||= value(0x9003);
      created ||= value(0x9004);
    } catch {
      /* Optional metadata must never prevent an otherwise valid upload. */
    }
  };
  try {
    if (mime === "image/jpeg") {
      let offset = 2;
      while (offset + 4 <= bytes.length) {
        if (bytes[offset++] !== 0xff) break;
        while (bytes[offset] === 0xff) offset++;
        const marker = bytes[offset++];
        if (marker === 0xda || marker === 0xd9) break;
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
        const length = view.getUint16(offset);
        if (length < 2 || offset + length > bytes.length) break;
        if (marker === 0xe1) {
          const data = bytes.subarray(offset + 2, offset + length);
          if (text(data.subarray(0, 6)) === "Exif") exif(data);
          else xmp(data);
        }
        offset += length;
      }
    } else if (mime === "image/png" || mime === "image/webp") {
      const png = mime === "image/png";
      let offset = png ? 8 : 12;
      while (offset + 8 <= bytes.length) {
        const length = view.getUint32(offset + (png ? 0 : 4), !png);
        const kind = text(
          bytes.subarray(offset + (png ? 4 : 0), offset + (png ? 8 : 4)),
        );
        const end = offset + 8 + length;
        if (end > bytes.length) break;
        const data = bytes.subarray(offset + 8, end);
        if (kind === "eXIf" || kind === "EXIF") exif(data);
        else if (kind === "XMP ") xmp(data);
        else if (
          png &&
          length <= 1_000_000 &&
          (kind === "tEXt" || kind === "iTXt")
        ) {
          const split = data.indexOf(0);
          if (split >= 0) {
            const key = text(data.subarray(0, split));
            if (kind === "tEXt") {
              const value = text(data.subarray(split + 1));
              if (key === "exif:DateTimeOriginal") original ||= date(value);
              else if (
                ["creation time", "date:create"].includes(key.toLowerCase())
              )
                created ||= date(value);
            } else if (data[split + 1] === 0) {
              const language = data.indexOf(0, split + 3);
              const translated =
                language >= 0 ? data.indexOf(0, language + 1) : -1;
              if (translated >= 0 && key === "XML:com.adobe.xmp")
                xmp(data.subarray(translated + 1));
            }
          }
        }
        offset = end + (png ? 4 : length % 2);
      }
    }
  } catch {
    /* Ignore damaged metadata and retain the normal date fallback. */
  }
  return original || created;
}
