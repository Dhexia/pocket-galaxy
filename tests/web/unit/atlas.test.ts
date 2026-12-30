import assert from "node:assert/strict";
import { test } from "node:test";

import { Atlas } from "../../../web/src/atlas.ts";

test("a full atlas gives up the tile that was seen the longest ago", () => {
  const atlas = new Atlas(3);
  assert.deepEqual([10, 11, 12].map((tile) => atlas.place(tile)), [0, 1, 2]);
  atlas.see([10, 12]);

  assert.equal(atlas.place(13), 1);
  assert.equal(atlas.slotOf(11), undefined);
  assert.equal(atlas.slotOf(10), 0);
});

test("a tile in view is never given up", () => {
  const atlas = new Atlas(2);
  atlas.place(10);
  atlas.place(11);
  atlas.see([10, 11]);

  assert.equal(atlas.place(12), undefined);
  assert.equal(atlas.slotOf(10), 0);
  assert.equal(atlas.slotOf(11), 1);

  atlas.see([11]);
  assert.equal(atlas.place(12), 0);
});
