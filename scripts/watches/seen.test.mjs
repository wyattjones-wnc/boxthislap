import test from "node:test";
import assert from "node:assert/strict";
import { withWatchSequences } from "./sequences.mjs";
import {
  decodeSeenBits,
  encodeSeenSequences,
  isWatchSeen,
  mergeSeenBits,
} from "../../modules/watchSeen.mjs";
test("seen positions remain stable on reorder and new watches remain unseen", () => {
  const previous = withWatchSequences({}, [
    { id: "a" },
    { id: "b" },
    { id: "c" },
  ]);
  const bits = encodeSeenSequences(
    previous.items.slice(0, 2).map((w) => w.sequence),
  );
  const next = withWatchSequences(previous, [
    { id: "new" },
    { id: "c" },
    { id: "b" },
    { id: "a" },
  ]);
  assert.deepEqual(
    next.items.map((w) => w.id),
    ["new", "a", "b", "c"],
  );
  assert.deepEqual(
    next.items
      .filter((w) => isWatchSeen(decodeSeenBits(bits), w.sequence))
      .map((w) => w.id),
    ["a", "b"],
  );
  const removed = withWatchSequences(next, [{ id: "c" }]);
  const added = withWatchSequences(removed, [{ id: "another" }, { id: "c" }]);
  assert.ok(added.items[0].sequence > next.lastSequence);
});
test("merging disjoint filtered selections preserves gaps and previous progress", () => {
  const bits = mergeSeenBits(
    encodeSeenSequences([10, 8, 6]),
    encodeSeenSequences([9, 5]),
  );
  const bytes = decodeSeenBits(bits);
  assert.deepEqual(
    Array.from({ length: 11 }, (_, i) => i + 1).filter((i) =>
      isWatchSeen(bytes, i),
    ),
    [5, 6, 8, 9, 10],
  );
  assert.equal(mergeSeenBits(bits, encodeSeenSequences([8])), bits);
});
test("all 27,555 watches fit in one small saved value", () => {
  const bits = encodeSeenSequences(
    Array.from({ length: 27555 }, (_, i) => i + 1),
  );
  assert.ok(bits.length < 4700);
  assert.equal(isWatchSeen(decodeSeenBits(bits), 27555), true);
  assert.equal(isWatchSeen(decodeSeenBits(bits), 27556), false);
});
test("invalid state and positions are rejected", () => {
  for (const value of ["bad!", "a", "A".repeat(170000)])
    assert.throws(() => decodeSeenBits(value));
  for (const value of [-1, 0, 1.5, 1000001, NaN])
    assert.throws(() => encodeSeenSequences([value]));
});
