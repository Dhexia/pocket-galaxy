import { cpus } from "node:os";
import { expect, test } from "@playwright/test";
import { recordGaps } from "../support/frames.ts";
import { MapPage } from "../support/map-page.ts";

const LIMIT = 25;
const SCREENS = [
  { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
  { viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 },
];

for (const screen of SCREENS) {
  const { width, height } = screen.viewport;
  const name = `${width} x ${height} at density ${screen.deviceScaleFactor}`;

  test.describe(name, () => {
    test.use(screen);

    test("NFR-02: 95% of the frames come within 25 ms while the visitor moves", async ({ page, browser }) => {
      const map = new MapPage(page);
      await map.open();

      const gaps = await recordGaps(page, async () => {
        await page.mouse.move(width / 2, height / 2);
        await map.wheel(40, -60);
        await map.drag(240, 120, 80);
        for (let layer = 14; layer >= 0; layer--) {
          await map.slideTo(layer);
          await page.waitForTimeout(90);
        }
        await page.mouse.move(width / 2, height / 2);
        await map.wheel(40, 60);
      });

      const at = (share: number): number => gaps[Math.floor(share * (gaps.length - 1))];
      const machine = `${cpus()[0].model}, Chromium ${browser.version()}`;
      console.log(`${name}, ${machine}: ${gaps.length} frames, 95% within ${at(0.95).toFixed(1)} ms, longest ${at(1).toFixed(1)} ms`);
      expect(gaps.length).toBeGreaterThan(200);
      expect(at(0.95)).toBeLessThanOrEqual(LIMIT);
    });
  });
}
