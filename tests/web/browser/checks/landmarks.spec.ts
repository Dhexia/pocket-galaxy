import { expect, test } from "@playwright/test";
import { MapPage } from "../support/map-page.ts";

// The machines of the CI draw without a graphics card.
test.use({ contextOptions: { reducedMotion: "reduce" }, viewport: { width: 1000, height: 500 } });

test("the names of the stars come with the zoom, and a click on a star says its name", async ({ page }) => {
  const map = new MapPage(page);
  await map.open();
  await expect(page.locator("#names-note")).toContainText("340 stars");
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
