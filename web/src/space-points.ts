// Where the sources are around the Sun.
import { centreOf } from "./healpix.ts";
import { colorByte, stepDistance, type Columns } from "./tiles.ts";

/** The sources of a sample, ready for the graphics card. */
export interface SpacePoints {
  /** Three for each source: parsecs from the Sun, on the equatorial axes. */
  readonly places: Float16Array<ArrayBuffer>;
  /** Two for each source: its colour byte, then its magnitude in tenths. */
  readonly looks: Uint8Array<ArrayBuffer>;
}

/**
 * A number from 0 to 1 that looks random, but is always the same for a pixel. It spreads the sources
 * inside their step of distance: all at its middle, they would draw shells around the Sun.
 * The mixing of the bits is that of MurmurHash3, by Austin Appleby.
 */
export function spreadOf(pixel: number): number {
  let bits = (pixel >>> 0) ^ Math.floor(pixel / 2 ** 32);
  bits = Math.imul(bits ^ (bits >>> 16), 0x85ebca6b);
  bits = Math.imul(bits ^ (bits >>> 13), 0xc2b2ae35);
  return ((bits ^ (bits >>> 16)) >>> 0) / 2 ** 32;
}

/** Reads the columns of a sample, whose pixels are of a level. */
export function packPoints({ pixel, magnitude, color, distance }: Columns, level: number): SpacePoints {
  const places = new Float16Array(3 * pixel.length);
  const looks = new Uint8Array(2 * pixel.length);
  for (let i = 0; i < pixel.length; i++) {
    const number = Number(pixel[i]);
    const far = stepDistance(Number(distance[i]), spreadOf(number));
    places.set(centreOf(level, number).map((part) => far * part), 3 * i);
    looks[2 * i] = color[i] === null ? 0 : colorByte(Number(color[i]));
    looks[2 * i + 1] = Number(magnitude[i]);
  }
  return { places, looks };
}
