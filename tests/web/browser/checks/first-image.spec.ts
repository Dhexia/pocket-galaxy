import { expect, test } from "@playwright/test";
import { MapPage } from "../support/map-page.ts";
import { countFiles, holdFiles } from "../support/tiles.ts";

// On a dense screen, the whole sky needs the finer tiles too.
test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });

test("NFR-04: the finer tiles wait for the first image of the sky", async ({ page }) => {
  const release = await holdFiles(page, /journey\/6\/11\./);
  const coarse = countFiles(page, /journey\/6\//);
  const finer = countFiles(page, /journey\/(8|10)\//);

  await page.goto("/");
  await expect.poll(coarse).toBe(12);
  await page.waitForTimeout(500);
  expect(finer()).toBe(0);

  await release(20);
  await new MapPage(page).isReady();
  await expect.poll(finer).toBeGreaterThan(0);
});
