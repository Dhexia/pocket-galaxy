// The column of settings, drawn from the state of the page.
import { drawChart, layerChart, sliceChart, spaceChart, type Chart } from "./chart.ts";
import { describeFound, describeLayer, describeSlices, describeSpace, type Setting } from "./describe.ts";
import { element, make } from "./dom.ts";
import type { FoundCounts, FoundStar } from "./journey.ts";
import { markLegend } from "./legend.ts";
import type { Manifest, PictureName } from "./map.ts";
import type { FoundShares } from "./science.ts";
import type { SpaceState } from "./space.ts";

export interface State {
  picture: PictureName;
  /** The last layer of the journey. */
  layer: number;
  /** What the science view shows, and the last slice of its share. */
  quantity: "limit" | "share";
  slice: number;
  space: SpaceState;
  /** True to draw only what the eye sees. */
  eye: boolean;
  found: FoundStar | FoundCounts | FoundShares | null;
}

/** What a view puts at the top of the panel, and where its slider is. */
interface Page {
  readonly setting: Setting;
  readonly chart: Chart;
  readonly step: number;
}

const PAGES: Readonly<Record<PictureName, (state: State, manifest: Manifest) => Page>> = {
  journey: ({ layer, eye, found }, manifest) => {
    const setting = describeLayer(layer, manifest);
    return {
      setting: eye ? { ...setting, total: "The map draws only those that the eye can see" } : setting,
      chart: layerChart(manifest, layer, found?.kind === "counts" ? found : null),
      step: layer,
    };
  },
  science: ({ quantity, slice, found }, manifest) => {
    const last = quantity === "limit" ? null : slice;
    return {
      setting: describeSlices(last, manifest),
      chart: sliceChart(manifest, last, found?.kind === "shares" ? found : null),
      step: slice,
    };
  },
  space: ({ space: { step, far, sources } }, manifest) => ({
    setting: describeSpace(far, sources, manifest),
    chart: spaceChart(manifest, step),
    step,
  }),
};

/** What a screen reader says of the image and of the button that shows it as it was at the start. */
const SPOKEN = {
  sky: ["Map of the sky. Arrows move it, plus and minus zoom, zero shows the whole sky, Enter reads its centre.", "Whole sky"],
  space: ["The sources around the Sun. Arrows turn them, plus and minus change your distance, zero goes back to the start.", "Back to the start"],
} as const;

/** Presses the button of a choice, and shows only the parts of the page that belong to it. */
function choose(setting: "picture" | "quantity", choice: string): void {
  for (const part of document.querySelectorAll<HTMLElement>(`[data-${setting}]`)) {
    const chosen = part.dataset[setting]!.split(" ").includes(choice);
    if (part instanceof HTMLButtonElement) part.ariaPressed = String(chosen);
    else part.hidden = !chosen;
  }
}

/** Offers the samples of the 3D view that are not drawn yet, with their weight. */
function offerSamples({ samples, reading }: SpaceState, { space }: Manifest): void {
  const button = element("draw-all");
  const megabytes = ((1 - samples / space.files) * space.bytes) / 1e6;
  button.hidden = samples === space.files;
  button.ariaDisabled = String(reading);
  button.textContent = reading ? "Reading…" : `Draw them all (${megabytes.toFixed(0)} MB)`;
}

export function drawPanel(state: State, manifest: Manifest): void {
  const { picture, layer, quantity, slice, space, found } = state;
  const last = quantity === "limit" ? null : slice;
  choose("picture", picture);
  choose("quantity", quantity);
  offerSamples(space, manifest);
  [element("sky").ariaLabel, element("home").ariaLabel] = SPOKEN[picture === "space" ? "space" : "sky"];

  const { setting, chart, step } = PAGES[picture](state, manifest);
  for (const part of ["name", "value", "note", "total"] as const) element(part).textContent = setting[part];
  drawChart(element("chart"), chart);
  const slider = element<HTMLInputElement>("slider");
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
