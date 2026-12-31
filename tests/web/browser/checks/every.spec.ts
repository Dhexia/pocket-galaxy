import { readFileSync } from "node:fs";
import { expect, test, type Page, type Route } from "@playwright/test";
import { about, count } from "../../../../web/src/describe.ts";
import { PLEIADES } from "../../../../web/src/esa-clusters.ts";
import { regionsOf, type RegionSizes } from "../../../../web/src/esa-files.ts";
import { estimateRead } from "../../../../web/src/esa-weight.ts";
import { zoneOf, zoomOn } from "../../../../web/src/esa-zone.ts";
import { direction, inDisc, type Vector } from "../../../../web/src/healpix.ts";
import { distanceOf } from "../../../../web/src/sources.ts";
import { readColumns } from "../../../../web/src/tiles.ts";
import { lookAt, placeOf, wholeSky, zoomed, type View } from "../../../../web/src/view.ts";
import { colorAt, keepDrawings } from "../support/frames.ts";
import { MapPage } from "../support/map-page.ts";
import { countFiles } from "../support/tiles.ts";

const open = (path: string): Buffer => readFileSync(new URL(`../../../../${path}`, import.meta.url));
// It stands for the only file of ESA in the region of the Pleiades.
const FILE = open("tests/data/esa.parquet");
const SIZES: RegionSizes = { ...JSON.parse(open("web/src/esa-files.json").toString()), "0013": [FILE.length] };
const ESA = "https://cdn.gea.esac.esa.int/**";

// The machines of the CI draw without a graphics card.
test.use({ contextOptions: { reducedMotion: "reduce" }, viewport: { width: 1000, height: 500 } });

/** Answers as ESA does: a part of the file, to a page of any site. */
async function answerAsEsa(route: Route): Promise<void> {
  const [, first, last] = (await route.request().headerValue("range"))!.match(/^bytes=(\d+)-(\d+)$/)!;
  await route.fulfill({
    status: 206, body: FILE.subarray(Number(first), Number(last) + 1), headers: { "access-control-allow-origin": "*" },
  });
}

/** The section of the panel, and the sources that it gives. */
class Every {
  readonly map: MapPage;
  readonly text;
  readonly button;

  constructor(page: Page) {
    this.map = new MapPage(page);
    this.text = page.locator("#every-text");
    this.button = page.locator("#every-button");
  }

  /** Opens the page and goes to the Pleiades. */
  async approach(): Promise<void> {
    await this.map.page.route(/esa-files.*json/, (route) => route.fulfill({ json: SIZES }));
    await this.map.open();
    await this.map.page.getByRole("button", { name: "Go to the Pleiades" }).click();
    await expect(this.text).toContainText("in this part of the sky");
  }

  async read(): Promise<void> {
    await this.map.page.route(ESA, answerAsEsa);
    await this.button.click();
    await expect(this.text).toContainText("read from the files of ESA");
  }

  async view(): Promise<View> {
    const { width, height } = await this.map.size();
    const home = wholeSky(width, height);
    return zoomed(lookAt(home, PLEIADES.target), zoomOn(PLEIADES.radius, home));
  }
}

interface Row {
  readonly at: Vector;
  readonly magnitude: number;
  readonly distance: number | null;
}

/** The sources of the file that a view can read. */
async function rowsFor(view: View): Promise<Row[]> {
  const columns = await readColumns(new Uint8Array(FILE).buffer);
  const number = (name: string, row: number): number | null => columns[name][row] as number | null;
  return Array.from(columns.ra, (_, i) => ({
    at: direction(number("ra", i)!, number("dec", i)!),
    magnitude: number("phot_g_mean_mag", i)!,
    distance: distanceOf({
      parallax: number("parallax", i), overError: number("parallax_over_error", i),
      bias: number("tentative_parallax_bias", i), unreliable: columns.unreliable_astrometry[i] as unknown as boolean | null,
    }),
  })).filter(({ at }) => inDisc(zoneOf(view), at));
}

/** The place on the screen of a source of the cluster that stands far from the others. */
async function lonelyOne(view: View): Promise<{ x: number; y: number; row: Row }> {
  const rows = await rowsFor(view);
  const places = rows.map(({ at }) => placeOf(view, at));
  const room = places.map(([x, y], i) => {
    const inside = Math.min(x, y, view.width - x, view.height - y);
    return Math.min(inside, ...places.map(([a, b], j) => (i === j ? Infinity : Math.hypot(a - x, b - y))));
  });
  const best = rows.reduce((most, { distance, magnitude }, i) =>
    (distance !== null && magnitude > 9 && (most < 0 || room[i] > room[most]) ? i : most), -1);
  return { x: places[best][0], y: places[best][1], row: rows[best] };
}

test("the page asks ESA for nothing before the click, and says what it would weigh", async ({ page }) => {
  const every = new Every(page);
  const asked = countFiles(page, /gea\.esac\.esa\.int|esa-worker/);
  await every.approach();

  // Each pixel of the tiles holds eight sources.
  const zone = zoneOf(await every.view());
  const { sources, bytes } = estimateRead(zone, regionsOf(zone, SIZES), () => 8)!;
  await expect(every.text).toHaveText(`About ${about(Math.round(sources))} sources in this part of the sky.`);
  await expect(every.button).toHaveText(`Read them (about ${about(bytes / 1e6, 2)} MB)`);
  expect(asked()).toBe(0);

  await every.read();
  expect(asked()).toBeGreaterThan(1);
});

