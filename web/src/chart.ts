// The chart of the panel: one bar for each layer of distance, or for each slice of magnitude.
import { parsecs } from "./describe.ts";
import { drawAxis, make, type Tick } from "./dom.ts";
import { edgesOf, limitOfAll, sharesOf, SLICES, type PixelShares } from "./limits.ts";
import type { Manifest } from "./map.ts";
import { LAYERS } from "./tiles.ts";
import type { PixelCounts } from "./worker.ts";

interface Bar {
  /** From 0 to 1, for all the sources. */
  readonly height: number;
  /** The same for the pixel of the last click, or null without a value. */
  readonly here: number | null;
}

export interface Chart {
  readonly of: "layers" | "slices" | "space";
  readonly bars: readonly Bar[];
  /** The last bar that the map shows. Null when it shows the limits, which come from all of them. */
  readonly last: number | null;
  /** Where the limit of all the sources is, then that of the pixel, from 0 to 1. */
  readonly limits: readonly (number | null)[];
  readonly ticks: readonly Tick[];
}

type Layers = Pick<Manifest, "layer_bounds" | "layer_sources">;
type Slices = Pick<Manifest, "slice_bounds" | "slice_sources" | "slice_known">;

/** Each layer next to the fullest one. The last holds the sources without a distance, and has no place on this scale. */
function heightsOf(sources: readonly number[]): (number | null)[] {
  const known = sources.slice(0, -1);
  const fullest = Math.max(1, ...known);
  return [...known.map((number) => number / fullest), null];
}

export function layerChart({ layer_bounds, layer_sources }: Layers, last: number, found: PixelCounts | null): Chart {
  const own = found && heightsOf(found.totals.map((total, layer) => total - (found.totals[layer - 1] ?? 0)));
  return {
    of: "layers",
    bars: heightsOf(layer_sources).map((height, layer) => ({ height: height ?? 1, here: own?.[layer] ?? null })),
    last,
    limits: [],
    ticks: [
      ...[0, 4, 8, 12].map((layer): Tick => [parsecs(layer_bounds[layer]), (layer + 1) / LAYERS]),
      ["none", 1 - 0.5 / LAYERS],
    ],
  };
}

/** The layers around the visitor of the 3D view, who stands on one of them. */
export function spaceChart(manifest: Layers, last: number): Chart {
  const { bars, ticks } = layerChart(manifest, last, null);
  return {
    of: "space", last, limits: [],
    // Without the sources of unknown distance, which have no place in 3D.
    bars: bars.slice(0, -1),
    ticks: ticks.slice(0, -1).map(([text, at]): Tick => [text, (at * LAYERS) / (LAYERS - 1)]),
  };
}

export function sliceChart(manifest: Slices, last: number | null, found: PixelShares | null): Chart {
  const edges = edgesOf(manifest.slice_bounds);
  const placeOf = (magnitude: number): number => {
    const slice = edges.findLastIndex((edge) => edge <= magnitude);
    return (slice + (magnitude - edges[slice]) / (edges[slice + 1] - edges[slice])) / SLICES;
  };
  const limits = last === null ? [limitOfAll(manifest), found?.limit ?? null] : [];
  return {
    of: "slices",
    bars: sharesOf(manifest.slice_sources, manifest.slice_known).map((share, slice) => ({
      height: share ?? 0,
      here: found?.shares[slice] ?? null,
    })),
    last,
    limits: limits.map((limit) => (limit !== null && Number.isFinite(limit) ? placeOf(limit) : null)),
    ticks: [13, 15, 17, 19].map((magnitude, i) => [i === 0 ? `G = ${magnitude}` : String(magnitude), placeOf(magnitude)]),
  };
}

/** Lights the bars up to a step, or to a place between two of them, and puts the cursor there. */
export const moveCursor = (root: HTMLElement, at: number): void => root.style.setProperty("--lit", String(at + 1));

/** The path of a pixel over the bars, each one unit wide and high. It is cut where there is no value. */
export const lineOf = (bars: readonly Bar[]): string =>
  bars.map(({ here }, step) => {
    if (here === null) return "";
    const starts = (bars[step - 1]?.here ?? null) === null;
    return `${starts ? "M" : "L"}${step} ${1 - here}H${step + 1}`;
  }).join("");

/** The bars stay from one drawing to the next. Only the line of the pixel and the limits change. */
export function drawChart(root: HTMLElement, { of, bars, last, limits, ticks }: Chart): void {
  const plot = root.querySelector(".plot")!;
  if (!root.classList.contains(of)) {
    const row = (): HTMLElement[] => bars.map(({ height }) => {
      const [bar, level] = [make("div", "bar"), make("i")];
      level.style.height = `${100 * height}%`;
      bar.append(level);
      return bar;
    });
    const lit = make("div", "lit");
    lit.append(...row());
    plot.replaceChildren(...row(), lit, make("b", "cursor"));
    // Drawn twice: the first path is the edge of the second.
    plot.insertAdjacentHTML("beforeend", `<svg viewBox="0 0 ${bars.length} 1" preserveAspectRatio="none"><path/><path/></svg>`);
    root.style.setProperty("--steps", String(bars.length));
    drawAxis(root.querySelector(".axis")!, ticks);
  }
  root.className = last === null ? `${of} whole` : of;

  const line = lineOf(bars);
  root.classList.toggle("clicked", line !== "");
  plot.querySelectorAll("path").forEach((path) => path.setAttribute("d", line));

  plot.querySelectorAll(".limit").forEach((old) => old.remove());
  const [sky = null, here = null] = limits;
  // Each name is on the outer side of its line, so that the two never meet.
  const skyFirst = sky !== null && here !== null && sky <= here;
  const hereFirst = sky !== null && here !== null && here < sky;
  for (const [at, name, own, first] of [[sky, "Whole sky", "", skyFirst], [here, "Here", " own", hereFirst]] as const) {
    if (at === null) continue;
    const limit = make("span", `limit${own}${first ? " first" : ""}`);
    limit.append(make("em", "", name));
    limit.style.left = `${100 * at}%`;
    plot.append(limit);
  }
}
