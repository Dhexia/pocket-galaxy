import { cpus } from "node:os";
import { expect, test } from "@playwright/test";
import { recordGaps } from "../support/frames.ts";
import { MapPage } from "../support/map-page.ts";

const LIMIT = 25;
const VIEWS = [{ view: "Journey", steps: 15 }, { view: "Known distances", steps: 18 }] as const;
// Each one is the first move of its visit, before the page knows what the graphics card can draw.
const MOVES_IN_3D = [
  { move: "turns", make: (map: MapPage) => map.drag(400, 80, 300) },
  {
    move: "leaves the Sun",
    make: async (map: MapPage) => {
      await map.page.getByRole("button", { name: "Leave the Sun" }).click();
      await expect(map.value).toHaveText("15 pc");
      await expect(map.value).toHaveText("5,400 pc", { timeout: 20_000 });
    },
  },
];
const SCREENS = [
  { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
  { viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 },
];

/** Prints how the frames of a move came, and checks that 95% of them came in time. */
function judge(move: string, screen: string, chromium: string, gaps: readonly number[]): void {
  const at = (share: number): number => gaps[Math.floor(share * (gaps.length - 1))];
  const machine = `${cpus()[0].model}, Chromium ${chromium}`;
  console.log(`${move}, ${screen}, ${machine}: ${gaps.length} frames, 95% within ${at(0.95).toFixed(1)} ms, longest ${at(1).toFixed(1)} ms`);
  expect(gaps.length).toBeGreaterThan(200);
  expect(at(0.95)).toBeLessThanOrEqual(LIMIT);
}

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

        judge(view, name, browser.version(), gaps);
      });
    }

    for (const { move, make } of MOVES_IN_3D) {
      test(`NFR-02: 95% of the frames of the 3D view come within 25 ms with every source, while the visitor ${move}`, async ({ page, browser }) => {
        test.slow();
        const map = new MapPage(page);
        await map.open();
        await map.show("3D");
        const all = page.locator("#draw-all");
        await all.click();
        await expect(all).toBeHidden({ timeout: 60_000 });

        judge(`3D, the visitor ${move}`, name, browser.version(), await recordGaps(page, () => make(map)));
      });
    }
  });
}
