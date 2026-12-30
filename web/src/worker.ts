// Reads and decodes the files away from the thread that draws.
import { sampleDensity } from "./exposure.ts";
import { centreOf } from "./healpix.ts";
import { limitTile, pixelShares, type PixelShares, type ScienceTile } from "./limits.ts";
import type { Answer, Request } from "./reader.ts";
import type { Stars } from "./stars.ts";
import { colorByte, drawable, LAYERS, PIXELS, readColumns, runningTotals, type Columns, type Tile } from "./tiles.ts";

const COLOR_STEP = 0.05;

export interface JourneyTile extends Tile {
  readonly samples: Float32Array;
}

/** Totals of a pixel up to each layer, and their mean BP - RP in magnitudes. */
export interface PixelCounts {
  readonly totals: readonly number[];
  readonly colors: readonly (number | null)[];
}

export interface BrightSources extends Stars {
  readonly colors: readonly (number | null)[];
  /** In parsecs, or null when the distance is not known to about 10%. */
  readonly distances: readonly (number | null)[];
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

async function brightSources(url: string, bounds: readonly number[]): Promise<BrightSources | null> {
  const columns = await open(url);
  if (!columns) return null;
  const { _healpix_29: places, magnitude, color, distance } = columns;
  const directions = new Float32Array(3 * places.length);
  const looks = new Float32Array(3 * places.length);
  for (let i = 0; i < places.length; i++) {
    directions.set(centreOf(24, Number(BigInt(places[i]!) >> 10n)), 3 * i);
    const far = distance[i];
    const layer = far === null ? LAYERS - 1 : bounds.filter((bound) => bound < Number(far)).length;
    const byte = color[i] === null ? 0 : colorByte(Number(color[i]) / COLOR_STEP);
    looks.set([Number(magnitude[i]), byte, layer], 3 * i);
  }
  const numbers = (values: Columns[string]) => Array.from(values, (v) => (v === null ? null : Number(v)));
  return { directions, looks, colors: numbers(color), distances: numbers(distance) };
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

const work = { journeyTile, journeyPixel, brightSources, scienceTile, sciencePixel };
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
