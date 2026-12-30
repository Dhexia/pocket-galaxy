import { cpus } from "node:os";
import { expect, test } from "@playwright/test";
import { recordGaps } from "../support/frames.ts";
import { MapPage } from "../support/map-page.ts";

const LIMIT = 25;
const VIEWS = [{ view: "Journey", steps: 15 }, { view: "Known distances", steps: 18 }] as const;
const SCREENS = [
  { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
  { viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 },
];

for (const screen of SCREENS) {
  const { width, height } = screen.viewport;
  const name = `${width} x ${height} at density ${screen.deviceScaleFactor}`;

  test.describe(name, () => {
    test.use(screen);

    for (const { view, steps } of VIEWS) {
      test(`NFR-02: 95% of the frames of the ${view} view come within 25 ms while the visitor moves`, async ({ page, browser }) => {
        const map = new MapPage(page);
        await map.open();
        await map.show(view);
        if (view === "Known distances") await page.getByRole("button", { name: "Share known" }).click();

        const gaps = await recordGaps(page, async () => {
          await page.mouse.move(...await map.middle());
          await map.wheel(40, -60);
          await map.drag(240, 120, 80);
          for (let step = steps - 1; step >= 0; step--) {
            await map.slideTo(step);
            await page.waitForTimeout(90);
          }
          await page.mouse.move(...await map.middle());
          await map.wheel(40, 60);
        });

        const at = (share: number): number => gaps[Math.floor(share * (gaps.length - 1))];
        const machine = `${cpus()[0].model}, Chromium ${browser.version()}`;
        console.log(`${view}, ${name}, ${machine}: ${gaps.length} frames, 95% within ${at(0.95).toFixed(1)} ms, longest ${at(1).toFixed(1)} ms`);
        expect(gaps.length).toBeGreaterThan(200);
        expect(at(0.95)).toBeLessThanOrEqual(LIMIT);
      });
    }
  });
}
