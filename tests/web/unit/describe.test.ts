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

test("the limit of a pixel has one decimal, since chance alone moves it by more than a hundredth", () => {
  const counts = Array<number>(SLICES).fill(25);
  const found: FoundShares = {
    kind: "shares", at: [1, 0, 0], level: 8, limit: 16.874,
    shares: [], borrowed: [], running: [], totals: counts, known: counts,
  };

  assert.equal(describeFound(found, 0, null, SKY).value, "G = 16.9");
  assert.equal(describeSlices(null, SKY).value, "G = 13.50", "all the sources give a precise one");
});
