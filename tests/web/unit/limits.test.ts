import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  centresOf, countSlices, limitOf, runningCounts, scienceTile, shareOf, SLICES, toByte,
} from "../../../web/src/limits.ts";
import { PIXELS, readColumns, type Columns } from "../../../web/src/tiles.ts";

const BOUNDS = [11, ...Array.from({ length: 16 }, (_, k) => 13 + k / 2)];
const read = (name: string): Promise<Columns> =>
  readColumns(new Uint8Array(readFileSync(new URL(`../../data/${name}`, import.meta.url))).buffer);

/** The columns of a tile that holds these [pixel, slice, sources, known distances]. */
function columnsOf(counts: readonly (readonly [number, number, number, number])[]): Columns {
  const pixels = [...new Set(counts.map(([pixel]) => pixel))];
  const columns: Record<string, number[]> = { pixel: pixels };
  for (let slice = 0; slice < SLICES; slice++) {
    const cells = pixels.map((pixel) => counts.find(([p, s]) => p === pixel && s === slice) ?? [0, 0, 0, 0]);
    const name = String(slice).padStart(2, "0");
    columns[`total_${name}`] = cells.map(([, , total]) => total);
    columns[`known_${name}`] = cells.map(([, , , known]) => known);
  }
  return columns;
}

test("FR-02: the limits of a real tile are those of the second program", async () => {
  // Every pixel of level 8 around the Pleiades, computed by tests/generate/limits.py from the sources.
  const expected = await read("limits.parquet");
  const levels = countSlices(await read("science-8-1.parquet"), 8);
  const centres = centresOf(BOUNDS);

  const gaps = Array.from(expected.pixel, (pixel, row) => {
    const at = Number(pixel) % PIXELS;
    const limit = limitOf(centres.map((_, slice) => shareOf(levels, slice, at)), centres);
    return Math.abs(limit! - Number(expected.magnitude[row]));
  });

  assert.equal(gaps.length, PIXELS);
  assert.ok(Math.max(...gaps) <= 0.01, `a gap of ${Math.max(...gaps)} mag`);
});

test("a slice with few sources takes the share of the first parent that has enough", () => {
  const columns = columnsOf([[4096, 5, 19, 19], [4097, 5, 1, 0], [4096 + 8, 5, 80, 5]]);
  const levels = countSlices(columns, 8);
  assert.equal(levels.length, 3);
  assert.equal(shareOf(levels, 5, 0), 19 / 20);
  assert.equal(shareOf(levels, 5, 4), 24 / 100, "only level 6 has 20 sources around this pixel");
  assert.equal(shareOf(levels, 6, 0), null);
  // Level 6 is the coarsest: a pixel has no parent there.
  assert.equal(shareOf(countSlices(columns, 6), 5, 0), null);
});

test("pixels without a limit fall in three cases", () => {
  const centres = [10, 12, 13.25];
  assert.equal(limitOf([null, 0.4, 0.9], centres), -Infinity);
  assert.equal(limitOf([0.9, null, 0.5], centres), Infinity);
  assert.equal(limitOf([null, null, null], centres), null);
  assert.equal(limitOf([1, null, 0], centres), (10 + 13.25) / 2);
});

test("the share up to a magnitude adds the slices before it", () => {
  const columns = columnsOf([[0, 0, 20, 20], [0, 3, 60, 20], [0, 17, 20, 0]]);
  const running = runningCounts(countSlices(columns, 6));
  assert.deepEqual([0, 2, 3, 16, 17].map((slice) => shareOf(running, slice, 0)), [1, 1, 0.5, 0.5, 0.4]);
});

test("a byte keeps the special cases apart from the scale", () => {
  assert.equal(toByte(null, 13, 19), 0);
  assert.equal(toByte(-Infinity, 13, 19), 1);
  assert.deepEqual([12, 13, 16, 19, 20].map((value) => toByte(value, 13, 19)), [2, 2, 128, 254, 254]);
  assert.equal(toByte(Infinity, 13, 19), 255);
});

test("a tile holds one image per slice, then the limits", () => {
  const { values } = scienceTile(columnsOf([[7, 2, 20, 20], [7, 4, 20, 0]]), 6, BOUNDS);
  const images = Array.from({ length: SLICES + 1 }, (_, image) => values[image * PIXELS + 7]);
  assert.equal(values.length, (SLICES + 1) * PIXELS);
  assert.deepEqual(images.slice(0, 5), [0, 0, 254, 254, 128]);
  assert.ok(images[SLICES] > 1 && images[SLICES] < 255);
  assert.equal(values[8], 0, "a pixel outside the data stays empty");
});
