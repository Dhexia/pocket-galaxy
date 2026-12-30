import assert from "node:assert/strict";
import { test } from "node:test";

import { describeFound, describeSlices } from "../../../web/src/describe.ts";
import { SLICES } from "../../../web/src/limits.ts";
import type { Manifest } from "../../../web/src/map.ts";
import type { FoundShares } from "../../../web/src/science.ts";

const SKY: Manifest = {
  sources: 1800,
  levels: { journey: [6, 8, 10], science: [6, 8] },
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
