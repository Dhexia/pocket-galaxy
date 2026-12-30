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
  readonly mark: number | null;
  /** True when the mark is the share of a wider pixel. */
  readonly wider: boolean;
}

export interface Chart {
  readonly of: "layers" | "slices";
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
    bars: heightsOf(layer_sources).map((height, layer) => ({ height: height ?? 1, mark: own?.[layer] ?? null, wider: false })),
    last,
    limits: [],
    ticks: [
      ...[0, 4, 8, 12].map((layer): Tick => [parsecs(layer_bounds[layer]), (layer + 1) / LAYERS]),
      ["none", 1 - 0.5 / LAYERS],
    ],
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
      mark: found?.shares[slice] ?? null,
      wider: found?.borrowed[slice] ?? false,
    })),
    last,
    limits: limits.map((limit) => (limit !== null && Number.isFinite(limit) ? placeOf(limit) : null)),
    ticks: [13, 15, 17, 19].map((magnitude, i) => [i === 0 ? `G = ${magnitude}` : String(magnitude), placeOf(magnitude)]),
  };
}

/** Lights the bars up to a step, or to a place between two of them, and puts the cursor there. */
export const moveCursor = (root: HTMLElement, at: number): void => root.style.setProperty("--lit", String(at + 1));

/** The bars stay from one drawing to the next. Only the marks and the limits change. */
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
    root.style.setProperty("--steps", String(bars.length));
    drawAxis(root.querySelector(".axis")!, ticks);
  }
  root.className = last === null ? `${of} whole` : of;

  plot.querySelectorAll("u, .limit").forEach((old) => old.remove());
  bars.forEach(({ mark, wider }, step) => {
    if (mark === null) return;
    const own = make("u", wider ? "wider" : "");
    own.style.bottom = `${100 * mark}%`;
    plot.children[step].append(own);
  });
  limits.forEach((at, i) => {
    if (at === null) return;
    const line = make("span", i === 0 ? "limit" : "limit own");
    line.style.left = `${100 * at}%`;
    plot.append(line);
  });
}
