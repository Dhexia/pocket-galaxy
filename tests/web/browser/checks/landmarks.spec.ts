import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import type { Rows } from "../../../../web/src/landmarks.ts";
import { MapPage } from "../support/map-page.ts";

const FILE = new URL("../../../../web/src/landmarks.json", import.meta.url);
const { names, missing } = JSON.parse(readFileSync(FILE, "utf8")) as Rows;

// The machines of the CI draw without a graphics card.
test.use({ contextOptions: { reducedMotion: "reduce" }, viewport: { width: 1000, height: 500 } });

test("the names of the stars come with the zoom, and a click on a star says its name", async ({ page }) => {
  const map = new MapPage(page);
  await map.open();
  await expect(page.locator("#names-note")).toContainText(`${names.length} names`);
  await expect(page.locator("#missing")).toHaveText(String(missing.length));
  await expect(map.names).toHaveCount(0);

  // Close enough for some names, while the tiles are still the coarsest ones.
  await page.locator("#closer").click();
  await map.clickStar("Antares");
  await expect(page.locator("body")).toHaveClass(/far/);
  await expect(map.found).toContainText("α Sco");
  await expect(map.fact("Main table of Gaia DR4")).toHaveText("Not in it");

  await page.getByLabel("Names").uncheck();
  await expect(map.names).toHaveCount(0);
});

test("a faint source has a name only from as close as the map draws it", async ({ page }) => {
  const faint = { name: "Faint", designation: "", ra: 56.601, dec: 24.2, magnitude: 12.9, distance: 135 };
  await page.route(/landmarks.*json/, (route) => route.fulfill({ json: { names: [faint], missing: [], constellations: [] } }));
  const map = new MapPage(page);
  const closer = page.getByRole("button", { name: "Zoom in" });
  await map.open();
  await map.visit("Pleiades");

  // At 168 times the scale of the whole sky, a brighter list would give it its name.
  for (let step = 0; step < 4; step++) await closer.click();
  await expect(map.names).toHaveCount(0);
  await closer.click();
  await expect(map.names).toHaveText("Faint");
});

test("what the eye sees has no pixel, and keeps the choice about the constellations", async ({ page }) => {
  const map = new MapPage(page);
  const [eye, constellations, figures] = [page.getByLabel("What the eye sees"), page.getByLabel("Constellations"), page.locator("#figures")];
  await map.open();
  await expect(constellations).toBeHidden();

  await eye.check();
  await expect(figures).toBeVisible();
  await map.visit("Pleiades");
  const { width, height } = await map.size();
  // The same click gives 8 sources on the full map.
  await map.clickSky(width / 2, height / 2);
  await expect(map.found).not.toContainText("sources");

  await constellations.uncheck();
  await expect(figures).toBeHidden();
  await map.show("Known distances");
  await map.show("Journey");
  await expect(eye).toBeChecked();
  await expect(figures).toBeHidden();
});
