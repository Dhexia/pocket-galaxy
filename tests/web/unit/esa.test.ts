import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { BYTES_PER_ROW, COLUMNS, END_OF_FILE, filesOf, regionsOf, type RegionSizes } from "../../../web/src/esa-files.ts";
import { estimateRead } from "../../../web/src/esa-weight.ts";
import { centreOf, direction, inDisc, pixelAt, pixelsIn, type Disc } from "../../../web/src/healpix.ts";
import { readColumns } from "../../../web/src/tiles.ts";

const open = (path: string): Buffer => readFileSync(new URL(`../../../${path}`, import.meta.url));
const SIZES = JSON.parse(open("web/src/esa-files.json").toString()) as RegionSizes;
const PLEIADES: Disc = { centre: direction(56.74, 24.09), radius: 0.9 * (Math.PI / 180) };

test("every real source of the Pleiades is in the pixels to read, even if it has left the one of its number", async () => {
  // Real sources, down to magnitude 15.
  const { source_id, ra, dec } = await readColumns(new Uint8Array(open("tests/data/pleiades.parquet")).buffer);
  const pixels = regionsOf(PLEIADES, SIZES).flatMap((region) => region.pixels);
  let [read, moved] = [0, 0];
  for (let i = 0; i < ra.length; i++) {
    const at = direction(Number(ra[i]), Number(dec[i]));
    if (!inDisc(PLEIADES, at)) continue;
    const own = Number(BigInt(source_id[i]!) >> 35n);
    read++;
    if (own !== pixelAt(12, at)) moved++;
    assert.ok(pixels.some(([first, last]) => first <= own && own <= last), `source ${source_id[i]}`);
  }
  assert.ok(read > 1000 && moved > 0, `${read} sources, ${moved} of them in another pixel`);
});

test("a disc on the edge of two regions reads a part of each one, in all their files", () => {
  // Region 000 is the first pixel of level 2, and ends where region 0010, of level 3, starts.
  const edge = 4 ** 10;
  const disc = { centre: centreOf(12, edge + 2 * 4 ** 8), radius: 1e-3 };
  const [before, after, ...others] = regionsOf(disc, { "000": [900], "0010": [700, 80] });

  assert.deepEqual([before.name, after.name, others.length], ["000", "0010", 0]);
  assert.ok(before.pixels.at(-1)![1] < edge && after.pixels[0][0] >= edge);
  const folder = "https://cdn.gea.esac.esa.int/Gaia/gdr4/GaiaSource/data/region=0010/sector_001";
  assert.deepEqual(filesOf(after), [
    { url: `${folder}/GaiaSource_0010_001_001.parquet`, bytes: 700, pixels: after.pixels },
    { url: `${folder}/GaiaSource_0010_001_002.parquet`, bytes: 80, pixels: after.pixels },
  ]);
});

test("the weight of a row is that of its columns over the whole catalogue", () => {
  const rows = open("docs/column_sizes.csv").toString().trim().split("\n").map((line) => line.split(","));
  const weights = new Map(rows.map((row) => [row[0], Number(row.at(-1))]));

  const total = COLUMNS.reduce((sum, column) => sum + weights.get(column)!, 0);

  assert.ok(Math.abs(total - BYTES_PER_ROW) < 0.05, `${total}`);
});

test("a read weighs the end of each file, its rows, and the rest of the pages that they start in", () => {
  // Sixteen pixels of level 12 make one of level 10, and its 1,600 sources.
  const weigh = (pixels: [number, number][], sizes = [1]): number =>
    estimateRead(PLEIADES, [{ name: "000", sizes, pixels }], () => 1600)!.bytes;
  const bytesOf = (rows: number, files = 1): number => files * END_OF_FILE + rows * BYTES_PER_ROW;

  assert.equal(weigh([[0, 9]]), bytesOf(1000 + 20_000));
  assert.equal(weigh([[0, 9]], [1, 1, 1]), bytesOf(1000 + 20_000, 3));
  // On average, two ranges 5,000 rows apart touch the pages of 5,000 rows more, and never more than one page.
  assert.equal(weigh([[0, 9], [60, 69]]), bytesOf(1000 + 20_000 + 1000 + 5000));
  assert.equal(weigh([[0, 9], [5000, 5009]]), bytesOf(1000 + 20_000 + 1000 + 20_000));
});

test("the sources of a disc are counted from the tiles, even if one of them has not come yet", () => {
  const regions = regionsOf(PLEIADES, SIZES);
  const pixels = pixelsIn(PLEIADES, 12).reduce((sum, [first, last]) => sum + last - first + 1, 0);
  const half = (pixel: number): number | null => (pixel % 2 === 0 ? 32 : null);

  assert.equal(estimateRead(PLEIADES, regions, () => 32)!.sources, 2 * pixels);
  assert.ok(Math.abs(estimateRead(PLEIADES, regions, half)!.sources / (2 * pixels) - 1) < 1e-9);
  assert.equal(estimateRead(PLEIADES, regions, () => null), null);
});
