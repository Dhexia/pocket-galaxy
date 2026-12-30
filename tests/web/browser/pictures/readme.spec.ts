import { test } from "@playwright/test";
import { MapPage } from "../support/map-page.ts";

test.use({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });

for (const view of ["Journey", "Science"] as const) {
  test(`the whole sky in the ${view} view`, async ({ page }) => {
    const map = new MapPage(page);
    await map.open();
    await map.show(view);
    // The finest tiles of the view arrive, then fade in.
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(1000);
    await page.screenshot({ path: `docs/${view.toLowerCase()}.jpg`, type: "jpeg", quality: 75 });
  });
}
