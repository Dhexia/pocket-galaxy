import { expect, test } from "@playwright/test";
import { MapPage } from "../support/map-page.ts";
import { countFiles } from "../support/tiles.ts";

// What tests/generate/map_site.py puts in each pixel of the region.
const COUNTS = ["8 sources, 3 with a known distance", "2 within 200 pc (652 light-years)"];

test("a click gives the counts that the build wrote in the tile", async ({ page }) => {
  const map = new MapPage(page);
  await map.open();
  await map.visit("Pleiades");
  const { width, height } = page.viewportSize()!;

  await map.clickSky(width / 2, height / 2);

  for (const line of COUNTS) await expect(map.card).toContainText(line);
});

test("the slider reads no tile", async ({ page }) => {
  const map = new MapPage(page);
  // The first image of the whole sky holds all the tiles that this screen needs.
  await map.open();
  const tiles = countFiles(page, /journey\//);

  for (const layer of [0, 7, 14]) await map.slideTo(layer);

  await expect(page.locator("#limit-text")).toHaveText("All the sources with a known distance");
  await page.waitForTimeout(500);
  expect(tiles()).toBe(0);
  await map.visit("Pleiades");
  await expect.poll(tiles).toBeGreaterThan(0);
});

test("a visitor without a pointer can go to a place and read it", async ({ page }) => {
  const map = new MapPage(page);
  await map.open();

  await page.getByRole("button", { name: "Pleiades" }).focus();
  await page.keyboard.press("Enter");
  await map.arriveAt("Pleiades");
  await map.sky.focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  await expect(map.card).toContainText(COUNTS[0]);

  await page.keyboard.press("0");
  await expect(page.locator("body")).toHaveClass(/far/);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });

  test("two fingers zoom", async ({ page }) => {
    const map = new MapPage(page);
    await map.open();
    await expect(page.locator("body")).toHaveClass(/far/);
    const screen = await page.context().newCDPSession(page);
    const fingers = (gap: number) => [{ x: 195 - gap, y: 390, id: 0 }, { x: 195 + gap, y: 390, id: 1 }];

    await screen.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers(15) });
    for (let gap = 30; gap <= 180; gap += 15) {
      await screen.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: fingers(gap) });
    }
    await screen.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });

    await expect(page.locator("body")).not.toHaveClass(/far/);
  });
});
