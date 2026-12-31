import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { distanceOf, packSources } from "../../../web/src/sources.ts";
import { readColumns } from "../../../web/src/tiles.ts";

const DISTANCES = new URL("../../data/distances.parquet", import.meta.url);

test("the distance of a source is known in the same cases as in rules.sql, and it is the same one", async () => {
  const columns = await readColumns(new Uint8Array(readFileSync(DISTANCES)).buffer);
  const cases = Array.from(columns.name, (name, i) => ({
    name,
    measure: {
      parallax: columns.parallax[i] as number | null,
      overError: columns.parallax_over_error[i] as number | null,
      bias: columns.bias[i] as number | null,
      unreliable: columns.unreliable[i] as unknown as boolean | null,
    },
    distance: columns.distance[i],
  }));

  assert.ok(cases.length > 0);
  for (const { name, measure, distance } of cases) assert.equal(distanceOf(measure), distance, String(name));
});

test("a source keeps its exact colour, on a scale where zero means none", () => {
  const colors = [-0.05, 0.013, null, 90];
  const { looks } = packSources("bright", colors.map((color) => ({ at: [1, 0, 0], magnitude: 9, color, distance: null })), []);

  const drawn = colors.map((_, i) => Number(looks[3 * i + 1].toFixed(2)));

  assert.deepEqual(drawn, [20, 21.26, 0, 255]);
});
