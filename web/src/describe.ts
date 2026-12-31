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

/** The Pleiades of the myth, on the stars of the cluster, then the sources that are not only stars. */
const STORIES: Readonly<Record<string, string>> = {
  Alcyone: "One of the seven sisters, and the brightest star of the cluster. In the myth, Poseidon loved her.",
  Asterope: "One of the seven sisters, also called Sterope. The faintest of them here.",
  Atlas: "The father of the seven sisters: the Titan Atlas.",
  Celaeno: "One of the seven sisters, and the mother of Lycus.",
  Electra: "One of the seven sisters. The myth says that she left the sky after the fall of Troy.",
  Maia: "The eldest of the seven sisters, and the mother of Hermes.",
  Merope: "One of the seven sisters. She married a mortal, Sisyphus, and hides her light in shame.",
  Pleione: "The mother of the seven sisters.",
  Taygeta: "One of the seven sisters, and the mother of Lacedaemon.",
  // Masses: arXiv 2209.06833, 2302.07880 and 2404.10486.
  "3C 273": "Not a star: the centre of a galaxy, whose light left about two billion years ago. It is too far for a parallax.",
  "Gaia BH1": "A black hole of about 9.6 Suns. Only the star that turns around it can be seen.",
  "Gaia BH2": "A black hole of about 8.9 Suns. Only the red giant that turns around it can be seen.",
  "Gaia BH3": "A black hole of about 33 Suns. Gaia found it from the wobble of its star, the only one that can be seen.",
};

const LIGHT_YEARS = 3.2616;
const ARCMINUTES = 3517.9;
// How far chance alone can move the limit of a pixel, in magnitudes.
const LIMIT_NOISE = 0.3;

export const count = (value: number): string => Math.round(value).toLocaleString("en-GB");
export const about = (value: number, digits = 3): string => Number(value.toPrecision(digits)).toLocaleString("en-GB");
const percent = (share: number): string => `${(100 * share).toPrecision(share < 0.1 ? 2 : 3)}%`;
/** With the sign that is as wide as a plus. */
export const signed = (value: number, decimals = 2): string => value.toFixed(decimals).replace("-", "−");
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

/** How far the visitor of the 3D view is, and what is drawn around the Sun. */
export function describeSpace(far: number, drawn: number, { space }: Manifest): Setting {
  return {
    name: "Your distance from the Sun", value: `${about(far, 2)} pc`, note: `${about(far * LIGHT_YEARS, 2)} light-years`,
    total: `${count(drawn)} of ${count(space.sources)} sources drawn: those of magnitude ${space.faintest} or brighter with a distance known to about 10% or better`,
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

function describeStar({ origin, magnitude, color, distance, named }: FoundStar): Finding {
  // Gaia has its own band. The other lists give the one of the eye.
  const band = origin === "other list" ? "V" : "G";
  // A tile keeps its values in steps.
  const [start, digits, decimals] = origin === "tile" ? ["About ", 2, 1] : ["", 3, 2];
  const brightness = signed(magnitude, decimals);
  const kind = origin === "bright" || origin === "other list" ? "Bright source" : "Source";
  const [name, value] = named ? [named.designation, named.name] : [kind, `${band} = ${brightness}`];
  const first = named ? [[`Magnitude ${band}`, brightness] as const] : [];
  if (origin === "other list") {
    return {
      name, value, facts: [...first, ["Main table of Gaia DR4", "Not in it"]],
      note: "The map draws this star from another list, and does not count it.",
    };
  }
  return {
    name, value,
    facts: [
      ...first,
      ["Distance", distance === null ? "Not reliable" : `${start}${about(distance, digits)} pc, ${about(distance * LIGHT_YEARS, digits)} light-years`],
      ["Colour BP − RP", describeColor(color)],
    ],
    note: (named && STORIES[named.name]) ?? "",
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
    note: "The line on the chart shows the layers of this pixel, on a scale of their own.",
  };
}

/** Says whether a pixel has more or less than the whole sky, unless chance can explain it. */
function compare(here: number | null, sky: number | null, chance: number, more: string, less: string): string {
  if (here === null || sky === null) return "";
  if (Math.abs(here - sky) <= chance) return "About the same as the whole sky, within chance.";
  return here > sky ? more : less;
}

function describeShares(found: FoundShares, last: number | null, manifest: Manifest): Finding {
  const { level, limit, running, totals, known } = found;
  const [name, limitHere] = [describePixel(level), describeLimit(limit, manifest, 1)];
  const slice = last ?? SLICES - 1;
  const own = ["Known distances here", `${count(known[slice])} of ${count(totals[slice])}`] as const;
  if (last === null) {
    const sky = limitOfAll(manifest);
    return {
      name, value: limitHere,
      facts: [["Whole sky", describeLimit(sky, manifest, 1)], own],
      note: compare(
        limit, sky, LIMIT_NOISE,
        "Here, distances stay known for fainter sources than on average.",
        "Here, distances are already lost for brighter sources than on average.",
      ),
    };
  }

  const share = running[slice];
  const sky = sum(manifest.slice_known, slice) / Math.max(1, sum(manifest.slice_sources, slice));
  // Two standard deviations of a share counted on this many sources.
  const noise = 2 * Math.sqrt((sky * (1 - sky)) / Math.max(1, totals[slice]));
  return {
    name, value: share === null ? "Too few sources" : percent(share),
    facts: [["Whole sky", percent(sky)], own, ["Limit magnitude here", limitHere]],
    note: share !== null && totals[slice] < ENOUGH
      ? "This pixel has fewer than 20 sources up to this magnitude, so the share is that of a wider one."
      : compare(share, sky, noise, "More distances are known here than on average.", "Fewer distances are known here than on average."),
  };
}

export function describeFound(
  found: FoundStar | FoundCounts | FoundShares, layer: number, slice: number | null, manifest: Manifest,
): Finding {
  if (found.kind === "star") return describeStar(found);
  return found.kind === "counts" ? describeCounts(found, layer, manifest) : describeShares(found, slice, manifest);
}
