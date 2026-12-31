import { expect, test, type Page } from "@playwright/test";
import { centreOf, type Vector } from "../../../../web/src/healpix.ts";
import { eyeOf, placeFrom } from "../../../../web/src/space-camera.ts";
import { colorAt, keepDrawings } from "../support/frames.ts";
import { MapPage } from "../support/map-page.ts";
import { countFiles } from "../support/tiles.ts";

// What tests/generate/map_site.py puts in the first 1,500 pixels of its region: the brightest sources,
// some of them at 1,000 pc.
const CORNER = 4 ** 8 + 750;
const CROWD = centreOf(10, CORNER).map((part) => 1000 * part) as unknown as Vector;

// Without a graphics card, a flight and a large screen take most of the time.
test.use({ contextOptions: { reducedMotion: "reduce" }, viewport: { width: 1000, height: 500 } });

async function openSpace(page: Page): Promise<MapPage> {
  await keepDrawings(page);
  const map = new MapPage(page);
  await map.open();
  await map.show("3D");
  await expect(page.getByRole("button", { name: /^Draw them all/ })).toBeEnabled();
  return map;
}

/** The light of the brightest pixel around a place of the screen, from 0 to 765. */
async function lightAround(page: Page, [x, y]: readonly number[]): Promise<number> {
  const around = [-3, -2, -1, 0, 1, 2, 3];
  const colors = await Promise.all(around.flatMap((left) => around.map((top) => colorAt(page, x + left, y + top))));
  return Math.max(...colors.map((color) => color.reduce((sum, part) => sum + part, 0)));
}

/** The image of the map, once it has stopped changing. Needs keepDrawings. */
async function restingImage(page: Page): Promise<string> {
  const read = (): Promise<string> => page.locator("#sky").evaluate((sky: HTMLCanvasElement) => sky.toDataURL());
  let [last, image] = ["", await read()];
  while (image !== last) {
    await page.waitForTimeout(300);
    [last, image] = [image, await read()];
  }
  return image;
}

