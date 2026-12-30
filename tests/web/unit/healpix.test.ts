import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { parquetReadObjects } from "hyparquet";
import { decompressZstd } from "hyparquet-compressors";

import { centreOf, direction, pixelAt } from "../../../web/src/healpix.ts";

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
