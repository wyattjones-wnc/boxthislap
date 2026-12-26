import { expect, it } from "vitest";
import { photoGameLink } from "./games";
it("matches normalized game names without confusing sequels, editions or ambiguous records", () => {
  const games = [
    { id: "ii", name: "Red Dead Redemption II" },
    { id: "remake", name: "Demon’s Souls (2020)" },
  ];
  expect(photoGameLink("  red dead  redemption ii ", games)).toBe(
    "#photomode?game=ii",
  );
  expect(photoGameLink("Red Dead Redemption", games)).toBeUndefined();
  expect(photoGameLink("Red Dead Redemption 2", games)).toBeUndefined();
  expect(photoGameLink("Demon’s Souls", games)).toBeUndefined();
  expect(
    photoGameLink("Red Dead Redemption II", [
      ...games,
      { id: "duplicate", name: "RED DEAD REDEMPTION II" },
    ]),
  ).toBeUndefined();
});
