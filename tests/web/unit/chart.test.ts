import assert from "node:assert/strict";
import { test } from "node:test";

import { layerChart, sliceChart } from "../../../web/src/chart.ts";
import { SLICES } from "../../../web/src/limits.ts";
import { LAYERS } from "../../../web/src/tiles.ts";

const fill = (length: number, values: Record<number, number>, rest = 0): number[] =>
  Array.from({ length }, (_, i) => values[i] ?? rest);

const SKY = {
  layer_bounds: Array.from({ length: LAYERS - 2 }, (_, k) => 100 * 2 ** (k / 2)),
  layer_sources: fill(LAYERS, { 0: 10, 1: 40, 15: 900 }),
  slice_bounds: [11, ...Array.from({ length: SLICES - 2 }, (_, k) => 13 + k / 2)],
  slice_sources: fill(SLICES, { 0: 19 }, 100),
  slice_known: fill(SLICES, { 0: 19, 1: 80, 2: 60, 3: 40 }),
};

test("a pixel is next to its own fullest layer, and the sources without a distance stay out of the scale", () => {
  // As the page reads them: the totals up to each layer.
  const totals = fill(LAYERS, { 0: 2, 1: 2, 15: 90 }, 10);
  const { bars, last } = layerChart(SKY, 3, { totals, colors: [] });

  assert.equal(last, 3);
  assert.deepEqual(bars.map(({ height }) => height), fill(LAYERS, { 0: 0.25, 1: 1, 15: 1 }));
  assert.deepEqual(bars.map(({ mark }) => mark), [0.25, 0, 1, ...Array(12).fill(0), null]);
});

test("the line of a limit is where the bars cross one half", () => {
  const found = {
    limit: 17, shares: fill(SLICES, { 9: 1 }), borrowed: [...Array(SLICES)].map((_, slice) => slice === 9),
    running: [], totals: [], known: [],
  };
  const { bars, last, limits } = sliceChart(SKY, null, found);

  assert.equal(last, null);
  // One half is between the centres of slices 2 and 3, so at their common edge. G = 17 starts slice 10.
  assert.deepEqual(limits, [3 / SLICES, 10 / SLICES]);
  assert.equal(bars[0].height, 0, "a slice needs 20 sources");
  assert.deepEqual([bars[9].mark, bars[9].wider, bars[8].wider], [1, true, false]);
  assert.deepEqual(sliceChart(SKY, null, { ...found, limit: Infinity }).limits, [3 / SLICES, null]);
  assert.deepEqual(sliceChart(SKY, 5, found).limits, [], "a share has no limit to show");
});
