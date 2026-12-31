import assert from "node:assert/strict";
import { test } from "node:test";

import { packSources } from "../../../web/src/sources.ts";

test("a source keeps its exact colour, on a scale where zero means none", () => {
  const colors = [-0.05, 0.013, null, 90];
  const { looks } = packSources("bright", colors.map((color) => ({ at: [1, 0, 0], magnitude: 9, color, distance: null })), []);

  const drawn = colors.map((_, i) => Number(looks[3 * i + 1].toFixed(2)));

  assert.deepEqual(drawn, [20, 21.26, 0, 255]);
});
