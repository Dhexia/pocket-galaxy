import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { centreOf, direction, pixelAt } from "../../../../web/src/healpix.ts";
import { readColumns } from "../../../../web/src/tiles.ts";
import { lookAt, placeOf, wholeSky, zoomed } from "../../../../web/src/view.ts";
import { colorsAt, keepDrawings } from "../support/frames.ts";
import { MapPage } from "../support/map-page.ts";
import { countFiles } from "../support/tiles.ts";

const SITE = new URL("../../../../data/test-site/", import.meta.url);
const PLEIADES = direction(56.601, 24.114);
const STEPS = 5;

test("from close by, each source brighter than magnitude 16.5 is a point that a click reads", async ({ page }) => {
  const { points } = JSON.parse(readFileSync(new URL("manifest.json", SITE), "utf8"));
  const file = readFileSync(new URL(`points/${pixelAt(points.tile_level, PLEIADES)}.parquet`, SITE));
  const { pixel, magnitude, distance } = await readColumns(new Uint8Array(file).buffer);
  await keepDrawings(page);
  // Without a graphics card, a slow machine spends most of its time on the flight.
  await page.emulateMedia({ reducedMotion: "reduce" });
  const map = new MapPage(page);
  const tiles = countFiles(page, /points\//);
  await map.open();
  await map.visit("Pleiades");
  expect(tiles()).toBe(0);

  for (let step = 0; step < STEPS; step++) await page.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(tiles).toBeGreaterThan(0);

  const { width, height } = await map.size();
  let view = zoomed(lookAt(wholeSky(width, height), PLEIADES), 16);
  for (let step = 0; step < STEPS; step++) view = zoomed(view, 1.8);
  const places = Array.from(pixel, (number) => placeOf(view, centreOf(points.level, Number(number))));
  const away = places.map(([x, y]) => Math.hypot(x - width / 2, y - height / 2));
  const nearest = away.indexOf(Math.min(...away));
  const [x, y] = places[nearest];
  const parsecs = 100 * 2 ** ((Number(distance[nearest]) - 0.5) / 24);

  // The pixel that holds each place. Rounding can give the next one.
  const pixels = [x, x + 14].map((left) => [Math.floor(left), Math.floor(y)] as const);
  await expect(async () => {
    // In one image: the sky dims when the sources come out.
    const [source, sky] = (await colorsAt(page, pixels)).map((color) => color.reduce((sum, part) => sum + part));
    expect(source - sky).toBeGreaterThan(100);
  }).toPass({ timeout: 15_000 });

  await map.clickSky(x, y);
  await expect(map.found).toContainText(`G = ${(Number(magnitude[nearest]) / 10).toFixed(1)}`);
  await expect(map.fact("Distance")).toContainText(`About ${Number(parsecs.toPrecision(2))} pc`);
  await map.clickSky(x + 14, y);
  await expect(map.found).toContainText("8 sources");
});

test("what the eye sees reads none of these sources, even from close by", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const map = new MapPage(page);
  const tiles = countFiles(page, /points\//);
  await map.open();
  await page.getByLabel("What the eye sees").check();
  await map.visit("Pleiades");
  for (let step = 0; step < STEPS; step++) await page.getByRole("button", { name: "Zoom in" }).click();
  await page.waitForTimeout(500);
  expect(tiles()).toBe(0);

  await page.getByLabel("What the eye sees").uncheck();
  await expect.poll(tiles).toBeGreaterThan(0);
});
