import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { parquetReadObjects } from "hyparquet";
import { decompressZstd } from "hyparquet-compressors";

import { centreOf, direction, inDisc, pixelAt, pixelsIn, positionOf } from "../../../web/src/healpix.ts";

const SKY = new URL("../../data/sky.parquet", import.meta.url);

test("real sources fall in the pixel given by the catalogue, at every level", async () => {
  const sources = await parquetReadObjects({
    file: new Uint8Array(readFileSync(SKY)).buffer,
    compressors: { ZSTD: (input) => decompressZstd(input) },
  });
  assert.equal(sources.length, 108);
  for (const { _healpix_29, ra, dec } of sources) {
    for (let level = 0; level <= 10; level++) {
      const expected = Number(_healpix_29 >> BigInt(2 * (29 - level)));
      assert.equal(pixelAt(level, direction(ra, dec)), expected, `${ra} ${dec} level ${level}`);
    }
    const [east, north] = positionOf(direction(ra, dec));
    assert.ok(Math.abs(east - ra) < 1e-9 && Math.abs(north - dec) < 1e-9, `${ra} ${dec}`);
    // Pixels are not square, but no source is farther from the centre than their mean side.
    const [x, y, z] = centreOf(24, Number(_healpix_29 >> 10n));
    const [a, b, c] = direction(ra, dec);
    assert.ok(Math.hypot(x - a, y - b, z - c) < Math.sqrt(Math.PI / 3) / 2 ** 24);
  }
});

test("the centre of each pixel of the sky falls in that pixel", () => {
  for (const level of [0, 1, 6]) {
    for (let pixel = 0; pixel < 12 * 4 ** level; pixel++) {
      assert.equal(pixelAt(level, centreOf(level, pixel)), pixel);
    }
  }
});

test("the pixels in a disc are those that a search through the whole sky finds, in as few ranges as possible", () => {
  // Around a pole, on the corner of three faces, and in the middle of one.
  for (const centre of [direction(0, 90), centreOf(6, 4 ** 6 - 1), centreOf(6, 5 * 4 ** 6 + 1234)]) {
    for (const radius of [0.001, 0.05, 0.4]) {
      const expected = Array.from({ length: 12 * 4 ** 6 }, (_, pixel) => pixel)
        .filter((pixel) => inDisc({ centre, radius }, centreOf(6, pixel)));

      const ranges = pixelsIn({ centre, radius }, 6);

      const found = ranges.flatMap(([first, last]) => Array.from({ length: last - first + 1 }, (_, i) => first + i));
      assert.deepEqual(found, expected);
      assert.ok(ranges.every(([first], i) => i === 0 || ranges[i - 1][1] + 1 < first));
    }
  }
});
