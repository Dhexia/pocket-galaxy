// Where the files of ESA hold a disc of the sky, and what to read of them.
import { pixelsIn, type Disc, type PixelRange } from "./healpix.ts";

const ROOT = "https://cdn.gea.esac.esa.int/Gaia/gdr4/GaiaSource/data/";
/** The rows follow source_id, which starts with a pixel of this level. */
export const SOURCE_LEVEL = 12;
/** The smallest source_id of a pixel. */
export const firstSource = (pixel: number): bigint => BigInt(pixel) << 35n;
// From the centre of a pixel to its furthest corner, in radians.
const CORNER = 2 ** -SOURCE_LEVEL;
// A source can have left the pixel of its source_id, by less than this in a file of 286,000 sources: 5 arcseconds.
const DRIFT = 2.4e-5;

export const COLUMNS = [
  "ra", "dec", "phot_g_mean_mag", "bp_rp",
  "parallax", "parallax_over_error", "tentative_parallax_bias", "unreliable_astrometry",
] as const;
/** The compressed weight of these columns over the whole catalogue: docs/column_sizes.csv. */
export const BYTES_PER_ROW = 37.7;
/** Each page of a column has this many rows, and is read whole. */
export const ROWS_PER_PAGE = 20_000;
/** Bytes. Room for the footer and the page indexes of the largest file, which need 286,817. */
export const END_OF_FILE = 290_000;

/** The sizes in bytes of the files of each region, written by pocket_galaxy.fetch.region_sizes. */
export type RegionSizes = Readonly<Record<string, readonly number[]>>;

/** A pixel of the sky whose sources ESA keeps in one file, or in a few. */
export interface Region {
  readonly name: string;
  readonly sizes: readonly number[];
  /** Those to read, of the level of source_id. */
  readonly pixels: readonly PixelRange[];
}

export interface FilePart {
  readonly url: string;
  readonly bytes: number;
  readonly pixels: readonly PixelRange[];
}

/** One base pixel, 0 to 9 then A and B, and one digit from 0 to 3 for each level. */
const nameOf = (level: number, pixel: number): string =>
  Math.floor(pixel / 4 ** level).toString(12).toUpperCase() + (level > 0 ? (pixel % 4 ** level).toString(4).padStart(level, "0") : "");

/** The region that holds a pixel, and its last one. */
function regionOf(pixel: number, sizes: RegionSizes): [name: string, last: number] {
  for (let level = 0; level <= SOURCE_LEVEL; level++) {
    const width = 4 ** (SOURCE_LEVEL - level);
    const own = Math.floor(pixel / width);
    const name = nameOf(level, own);
    if (name in sizes) return [name, (own + 1) * width - 1];
  }
  throw new Error(`No file of ESA holds the pixel ${pixel} of level ${SOURCE_LEVEL}.`);
}

/** The regions that hold every source of a disc. */
export function regionsOf({ centre, radius }: Disc, sizes: RegionSizes): Region[] {
  const parts = new Map<string, PixelRange[]>();
  for (const [first, last] of pixelsIn({ centre, radius: radius + CORNER + DRIFT }, SOURCE_LEVEL)) {
    for (let from = first; from <= last;) {
      const [name, end] = regionOf(from, sizes);
      const to = Math.min(end, last);
      parts.set(name, [...parts.get(name) ?? [], [from, to]]);
      from = to + 1;
    }
  }
  return [...parts].map(([name, pixels]) => ({ name, sizes: sizes[name], pixels }));
}

/** The files of a region follow each other, and only their footers say where each one starts. */
export const filesOf = ({ name, sizes, pixels }: Region): FilePart[] => sizes.map((bytes, i) => ({
  url: `${ROOT}region=${name}/sector_001/GaiaSource_${name}_001_${String(i + 1).padStart(3, "0")}.parquet`, bytes, pixels,
}));
