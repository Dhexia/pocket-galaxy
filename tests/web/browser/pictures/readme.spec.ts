import { test } from "@playwright/test";
import { MapPage } from "../support/map-page.ts";

test.use({ viewport: { width: 1280, height: 850 }, deviceScaleFactor: 2 });

for (const view of ["Journey", "Science"] as const) {
  test(`the ${view} view around the Pleiades`, async ({ page }) => {
    const map = new MapPage(page);
    await map.open();
    await map.visit("Pleiades");
    await map.show(view);
    await page.getByRole("button", { name: "Zoom in" }).click();
    // The finest tiles of the region arrive, then fade in.
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(1000);
    const { width, height } = await map.size();
    await map.clickSky(width / 2, height / 2);
    await map.found.locator("dl").waitFor();
    await page.screenshot({ path: `docs/${view.toLowerCase()}.jpg`, type: "jpeg", quality: 75 });
  });
}
