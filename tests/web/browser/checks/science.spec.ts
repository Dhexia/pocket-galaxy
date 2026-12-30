import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { direction, pixelAt } from "../../../../web/src/healpix.ts";
import { ASIDE, LIMIT_RANGE, RAMP } from "../../../../web/src/limits.ts";
import { readColumns } from "../../../../web/src/tiles.ts";
import { directionAt, lookAt, wholeSky, zoomed } from "../../../../web/src/view.ts";
import { colorAt, keepDrawings } from "../support/frames.ts";
import { MapPage } from "../support/map-page.ts";
import { countFiles } from "../support/tiles.ts";

// Written by tests/generate/map_site.py, from the sources and not from the tiles.
const LIMITS = new URL("../../../../data/test-limits.parquet", import.meta.url);
const PLEIADES = direction(56.601, 24.114);

// These checks read numbers and colours. Without a graphics card, their time goes to the flights and to large screens.
test.use({ contextOptions: { reducedMotion: "reduce" }, viewport: { width: 1000, height: 500 } });

const rgb = (hex: string): number[] => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

/** The colour of a limit, from 0 to 255: the ramp is straight between two of its stops. */
function colorOf(limit: number): number[] {
  if (limit === Infinity) return rgb(ASIDE.never);
  const [low, high] = LIMIT_RANGE;
  const at = Math.max(0, Math.min(1, (limit - low) / (high - low))) * (RAMP.length - 1);
  const stop = Math.min(RAMP.length - 2, Math.floor(at));
  const [a, b] = [rgb(RAMP[stop]), rgb(RAMP[stop + 1])];
  return a.map((value, i) => value + (b[i] - value) * (at - stop));
}

/** Places of the screen, once at the Pleiades, with the limit that the second program gives to their pixel. */
async function knownLimits({ width, height }: { width: number; height: number }) {
  const { pixel, magnitude } = await readColumns(new Uint8Array(readFileSync(LIMITS)).buffer);
  const limits = new Map(Array.from(pixel, (number, row) => [Number(number), Number(magnitude[row])]));
  const view = zoomed(lookAt(wholeSky(width, height), PLEIADES), 16);
  // Left out: places outside the generated region, and those that the edge of two pixels crosses.
  return [0.3, 0.4, 0.5, 0.6, 0.7].flatMap((x) => [0.35, 0.45, 0.55].flatMap((y) => {
    const [left, top] = [Math.round(x * width), Math.round(y * height)];
    const corners = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => pixelAt(8, directionAt(view, left + i, top + j)!));
    const expected = limits.get(corners[0]);
    return expected === undefined || new Set(corners).size > 1 ? [] : [{ place: [left, top] as const, expected }];
  }));
}

test("FR-02: a pixel has the limit of the second program, in the panel and in its colour", async ({ page }) => {
  await keepDrawings(page);
  const map = new MapPage(page);
  await map.open();
  await map.visit("Pleiades");
  await map.show("Known distances");
  const places = await knownLimits(await map.size());

  for (const { place, expected } of places) {
    // Until the finest tile is drawn, a click reads a wider pixel.
    await expect(async () => {
      await map.clickSky(...place);
      const found = await page.locator("#found-value").textContent({ timeout: 500 });
      if (expected === Infinity) expect(found).toBe("Not reached");
      // The panel rounds to a tenth. The colour is compared more closely, just below.
      else expect(Math.abs(Number(found!.split("G = ")[1]) - expected)).toBeLessThanOrEqual(0.051);
      const color = await colorAt(page, ...place);
      colorOf(expected).forEach((value, i) => expect(Math.abs(color[i] - value)).toBeLessThanOrEqual(2));
    }).toPass({ timeout: 15_000 });
  }
  const limits = new Set(places.map(({ expected }) => expected));
  expect(limits.size).toBeGreaterThan(5);
  expect(limits, "a place where the limit is never reached").toContain(Infinity);
});

test("the science view reads its tiles once it is opened, and its slider reads none", async ({ page }) => {
  const map = new MapPage(page);
  const tiles = countFiles(page, /science\//);
  await map.open();
  await page.waitForTimeout(300);
  expect(tiles()).toBe(0);

  await map.show("Known distances");
  const once = tiles();
  expect(once).toBe(12);
  await page.getByRole("button", { name: "Share known" }).click();
  for (const slice of [0, 9, 17]) await map.slideTo(slice);
  await map.show("Journey");
  await map.show("Known distances");
  await page.waitForTimeout(300);
  expect(tiles()).toBe(once);
});

test("the limit comes from the whole curve, so its chart has nothing to move", async ({ page }) => {
  const map = new MapPage(page);
  await map.open();
  await map.show("Known distances");
  await expect(map.slider).toBeDisabled();
  await page.mouse.click(...await map.bar(5, 18));
  await expect(map.value).toContainText("G = ");

  await page.getByRole("button", { name: "Share known" }).click();
  await expect(map.slider).toBeEnabled();
  await expect(map.value).toHaveText("G < 17");
});

test("a click draws its pixel over the bars of the whole sky, and the chart names both", async ({ page }) => {
  const map = new MapPage(page);
  await map.open();
  await map.visit("Pleiades");
  await map.show("Known distances");
  const key = page.getByText("Here, where you clicked");
  await expect(page.locator("#chart").getByText("Whole sky").first()).toBeVisible();
  await expect(key).toBeHidden();

  const { place } = (await knownLimits(await map.size())).find(({ expected }) => Number.isFinite(expected))!;
  await expect(async () => {
    await map.clickSky(...place);
    await expect(page.locator("#found-value")).toContainText("G = ", { timeout: 500 });
  }).toPass();
  await expect(key).toBeVisible();
  await expect(page.locator(".plot path").last()).toHaveAttribute("d", /^M/);
  const [sky, here] = await Promise.all(["Whole sky", "Here"].map((name) =>
    page.locator(".limit").getByText(name, { exact: true }).boundingBox()));
  expect(sky!.x + sky!.width <= here!.x || here!.x + here!.width <= sky!.x, "the names stay apart").toBe(true);

  await page.getByRole("button", { name: "Close" }).click();
  await expect(key).toBeHidden();
});

test("the share up to a magnitude counts the sources of the pixel", async ({ page }) => {
  const map = new MapPage(page);
  await map.open();
  await map.visit("Pleiades");
  await map.show("Known distances");
  await page.getByRole("button", { name: "Share known" }).click();
  await map.slideTo(17);
  const { width, height } = await map.size();

  // Sixteen pixels of level 10 make one of level 8. Each holds eight sources, three with a known distance.
  await expect(async () => {
    await map.clickSky(width / 2, height / 2);
    await expect(page.locator("#found-value")).toHaveText("37.5%", { timeout: 500 });
    await expect(map.fact("Known distances")).toHaveText("48 of 128", { timeout: 500 });
  }).toPass();
});
