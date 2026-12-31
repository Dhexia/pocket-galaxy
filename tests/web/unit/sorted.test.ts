import assert from "node:assert/strict";
import { test } from "node:test";

import { boundsOf } from "../../../web/src/sorted.ts";
import { packSources, type Sources } from "../../../web/src/sources.ts";

const read = (looks: readonly (readonly [color: number | null, magnitude: number])[]): Sources =>
  packSources("esa", looks.map(([color, magnitude]) => ({ at: [1, 0, 0], color, magnitude, distance: null })), []);

test("the chart holds the sources that it sorts, on round values, and leaves out the rare ones far from the others", () => {
  const crowd = Array.from({ length: 1000 }, (_, i) => [0.62 + (i % 100) / 60, 12.3 + (i % 100) / 12] as const);

  const bounds = boundsOf(read([...crowd, [-3, 4], [9, 25]]));

  assert.deepEqual(bounds, { bluest: 0.5, reddest: 2.5, brightest: 12, faintest: 21 });
});

test("a source without a colour does not count in the bounds, since the chart has no place for it", () => {
  const alone = boundsOf(read([[1.2, 14.4], [null, 20.9]]));

  assert.deepEqual(alone, { bluest: 1, reddest: 1.5, brightest: 14, faintest: 15 });
});

test("the chart has bounds even on a whole number, or without any colour", () => {
  assert.deepEqual(boundsOf(read([[1, 14]])), { bluest: 1, reddest: 1.5, brightest: 14, faintest: 15 });
  assert.deepEqual(boundsOf(read([[null, 20.9]])), { bluest: -0.5, reddest: 4.5, brightest: 2, faintest: 21 });
});