test("the 3D view reads nothing before the visitor comes near its tab, then four samples, then all of them on demand", async ({ page }) => {
  const map = new MapPage(page);
  const samples = countFiles(page, /\/space\//);
  await map.open();
  await page.waitForTimeout(300);
  expect(samples()).toBe(0);

  await map.tab("3D").hover();
  await expect.poll(samples).toBeGreaterThan(0);
  await map.show("3D");
  const all = page.getByRole("button", { name: /^Draw them all \([\d.]+ MB\)$/ });
  await expect(all).toBeEnabled();
  expect(samples()).toBe(4);

  await all.click();
  await expect(page.locator("#draw-all")).toBeHidden();
  expect(samples()).toBe(32);
  await expect(page.locator("#total")).toHaveText(/^([\d,]+) of \1 sources drawn/);
});

test("the sources are where the camera says, and move on the screen with the visitor", async ({ page }) => {
  const map = await openSpace(page);
  const { width, height } = await map.size();
  const from = (far: number, longitude: number, latitude: number): readonly number[] =>
    placeFrom(eyeOf({ far, longitude, latitude }, width, height), CROWD)!;
  const [home, turned] = [from(5400, 25, -24), from(5400, 25 - 0.35 * 200, -24)];
  expect(Math.hypot(home[0] - turned[0], home[1] - turned[1])).toBeGreaterThan(20);

  await expect.poll(() => lightAround(page, home)).toBeGreaterThan(150);
  expect(await lightAround(page, turned)).toBeLessThan(60);

  await map.drag(200, 0, 10);
  await expect.poll(() => lightAround(page, turned)).toBeGreaterThan(150);
  expect(await lightAround(page, home)).toBeLessThan(60);

  await map.wheel(5, 120);
  await expect.poll(() => lightAround(page, turned)).toBeLessThan(60);
});

test("the chart, the keys and the buttons move the visitor, and leaving the Sun brings the view of the start", async ({ page }) => {
  const map = await openSpace(page);
  await expect(map.value).toHaveText("5,400 pc");
  const centre = map.names.getByText("Galactic centre");
  const start = (await centre.getAttribute("style"))!;

  await page.mouse.click(...await map.bar(3, 15));
  await expect(map.value).toHaveText("280 pc");
  await expect(map.names.getByText("Pleiades")).toBeVisible();
  await page.getByRole("button", { name: "Leave the Sun" }).click();
  await expect(map.value).toHaveText("5,400 pc");
  await expect(centre).toHaveAttribute("style", start);

  await expect(map.sky).toHaveAccessibleName(/^The sources around the Sun/);
  await map.sky.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(centre).not.toHaveAttribute("style", start);
  await page.keyboard.press("+");
  await expect(map.value).not.toHaveText("5,400 pc");
  await page.keyboard.press("0");
  await expect(map.value).toHaveText("5,400 pc");
  await expect(centre).toHaveAttribute("style", start);
});

test.describe("with its animations", () => {
  test.use({ contextOptions: { reducedMotion: "no-preference" } });

  test("the visitor goes where the chart was pressed, even if the pointer comes up on the way", async ({ page }) => {
    // While two views melt into each other, the page hears no pointer.
    await page.addInitScript(() => Object.assign(document, { startViewTransition: undefined }));
    const map = await openSpace(page);
    await page.mouse.move(...await map.bar(3, 15));
    await page.mouse.down();
    await expect(map.value).not.toHaveText("5,400 pc");
    await page.mouse.up();
    await expect(map.value).toHaveText("280 pc");
    await page.waitForTimeout(500);
    await expect(map.value).toHaveText("280 pc");
    await expect(map.slider).toHaveValue("3");
  });
});

test("a click reads nothing in 3D, and the way back finds the map as it was", async ({ page }) => {
  await keepDrawings(page);
  const map = new MapPage(page);
  await map.open();
  await map.visit("Pleiades");
  await map.slideTo(4);
  const [value, before] = [(await map.value.textContent())!, await restingImage(page)];

  await map.show("3D");
  for (const name of ["Places", "What the eye sees"]) await expect(page.getByText(name, { exact: true })).toBeHidden();
  await expect(map.found).toBeHidden();
  const files = countFiles(page);
  await map.clickSky(300, 200);
  await map.drag(120, 40, 5);
  await page.waitForTimeout(300);
  expect(files()).toBe(0);

  await map.show("Journey");
  await expect(map.sky).toHaveAccessibleName(/^Map of the sky/);
  await expect(map.value).toHaveText(value);
  await map.arriveAt("Pleiades");
  expect((await restingImage(page)) === before).toBe(true);
  const { width, height } = await map.size();
  await map.clickSky(width / 2, height / 2);
  await expect(map.found).toContainText("8 sources");
});

test("a browser that cannot add up the light has no 3D tab, and the map still works", async ({ page }) => {
  await page.addInitScript(() => {
    const getExtension = WebGL2RenderingContext.prototype.getExtension as (name: string) => unknown;
    WebGL2RenderingContext.prototype.getExtension = function (this: WebGL2RenderingContext, name: string) {
      return name.startsWith("EXT_color_buffer") ? null : getExtension.call(this, name);
    } as typeof WebGL2RenderingContext.prototype.getExtension;
  });
  const map = new MapPage(page);
  await map.open();
  await expect(map.tab("3D")).toBeHidden();

  await map.show("Known distances");
  await expect(map.value).toContainText("G = ");
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });

  test("one finger turns around the Sun, and two bring the visitor closer", async ({ page }) => {
    const map = await openSpace(page);
    const centre = map.names.getByText("Galactic centre");
    const start = (await centre.getAttribute("style"))!;
    const screen = await page.context().newCDPSession(page);
    const [x, y] = await map.middle();
    const touch = (type: string, ...gaps: number[]): Promise<unknown> =>
      screen.send("Input.dispatchTouchEvent", { type, touchPoints: gaps.map((gap, id) => ({ x: x + gap, y, id })) } as never);

    await touch("touchStart", 0);
    for (const gap of [15, 30, 45]) await touch("touchMove", gap);
    await touch("touchEnd");
    await expect(centre).not.toHaveAttribute("style", start);
    await expect(map.value).toHaveText("5,400 pc");

    await touch("touchStart", -15, 15);
    for (const gap of [30, 60, 90]) await touch("touchMove", -gap, gap);
    await touch("touchEnd");
    await expect(map.value).toHaveText(/^\d{3} pc$|^1,\d{3} pc$/);
  });
});
