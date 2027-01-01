export const MAX_WATCH_SEQUENCE = 1_000_000;
/** @param {string} bits */
export function decodeSeenBits(bits) {
  if (
    typeof bits !== "string" ||
    bits.length > Math.ceil(MAX_WATCH_SEQUENCE / 8 / 3) * 4 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
      bits,
    )
  )
    throw new Error("Invalid watch seen state.");
  const bytes = Uint8Array.from(atob(bits), (c) => c.charCodeAt(0));
  if (bytes.length > Math.ceil(MAX_WATCH_SEQUENCE / 8))
    throw new Error("Invalid watch seen state.");
  return bytes;
}
/** @param {Uint8Array} bytes */
function base64(bytes) {
  let result = "";
  for (const byte of bytes) result += String.fromCharCode(byte);
  return btoa(result);
}
/** @param {number[]} sequences */
export function encodeSeenSequences(sequences) {
  if (
    sequences.some(
      (n) => !Number.isSafeInteger(n) || n < 1 || n > MAX_WATCH_SEQUENCE,
    )
  )
    throw new Error("Invalid watch position.");
  const bytes = new Uint8Array(
    Math.ceil(sequences.reduce((max, n) => Math.max(max, n), 0) / 8),
  );
  for (const n of sequences) bytes[(n - 1) >> 3] |= 1 << ((n - 1) % 8);
  return base64(bytes);
}
/** @param {Uint8Array} bytes @param {number} sequence */
export function isWatchSeen(bytes, sequence) {
  return (
    Number.isSafeInteger(sequence) &&
    sequence > 0 &&
    Boolean(bytes[(sequence - 1) >> 3] & (1 << ((sequence - 1) % 8)))
  );
}
/** @param {string} current @param {string} incoming */
export function mergeSeenBits(current, incoming) {
  const a = decodeSeenBits(current),
    b = decodeSeenBits(incoming);
  const merged = new Uint8Array(Math.max(a.length, b.length));
  for (let i = 0; i < merged.length; i++) merged[i] = (a[i] || 0) | (b[i] || 0);
  return base64(merged);
}
