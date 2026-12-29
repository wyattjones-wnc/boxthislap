/** Prefer embedded capture dates, then the selected file's local calendar date. */
export async function readCaptureDate(
  buffer: ArrayBuffer,
  mime: string,
  lastModified?: number,
): Promise<string | undefined> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let original: string | undefined,
    created: string | undefined,
    iptcCreated: string | undefined;
  const text = (data: Uint8Array) =>
    new TextDecoder().decode(data).replace(/\0+$/, "");
  const date = (value: string) => {
    const normalized = value.trim();
    const compact = normalized.match(/^(\d{4})(\d{2})(\d{2})$/);
    const rfc = normalized.match(
      /^(?:[A-Za-z]{3},?\s+)?(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})(?:\s|$)/,
    );
    const month = rfc
      ? [
          "jan",
          "feb",
          "mar",
          "apr",
          "may",
          "jun",
          "jul",
          "aug",
          "sep",
          "oct",
          "nov",
          "dec",
        ].indexOf(rfc[2].toLowerCase()) + 1
      : 0;
    const candidate = compact
      ? `${compact[1]}-${compact[2]}-${compact[3]}`
      : rfc && month
        ? `${rfc[3]}-${String(month).padStart(2, "0")}-${rfc[1].padStart(2, "0")}`
        : normalized;
    const match = candidate.match(/^(\d{4})[:-](\d{2})[:-](\d{2})(?:[ T]|$)/);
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
      "DateTimeOriginal",
      "DateTimeDigitized",
      "DateCreated",
      "CreateDate",
    ]) {
      // XMP prefixes are aliases; the local field name carries the date meaning.
      const prefix = "(?:[A-Za-z_][\\w.-]*:)?";
      const value =
        xml.match(
          new RegExp(`(?:^|[\\s<])${prefix}${key}\\s*=\\s*["']([^"']+)["']`),
        )?.[1] ||
        xml.match(
          new RegExp(`<${prefix}${key}(?:\\s[^>]*)?>([^<]+)</${prefix}${key}>`),
        )?.[1];
      if (value) {
        if (key === "DateTimeOriginal") original ||= date(value);
        else created ||= date(value);
      }
    }
  };
  const iptc = (data: Uint8Array) => {
    if (
      data.length > 1_000_000 ||
      text(data.subarray(0, 14)) !== "Photoshop 3.0"
    )
      return;
    const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let offset = 14;
    while (
      offset + 12 <= data.length &&
      text(data.subarray(offset, offset + 4)) === "8BIM"
    ) {
      const id = v.getUint16(offset + 4);
      const nameLength = data[offset + 6] + 1;
      const sizeOffset = offset + 6 + nameLength + (nameLength % 2);
      if (sizeOffset + 4 > data.length) return;
      const size = v.getUint32(sizeOffset),
        start = sizeOffset + 4,
        end = start + size;
      if (end > data.length) return;
      if (id === 0x0404) {
        let record = start;
        while (record + 5 <= end && data[record] === 0x1c) {
          const length = v.getUint16(record + 3);
          if (length & 0x8000 || record + 5 + length > end) break;
          if (data[record + 1] === 2 && [55, 62].includes(data[record + 2])) {
            const value = date(
              text(data.subarray(record + 5, record + 5 + length)),
            );
            if (data[record + 2] === 55) iptcCreated ||= value;
            else created ||= value;
          }
          record += 5 + length;
        }
      }
      offset = end + (size % 2);
    }
  };
  let inflatedBytes = 0;
  const inflate = async (data: Uint8Array): Promise<Uint8Array | undefined> => {
    if (
      data.length > 1_000_000 ||
      inflatedBytes >= 1_000_000 ||
      typeof DecompressionStream === "undefined"
    )
      return;
    const reader = new Blob([data.slice().buffer])
      .stream()
      .pipeThrough(new DecompressionStream("deflate"))
      .getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.length;
        inflatedBytes += value.length;
        if (inflatedBytes > 1_000_000) {
          await reader.cancel();
          return;
        }
        chunks.push(value);
      }
      const result = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        result.set(chunk, offset);
        offset += chunk.length;
      }
      return result;
    } catch {
      return;
    } finally {
      reader.releaseLock();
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
        if (marker === 0xed) iptc(bytes.subarray(offset + 2, offset + length));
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
          (kind === "tEXt" || kind === "iTXt" || kind === "zTXt")
        ) {
          const split = data.indexOf(0);
          if (split >= 0) {
            const key = text(data.subarray(0, split));
            let value: Uint8Array | undefined;
            if (kind === "tEXt") value = data.subarray(split + 1);
            else if (kind === "zTXt" && data[split + 1] === 0)
              value = await inflate(data.subarray(split + 2));
            else if (
              kind === "iTXt" &&
              [0, 1].includes(data[split + 1]) &&
              data[split + 2] === 0
            ) {
              const language = data.indexOf(0, split + 3);
              const translated =
                language >= 0 ? data.indexOf(0, language + 1) : -1;
              if (translated >= 0)
                value =
                  data[split + 1] === 1
                    ? await inflate(data.subarray(translated + 1))
                    : data.subarray(translated + 1);
            }
            if (value) {
              const lower = key.toLowerCase();
              if (lower === "exif:datetimeoriginal")
                original ||= date(text(value));
              else if (
                [
                  "creation time",
                  "date:create",
                  "datecreated",
                  "exif:datetimedigitized",
                ].includes(lower)
              )
                created ||= date(text(value));
              else if (key === "XML:com.adobe.xmp") xmp(value);
            }
          }
        }
        offset = end + (png ? 4 : length % 2);
      }
    }
  } catch {
    /* Ignore damaged metadata and retain the normal date fallback. */
  }
  const embedded = original || iptcCreated || created;
  if (embedded) return embedded;
  // iPhone Photos dates may live in Apple attributes outside the image bytes.
  // The browser only exposes lastModified; use it as an editable fallback.
  if (
    lastModified === undefined ||
    !Number.isFinite(lastModified) ||
    lastModified <= 0
  )
    return;
  const modified = new Date(lastModified);
  const year = modified.getFullYear();
  if (!Number.isFinite(year) || year < 1 || year > 9999) return;
  return `${String(year).padStart(4, "0")}-${String(modified.getMonth() + 1).padStart(2, "0")}-${String(modified.getDate()).padStart(2, "0")}`;
}
