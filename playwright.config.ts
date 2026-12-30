import { defineConfig } from "@playwright/test";

const URL = "http://127.0.0.1:4173";
const FOLDER = "dist/tested";

export default defineConfig({
  outputDir: "node_modules/.cache/playwright",
  reporter: "list",
  forbidOnly: true,
  // Without a graphics card, a busy machine can need several seconds for the first image.
  expect: { timeout: 15_000 },
  use: {
    baseURL: URL,
    // The full Chromium: the smaller one draws without the graphics card.
    channel: "chromium",
    launchOptions: { args: ["--enable-unsafe-swiftshader"] },
  },
  // The built page, as visitors get it. SITE names the folder of its tiles.
  webServer: {
    command: `vite build web --logLevel error --outDir ${FOLDER} && vite preview web --outDir ${FOLDER} --host 127.0.0.1 --port 4173 --strictPort`,
    url: `${URL}/manifest.json`,
  },
  projects: [
    { name: "checks", testDir: "tests/web/browser/checks", fullyParallel: true },
    { name: "measures", testDir: "tests/web/browser/measures", workers: 1 },
    { name: "pictures", testDir: "tests/web/browser/pictures" },
  ],
});
