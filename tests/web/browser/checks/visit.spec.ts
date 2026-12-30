import { expect, test } from "@playwright/test";
import { keepDrawings, recordLight, recordTops, turnsOf } from "../support/frames.ts";
import { MapPage } from "../support/map-page.ts";
import { countFiles } from "../support/tiles.ts";

test("a click gives the counts that the build wrote in the tile", async ({ page }) => {
  const map = new MapPage(page);
  await map.open();
  await map.visit("Pleiades");
  const { width, height } = await map.size();

  await map.clickSky(width / 2, height / 2);

  // What tests/generate/map_site.py puts in each pixel of the region.
  await expect(map.found).toContainText("8 sources");
  await expect(map.fact("Known distance")).toHaveText("3 (37.5%)");
  await expect(map.fact("Within 200 pc")).toHaveText("2");
});

test("the slider reads no tile", async ({ page }) => {
  const map = new MapPage(page);
  // The first image of the whole sky holds all the tiles that this screen needs.
  await map.open();
  const tiles = countFiles(page, /journey\//);

  for (const layer of [0, 7, 14]) await map.slideTo(layer);

  await expect(map.value).toHaveText("Any distance");
  await page.waitForTimeout(500);
  expect(tiles()).toBe(0);
  await map.visit("Pleiades");
  await expect.poll(tiles).toBeGreaterThan(0);
});

test("the chart is the slider: it follows the pointer, then the arrows", async ({ page }) => {
  const map = new MapPage(page);
  await map.open();

  await page.mouse.move(...await map.bar(15, 16));
  await page.mouse.down();
  await page.mouse.move(...await map.bar(2, 16), { steps: 5 });
  await page.mouse.up();
  await expect(map.value).toHaveText("200 pc");
  await page.keyboard.press("ArrowRight");
  await expect(map.value).toHaveText("283 pc");

  await map.show("Known distances");
  await page.getByRole("button", { name: "Share known" }).click();
  await page.mouse.click(...await map.bar(9, 18));
  await expect(map.value).toHaveText("G < 17");
});

test("the map follows the pointer between two steps, then settles on the nearest one", async ({ page }) => {
  const map = new MapPage(page);
  await map.open();
  const [x, y] = await map.bar(8, 16);
  const [next] = await map.bar(9, 16);

  await page.mouse.move(...await map.bar(12, 16));
  await page.mouse.down();
  await page.mouse.move(x + 0.3 * (next - x), y, { steps: 5 });
  expect(Number(await map.slider.inputValue())).toBeCloseTo(8.3, 1);
  await page.mouse.up();

  await expect(map.slider).toHaveValue("8");
  await expect(map.value).toHaveText("1,600 pc");
});

test("the sky does not flicker while the slider moves, and the panel stays in place", async ({ page }) => {
  // A hundred frames, that the machines of the CI draw without a graphics card: a small screen, and more time.
  test.slow();
  await page.setViewportSize({ width: 900, height: 500 });
  await keepDrawings(page);
  const map = new MapPage(page);
  await map.open();
  const places = page.getByRole("heading", { name: "Places" });
  const [y, from, to] = [(await map.bar(0, 16))[1], (await map.bar(14, 16))[0], (await map.bar(2, 16))[0]];

  await page.mouse.move(from, y);
  await page.mouse.down();
  await page.waitForTimeout(500);
  let tops: number[] = [];
  const frames = await recordLight(page, async () => {
    tops = await recordTops(places, async () => {
      for (let i = 1; i <= 24; i++) {
        await page.mouse.move(from + ((to - from) * i) / 24, y);
        await page.waitForTimeout(50);
      }
    });
  });

  // Fewer sources, but a brighter exposure: the light can turn once.
  expect(turnsOf(frames)).toBeLessThanOrEqual(1);
  expect(tops).toHaveLength(1);
});

test("the two views melt into each other, and the next one gets ready under the pointer", async ({ page }) => {
  const map = new MapPage(page);
  const tiles = countFiles(page, /science\//);
  await map.open();

  await map.tab("Known distances").hover();
  await expect.poll(tiles).toBe(12);
  await expect(page.locator("body")).not.toHaveClass(/science/);

  const melts = page.waitForFunction(() => document.getAnimations().some(
    ({ effect }) => (effect as KeyframeEffect).pseudoElement?.startsWith("::view-transition"),
  ));
  await map.tab("Known distances").click();
  await melts;
  await expect(page.locator("body")).toHaveClass(/science/);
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
  await expect(map.found).toContainText("8 sources");

  await page.keyboard.press("0");
  await expect(page.locator("body")).toHaveClass(/far/);
});

test("the map reaches the place even if its size changes on the way", async ({ page }) => {
  const map = new MapPage(page);
  await map.open();

  await page.getByRole("button", { name: "Pleiades" }).click();
  await page.setViewportSize({ width: 1000, height: 600 });

  await map.arriveAt("Pleiades");
  await expect(page.locator("body")).not.toHaveClass(/far/);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });

  test("a tap brings what it found on the screen", async ({ page }) => {
    const map = new MapPage(page);
    await map.open();
    await map.visit("Pleiades");
    await map.sky.tap();
    await expect(map.fact("Known distance")).toBeInViewport();
  });

  test("two fingers zoom", async ({ page }) => {
    const map = new MapPage(page);
    await map.open();
    await expect(page.locator("body")).toHaveClass(/far/);
    const screen = await page.context().newCDPSession(page);
    const [x, y] = await map.middle();
    const fingers = (gap: number) => [{ x: x - gap, y, id: 0 }, { x: x + gap, y, id: 1 }];

    await screen.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers(15) });
    for (let gap = 30; gap <= 180; gap += 15) {
      await screen.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: fingers(gap) });
    }
    await screen.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });

    await expect(page.locator("body")).not.toHaveClass(/far/);
  });
});
