import { expect, test } from "@playwright/test";
import { centreOf, pixelAt } from "../../../../web/src/healpix.ts";
import { pixelsAroundOnCard, pixelsOnCard } from "../support/graphics-card.ts";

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

test("the four pixels mixed around a direction touch it, even where the faces of the sky meet", async ({ page }) => {
  // Large pixels: one in three touches the edge of a face. The longest are 1.8 times their width from corner to corner.
  const [level, size] = [3, Math.sqrt(Math.PI / 3) / 2 ** 3];
  const places = Array.from({ length: 12 * 4 ** 6 }, (_, pixel) => centreOf(6, pixel));

  const found = await pixelsAroundOnCard(page, level, new Float32Array(places.flat()));

  const wrong = places.filter((place, i) => {
    const [pixels, parts] = [found.subarray(8 * i, 8 * i + 4), found.subarray(8 * i + 4, 8 * i + 8)];
    const distance = (pixel: number): number => Math.hypot(...centreOf(level, pixel).map((v, axis) => v - place[axis]));
    const heaviest = pixels[parts.indexOf(Math.max(...parts))];
    const total = parts.reduce((sum, part) => sum + part);
    return heaviest !== pixelAt(level, place) || Math.abs(total - 1e6) > 4 || pixels.some((pixel) => distance(pixel) > 1.8 * size);
  });
  expect(wrong).toHaveLength(0);
});
