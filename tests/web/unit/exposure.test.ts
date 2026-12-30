import assert from "node:assert/strict";
import { test } from "node:test";

import { exposureOf, sampleDensity, towards } from "../../../web/src/exposure.ts";
import { LAYERS, PIXELS } from "../../../web/src/tiles.ts";

// A tile where every pixel of a layer has the same density.
const flat = (density: (layer: number) => number): Float32Array =>
  sampleDensity(Float32Array.from({ length: LAYERS * PIXELS }, (_, i) => density(Math.floor(i / PIXELS))));

test("black and white follow the darkest and the brightest tile in view", () => {
  const tiles = [flat(() => 1), flat(() => 100)];
  assert.deepEqual(exposureOf(tiles, 15), { black: 1, white: 100 });
});

test("each layer has its own exposure, and moves to another one without passing it", () => {
  const tiles = [flat((layer) => 4 ** layer)];
  const [from, to] = [exposureOf(tiles, 3), exposureOf(tiles, 4)];
  assert.deepEqual([from.white, to.white], [64, 256]);
  assert.ok(Math.abs(towards(from, to, 0.5).white - 128) < 1e-9);
  assert.equal(towards({ ...to, white: 256.1 }, to, 0.5), to, "it stops once the eye sees no difference");
});

test("pixels outside the data do not change the exposure", () => {
  const density = new Float32Array(LAYERS * PIXELS);
  for (let layer = 0; layer < LAYERS; layer++) density[layer * PIXELS] = layer < 5 ? 0 : 7;
  assert.deepEqual(exposureOf([sampleDensity(density)], 15), { black: 7, white: 7 });
  assert.equal(exposureOf([sampleDensity(density)], 2).black, 0);
  assert.ok(exposureOf([sampleDensity(new Float32Array(LAYERS * PIXELS))], 15).white > 0);
});
