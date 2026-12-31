import { parquetRead, type ColumnData } from "hyparquet";
import { decompressZstd } from "hyparquet-compressors";

export const LAYERS = 16;
// A tile holds 64 * 64 pixels, so it is itself a pixel, six levels up.
export const PIXELS = 4096;
export const TILE_DEPTH = 6;
const FINEST = 10;
const LARGEST_HALF_FLOAT = 65_504;
/** Of BP - RP in the tiles, in magnitudes. */
export const COLOR_STEP = 0.05;

/** The distance in parsecs of a step of distance_step, in rules.sql: its middle, or another part of the way through it. */
export const stepDistance = (step: number, part = 0.5): number => 100 * 2 ** ((step - 1 + part) / 24);

export type Columns = Record<string, ArrayLike<number | bigint | null>>;

/** Totals of the layers up to each one, layer after layer, so the slider only picks where to read. */
export interface Tile {
  /** In sources per pixel of level 10, whatever the level: a change of level keeps the brightness. */
  readonly density: Float32Array<ArrayBuffer>;
  /** Mean BP - RP in steps of 0.05 mag above -1.05, or 0 without any colour. */
  readonly color: Uint8Array<ArrayBuffer>;
}

export async function readColumns(file: ArrayBuffer): Promise<Columns> {
  // A file of the densest fields has several blocks of rows, and each one gives its own part of a column.
  const parts = new Map<string, ColumnData[]>();
  await parquetRead({
    file,
    compressors: { ZSTD: (input) => decompressZstd(input) },
    onChunk: (part) => {
      parts.set(part.columnName, [...parts.get(part.columnName) ?? [], part]);
    },
  });
  return Object.fromEntries([...parts].map(([name, blocks]) => {
    const data = blocks.sort((a, b) => a.rowStart - b.rowStart).map(({ columnData }) => columnData as Columns[string]);
    return [name, data.length === 1 ? data[0] : data.flatMap((part) => Array.from(part))];
  }));
}

/** Any BP - RP of the catalogue fits in a byte. Zero is kept for a missing one. */
export const colorLevel = (steps: number): number => Math.max(1, Math.min(255, 21 + steps));
export const colorByte = (steps: number): number => Math.round(colorLevel(steps));

const layerNames = Array.from({ length: LAYERS }, (_, layer) => String(layer).padStart(2, "0"));

export function runningTotals(columns: Columns, level: number): Tile {
  const density = new Float32Array(LAYERS * PIXELS);
  const color = new Uint8Array(LAYERS * PIXELS);
  const sources = layerNames.map((layer) => columns[`sources_${layer}`]);
  const colors = layerNames.map((layer) => columns[`color_${layer}`]);
  const area = 4 ** (FINEST - level);
  for (let row = 0; row < columns.pixel.length; row++) {
    const pixel = Number(columns.pixel[row]) % PIXELS;
    let [total, colored, sum] = [0, 0, 0];
    for (let layer = 0; layer < LAYERS; layer++) {
      const count = Number(sources[layer][row]);
      const mean = colors[layer][row];
      total += count;
      if (mean !== null) {
        colored += count;
        sum += count * Number(mean);
      }
      const at = layer * PIXELS + pixel;
      density[at] = total / area;
      if (colored > 0) color[at] = colorByte(sum / colored);
    }
  }
  return { density, color };
}

/** The graphics card holds half floats, and one pixel of Omega Centauri has more sources than the largest one. */
export const drawable = (density: Float32Array): Float32Array<ArrayBuffer> =>
  Float32Array.from(density, (value) => Math.min(value, LARGEST_HALF_FLOAT));
