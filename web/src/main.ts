import "./style.css";
import { listen } from "./gestures.ts";
import { direction } from "./healpix.ts";
import type { FoundCounts, FoundStar } from "./journey.ts";
import { SkyMap, type Manifest } from "./map.ts";
import { LAYERS } from "./tiles.ts";
import { placeOf } from "./view.ts";

const LIGHT_YEARS = 3.2616;
const ARCMINUTES = 3517.9;

// Positions: SIMBAD. The zoom is in times the scale of the whole sky.
const PLACES = [
  { name: "Galactic centre", target: direction(266.417, -29.008), zoom: 6 },
  { name: "Pleiades", target: direction(56.601, 24.114), zoom: 16, layer: 2 },
  { name: "Large Magellanic Cloud", target: direction(80.894, -69.756), zoom: 9 },
  { name: "Omega Centauri", target: direction(201.697, -47.48), zoom: 40 },
  { name: "Andromeda", target: direction(10.685, 41.269), zoom: 25 },
] as const;

const element = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const count = (value: number): string => Math.round(value).toLocaleString("en-GB");
const about = (value: number): string => count(Number(value.toPrecision(3)));
const parsecs = (value: number): string => `${about(value)} pc (${about(value * LIGHT_YEARS)} light-years)`;
const plural = (value: number): string => `${count(value)} ${value === 1 ? "source" : "sources"}`;

function describeLimit(layer: number, manifest: Manifest): string {
  if (layer === LAYERS - 1) return `All ${plural(manifest.sources)}, with or without a known distance`;
  if (layer === LAYERS - 2) return "All the sources with a known distance";
  return `Sources within ${parsecs(manifest.layer_bounds[layer])}`;
}

const describeColor = (color: number | null): string =>
  color === null ? "no colour" : `BP − RP = ${color.toFixed(2)}`;

function describeStar({ magnitude, color, distance }: FoundStar): string[] {
  return [
    "Bright source",
    `G = ${magnitude.toFixed(2)}, ${describeColor(color)}`,
    distance === null ? "Distance not reliable" : `${parsecs(distance)}, to about 10% or better`,
  ];
}

function describeCounts({ level, totals, colors }: FoundCounts, layer: number, manifest: Manifest): string[] {
  const lines = [
    `Pixel of ${(ARCMINUTES / 2 ** level).toFixed(level === 10 ? 1 : 0)}′`,
    `${plural(totals[LAYERS - 1])}, ${count(totals[LAYERS - 2])} with a known distance`,
  ];
  if (layer < LAYERS - 2) {
    lines.push(`${count(totals[layer])} within ${parsecs(manifest.layer_bounds[layer])}`);
  }
  if (totals[layer] > 0) lines.push(`Mean colour: ${describeColor(colors[layer])}`);
  return lines;
}

async function start(): Promise<void> {
  const answer = await fetch("manifest.json");
  if (!answer.ok) throw new Error("The tiles of the map are missing.");
  const manifest = (await answer.json()) as Manifest;

  const [canvas, slider, card] = [element<HTMLCanvasElement>("sky"), element<HTMLInputElement>("limit"), element("card")];
  const labels = PLACES.map(({ name }) => {
    const label = document.createElement("span");
    label.textContent = name;
    element("labels").append(label);
    return label;
  });
  const map = new SkyMap(canvas, manifest, () => {
    if (map.journey.ready) document.body.classList.add("ready");
    document.body.classList.toggle("far", map.journey.level === manifest.levels.journey[0]);
    PLACES.forEach(({ target }, i) => {
      const [x, y] = placeOf(map.view, target);
      labels[i].style.transform = `translate(${x}px, ${y}px)`;
    });
  });

  const show = (layer: number): void => {
    slider.value = String(layer);
    slider.ariaValueText = element("limit-text").textContent = describeLimit(layer, manifest);
    map.journey.limit = layer;
  };
  slider.addEventListener("input", () => {
    card.hidden = true;
    show(Number(slider.value));
  });
  show(LAYERS - 1);

  const places = PLACES.map((place) => {
    const button = document.createElement("button");
    button.textContent = place.name;
    button.addEventListener("click", () => {
      card.hidden = true;
      show("layer" in place ? place.layer : LAYERS - 1);
      map.flyTo(place.target, place.zoom);
    });
    return button;
  });
  element("places").append(...places);
  element("home").addEventListener("click", () => map.flyHome());
  element("closer").addEventListener("click", () => map.zoom(1.8));
  element("farther").addEventListener("click", () => map.zoom(1 / 1.8));

  listen(canvas, map, async (x, y) => {
    const layer = Number(slider.value);
    const found = await map.journey.find(map.view, x, y);
    card.hidden = !found;
    if (!found) return;
    const [title, ...lines] = found.kind === "star" ? describeStar(found) : describeCounts(found, layer, manifest);
    element("card-title").textContent = title;
    element("card-text").replaceChildren(...lines.map((line) => Object.assign(document.createElement("p"), { textContent: line })));
  });
  await map.journey.loadStars();
}

start().catch((error: unknown) => {
  element("message").textContent = error instanceof Error ? error.message : String(error);
  document.body.classList.add("failed");
});
