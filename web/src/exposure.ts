import { LAYERS, PIXELS } from "./tiles.ts";

/** The densities drawn black and white. */
export interface Exposure {
  readonly black: number;
  readonly white: number;
}

const SAMPLES = 32;
const DARKEST = 0.02;
const BRIGHTEST = 0.995;

/** Densities spread evenly through the pixels of a tile, layer by layer, in increasing order. */
export function sampleDensity(density: Float32Array): Float32Array<ArrayBuffer> {
  const last = density.subarray((LAYERS - 1) * PIXELS);
  // A pixel without any source is outside the data.
  const filled = Array.from(last.keys()).filter((pixel) => last[pixel] > 0);
  if (filled.length === 0) return new Float32Array(0);
  const samples = new Float32Array(LAYERS * SAMPLES);
  for (let layer = 0; layer < LAYERS; layer++) {
    const sorted = Float32Array.from(filled, (pixel) => density[layer * PIXELS + pixel]).sort();
    for (let i = 0; i < SAMPLES; i++) {
      samples[layer * SAMPLES + i] = sorted[Math.floor(((i + 0.5) / SAMPLES) * sorted.length)];
    }
  }
  return samples;
}

function exposureOfLayer(tiles: readonly Float32Array[], layer: number): Exposure {
  const parts = tiles.map((tile) => tile.subarray(layer * SAMPLES, (layer + 1) * SAMPLES));
  const all = Float32Array.from(parts.flatMap((part) => [...part])).sort();
  if (all.length === 0) return { black: 0, white: 1 };
  const at = (share: number): number => all[Math.floor(share * (all.length - 1))];
  // Below one source in 256 pixels, noise would fill the screen.
  return { black: at(DARKEST), white: Math.max(at(BRIGHTEST), 1 / 256) };
}

/** What a camera would set for the tiles in view, up to a limit that can lie between two layers. */
export function exposureOf(tiles: readonly Float32Array[], limit: number): Exposure {
  const near = Math.floor(limit);
  const part = limit - near;
  const a = exposureOfLayer(tiles, near);
  if (part === 0) return a;
  const b = exposureOfLayer(tiles, near + 1);
  return {
    black: a.black + (b.black - a.black) * part,
    white: a.white * (b.white / a.white) ** part,
  };
}
