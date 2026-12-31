import assert from "node:assert/strict";
import { test } from "node:test";

import { direction } from "../../../web/src/healpix.ts";
import type { Label } from "../../../web/src/names.ts";
import { eyeOf } from "../../../web/src/space-camera.ts";
import { nameMarks, ringAround } from "../../../web/src/space-marks.ts";

const LINE = 20;
const seenFrom = (far: number, longitude = 25): Label[] =>
  nameMarks(eyeOf({ far, longitude, latitude: -24 }, 1100, 900));
const namesFrom = (far: number): string[] => seenFrom(far).map(({ name }) => name);

test("a ring is around the Sun, in the plane of the Galaxy", () => {
  const [x, y, z] = direction(192.859, 27.128);
  for (const at of ringAround(1000, 12)) {
    assert.ok(Math.abs(Math.hypot(...at) - 1000) < 1e-6);
    assert.ok(Math.abs(x * at[0] + y * at[1] + z * at[2]) < 0.1, "not a tenth of a parsec to its north");
  }
});

test("the Sun has its name from everywhere, and the others when there is room for them", () => {
  assert.deepEqual(namesFrom(15), ["Sun"]);
  assert.ok(["Sun", "Pleiades", "100 pc"].every((name) => namesFrom(280).includes(name)), `${namesFrom(280)}`);
  assert.ok(["Sun", "Galactic centre", "1 kpc"].every((name) => namesFrom(5400).includes(name)), `${namesFrom(5400)}`);
  assert.ok(!namesFrom(5400).includes("Pleiades"));
});

test("a name is never over another one", () => {
  for (let far = 15; far < 30_000; far *= 1.2) {
    for (let longitude = 0; longitude < 360; longitude += 30) {
      const labels = seenFrom(far, longitude);
      for (const [i, one] of labels.entries()) {
        for (const other of labels.slice(i + 1)) {
          const apart = Math.abs(one.y - other.y) >= LINE
            || one.left >= other.left + other.width || other.left >= one.left + one.width;
          assert.ok(apart, `${one.name} and ${other.name} from ${far.toFixed(0)} pc`);
        }
      }
    }
  }
});
