import assert from "node:assert/strict";
import { test } from "node:test";

import { TileStore } from "../../../web/src/tile-store.ts";

const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
const loaded = { samples: new Float32Array(1) };

function makeStore(slots: number, read: (level: number, tile: number) => Promise<unknown>) {
  const uploads: number[] = [];
  const upload = (slot: number): void => void uploads.push(slot);
  return { store: new TileStore([6, 8, 10], slots, { read, upload, wake() {} }), uploads };
}

test("tiles are numbered from one level to the next", () => {
  const { store } = makeStore(4, async () => null);
  assert.deepEqual(store.firsts, [0, 12, 204]);
  assert.equal(store.count, 3276);
});

test("a coarse tile stays drawn while the finer one loads, then under it", async () => {
  let finish = (_: unknown): void => {};
  const { store } = makeStore(4, (level) =>
    level === 6 ? Promise.resolve(loaded) : new Promise((resolve) => (finish = resolve)));
  store.want([0], 0);
  await settle();
  store.place(0);
  store.want([0, 12], 1000);
  await settle();
  assert.deepEqual(store.drawn(1000), [[0, 0, 1]]);
  assert.equal(store.levelAt(0, 10), 6);

  finish(loaded);
  await settle();
  store.place(1000);
  assert.deepEqual(store.drawn(1200), [[0, 0, 1], [12, 1, 0.5]]);
  assert.equal(store.levelAt(0, 10), 8);
  assert.equal(store.levelAt(0, 6), 6);
});

test("a tile that lost its place is read again when it comes back", async () => {
  const reads: number[] = [];
  const { store } = makeStore(1, async (_, tile) => (reads.push(tile), loaded));
  for (const tile of [3, 4, 3]) {
    store.want([tile], 0);
    await settle();
    store.place(0);
  }
  assert.deepEqual(reads, [3, 4, 3]);
});

test("a tile that arrives once out of view is forgotten, or a long visit would fill the memory", async () => {
  const reads: number[] = [];
  const { store, uploads } = makeStore(4, async (_, tile) => (reads.push(tile), loaded));
  store.want([3], 0);
  store.want([4], 0);
  await settle();
  for (const tile of [4, 3]) store.want([tile], 0);
  await settle();
  store.place(0);

  assert.deepEqual(reads, [3, 4, 3]);
  assert.deepEqual(uploads, [0]);
});

test("a tile outside the data is asked for once, and a failed one again later", async (t) => {
  t.mock.method(console, "warn", () => {});
  let calls = 0;
  const absent = makeStore(4, async () => (calls++, null)).store;
  for (const now of [0, 1e9]) {
    absent.want([5], now);
    await settle();
  }
  assert.equal(calls, 1);

  calls = 0;
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const failing = makeStore(4, async () => {
    calls++;
    throw new Error("HTTP 503");
  }).store;
  for (const now of [0, performance.now(), performance.now() + 6000]) {
    failing.want([5], now);
    await settle();
  }
  assert.equal(calls, 2);
});
