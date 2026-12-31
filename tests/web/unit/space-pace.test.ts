import assert from "node:assert/strict";
import { test } from "node:test";

import { Pace } from "../../../web/src/space-pace.ts";

const SAMPLES = 32;
// Of a screen that shows an image every 60th of a second, in milliseconds.
const FRAME = 1000 / 60;

/**
 * Moves for some frames, on a card that needs so many milliseconds for a sample at each of them.
 * As in a browser, a frame starts with the screen, while the card may still be at work on the one before.
 * Returns how many frames came late.
 */
function move(pace: Pace, frames: number, costAt: (frame: number) => number): number {
  let [now, free, late] = [0, 0, 0];
  for (let frame = 0; frame < frames; frame++) {
    const samples = Math.min(SAMPLES, pace.held);
    free = Math.max(free, now) + samples * costAt(frame);
    const length = FRAME * Math.max(1, Math.ceil((free - FRAME - now) / FRAME));
    now += length;
    if (length > 25) late++;
    pace.follow(length, samples);
  }
  return late;
}

test("a card that holds every sample draws them all", () => {
  const pace = new Pace();
  move(pace, 200, () => 0.4);

  assert.ok(pace.held >= SAMPLES);
});

test("a slower card draws fewer samples, and soon gives its frames in time", () => {
  const pace = new Pace();
  const late = move(pace, 300, () => 1.3);

  assert.ok(pace.held < SAMPLES);
  assert.ok(late < 0.05 * 300, `${late} late frames`);
});

test("a flight that brings more and more sources on the screen stays in time", () => {
  const late = move(new Pace(), 800, (frame) => 0.3 + (1.3 * frame) / 800);

  assert.ok(late < 0.05 * 800, `${late} late frames`);
});

test("a single late frame changes nothing", () => {
  const pace = new Pace();
  for (let i = 0; i < 100; i++) pace.follow(i % 10 === 5 ? 50 : FRAME, SAMPLES);

  assert.ok(pace.held >= SAMPLES);
});

test("the slowest card still draws the first samples", () => {
  const pace = new Pace();
  move(pace, 200, () => 50);

  assert.equal(pace.held, 4);
});
