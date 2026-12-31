// Reads and decodes the files away from the thread that draws.
import { sampleDensity } from "./exposure.ts";
import { centreOf } from "./healpix.ts";
import { limitTile, pixelShares, type PixelShares, type ScienceTile } from "./limits.ts";
import type { Answer, Request } from "./reader.ts";
import { packSources, type Sources } from "./sources.ts";
import { packPoints, type SpacePoints } from "./space-points.ts";
import { COLOR_STEP, drawable, LAYERS, PIXELS, readColumns, runningTotals, stepDistance, type Columns, type Tile } from "./tiles.ts";

export interface JourneyTile extends Tile {
  readonly samples: Float32Array;
}

/** Totals of a pixel up to each layer, and their mean BP - RP in magnitudes. */
export interface PixelCounts {
  readonly totals: readonly number[];
  readonly colors: readonly (number | null)[];
}

async function open(url: string): Promise<Columns | null> {
  const answer = await fetch(url);
  if (answer.status === 404) return null;
  if (!answer.ok) throw new Error(`${url}: HTTP ${answer.status}`);
  return readColumns(await answer.arrayBuffer());
}

async function journeyTile(url: string, level: number): Promise<JourneyTile | null> {
  const columns = await open(url);
  if (!columns) return null;
  const tile = runningTotals(columns, level);
  return { ...tile, density: drawable(tile.density), samples: sampleDensity(tile.density) };
}

async function journeyPixel(url: string, pixel: number): Promise<PixelCounts | null> {
  const columns = await open(url);
  if (!columns) return null;
  // At level 10, a density is a number of sources.
  const { density, color } = runningTotals(columns, 10);
  const layers = Array.from({ length: LAYERS }, (_, layer) => layer * PIXELS + (pixel % PIXELS));
  return {
    totals: layers.map((at) => density[at]),
    colors: layers.map((at) => (color[at] === 0 ? null : (color[at] - 21) * COLOR_STEP)),
  };
}

const orNull = (value: number | bigint | null, change = (known: number): number => known): number | null =>
  value === null ? null : change(Number(value));

async function brightSources(url: string, bounds: readonly number[]): Promise<Sources | null> {
  const columns = await open(url);
  if (!columns) return null;
  const { _healpix_29: places, magnitude, color, distance } = columns;
  return packSources("bright", Array.from(places, (place, i) => ({
    at: centreOf(24, Number(BigInt(place!) >> 10n)),
    magnitude: Number(magnitude[i]),
    color: orNull(color[i]),
    distance: orNull(distance[i]),
  })), bounds);
}

/** The sources of a tile of points, without those of the list of bright sources. */
async function closeSources(
  url: string, level: number, faintestBright: number, bounds: readonly number[],
): Promise<Sources | null> {
  const columns = await open(url);
  if (!columns) return null;
  const { pixel, magnitude, color, distance } = columns;
  return packSources("tile", Array.from(pixel, (number, i) => ({
    at: centreOf(level, Number(number)),
    magnitude: Number(magnitude[i]) / 10,
    color: orNull(color[i], (steps) => steps * COLOR_STEP),
    distance: orNull(distance[i], stepDistance),
  })).filter((source) => source.magnitude > faintestBright), bounds);
}

async function scienceTile(url: string, level: number, bounds: readonly number[]): Promise<ScienceTile | null> {
  const columns = await open(url);
  return columns && limitTile(columns, level, bounds);
}

async function sciencePixel(
  url: string, level: number, pixel: number, bounds: readonly number[],
): Promise<PixelShares | null> {
  const columns = await open(url);
  return columns && pixelShares(columns, level, pixel, bounds);
}

async function spaceSample(url: string, level: number): Promise<SpacePoints> {
  const columns = await open(url);
  // Unlike a tile, which can be outside the data, a sample always exists.
  if (!columns) throw new Error(`${url} is missing`);
  return packPoints(columns, level);
}

const work = { journeyTile, journeyPixel, brightSources, closeSources, scienceTile, sciencePixel, spaceSample };
export type Work = typeof work;

self.addEventListener("message", async ({ data: { id, name, parameters } }: MessageEvent<Request>) => {
  let message: Answer;
  try {
    const task = work[name] as (...parameters: readonly unknown[]) => ReturnType<Work[typeof name]>;
    message = { id, result: await task(...parameters) };
  } catch (error) {
    message = { id, error: String(error) };
  }
  const result = "result" in message ? message.result : null;
  const transfer = Object.values(result ?? {}).flatMap((part) => (ArrayBuffer.isView(part) ? [part.buffer as ArrayBuffer] : []));
  self.postMessage(message, { transfer });
});
