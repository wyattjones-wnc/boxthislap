/** Shared title matching preserves punctuation, editions, and sequel numbers. @param {unknown} value */
export function normalizeGameTitle(value) {
  return String(value || "")
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("en-US");
}
