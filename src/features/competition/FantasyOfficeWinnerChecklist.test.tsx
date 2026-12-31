// @vitest-environment jsdom
import { expect, it } from "vitest";
import { missingWinnerGroups } from "./FantasyOfficeWinnerChecklist";
import type { Award, Entry } from "./FantasyOfficeAwards";
const catalog: Award[] = [
  {
    id: "a",
    name: "Academy",
    categories: [
      {
        id: "picture",
        name: "Picture",
        pointClass: "",
        nominationPoints: 5,
        winnerPoints: 25,
      },
      {
        id: "acting",
        name: "Acting",
        pointClass: "",
        nominationPoints: 5,
        winnerPoints: 25,
      },
      {
        id: "empty",
        name: "No entries",
        pointClass: "",
        nominationPoints: 5,
        winnerPoints: 25,
      },
      {
        id: "zero",
        name: "Zero points",
        pointClass: "",
        nominationPoints: 5,
        winnerPoints: 0,
      },
      {
        id: "nominees",
        name: "Nominees only",
        pointClass: "",
        nominationPoints: 5,
        winnerPoints: null,
      },
    ],
  },
];
const entry = (category: string, extra: Partial<Entry> = {}): Entry => ({
  id: category,
  awardId: "a",
  movieId: "m",
  category,
  nominee: "",
  winner: false,
  points: 5,
  ...extra,
});
it("includes empty and zero-point winner categories, excludes unsupported outcomes and recorded winners", () => {
  const result = missingWinnerGroups(catalog, [
    entry("Renamed", { categoryId: "picture", winner: true }),
    entry("Acting"),
  ]);
  expect(result[0].missing.map((category) => category.id)).toEqual([
    "acting",
    "empty",
    "zero",
  ]);
});
it("recognizes legacy category names without mixing distinct configured category IDs", () => {
  expect(
    missingWinnerGroups(catalog, [
      entry(" PICTURE ", { winner: true }),
    ])[0].missing.map((category) => category.id),
  ).not.toContain("picture");
  expect(
    missingWinnerGroups(catalog, [
      entry("Picture", { categoryId: "different", winner: true }),
    ])[0].missing.map((category) => category.id),
  ).toContain("picture");
});
it("checks legacy free-text categories using award-level winner rules", () => {
  const awards: Award[] = [{ id: "a", name: "Legacy", winnerPoints: 0 }];
  expect(
    missingWinnerGroups(awards, [
      entry("Acting"),
      entry("Picture", { winner: true }),
    ])[0].missing.map((category) => category.name),
  ).toEqual(["Acting"]);
  expect(
    missingWinnerGroups(
      [{ ...awards[0], winnerPoints: undefined }],
      [entry("Acting")],
    ),
  ).toEqual([]);
});
