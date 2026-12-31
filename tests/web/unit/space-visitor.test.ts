import assert from "node:assert/strict";
import { test } from "node:test";

// Node has no screen, and so no visitor who asks for less motion.
globalThis.matchMedia = () => ({ matches: false }) as MediaQueryList;
const { Visitor } = await import("../../../web/src/space-visitor.ts");

const FRAME = 16;
// The bounds of the layers in rules.sql.
const arrive = () => new Visitor([100, 100 * Math.SQRT2], () => {});

/** Draws frames until the visitor rests. */
function settle(visitor: ReturnType<typeof arrive>, now = 0): void {
  while (visitor.advance(now, FRAME)) now += FRAME;
}

test("leaving the Sun starts next to it, only goes away, and ends at home", (t) => {
  t.mock.method(performance, "now", () => 0);
  const visitor = arrive();
  const home = visitor.stand;
  visitor.drag([300, 90], 4);

  visitor.leave();
  visitor.advance(0, FRAME);
  assert.ok(visitor.stand.far < 20, `${visitor.stand.far} parsecs`);
  let last = 0;
  for (let now = 0; now <= 14_000; now += 10) {
    visitor.advance(now, FRAME);
    assert.ok(visitor.stand.far >= last);
    last = visitor.stand.far;
  }
  assert.deepEqual(visitor.stand, home);
});

test("a drag stops the flight where it is", (t) => {
  t.mock.method(performance, "now", () => 0);
  const visitor = arrive();
  visitor.leave();
  visitor.advance(7000, FRAME);
  const { far } = visitor.stand;

  visitor.grab([0, 0]);
  visitor.drag([50, 0], 1);
  settle(visitor, 7000);
  assert.equal(visitor.stand.far, far);
});

test("the way home takes the shorter turn", () => {
  const visitor = arrive();
  const home = visitor.stand;
  visitor.grab([0, 0]);
  // Almost two turns.
  visitor.drag([2000, 0], 1);
  settle(visitor);
  const before = visitor.stand.longitude;

  visitor.flyHome();
  settle(visitor);
  assert.ok(Math.abs(visitor.stand.longitude - before) <= 180, `${before} to ${visitor.stand.longitude}`);
  assert.equal(Math.abs(visitor.stand.longitude - home.longitude) % 360, 0);
});

test("the visitor goes neither over a pole, nor out of the scale", () => {
  const visitor = arrive();
  visitor.grab([0, 0]);
  visitor.drag([0, 5000], 1e9);
  settle(visitor);
  const near = visitor.stand;
  visitor.drag([0, -5000], 1e-9);
  settle(visitor);
  const far = visitor.stand;

  for (const { latitude } of [near, far]) assert.ok(Math.abs(latitude) < 90);
  assert.ok(near.far > 10 && far.far < 50_000);
});
