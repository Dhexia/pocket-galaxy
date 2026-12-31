import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { direction, type Vector } from "../../../web/src/healpix.ts";
import { nameAt, readLandmarks } from "../../../web/src/landmarks.ts";
import { freeRoom, placeNames } from "../../../web/src/names.ts";
import { packSources } from "../../../web/src/sources.ts";
import { LAYERS } from "../../../web/src/tiles.ts";
import { lookAt, wholeSky, zoomed } from "../../../web/src/view.ts";

const BOUNDS = [100, 200, 400];
const FILE = new URL("../../../web/src/landmarks.json", import.meta.url);
const { names, missing, constellations } = readLandmarks(JSON.parse(readFileSync(FILE, "utf8")), BOUNDS);
const ALL = { layer: LAYERS - 1, faintest: Infinity };
const SKY = wholeSky(1000, 700);
const starOf = (name: string): Vector => names.find((star) => star.name === name)!.at;
const degrees = ([a, b, c]: Vector, [x, y, z]: Vector): number =>
  (Math.hypot(a - x, b - y, c - z) * 180) / Math.PI;

test("the lines of Orion go through the stars that people know", () => {
  const ends = constellations.find(({ name }) => name === "Orion")!.lines.flat();

  assert.equal(constellations.length, 88);
  for (const name of ["Betelgeuse", "Bellatrix", "Rigel", "Saiph", "Alnitak", "Alnilam", "Mintaka"]) {
    assert.ok(Math.min(...ends.map((end) => degrees(end, starOf(name)))) < 0.05, name);
  }
});

test("the stars that Gaia lacks are drawn in the last layer, with those without a distance", () => {
  const { directions, looks } = packSources("other list", [...missing, { ...missing[0], distance: 150 }], BOUNDS);

  assert.equal(looks.length, 3 * (missing.length + 1));
  assert.ok(degrees([directions[0], directions[1], directions[2]], starOf("Sirius")) < 1e-3);
  assert.ok(Math.abs(looks[0] + 1.44) < 1e-6);
  assert.equal(looks[2], LAYERS - 1);
  assert.equal(looks.at(-1), 1, "150 pc is between the first two bounds");
});

test("the whole sky has no name, and a closer view gives them to its brightest stars first", () => {
  const seen = (name: string, zoom: number): string[] =>
    placeNames(zoomed(lookAt(SKY, starOf(name)), zoom), names, ALL, []).map((label) => label.name);

  assert.deepEqual(seen("Alnilam", 1), []);
  assert.deepEqual(seen("Alnilam", 3).slice(0, 4), ["Sirius", "Canopus", "Capella", "Rigel"]);
  assert.ok(!seen("Maia", 6).includes("Pleione"), "of magnitude 5");
  assert.ok(seen("Maia", 150).includes("Pleione"));
});

test("a name covers neither another one nor a place, and stays on the screen", () => {
  const view = zoomed(lookAt(SKY, starOf("Alcyone")), 40);
  const free = placeNames(view, names, ALL, []);
  const [{ x, y }] = free;

  assert.ok(free.length >= 4);
  for (const [i, one] of free.entries()) {
    assert.ok(one.left >= 0 && one.left + one.width <= view.width, one.name);
    for (const other of free.slice(i + 1)) {
      const apart = one.left + one.width <= other.left || other.left + other.width <= one.left;
      assert.ok(apart || Math.abs(one.y - other.y) >= 20, `${one.name} and ${other.name}`);
    }
  }
  assert.ok(!placeNames(view, names, ALL, [{ left: x, y, width: 60 }]).some(({ name }) => name === free[0].name));
});

test("the name of a constellation moves by a line or two to leave the others readable, or stays out", () => {
  const at = (y: number, left = 0) => ({ left, y, width: 60 });

  assert.deepEqual(freeRoom(at(100), [at(100, 60)]), at(100));
  assert.deepEqual(freeRoom(at(100), [at(95)]), at(120));
  assert.deepEqual(freeRoom(at(100), [at(100), at(120)]), at(80));
  assert.equal(freeRoom(at(100), [60, 80, 100, 120, 140].map((y) => at(y))), null);
});

test("a star that the map does not draw has no name", () => {
  const view = zoomed(lookAt(SKY, starOf("Aldebaran")), 8);
  const seen = (shown: Partial<typeof ALL>): string[] => placeNames(view, names, { ...ALL, ...shown }, []).map(({ name }) => name);

  assert.ok(seen({}).includes("Aldebaran"));
  assert.ok(!seen({ layer: 2 }).includes("Aldebaran"), "Gaia gives it no distance");
  assert.ok(seen({ layer: 2 }).includes("Alcyone"), "at about 135 pc");
  assert.ok(!seen({ faintest: 2 }).includes("Alcyone"));
});

test("a star is named from its place, and its neighbour is not", () => {
  const [x, y, z] = starOf("Mizar");

  assert.equal(nameAt(names, [x, y, z])?.name, "Mizar");
  assert.equal(nameAt(names, direction(200.0, 54.9)), null);
});
