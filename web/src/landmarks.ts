// What people already know of the sky, written by pocket_galaxy.landmarks.
import { direction, type Vector } from "./healpix.ts";
import { layerOf, type Source } from "./sources.ts";

export interface Named {
  readonly name: string;
  readonly designation: string;
  readonly at: Vector;
  readonly magnitude: number;
  /** The layer of the journey where its star appears. */
  readonly layer: number;
}

export interface Constellation {
  readonly name: string;
  readonly at: Vector;
  /** From 1, for those that people know best, to 3. */
  readonly rank: number;
  readonly lines: readonly (readonly Vector[])[];
}

export interface Landmarks {
  /** From the brightest star. */
  readonly names: readonly Named[];
  /** The stars of the naked eye that the main table of Gaia lacks. */
  readonly missing: readonly Source[];
  readonly constellations: readonly Constellation[];
}

type Place = readonly [ra: number, dec: number];

interface Star {
  readonly ra: number;
  readonly dec: number;
  readonly magnitude: number;
}

/** The file: positions are in degrees, and distances in parsecs. */
export interface Rows {
  readonly names: readonly (Star & { readonly name: string; readonly designation: string; readonly distance: number | null })[];
  readonly missing: readonly (Star & { readonly color: number | null })[];
  readonly constellations: readonly {
    readonly name: string; readonly rank: number; readonly at: Place; readonly lines: readonly (readonly Place[])[];
  }[];
}

export const readLandmarks = ({ names, missing, constellations }: Rows, bounds: readonly number[]): Landmarks => ({
  names: names.map(({ name, designation, ra, dec, magnitude, distance }) =>
    ({ name, designation, at: direction(ra, dec), magnitude, layer: layerOf(distance, bounds) })),
  missing: missing.map(({ ra, dec, magnitude, color }) => ({ at: direction(ra, dec), magnitude, color, distance: null })),
  constellations: constellations.map(({ name, rank, at, lines }) =>
    ({ name, rank, at: direction(...at), lines: lines.map((line) => line.map((star) => direction(...star))) })),
});

// One arcsecond: far less than the gap between two named stars.
const SAME = 5e-6;

export const nameAt = (names: readonly Named[], [x, y, z]: Vector): Named | null =>
  names.find(({ at: [a, b, c] }) => Math.hypot(a - x, b - y, c - z) < SAME) ?? null;
