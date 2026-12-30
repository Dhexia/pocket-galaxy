import { defineConfig } from "vite";

export default defineConfig({
  // The site lives in a folder of github.io, so its links are relative.
  base: "./",
  // `make build` writes the tiles there. They are copied as they are into the site.
  publicDir: process.env.SITE ?? "../data/site",
  // A missing tile must answer 404, not the page.
  appType: "mpa",
  worker: { format: "es" },
});
