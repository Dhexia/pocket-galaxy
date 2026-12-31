import assert from "node:assert/strict";
import { test } from "node:test";

import type { SpacePoints } from "../../../web/src/space-points.ts";
import { Samples } from "../../../web/src/space-samples.ts";

const FILES = 32;
const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

function openSamples(read: (sample: number) => Promise<SpacePoints | null>) {
  const drawn: number[] = [];
  const samples = new Samples(FILES, read, (slot) => void drawn.push(slot), () => {});
  /** Draws a few frames, so that the files that have arrived can be used. */
  const frames = async (count: number): Promise<void> => {
    for (let frame = 0; frame < count; frame++) {
      samples.advance(frame);
      await settle();
    }
  };
  return { samples, drawn, frames };
}

/** Ten sources and their number of sample. */
const pointsOf = (sample: number): SpacePoints =>
  ({ places: new Float16Array(30), looks: new Uint8Array(20).fill(sample) });

test("the first sample comes alone, since it is enough for an image", async () => {
  const asked: number[] = [];
  let finish = (_: SpacePoints): void => {};
  const { samples, frames } = openSamples((sample) => {
    asked.push(sample);
    return new Promise((resolve) => (finish = resolve));
  });

  await frames(3);
  assert.deepEqual(asked, [0]);
  finish(pointsOf(0));
  await frames(3);
  assert.deepEqual(asked, [0, 1, 2, 3]);
  assert.equal(samples.drawn, 1);
});

test("a visit reads four samples, and the others when the visitor asks for them", async () => {
  const asked: number[] = [];
  const { samples, drawn, frames } = openSamples(async (sample) => (asked.push(sample), pointsOf(sample)));

  await frames(20);
  assert.deepEqual(asked, [0, 1, 2, 3]);
  assert.deepEqual([samples.drawn, samples.sources, samples.reading], [4, 40, false]);

  samples.readAll();
  assert.ok(samples.reading);
  await frames(60);
  assert.deepEqual(asked, Array.from({ length: FILES }, (_, sample) => sample));
  assert.deepEqual(drawn, asked, "each one has its own place on the graphics card");
  assert.deepEqual([samples.drawn, samples.sources, samples.reading], [FILES, 10 * FILES, false]);
});
