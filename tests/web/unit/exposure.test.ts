import assert from "node:assert/strict";
import { test } from "node:test";

import { exposureOf, sampleDensity } from "../../../web/src/exposure.ts";
import { LAYERS, PIXELS } from "../../../web/src/tiles.ts";

// A tile where every pixel of a layer has the same density.
const flat = (density: (layer: number) => number): Float32Array =>
  sampleDensity(Float32Array.from({ length: LAYERS * PIXELS }, (_, i) => density(Math.floor(i / PIXELS))));

test("black and white follow the darkest and the brightest tile in view", () => {
  const tiles = [flat(() => 1), flat(() => 100)];
  assert.deepEqual(exposureOf(tiles, 15), { black: 1, white: 100 });
});

test("the exposure moves smoothly between two layers", () => {
  const tiles = [flat((layer) => 4 ** layer)];
  assert.equal(exposureOf(tiles, 3).white, 64);
  assert.ok(Math.abs(exposureOf(tiles, 3.5).white - 128) < 1e-9);
});

test("pixels outside the data do not change the exposure", () => {
  const density = new Float32Array(LAYERS * PIXELS);
  for (let layer = 0; layer < LAYERS; layer++) density[layer * PIXELS] = layer < 5 ? 0 : 7;
  assert.deepEqual(exposureOf([sampleDensity(density)], 15), { black: 7, white: 7 });
  assert.equal(exposureOf([sampleDensity(density)], 2).black, 0);
  assert.ok(exposureOf([sampleDensity(new Float32Array(LAYERS * PIXELS))], 15).white > 0);
});
