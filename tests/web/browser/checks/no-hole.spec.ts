import { expect, test } from "@playwright/test";
import { darkestMoment, keepDrawings, recordLight } from "../support/frames.ts";
import { MapPage } from "../support/map-page.ts";
import { holdFiles } from "../support/tiles.ts";

test("FR-05: an area already drawn never goes blank while finer tiles arrive", async ({ page }) => {
  await keepDrawings(page);
  const release = await holdFiles(page, /journey\/(8|10)\//);
  const map = new MapPage(page);
  await map.open();
  await map.visit("Pleiades");

  let tiles = 0;
  const frames = await recordLight(page, async () => {
    tiles = await release(100);
  });

  const { blocks, kept } = darkestMoment(frames, 150);
  expect(tiles).toBeGreaterThan(10);
  expect(blocks).toBeGreaterThan(100);
  expect(kept).toBeGreaterThan(0.8);
});
