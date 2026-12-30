import { expect, test } from "@playwright/test";
import { MapPage } from "../support/map-page.ts";

const LIMIT = 3e6;
const SCREENS = [
  { name: "phone", viewport: { width: 390, height: 780 }, deviceScaleFactor: 3 },
  { name: "laptop", viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
];

for (const { name, ...screen } of SCREENS) {
  test.describe(name, () => {
    test.use(screen);

    test("NFR-04: the first image of the sky takes at most 3 MB", async ({ page }) => {
      const sizes: Promise<number>[] = [];
      page.on("requestfinished", (request) => {
        sizes.push(request.sizes().then((size) => size.responseHeadersSize + size.responseBodySize));
      });

      await new MapPage(page).open();

      const weight = (await Promise.all(sizes)).reduce((a, b) => a + b, 0);
      console.log(`${name}: ${sizes.length} files, ${(weight / 1e6).toFixed(2)} MB before the first image`);
      expect(weight).toBeLessThanOrEqual(LIMIT);
    });
  });
}
