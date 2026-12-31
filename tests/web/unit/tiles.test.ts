import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { drawable, LAYERS, PIXELS, readColumns, runningTotals, stepDistance } from "../../../web/src/tiles.ts";

// Built by `make build` from the partition of region 0010, which is a sixteenth of this tile.
const TILE = new URL("../../data/journey-6-0.parquet", import.meta.url);
const BLOCKS = new URL("../../data/blocks.parquet", import.meta.url);
const DISTANCES = new URL("../../data/distances.parquet", import.meta.url);

test("a file in several blocks gives all its rows, or squares of the densest fields would stay empty", async () => {
  const { pixel, color } = await readColumns(new Uint8Array(readFileSync(BLOCKS)).buffer);

  assert.equal(pixel.length, 5000);
  assert.deepEqual(Array.from(pixel, Number), Array.from({ length: 5000 }, (_, row) => row));
  assert.deepEqual(Array.from(color), Array.from({ length: 5000 }, (_, row) => (row % 3 > 0 ? row % 100 : null)));
});

test("the last running total of a real tile holds every source", async () => {
  const columns = await readColumns(new Uint8Array(readFileSync(TILE)).buffer);
  const { density } = runningTotals(columns, 6);
  const last = density.subarray((LAYERS - 1) * PIXELS);

  // The density is in sources per pixel of level 10, and 256 of them make a pixel of level 6.
  assert.equal(last.reduce((sum, value) => sum + value) * 256, 1_555_638);
  assert.equal(last.filter((value) => value > 0).length, 256);
  for (let i = 0; i < (LAYERS - 1) * PIXELS; i++) assert.ok(density[i] <= density[i + PIXELS]);
});

test("a layer adds its sources and its colour to the layers before it", () => {
  const columns: Record<string, ArrayLike<number | null>> = { pixel: [PIXELS + 3] };
  for (let layer = 0; layer < LAYERS; layer++) {
    const name = String(layer).padStart(2, "0");
    columns[`sources_${name}`] = [layer === 1 ? 6 : layer === 4 ? 2 : layer === 9 ? 5 : 0];
    columns[`color_${name}`] = [layer === 1 ? 20 : layer === 4 ? 60 : null];
  }
  const { density, color } = runningTotals(columns, 10);
  const totals = Array.from({ length: LAYERS }, (_, layer) => density[layer * PIXELS + 3]);
  const colors = Array.from({ length: LAYERS }, (_, layer) => color[layer * PIXELS + 3]);

  assert.deepEqual(totals, [0, 6, 6, 6, 8, 8, 8, 8, 8, 13, 13, 13, 13, 13, 13, 13]);
  assert.equal(colors[0], 0, "no source, so no colour");
  // A mean of 1.0 mag, then (6 * 1.0 + 2 * 3.0) / 8 = 1.5 mag. Layer 9 has no colour to add.
  assert.equal(colors[1], 1 + 20 + 20);
  assert.equal(colors[4], 1 + 20 + 30);
  assert.equal(colors[15], colors[4]);
  assert.equal(density.reduce((sum, value) => sum + value), totals.reduce((a, b) => a + b));
});

test("a distance is inside the step that rules.sql gives it, and the page reads the middle of that step", async () => {
  const { name, distance, step } = await readColumns(new Uint8Array(readFileSync(DISTANCES)).buffer);
  const known = Array.from(name, (_, i) => i).filter((i) => distance[i] !== null);

  assert.ok(known.length > 0);
  for (const i of known) {
    const [start, middle, end] = [0, undefined, 1].map((part) => stepDistance(Number(step[i]), part));
    assert.ok(start < Number(distance[i]) && Number(distance[i]) <= end, `${name[i]}: from ${start} to ${end} pc`);
    assert.ok(Math.abs(middle / Math.sqrt(start * end) - 1) < 1e-12);
  }
});

test("the fullest pixel of the sky fits in a half float, or the graphics card would draw it black", () => {
  // The centre of Omega Centauri, at level 10. The largest half float is 65,504.
  const density = drawable(Float32Array.of(0, 0.5, 72_758));

  assert.deepEqual([...density], [0, 0.5, 65_504]);
  assert.ok(new Float16Array(density).every(Number.isFinite));
});
