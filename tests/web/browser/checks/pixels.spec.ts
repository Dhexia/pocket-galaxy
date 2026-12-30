import { expect, test } from "@playwright/test";
import { centreOf } from "../../../../web/src/healpix.ts";
import { pixelsOnCard } from "../support/graphics-card.ts";

const LEVEL = 10;
// Prime, so that the pixels tested are spread over every part of the sky.
const STEP = 61;

test("the graphics card finds the same pixels as the rest of the page", async ({ page }) => {
  const expected = Int32Array.from({ length: Math.floor((12 * 4 ** LEVEL) / STEP) }, (_, i) => i * STEP);
  const directions = new Float32Array(3 * expected.length);
  expected.forEach((pixel, i) => directions.set(centreOf(LEVEL, pixel), 3 * i));

  const found = await pixelsOnCard(page, LEVEL, directions);

  expect(found.filter((pixel, i) => pixel !== expected[i])).toHaveLength(0);
});
