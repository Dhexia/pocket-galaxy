// What a read at ESA weighs, known from the tiles of the map before any request.
import { BYTES_PER_ROW, END_OF_FILE, ROWS_PER_PAGE, SOURCE_LEVEL, type Region } from "./esa-files.ts";
import { pixelsIn, type Disc, type PixelRange } from "./healpix.ts";

/** The level of the finest tiles, whose counts are exact. */
export const COUNT_LEVEL = 10;
const PER_COUNT = 4 ** (SOURCE_LEVEL - COUNT_LEVEL);

/** The sources of a pixel of that level, or null while its tile has not come. */
export type CountAt = (pixel: number) => number | null;

export interface Estimate {
  readonly sources: number;
  readonly bytes: number;
}

/** The sources of a range, spread evenly in each pixel of the tiles. It stops counting at a limit. */
function countIn([first, last]: PixelRange, countAt: (pixel: number) => number, limit = Infinity): number {
  let sources = 0;
  for (let from = first; from <= last && sources < limit;) {
    const pixel = Math.floor(from / PER_COUNT);
    const next = Math.min(last + 1, (pixel + 1) * PER_COUNT);
    sources += (countAt(pixel) * (next - from)) / PER_COUNT;
    from = next;
  }
  return Math.min(sources, limit);
}

/**
 * The rows of the pages that some ranges of a region touch. A page starts anywhere, so on average each range adds
 * the rows of one page before it, or those that follow the range before.
 */
function rowsRead(ranges: readonly PixelRange[], countAt: (pixel: number) => number): number {
  return ranges.reduce((rows, range, i) => {
    const before = i === 0 ? ROWS_PER_PAGE : countIn([ranges[i - 1][1] + 1, range[0] - 1], countAt, ROWS_PER_PAGE);
    return rows + before + countIn(range, countAt);
  }, 0);
}

/** Null when no tile of the disc has come yet. */
export function estimateRead(disc: Disc, regions: readonly Region[], countAt: CountAt): Estimate | null {
  const known = pixelsIn(disc, COUNT_LEVEL)
    .flatMap(([first, last]) => Array.from({ length: last - first + 1 }, (_, i) => countAt(first + i)))
    .filter((count) => count !== null);
  if (known.length === 0) return null;
  const mean = known.reduce((sum, count) => sum + count) / known.length;
  const orMean = (pixel: number): number => countAt(pixel) ?? mean;
  return {
    sources: pixelsIn(disc, SOURCE_LEVEL).reduce((sum, range) => sum + countIn(range, orMean), 0),
    bytes: regions.reduce(
      (sum, { sizes, pixels }) => sum + sizes.length * END_OF_FILE + rowsRead(pixels, orMean) * BYTES_PER_ROW, 0,
    ),
  };
}
