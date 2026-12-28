import { imageInfo } from "../../../workers/image-library/src/image-info.js";
import { readCaptureDate } from "./captureDate";
export interface PreparedPhoto {
  captured?: string;
  file: File;
  hash: string;
  thumb: Blob;
  display: Blob;
  width: number;
  height: number;
}
// The canvas is explicitly sRGB. Some browsers still attach an ICC APP2
// segment to its JPEG export; drop that generated profile for the media API.
async function stripCanvasJpegProfile(blob: Blob): Promise<Blob> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const parts: BlobPart[] = [];
  let offset = 2,
    keepFrom = 0;
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8)
    throw new Error("Couldn’t prepare JPEG photo");
  while (offset < bytes.length) {
    const markerStart = offset;
    if (bytes[offset++] !== 0xff)
      throw new Error("Couldn’t prepare JPEG photo");
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > bytes.length)
      throw new Error("Couldn’t prepare JPEG photo");
    const length = (bytes[offset] << 8) | bytes[offset + 1];
    const end = offset + length;
    if (length < 2 || end > bytes.length)
      throw new Error("Couldn’t prepare JPEG photo");
    const signature = String.fromCharCode(
      ...bytes.subarray(offset + 2, offset + 14),
    );
    if (marker === 0xe2 && signature === "ICC_PROFILE\0") {
      parts.push(bytes.subarray(keepFrom, markerStart));
      keepFrom = end;
    }
    offset = end;
  }
  if (!parts.length) return blob;
  parts.push(bytes.subarray(keepFrom));
  return new Blob(parts, { type: "image/jpeg" });
}

// Only remove metadata after pixels have been converted by the sRGB canvas.
async function stripCanvasWebpProfile(blob: Blob): Promise<Blob> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer);
  if (
    String.fromCharCode(...bytes.subarray(0, 4)) !== "RIFF" ||
    String.fromCharCode(...bytes.subarray(8, 12)) !== "WEBP"
  )
    throw new Error("Couldn’t prepare WebP photo");
  const chunks = [bytes.slice(0, 12)];
  let changed = false;
  for (let offset = 12; offset < bytes.length;) {
    if (offset + 8 > bytes.length)
      throw new Error("Couldn’t prepare WebP photo");
    const kind = String.fromCharCode(...bytes.subarray(offset, offset + 4));
    const length = view.getUint32(offset + 4, true);
    const end = offset + 8 + length + (length % 2);
    if (end > bytes.length) throw new Error("Couldn’t prepare WebP photo");
    if (kind === "ICCP") changed = true;
    else {
      const chunk = bytes.slice(offset, end);
      if (kind === "VP8X" && length >= 10 && chunk[8] & 0x20) {
        chunk[8] &= ~0x20;
        changed = true;
      }
      chunks.push(chunk);
    }
    offset = end;
  }
  if (!changed) return blob;
  const output = new Uint8Array(chunks.reduce((n, part) => n + part.length, 0));
  let offset = 0;
  for (const part of chunks) {
    output.set(part, offset);
    offset += part.length;
  }
  new DataView(output.buffer).setUint32(4, output.length - 8, true);
  return new Blob([output], { type: "image/webp" });
}

export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 24_000_000
  )
    throw new Error("Use JPEG, PNG or WebP up to 24 MB");
  const bytes = await file.arrayBuffer();
  const sourceInfo = imageInfo(bytes);
  if (sourceInfo.mime !== file.type)
    throw new Error("The file type does not match its contents");
  // Embedded source profiles are interpreted by the browser decoder. Drawing
  // into the sRGB canvas below converts those pixels before we export them.
  const data = new Uint8Array(bytes);
  const view = new DataView(bytes);
  let offset = file.type === "image/png" ? 8 : 12;
  if (file.type !== "image/jpeg") {
    while (offset + 8 <= data.length) {
      const png = file.type === "image/png";
      const kind = String.fromCharCode(
        ...data.subarray(offset + (png ? 4 : 0), offset + (png ? 8 : 4)),
      );
      const length = view.getUint32(offset + (png ? 0 : 4), !png);
      if (kind === "acTL" || kind === "ANIM" || kind === "ANMF")
        throw new Error("Choose a still image, not an animation");
      const next = offset + 8 + length + (png ? 4 : length % 2);
      if (next > data.length) throw new Error("Couldn’t read this photo");
      offset = next;
    }
  }
  const captured = await readCaptureDate(bytes, file.type, file.lastModified);
  const hash = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
  )
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("");
  const bitmap = await createImageBitmap(file, {
    imageOrientation: "from-image",
    colorSpaceConversion: "default",
  });
  try {
    if (
      bitmap.width * bitmap.height > 16_000_000 ||
      Math.max(bitmap.width, bitmap.height) > 8192
    )
      throw new Error("Use images up to 16 million pixels");
    const encode = async (edge: number, quality: number) => {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d", { colorSpace: "srgb" });
      if (!context) throw new Error("Image conversion is unavailable");
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      try {
        const encodeAs = (type: "image/webp" | "image/jpeg") =>
          new Promise<Blob | null>((resolve) => {
            try {
              canvas.toBlob(resolve, type, quality);
            } catch {
              resolve(null);
            }
          });
        // Safari may silently return PNG when WebP encoding is unsupported.
        // Check the actual result instead of assuming the requested MIME won.
        let blob = await encodeAs("image/webp");
        if (!blob || blob.type !== "image/webp") {
          context.globalCompositeOperation = "destination-over";
          context.fillStyle = "#000000";
          context.fillRect(0, 0, canvas.width, canvas.height);
          blob = await encodeAs("image/jpeg");
        }
        if (!blob || !["image/webp", "image/jpeg"].includes(blob.type))
          throw new Error("This browser cannot create display images");
        blob =
          blob.type === "image/jpeg"
            ? await stripCanvasJpegProfile(blob)
            : await stripCanvasWebpProfile(blob);
        return { blob, width: canvas.width, height: canvas.height };
      } finally {
        canvas.width = canvas.height = 1;
      }
    };
    const thumb = await encode(960, 0.75),
      display = await encode(2560, 0.86);
    if (thumb.blob.size > 300_000 || display.blob.size > 2_000_000)
      throw new Error(
        "Prepared image exceeds the storage limit; export a smaller image",
      );
    return {
      file,
      captured,
      hash,
      thumb: thumb.blob,
      display: display.blob,
      width: display.width,
      height: display.height,
    };
  } finally {
    bitmap.close();
  }
}
