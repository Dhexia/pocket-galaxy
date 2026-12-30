import type { Page, Route } from "@playwright/test";

/** Holds some files back. Its result lets them through one by one, then opens the way, and counts them. */
export async function holdFiles(page: Page, files: RegExp): Promise<(every: number) => Promise<number>> {
  const waiting: Route[] = [];
  let open = false;
  await page.route(files, (route) => (open ? route.continue() : void waiting.push(route)));
  return async (every) => {
    let sent = 0;
    // The page asks for more files as it receives some: stop once it has asked for none in a while.
    for (let quiet = 0; quiet < 8; quiet++) {
      const route = waiting.shift();
      if (route) {
        await route.continue();
        sent++;
        quiet = 0;
      }
      await page.waitForTimeout(every);
    }
    open = true;
    return sent;
  };
}

/** Counts the files that the page asks for from now on. */
export function countFiles(page: Page, files = /./): () => number {
  let count = 0;
  page.on("request", (request) => {
    if (files.test(request.url())) count++;
  });
  return () => count;
}
