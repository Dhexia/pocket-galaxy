import assert from "node:assert/strict";
import { test } from "node:test";

import { layerChart, lineOf, sliceChart, spaceChart } from "../../../web/src/chart.ts";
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
  assert.deepEqual(bars.map(({ here }) => here), [0.25, 0, 1, ...Array(12).fill(0), null]);
});

test("the 3D view has the same bars, without the sources that have no distance", () => {
  const [layers, space] = [layerChart(SKY, 3, null), spaceChart(SKY, 3)];

  assert.deepEqual(space.bars, layers.bars.slice(0, LAYERS - 1));
  assert.ok(space.ticks.length > 0);
  for (const [i, [text, at]] of space.ticks.entries()) {
    const [name, place] = layers.ticks[i];
    assert.equal(text, name);
    assert.ok(Math.abs(at * space.bars.length - place * layers.bars.length) < 1e-9, `${text} is at the edge of the same bar`);
  }
});

test("the line of a limit is where the bars cross one half", () => {
  const found = {
    limit: 17, shares: fill(SLICES, { 9: 1 }), running: [], totals: [], known: [],
  };
  const { bars, last, limits } = sliceChart(SKY, null, found);

  assert.equal(last, null);
  // One half is between the centres of slices 2 and 3, so at their common edge. G = 17 starts slice 10.
  assert.deepEqual(limits, [3 / SLICES, 10 / SLICES]);
  assert.equal(bars[0].height, 0, "a slice needs 20 sources");
  assert.deepEqual([bars[8].here, bars[9].here], [0, 1]);
  assert.deepEqual(sliceChart(SKY, null, { ...found, limit: Infinity }).limits, [3 / SLICES, null]);
  assert.deepEqual(sliceChart(SKY, 5, found).limits, [], "a share has no limit to show");
});

test("the line of a pixel is flat over each bar, and cut where there is no value", () => {
  const bars = [0.25, 1, null, null, 0].map((here) => ({ height: 0.5, here }));
  assert.equal(lineOf(bars), "M0 0.75H1L1 0H2M4 1H5");
  assert.equal(lineOf(bars.map(({ height }) => ({ height, here: null }))), "", "nothing before a click");
});
