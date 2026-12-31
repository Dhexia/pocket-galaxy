import assert from "node:assert/strict";
import { test } from "node:test";

import { covers, zoneOf, zoomOn } from "../../../web/src/esa-zone.ts";
import { direction, inDisc } from "../../../web/src/healpix.ts";
import { directionAt, hold, lookAt, wholeSky, zoomed, type View } from "../../../web/src/view.ts";

const OMEGA = direction(201.697, -47.48);
const HOME = wholeSky(1112, 900);
const VIEW = zoomed(lookAt(HOME, OMEGA), zoomOn(0.002, HOME));

const move = (view: View, x: number): View => hold(view, directionAt(view, view.width / 2, view.height / 2)!, view.width / 2 + x, view.height / 2);

test("a read holds the whole screen, and a way to its place comes as close as needed", () => {
  const zone = zoneOf(VIEW);

  assert.ok(Math.abs(zone.radius - 0.002) < 1e-9);
  for (const [x, y] of [[0, 0], [1112, 0], [0, 900], [1112, 900]]) assert.ok(inDisc(zone, directionAt(VIEW, x, y)!), `${x}, ${y}`);
});

test("a read is kept from closer, and until it no longer holds most of the screen", () => {
  const zone = zoneOf(VIEW);

  for (const near of [VIEW, zoomed(VIEW, 4), zoomed(VIEW, 1 / 1.4), move(VIEW, 200)]) assert.ok(covers(zone, near));
  for (const far of [HOME, zoomed(VIEW, 1 / 1.6), move(VIEW, 300)]) assert.ok(!covers(zone, far));
});
