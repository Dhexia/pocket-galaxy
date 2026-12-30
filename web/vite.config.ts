import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

/** Puts the licences of the libraries and of the constellations next to the page. The option of Vite leaves out those of the worker. */
const licenses: Plugin = {
  name: "licenses",
  generateBundle() {
    const packages: Record<string, { dev?: boolean }> = JSON.parse(read("package-lock.json")).packages;
    const libraries = Object.keys(packages).filter((path) => path !== "" && !packages[path].dev);
    const texts = libraries.map((path) => `${path.replace("node_modules/", "")}\n\n${read(`${path}/LICENSE`)}`);
    texts.push(`d3-celestial, for the lines of the constellations\n\n${read("web/licenses/d3-celestial.txt")}`);
    this.emitFile({ type: "asset", fileName: "licenses.txt", source: texts.join("\n\n") });
  },
};

export default defineConfig({
  // The site lives in a folder of github.io, so its links are relative.
  base: "./",
  // `make build` writes the tiles there. They are copied as they are into the site.
  publicDir: process.env.SITE ?? "../data/site",
  // A missing tile must answer 404, not the page.
  appType: "mpa",
  worker: { format: "es" },
  plugins: [licenses],
});
