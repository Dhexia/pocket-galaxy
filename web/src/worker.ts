// Reads and decodes the files away from the thread that draws.
import { sampleDensity } from "./exposure.ts";
import { centreOf } from "./healpix.ts";
import type { Answer, BrightSources, LoadedTile, PixelCounts, Request } from "./reader.ts";
import { colorByte, LAYERS, PIXELS, readColumns, runningTotals, type Columns } from "./tiles.ts";

const COLOR_STEP = 0.05;

async function open(url: string): Promise<Columns | null> {
  const answer = await fetch(url);
  if (answer.status === 404) return null;
  if (!answer.ok) throw new Error(`${url}: HTTP ${answer.status}`);
  return readColumns(await answer.arrayBuffer());
}

async function loadTile(url: string, level: number): Promise<LoadedTile | null> {
  const columns = await open(url);
  if (!columns) return null;
  const tile = runningTotals(columns, level);
  return { ...tile, samples: sampleDensity(tile.density) };
}

async function countPixel(url: string, pixel: number): Promise<PixelCounts | null> {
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

async function loadBright(url: string, bounds: readonly number[]): Promise<BrightSources | null> {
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

function answer(request: Request): Promise<LoadedTile | PixelCounts | BrightSources | null> {
  if (request.kind === "tile") return loadTile(request.url, request.level);
  if (request.kind === "pixel") return countPixel(request.url, request.pixel);
  return loadBright(request.url, request.bounds);
}

self.addEventListener("message", async ({ data }: MessageEvent<{ id: number; request: Request }>) => {
  let message: Answer;
  try {
    message = { id: data.id, result: await answer(data.request) };
  } catch (error) {
    message = { id: data.id, error: String(error) };
  }
  const result = "result" in message ? message.result : null;
  const transfer = Object.values(result ?? {}).flatMap((part) => (ArrayBuffer.isView(part) ? [part.buffer as ArrayBuffer] : []));
  self.postMessage(message, { transfer });
});
