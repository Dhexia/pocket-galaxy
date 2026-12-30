// The column of settings, drawn from the state of the page.
import { drawChart, layerChart, sliceChart } from "./chart.ts";
import { describeFound, describeLayer, describeSlices } from "./describe.ts";
import { element, make } from "./dom.ts";
import type { FoundCounts, FoundStar } from "./journey.ts";
import { markLegend } from "./legend.ts";
import type { Manifest, PictureName } from "./map.ts";
import type { FoundShares } from "./science.ts";

export interface State {
  picture: PictureName;
  /** The last layer of the journey. */
  layer: number;
  /** What the science view shows, and the last slice of its share. */
  quantity: "limit" | "share";
  slice: number;
  /** True to draw only what the eye sees. */
  eye: boolean;
  found: FoundStar | FoundCounts | FoundShares | null;
}

/** Presses the button of a choice, and shows only the parts of the page that belong to it. */
function choose(setting: "picture" | "quantity", choice: string): void {
  for (const part of document.querySelectorAll<HTMLElement>(`[data-${setting}]`)) {
    const chosen = part.dataset[setting] === choice;
    if (part instanceof HTMLButtonElement) part.ariaPressed = String(chosen);
    else part.hidden = !chosen;
  }
}

export function drawPanel({ picture, layer, quantity, slice, eye, found }: State, manifest: Manifest): void {
  const last = quantity === "limit" ? null : slice;
  const journey = picture === "journey";
  choose("picture", picture);
  choose("quantity", quantity);

  const setting = journey ? describeLayer(layer, manifest) : describeSlices(last, manifest);
  for (const part of ["name", "value", "note", "total"] as const) element(part).textContent = setting[part];
  if (journey && eye) element("total").textContent = "The map draws only those that the eye can see";

  const chart = journey
    ? layerChart(manifest, layer, found?.kind === "counts" ? found : null)
    : sliceChart(manifest, last, found?.kind === "shares" ? found : null);
  drawChart(element("chart"), chart);
  const slider = element<HTMLInputElement>("slider");
  const step = journey ? layer : slice;
  slider.max = String(chart.bars.length - 1);
  // Under a finger, the slider stays where it is between two steps.
  if (Math.round(Number(slider.value)) !== step) slider.value = String(step);
  // The limit comes from the whole curve: there is nothing to choose.
  slider.disabled = chart.last === null;
  slider.ariaLabel = setting.name;
  slider.ariaValueText = `${setting.value} ${setting.note}`.trim();

  if (found?.kind === "shares") markLegend(quantity, last === null ? found.limit : found.running[last]);
  else markLegend(quantity, null);

  element("found-none").hidden = found !== null;
  element("found-some").hidden = found === null;
  if (!found) return;
  const { name, value, facts, note } = describeFound(found, layer, last, manifest);
  element("found-name").textContent = name;
  element("found-value").textContent = value;
  element("found-note").textContent = note;
  element("found-facts").replaceChildren(...facts.map(([term, detail]) => {
    const row = make("div");
    row.append(make("dt", "", term), make("dd", "", detail));
    return row;
  }));
}
