import { imageInfo } from "../../../workers/image-library/src/image-info.js";
export interface PreparedPhoto {
  file: File;
  hash: string;
  thumb: Blob;
  display: Blob;
  width: number;
  height: number;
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
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error("Couldn’t prepare photo"))),
          "image/webp",
          quality,
        ),
      );
      if (!["image/webp", "image/jpeg"].includes(blob.type))
        throw new Error("This browser cannot create display images");
      const result = { blob, width: canvas.width, height: canvas.height };
      canvas.width = canvas.height = 1;
      return result;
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
