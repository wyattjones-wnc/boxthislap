export function normalizeAwardText(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .trim()
    .replace(/\s+/gu, " ")
    .toLowerCase();
}
export function sameNomination(first, second) {
  const categoryMatches =
    first.categoryId && second.categoryId
      ? first.categoryId === second.categoryId
      : normalizeAwardText(first.category) ===
        normalizeAwardText(second.category);
  return (
    first.movieId === second.movieId &&
    first.awardId === second.awardId &&
    categoryMatches &&
    normalizeAwardText(first.nominee) === normalizeAwardText(second.nominee)
  );
}