test("a click reads every source of the screen from the files of ESA, and another one describes it", async ({ page }) => {
  const every = new Every(page);
  await every.approach();
  await every.read();
  const view = await every.view();
  const { x, y, row } = await lonelyOne(view);

  await expect(every.text).toContainText(`${count((await rowsFor(view)).length)} sources, read from the files of ESA in`);
  await every.map.clickSky(x, y);
  await expect(every.map.found).toContainText(`G = ${row.magnitude.toFixed(2)}`);
  await expect(every.map.found).toContainText("Source");
  await expect(every.map.fact("Distance")).toContainText(`${about(row.distance!)} pc`);
});

test("the sources leave the sky for the chart, then come back, all from the keyboard", async ({ page }) => {
  await keepDrawings(page);
  await page.route(/esa-files.*json/, (route) => route.fulfill({ json: SIZES }));
  await page.route(ESA, answerAsEsa);
  const every = new Every(page);
  await every.map.open();
  await page.getByRole("button", { name: "Go to the Pleiades" }).focus();
  await page.keyboard.press("Enter");
  await expect(every.button).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(every.text).toContainText("read from the files of ESA");

  const { x, y } = await lonelyOne(await every.view());
  const light = async (): Promise<number> =>
    (await colorAt(page, Math.round(x), Math.round(y))).reduce((sum, part) => sum + part);
  await expect.poll(light).toBeGreaterThan(150);

  await page.keyboard.press("Enter");
  await expect(every.text).toContainText("The Pleiades are all at the same distance");
  await expect(page.locator("#sorted")).toBeVisible();
  await expect.poll(light).toBeLessThan(50);

  await page.keyboard.press("Enter");
  await expect(every.text).toContainText("read from the files of ESA");
  await expect(page.locator("#sorted")).toBeHidden();
  await expect.poll(light).toBeGreaterThan(150);
});

test("a list of files that comes late does not cancel a read", async ({ page }) => {
  const [lists, parts]: [Route[], Route[]] = [[], []];
  await page.route(/esa-files.*json/, (route) => void lists.push(route));
  await page.route(ESA, (route) => void parts.push(route));
  const every = new Every(page);
  await every.map.open();
  await page.getByRole("button", { name: "Go to the Pleiades" }).click();
  await expect.poll(() => lists.length).toBe(1);
  // The map draws again before the answer, so the page asks once more.
  await page.locator("#names").uncheck();
  await expect.poll(() => lists.length).toBe(2);

  await lists[0].fulfill({ json: SIZES });
  await expect(every.text).toContainText("in this part of the sky");
  await every.button.click();
  await expect.poll(() => parts.length).toBe(1);
  await Promise.all([page.waitForEvent("requestfinished"), lists[1].fulfill({ json: SIZES })]);
  await page.route(ESA, answerAsEsa);
  await answerAsEsa(parts[0]);
  await expect(every.text).toContainText("read from the files of ESA");
});

test("a move of the map puts sorted sources back on the sky", async ({ page }) => {
  const every = new Every(page);
  await every.approach();
  await every.read();
  await every.button.click();
  await expect(page.locator("#sorted")).toBeVisible();

  await page.getByRole("button", { name: "Zoom in" }).click();

  await expect(page.locator("#sorted")).toBeHidden();
  await expect(every.text).toContainText("read from the files of ESA");
});

test("when ESA does not answer, the page says so and offers to try again", async ({ page }) => {
  const every = new Every(page);
  await every.approach();
  await page.route(ESA, (route) => route.fulfill({ status: 503, headers: { "access-control-allow-origin": "*" } }));
  await every.button.click();
  await expect(every.text).toHaveText("The files of ESA do not answer. Try again in a moment.");
  await expect(every.button).toContainText("Read them");

  await page.unroute(ESA);
  await every.read();
});

test("the other view of the map stops a read, and its late answer changes nothing", async ({ page }) => {
  const every = new Every(page);
  await every.approach();
  const readers = (): number => page.workers().filter((worker) => worker.url().includes("esa-worker")).length;
  const held = new Promise<Route>((resolve) => void page.route(ESA, resolve));
  await every.button.click();
  const route = await held;
  await expect(every.text).toContainText("Reading: 0 of about");
  expect(readers()).toBe(1);

  await every.map.show("Known distances");
  await expect.poll(readers).toBe(0);
  await answerAsEsa(route);
  await every.map.show("Journey");
  await expect(every.text).toContainText("in this part of the sky");
});

test("what the eye sees hides a read without losing it, and first puts sorted sources back", async ({ page }) => {
  const every = new Every(page);
  await every.approach();
  await every.read();
  const eye = page.getByLabel("What the eye sees");
  const { x, y, row } = await lonelyOne(await every.view());
  const asked = countFiles(page, /gea\.esac\.esa\.int/);

  await eye.check();
  await expect(every.text).toBeHidden();
  await every.map.clickSky(x, y);
  await expect(every.map.found).not.toContainText("G =");
  await eye.uncheck();
  await expect(every.text).toContainText("read from the files of ESA");
  await every.map.clickSky(x, y);
  await expect(every.map.found).toContainText(`G = ${row.magnitude.toFixed(2)}`);

  await every.button.click();
  await expect(page.locator("#sorted")).toBeVisible();
  await eye.check();
  await expect(page.locator("#sorted")).toBeHidden();
  await eye.uncheck();
  await expect(every.text).toContainText("read from the files of ESA");
  await expect(every.button).toHaveText("Sort them by colour and brightness");
  expect(asked()).toBe(0);
});
