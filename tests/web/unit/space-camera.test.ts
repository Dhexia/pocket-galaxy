import assert from "node:assert/strict";
import { test } from "node:test";

import { direction, type Vector } from "../../../web/src/healpix.ts";
import { eyeOf, placeFrom } from "../../../web/src/space-camera.ts";

const [WIDTH, HEIGHT] = [1600, 1000];
const CENTRE = direction(266.405, -28.936);
const NORTH = direction(192.859, 27.128);
const times = (far: number, [x, y, z]: Vector): Vector => [far * x, far * y, far * z];

const eye = (far: number, longitude = 0, latitude = 0) => eyeOf({ far, longitude, latitude }, WIDTH, HEIGHT);

test("the Sun is at the centre of the screen, from anywhere", () => {
  for (const [longitude, latitude] of [[0, 0], [130, -40], [-75, 85]]) {
    assert.deepEqual(placeFrom(eye(500, longitude, latitude), [0, 0, 0]), [WIDTH / 2, HEIGHT / 2]);
  }
});

test("behind the Sun is the centre of the Galaxy, and its north is up", () => {
  const [x, y] = placeFrom(eye(1000), times(8000, CENTRE))!;
  assert.ok(Math.hypot(x - WIDTH / 2, y - HEIGHT / 2) < 1, `${x} ${y}`);

  const [left, top] = placeFrom(eye(1000), times(300, NORTH))!;
  assert.ok(Math.abs(left - WIDTH / 2) < 1 && top < HEIGHT / 2 - 200, `${left} ${top}`);
});

test("a source is half as far from the Sun on the screen when the visitor is twice as far", () => {
  const away = (far: number): number => HEIGHT / 2 - placeFrom(eye(far), times(300, NORTH))![1];
  assert.ok(Math.abs(away(1000) / away(2000) - 2) < 0.001);
});

test("the sky turns to the left when the visitor looks to the right", () => {
  // The Galactic longitude grows to the left of a map of the sky.
  const [x] = placeFrom(eye(1000, -20), times(8000, CENTRE))!;
  assert.ok(x < WIDTH / 2 - 100, `${x}`);
});

test("a source behind the visitor has no place on the screen", () => {
  assert.equal(placeFrom(eye(1000), times(-1200, CENTRE)), null);
  assert.ok(placeFrom(eye(1000), times(-800, CENTRE)));
});
