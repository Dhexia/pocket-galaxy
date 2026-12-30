import type { Manifest } from "./map.ts";
import { PIXELS, type Columns } from "./tiles.ts";

export const SLICES = 18;
const COARSEST = 6;
// With fewer sources, chance alone moves a share by more than a tenth.
export const ENOUGH = 20;

/** The G magnitudes at the two ends of the colour scale. Few limits lie beyond them. */
export const LIMIT_RANGE = [15, 18.5] as const;
/** Viridis, from light to dark. Colour-blind readers can follow it, and tell the colours below from it. */
export const RAMP = ["#fde725", "#5ec962", "#21918c", "#3b528b", "#440154"] as const;
/** No value, a share already below one half in the first slice, and one that never falls below. */
export const ASIDE = { none: "#e9ebee", below: "#e8590c", never: "#a61e4d" } as const;

/** Sources and known distances, slice after slice. */
interface Counts {
  readonly total: Uint32Array;
  readonly known: Uint32Array;
}

/** One image per slice for the share up to it, then one for the limit, as bytes of the colour scale. */
export interface ScienceTile {
  readonly values: Uint8Array<ArrayBuffer>;
}

/** What a click tells about a pixel, slice after slice. */
export interface PixelShares {
  readonly limit: number | null;
  readonly shares: readonly (number | null)[];
  /** The slices that have too few sources, and take the share of a wider pixel. */
  readonly borrowed: readonly boolean[];
  /** The share of the sources up to each slice, then their number and that of their known distances. */
  readonly running: readonly (number | null)[];
  readonly totals: readonly number[];
  readonly known: readonly number[];
}

/** The first and the last slice have no outer bound. They count as if they went from 9 and to 21. */
export const edgesOf = (bounds: readonly number[]): number[] => [9, ...bounds, 21];

export function centresOf(bounds: readonly number[]): number[] {
  const edges = edgesOf(bounds);
  return edges.slice(1).map((edge, i) => (edges[i] + edge) / 2);
}

/** The counts of a tile, then those of its parents up to level 6. A tile holds whole parents. */
export function countSlices(columns: Columns, level: number): Counts[] {
  const own = { total: new Uint32Array(SLICES * PIXELS), known: new Uint32Array(SLICES * PIXELS) };
  for (let slice = 0; slice < SLICES; slice++) {
    const name = String(slice).padStart(2, "0");
    const [total, known] = [columns[`total_${name}`], columns[`known_${name}`]];
    for (let row = 0; row < columns.pixel.length; row++) {
      const at = slice * PIXELS + (Number(columns.pixel[row]) % PIXELS);
      own.total[at] = Number(total[row]);
      own.known[at] = Number(known[row]);
    }
  }
  const levels = [own];
  for (let up = level; up > COARSEST; up--) {
    const child = levels.at(-1)!;
    const parent = { total: new Uint32Array(SLICES * PIXELS), known: new Uint32Array(SLICES * PIXELS) };
    for (let i = 0; i < child.total.length; i++) {
      const pixel = i % PIXELS;
      const at = i - pixel + (pixel >> 2);
      parent.total[at] += child.total[i];
      parent.known[at] += child.known[i];
    }
    levels.push(parent);
  }
  return levels;
}

/** The same counts, where each slice also holds those before it. */
export function runningCounts(levels: readonly Counts[]): Counts[] {
  const add = (counts: Uint32Array): Uint32Array => {
    const sums = counts.slice();
    for (let i = PIXELS; i < sums.length; i++) sums[i] += sums[i - PIXELS];
    return sums;
  };
  return levels.map(({ total, known }) => ({ total: add(total), known: add(known) }));
}

/** The share of known distances, in the smallest pixel around this one that holds enough sources. */
export function shareOf(levels: readonly Counts[], slice: number, pixel: number): number | null {
  for (const [up, { total, known }] of levels.entries()) {
    const at = slice * PIXELS + (pixel >> (2 * up));
    if (total[at] >= ENOUGH) return known[at] / total[at];
  }
  return null;
}

/**
 * The magnitude where the share first falls below one half. Minus infinity when it starts below,
 * infinity when it never falls, null when no slice has enough sources.
 */
export function limitOf(shares: readonly (number | null)[], centres: readonly number[]): number | null {
  let last = -1;
  for (const [slice, share] of shares.entries()) {
    if (share === null) continue;
    if (share < 0.5) {
      if (last < 0) return -Infinity;
      const before = shares[last]!;
      return centres[last] + ((centres[slice] - centres[last]) * (before - 0.5)) / (before - share);
    }
    last = slice;
  }
  return last < 0 ? null : Infinity;
}

/** The share of known distances in each slice, or null with too few sources. */
export const sharesOf = (sources: readonly number[], known: readonly number[]): (number | null)[] =>
  sources.map((number, slice) => (number >= ENOUGH ? known[slice] / number : null));

export const limitOfAll = (
  { slice_bounds, slice_sources, slice_known }: Pick<Manifest, "slice_bounds" | "slice_sources" | "slice_known">,
): number | null => limitOf(sharesOf(slice_sources, slice_known), centresOf(slice_bounds));

/** Zero is kept for a missing value, 1 and 255 for a limit out of the slices. */
export function toByte(value: number | null, low: number, high: number): number {
  if (value === null) return 0;
  if (value === -Infinity) return 1;
  if (value === Infinity) return 255;
  return 2 + Math.round(252 * Math.max(0, Math.min(1, (value - low) / (high - low))));
}

export function limitTile(columns: Columns, level: number, bounds: readonly number[]): ScienceTile {
  const levels = countSlices(columns, level);
  const running = runningCounts(levels);
  const centres = centresOf(bounds);
  const slices = centres.map((_, slice) => slice);
  const values = new Uint8Array((SLICES + 1) * PIXELS);
  for (const row of Array.from(columns.pixel, Number)) {
    const pixel = row % PIXELS;
    for (const slice of slices) values[slice * PIXELS + pixel] = toByte(shareOf(running, slice, pixel), 0, 1);
    const limit = limitOf(slices.map((slice) => shareOf(levels, slice, pixel)), centres);
    values[SLICES * PIXELS + pixel] = toByte(limit, ...LIMIT_RANGE);
  }
  return { values };
}

export function pixelShares(
  columns: Columns, level: number, pixel: number, bounds: readonly number[],
): PixelShares {
  const levels = countSlices(columns, level);
  const running = runningCounts(levels);
  const own = pixel % PIXELS;
  const centres = centresOf(bounds);
  const places = centres.map((_, slice) => slice * PIXELS + own);
  const shares = centres.map((_, slice) => shareOf(levels, slice, own));
  return {
    limit: limitOf(shares, centres),
    shares,
    borrowed: places.map((at, slice) => shares[slice] !== null && levels[0].total[at] < ENOUGH),
    running: centres.map((_, slice) => shareOf(running, slice, own)),
    totals: places.map((at) => running[0].total[at]),
    known: places.map((at) => running[0].known[at]),
  };
}
