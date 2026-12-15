import { imageInfo } from "../../../workers/image-library/src/image-info.js";
export interface PreparedPhoto {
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
  // Reject animated or wide-gamut input rather than silently flattening or shifting color.
  const header = new TextDecoder("latin1").decode(bytes);
  if (
    header.includes("acTL") ||
    header.includes("ANIM") ||
    header.includes("ICC_PROFILE") ||
    header.includes("iCCP") ||
    header.includes("ICCP")
  )
    throw new Error(
      "Export a still sRGB image without an embedded color profile",
    );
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
        if (blob.type === "image/jpeg")
          blob = await stripCanvasJpegProfile(blob);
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
