// Sources drawn one by one, and what the panel says of each.
import type { Vector } from "./healpix.ts";
import { colorLevel, COLOR_STEP, LAYERS } from "./tiles.ts";

export interface Source {
  readonly at: Vector;
  readonly magnitude: number;
  /** BP - RP in magnitudes. */
  readonly color: number | null;
  /** In parsecs, or null when it is not known to about 10%. */
  readonly distance: number | null;
}

/**
 * Another list for the stars that Gaia lacks, its brightest sources, a tile, where the values are in steps,
 * or the files of ESA.
 */
export type Origin = "other list" | "bright" | "tile" | "esa";

/** The same sources, ready for the graphics card. */
export interface Sources {
  readonly origin: Origin;
  /** Three values each: unit vector, then magnitude, colour level and distance layer. */
  readonly directions: Float32Array<ArrayBuffer>;
  readonly looks: Float32Array<ArrayBuffer>;
  readonly colors: readonly (number | null)[];
  readonly distances: readonly (number | null)[];
}

/** What Gaia gives for the distance of a source, in milliarcseconds. Any of it can be missing. */
export interface ParallaxMeasure {
  readonly parallax: number | null;
  readonly overError: number | null;
  readonly bias: number | null;
  readonly unreliable: boolean | null;
}

/** In parsecs, or null when it is not known to about 10%: is_known and distance, in rules.sql. */
export function distanceOf({ parallax, overError, bias, unreliable }: ParallaxMeasure): number | null {
  if (parallax === null || overError === null || bias === null) return null;
  return overError > 10 && unreliable !== true ? 1000 / Math.max(0.001, parallax - bias) : null;
}

export const layerOf = (distance: number | null, bounds: readonly number[]): number =>
  distance === null ? LAYERS - 1 : bounds.filter((bound) => bound < distance).length;

export function packSources(origin: Origin, sources: readonly Source[], bounds: readonly number[]): Sources {
  const directions = new Float32Array(3 * sources.length);
  const looks = new Float32Array(3 * sources.length);
  sources.forEach(({ at, magnitude, color, distance }, i) => {
    directions.set(at, 3 * i);
    looks.set([magnitude, color === null ? 0 : colorLevel(color / COLOR_STEP), layerOf(distance, bounds)], 3 * i);
  });
  return { origin, directions, looks, colors: sources.map(({ color }) => color), distances: sources.map(({ distance }) => distance) };
}
