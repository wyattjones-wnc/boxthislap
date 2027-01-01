/** Keep first-observed positions stable across refreshes, removals, and reordering.
 * @param {{items?: Array<{id: string, sequence?: number}>, lastSequence?: number}} previous
 * @param {Array<{id: string, [key: string]: unknown}>} items
 */
export function withWatchSequences(previous, items) {
  const known = new Map(
    (previous.items || []).map((w, i, all) => [
      w.id,
      w.sequence || all.length - i,
    ]),
  );
  let lastSequence = [...known.values()].reduce(
    (max, n) => Math.max(max, n),
    previous.lastSequence || 0,
  );
  // Newest items appear first in the source feed; assign them highest positions.
  for (const item of [...items].reverse())
    if (!known.has(item.id)) known.set(item.id, ++lastSequence);
  if (lastSequence > 1_000_000)
    throw new Error("Watch position capacity reached");
  return {
    lastSequence,
    items: items
      .map((item) => ({ ...item, sequence: known.get(item.id) }))
      .sort((a, b) => b.sequence - a.sequence),
  };
}
