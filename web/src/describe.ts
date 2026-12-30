// The words of the panel.
import type { FoundCounts, FoundStar } from "./journey.ts";
import { ENOUGH, limitOfAll, SLICES } from "./limits.ts";
import type { Manifest } from "./map.ts";
import type { FoundShares } from "./science.ts";
import { LAYERS } from "./tiles.ts";

/** A setting of the map, and what all the sources give for it. */
export interface Setting {
  readonly name: string;
  readonly value: string;
  readonly note: string;
  readonly total: string;
}

/** What a click found. */
export interface Finding {
  readonly name: string;
  readonly value: string;
  readonly facts: readonly (readonly [name: string, value: string])[];
  readonly note: string;
}

const LIGHT_YEARS = 3.2616;
const ARCMINUTES = 3517.9;

export const count = (value: number): string => Math.round(value).toLocaleString("en-GB");
const about = (value: number): string => count(Number(value.toPrecision(3)));
const percent = (share: number): string => `${(100 * share).toPrecision(share < 0.1 ? 2 : 3)}%`;
/** With the sign that is as wide as a plus. */
export const signed = (value: number): string => value.toFixed(2).replace("-", "−");
const sum = (values: readonly number[], last: number): number =>
  values.slice(0, last + 1).reduce((total, value) => total + value, 0);

export const parsecs = (value: number): string =>
  value < 1000 ? `${about(value)} pc` : `${Number((value / 1000).toPrecision(2))} kpc`;

export function describeLayer(layer: number, { layer_bounds, layer_sources, sources }: Manifest): Setting {
  const bound = layer_bounds[layer];
  const [value, note] =
    layer === LAYERS - 1 ? ["All sources", "with or without a known distance"]
    : layer === LAYERS - 2 ? ["Any distance", "known to about 10% or better"]
    : [`${about(bound)} pc`, `${about(bound * LIGHT_YEARS)} light-years`];
  const shown = sum(layer_sources, layer);
  return {
    name: "Distance from the Sun", value, note,
    total: `${count(shown)} sources, ${percent(shown / sources)} of all`,
  };
}

function describeLimit(limit: number | null, { slice_bounds }: Manifest, decimals: number): string {
  if (limit === null) return "Too few sources";
  if (limit === -Infinity) return `G < ${slice_bounds[0]}`;
  if (limit === Infinity) return "Not reached";
  return `G = ${limit.toFixed(decimals)}`;
}

/** With a slice, the share up to it. Without, the limit magnitude. */
export function describeSlices(last: number | null, manifest: Manifest): Setting {
  const { slice_bounds, slice_sources, slice_known } = manifest;
  const [sources, known] = [slice_sources, slice_known].map((values) => sum(values, last ?? SLICES - 1));
  const total = `${percent(known / Math.max(1, sources))} of ${count(sources)} sources have a distance known to about 10% or better`;
  if (last === null) {
    return {
      name: "Limit magnitude, all sources", value: describeLimit(limitOfAll(manifest), manifest, 2),
      note: "beyond it, most distances are unknown", total,
    };
  }
  return {
    name: "Share of known distances", total,
    ...last === SLICES - 1 ? { value: "All magnitudes", note: "" } : { value: `G < ${slice_bounds[last]}`, note: "every source brighter than this" },
  };
}

const describeColor = (color: number | null): string => (color === null ? "None" : signed(color));

const describePixel = (level: number): string =>
  `Pixel ${(ARCMINUTES / 2 ** level).toFixed(level === 10 ? 1 : 0)}′ wide`;

function describeStar({ magnitude, color, distance }: FoundStar): Finding {
  return {
    name: "Bright source",
    value: `G = ${magnitude.toFixed(2)}`,
    facts: [
      ["Distance", distance === null ? "Not reliable" : `${about(distance)} pc, ${about(distance * LIGHT_YEARS)} light-years`],
      ["Colour BP − RP", describeColor(color)],
    ],
    note: "",
  };
}

function describeCounts({ level, totals, colors }: FoundCounts, layer: number, { layer_bounds }: Manifest): Finding {
  const [sources, known] = [totals[LAYERS - 1], totals[LAYERS - 2]];
  return {
    name: describePixel(level),
    value: `${count(sources)} ${sources === 1 ? "source" : "sources"}`,
    facts: [
      ["Known distance", `${count(known)} (${percent(known / sources)})`],
      ...layer < LAYERS - 2 ? [[`Within ${about(layer_bounds[layer])} pc`, count(totals[layer])] as const] : [],
      ["Mean colour BP − RP", describeColor(colors[layer])],
    ],
    note: "Marks on the chart: the layers of this pixel, next to its own fullest one.",
  };
}

function describeShares(found: FoundShares, last: number | null, manifest: Manifest): Finding {
  const { level, limit, running, totals, known, borrowed } = found;
  const slice = last ?? SLICES - 1;
  const share = running[slice];
  const wider = borrowed.includes(true) ? " A pale one comes from a wider pixel: this one has fewer than 20 sources in the slice." : "";
  const own = `${count(known[slice])} of ${count(totals[slice])}`;
  return {
    name: describePixel(level),
    ...last === null
      ? { value: describeLimit(limit, manifest, 1), facts: [["Known distances", own]] }
      : { value: share === null ? "Too few sources" : percent(share), facts: [["Known distances", own], ["Limit magnitude", describeLimit(limit, manifest, 1)]] },
    note: last !== null && share !== null && totals[slice] < ENOUGH
      ? "This pixel has fewer than 20 sources up to this magnitude, so the share is that of a wider one."
      : `Marks on the chart: the slices of this pixel.${wider}`,
  };
}

export function describeFound(
  found: FoundStar | FoundCounts | FoundShares, layer: number, slice: number | null, manifest: Manifest,
): Finding {
  if (found.kind === "star") return describeStar(found);
  return found.kind === "counts" ? describeCounts(found, layer, manifest) : describeShares(found, slice, manifest);
}
