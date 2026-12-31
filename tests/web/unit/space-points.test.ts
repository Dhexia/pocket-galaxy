import assert from "node:assert/strict";
import { test } from "node:test";

import { direction, pixelAt } from "../../../web/src/healpix.ts";
import { packPoints, spreadOf } from "../../../web/src/space-points.ts";
import { stepDistance } from "../../../web/src/tiles.ts";

const LEVEL = 19;
const PLEIADES = direction(56.601, 24.114);
// A pixel of the last level, in the middle of the arcminute that holds them.
const PIXEL = (pixelAt(12, PLEIADES) + 0.5) * 4 ** (LEVEL - 12);
// From 133 to 137 parsecs.
const STEP = 11;

test("a source of the Pleiades is 135 parsecs away from the Sun, in their direction", () => {
  const { places } = packPoints({ pixel: [BigInt(PIXEL)], magnitude: [45], color: [2], distance: [STEP] }, LEVEL);

  const far = Math.hypot(...places);
  assert.ok(Math.abs(far - 135) < 2.5, `${far} parsecs`);
  PLEIADES.forEach((part, i) => assert.ok(Math.abs(places[i] / far - part) < 0.0005, `${places}`));
});

test("the graphics card gets the magnitude in tenths, and zero for a missing colour", () => {
  const pixel = [1n, 2n, 3n];
  const { looks } = packPoints({ pixel, magnitude: [45, 140, 98], color: [2, null, -20], distance: [1, 2, 3] }, LEVEL);
  // Colours are in steps above BP - RP = -1.05, as in the tiles.
  assert.deepEqual([...looks], [23, 45, 0, 140, 1, 98]);
});

test("the sources of a step fill it evenly, so that no shell surrounds the Sun", () => {
  const pixel = Array.from({ length: 50_000 }, (_, i) => PIXEL + 32 * i);
  const [start, end] = [stepDistance(STEP, 0), stepDistance(STEP, 1)];
  const parts = pixel.map(spreadOf);

  const bins = new Array<number>(10).fill(0);
  for (const part of parts) {
    const far = stepDistance(STEP, part);
    assert.ok(far >= start && far <= end);
    bins[Math.min(9, Math.floor(10 * part))]++;
  }
  for (const count of bins) assert.ok(Math.abs(count / 5000 - 1) < 0.1, `${bins}`);
  // Neighbours in the sky do not follow each other in distance, or they would draw lines.
  const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
  const together = mean(parts.slice(1).map((part, i) => (part - 0.5) * (parts[i] - 0.5)));
  assert.ok(Math.abs(together) * 12 < 0.03, `${12 * together}`);
});

test("a source has the same place at each visit", () => {
  const columns = { pixel: [7n, 32_000_000_007n], magnitude: [90, 90], color: [0, 0], distance: [STEP, STEP] };
  assert.deepEqual(packPoints(columns, LEVEL), packPoints(columns, LEVEL));
  assert.equal(spreadOf(32_000_000_007).toFixed(4), "0.9409");
});
