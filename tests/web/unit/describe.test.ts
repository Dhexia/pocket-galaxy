import assert from "node:assert/strict";
import { test } from "node:test";

import { describeFound, describeSlices, describeSpace } from "../../../web/src/describe.ts";
import type { FoundStar } from "../../../web/src/journey.ts";
import { SLICES } from "../../../web/src/limits.ts";
import type { Manifest } from "../../../web/src/map.ts";
import type { FoundShares } from "../../../web/src/science.ts";

const SKY: Manifest = {
  sources: 1800,
  levels: { journey: [6, 8, 10], science: [6, 8] },
  points: { tile_level: 5, level: 19, faintest: 16.5 },
  space: { files: 32, faintest: 14, sources: 15_241_225, bytes: 80_016_093 },
  layer_bounds: [],
  layer_sources: [],
  slice_bounds: [11, ...Array.from({ length: SLICES - 2 }, (_, k) => 13 + k / 2)],
  slice_sources: Array<number>(SLICES).fill(100),
  slice_known: Array.from({ length: SLICES }, (_, slice) => (slice < 3 ? 60 : 40)),
};

const COUNTS = Array<number>(SLICES).fill(25);
const FOUND: FoundShares = {
  kind: "shares", at: [1, 0, 0], level: 8, limit: 16.874,
  shares: [], running: [], totals: COUNTS, known: COUNTS,
};

test("a star says its name, and whether Gaia measured it", () => {
  const star: FoundStar = { kind: "star", at: [1, 0, 0], origin: "bright", magnitude: 2.835, color: -0.03, distance: 134 };
  const named = { name: "Alcyone", designation: "η Tau", at: star.at, magnitude: 2.835, layer: 1 };
  const say = (found: Partial<FoundStar>) => describeFound({ ...star, ...found }, 0, null, SKY);

  assert.equal(say({}).value, "G = 2.83");
  assert.deepEqual([say({ named }).name, say({ named }).value], ["η Tau", "Alcyone"]);
  assert.deepEqual(say({ named }).facts[0], ["Magnitude G", "2.83"]);
  assert.match(say({ named }).note, /seven sisters/);

  assert.deepEqual([say({ origin: "tile" }).name, say({ origin: "tile" }).value], ["Source", "G = 2.8"]);
  assert.deepEqual(say({ origin: "tile" }).facts[0], ["Distance", "About 130 pc, 440 light-years"]);

  assert.deepEqual(say({ origin: "tile", distance: 1.31 }).facts[0], ["Distance", "About 1.3 pc, 4.3 light-years"]);

  const quasar = say({ origin: "tile", distance: null, named: { ...named, name: "3C 273", designation: "Quasar" } });
  assert.deepEqual([quasar.name, quasar.value], ["Quasar", "3C 273"]);
  assert.match(quasar.note, /centre of a galaxy/);

  const missing = { origin: "other list", magnitude: -1.44, distance: null } as const;
  assert.equal(say(missing).value, "V = −1.44");
  assert.deepEqual(say({ ...missing, named: { ...named, name: "Sirius" } }).facts, [["Magnitude V", "−1.44"], ["Main table of Gaia DR4", "Not in it"]]);
  assert.match(say(missing).note, /another list/);
});

test("the 3D view says how far its visitor is, and which sources it draws", () => {
  const { value, note, total } = describeSpace(5432, 1_905_153, SKY);

  assert.deepEqual([value, note], ["5,400 pc", "18,000 light-years"]);
  assert.equal(total, "1,905,153 of 15,241,225 sources drawn: those of magnitude 14 or brighter with a distance known to about 10% or better");
});

test("the limit of a pixel has one decimal, since chance alone moves it by more than a hundredth", () => {
  assert.equal(describeFound(FOUND, 0, null, SKY).value, "G = 16.9");
  assert.equal(describeSlices(null, SKY).value, "G = 13.50", "all the sources give a precise one");
});

test("the limit of a pixel is next to that of the whole sky, and says which one is fainter", () => {
  const noteOf = (limit: number | null): string => describeFound({ ...FOUND, limit }, 0, null, SKY).note;

  assert.deepEqual(describeFound(FOUND, 0, null, SKY).facts[0], ["Whole sky", "G = 13.5"]);
  assert.match(noteOf(16.874), /fainter sources than on average/);
  assert.match(noteOf(Infinity), /fainter sources than on average/);
  assert.match(noteOf(13.7), /within chance/);
  assert.match(noteOf(12), /brighter sources than on average/);
  assert.match(noteOf(-Infinity), /brighter sources than on average/);
  assert.equal(noteOf(null), "", "nothing to compare");
});

test("the share of a pixel differs from the whole sky only beyond what its number of sources allows", () => {
  // Up to the third slice, the whole sky has 60%.
  const noteOf = (share: number, sources: number): string => {
    const totals = Array<number>(SLICES).fill(sources);
    return describeFound({ ...FOUND, running: Array(SLICES).fill(share), totals }, 0, 2, SKY).note;
  };

  assert.deepEqual(describeFound({ ...FOUND, running: Array(SLICES).fill(0.7) }, 0, 2, SKY).facts[0], ["Whole sky", "60.0%"]);
  assert.match(noteOf(0.7, 25), /within chance/);
  assert.match(noteOf(0.7, 1000), /^More distances/);
  assert.match(noteOf(0.5, 1000), /^Fewer distances/);
  assert.match(noteOf(0.7, 19), /fewer than 20 sources/);
});
