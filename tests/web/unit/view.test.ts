import assert from "node:assert/strict";
import { test } from "node:test";

import { centreOf, direction, pixelAt } from "../../../web/src/healpix.ts";
import { directionAt, hold, levelFor, lookAt, placeOf, tilesInView, wayBetween, wholeSky } from "../../../web/src/view.ts";

const PLEIADES = direction(56.75, 24.12);
const sky = wholeSky(1600, 1000);
const close = { ...lookAt(sky, PLEIADES), scale: 6000 };

test("the centre of the Galaxy is at the centre of the whole sky", () => {
  const [x, y] = placeOf(sky, direction(266.405, -28.936));
  assert.ok(Math.hypot(x - 800, y - 500) < 0.1);
});

test("a place on the screen and its direction match, over the whole sky", () => {
  for (const view of [sky, close, { ...sky, longitude: 2, latitude: -1 }]) {
    for (let x = 5; x < 1600; x += 45) {
      for (let y = 5; y < 1000; y += 45) {
        const found = directionAt(view, x, y);
        if (!found) continue;
        const [a, b] = placeOf(view, found);
        assert.ok(Math.hypot(a - x, b - y) < 1e-6, `${x} ${y} became ${a} ${b}`);
      }
    }
  }
});

test("the corners of the screen are outside the sky", () => {
  assert.equal(directionAt(sky, 2, 2), null);
  assert.ok(directionAt(close, 2, 2));
});

test("equal areas of sky cover equal areas of the screen", () => {
  // Cells of level 3 are small enough to be counted through points of the screen, one pixel apart.
  const counts = new Array<number>(12 * 4 ** 2).fill(0);
  for (let x = 0; x < 1600; x++) {
    for (let y = 0; y < 1000; y++) {
      const found = directionAt(sky, x + 0.5, y + 0.5);
      if (found) counts[pixelAt(2, found)]++;
    }
  }
  const mean = counts.reduce((a, b) => a + b) / counts.length;
  for (const count of counts) assert.ok(Math.abs(count / mean - 1) < 0.02);
});

test("a direction held by the pointer stays under it", () => {
  for (const view of [close, sky]) {
    const held = directionAt(view, 700, 450)!;
    const moved = hold({ ...view, scale: view.scale * 1.5 }, held, 760, 420);
    const [x, y] = placeOf(moved, held);
    assert.ok(Math.hypot(x - 760, y - 420) < 0.5, `${x} ${y}`);
  }
});

test("a way starts from one view and ends on the other", () => {
  const far = { ...lookAt(sky, direction(201.697, -47.48)), scale: 9000 };
  for (const [from, to] of [[sky, close], [close, far], [far, sky], [close, { ...close, scale: 9000 }], [close, close]]) {
    const { at } = wayBetween(from, to);
    for (const key of ["scale", "longitude", "latitude"] as const) {
      assert.ok(Math.abs(at(0)[key] - from[key]) < 1e-6, `${key} starts at ${at(0)[key]}, not ${from[key]}`);
    }
    assert.deepEqual(at(1), to);
  }
});

test("the sky never rushes by on the way from one close view to another", () => {
  const far = { ...lookAt(sky, direction(201.697, -47.48)), scale: 9000 };
  const { at } = wayBetween(close, far);
  let [last, fastest, widest] = [at(0), 0, Infinity];
  for (let step = 1; step <= 1000; step++) {
    const view = at(step / 1000);
    const [x, y] = placeOf(last, directionAt(view, 800, 500)!);
    fastest = Math.max(fastest, Math.hypot(x - 800, y - 500));
    widest = Math.min(widest, view.scale);
    last = view;
  }
  // At the closer scale, the places are 13 screens apart. A steady move would cover 13 pixels at each step.
  assert.ok(fastest < 10, `${fastest} pixels in a thousandth of the way`);
  assert.ok(widest < close.scale / 4, "it steps back");
  assert.ok(widest >= sky.scale, "it never shows more than the whole sky");
});

test("a way takes the shorter side of the sky", () => {
  const { at } = wayBetween({ ...close, longitude: 3, latitude: 0 }, { ...close, longitude: -3, latitude: 0 });
  assert.ok(Math.abs(at(0.5).longitude) > 3);
});

test("the view needs every tile of the whole sky, and few of them once zoomed in", () => {
  assert.equal(tilesInView(sky, 6).length, 12);
  assert.equal(tilesInView(sky, 8).length, 192);

  const tiles = tilesInView(close, 10);
  assert.equal(tiles[0], pixelAt(4, PLEIADES), "the tile at the centre comes first");
  for (let tile = 0; tile < 3072; tile++) {
    const [x, y] = placeOf(close, centreOf(4, tile));
    const facing = Math.hypot(...centreOf(4, tile).map((v, i) => v - PLEIADES[i])) < 1;
    if (facing && x > 0 && x < 1600 && y > 0 && y < 1000) assert.ok(tiles.includes(tile));
  }
  assert.ok(tiles.length < 40, `${tiles.length}`);
});

test("finer levels are read once their tiles are few enough to fill the screen", () => {
  const levels = [6, 8, 10];
  assert.equal(levelFor(sky, 2, levels), 8);
  assert.equal(levelFor(close, 2, levels), 10);
  for (let scale = sky.scale; scale < 400_000; scale *= 1.05) {
    const view = { ...close, scale };
    const level = levelFor(view, 2, levels);
    assert.ok(tilesInView(view, level).length <= 240, `level ${level} at scale ${scale}`);
  }
});

test("a level finer than the screen is not read", () => {
  const small = wholeSky(320, 160);
  assert.equal(levelFor({ ...small, scale: small.scale * 3 }, 1, [6, 8, 10]), 6);
});
