import type { SpacePoints } from "./space-points.ts";
import { TileStore } from "./tile-store.ts";
import { TILE_DEPTH } from "./tiles.ts";

/** These samples already make an even image. The others are for the visitor who asks for every source. */
export const FIRST_SAMPLES = 4;
// The memory to decode a sample is many times its weight: never all of them together.
const AT_ONCE = 3;

/** Reads the samples of the 3D view, a few at a time, and puts each one on the graphics card. */
export class Samples {
  readonly #numbers: readonly number[];
  /** A sample is read as a tile is, and keeps its number of sources. The level does not matter. */
  readonly #store: TileStore<SpacePoints, number>;
  readonly #wake: () => void;
  #asked = FIRST_SAMPLES;

  constructor(
    files: number, read: (sample: number) => Promise<SpacePoints | null>,
    fill: (slot: number, points: SpacePoints) => void, wake: () => void,
  ) {
    this.#numbers = Array.from({ length: files }, (_, sample) => sample);
    this.#store = new TileStore<SpacePoints, number>([TILE_DEPTH], files, {
      read: (_, sample) => read(sample),
      upload: (slot, points) => {
        fill(slot, points);
        return points.looks.length / 2;
      },
      wake,
    });
    this.#wake = wake;
  }

  /** How many samples can be drawn. */
  get drawn(): number {
    return this.#store.keptOf(this.#numbers).length;
  }

  /** How many sources these samples hold. */
  get sources(): number {
    return this.#store.keptOf(this.#numbers).reduce((sum, count) => sum + count, 0);
  }

  get reading(): boolean {
    return this.drawn < this.#asked;
  }

  readAll(): void {
    this.#asked = this.#numbers.length;
    this.#wake();
  }

  /** Follows the reading for one frame. True when there is more to do at the next one. */
  advance(now: number): boolean {
    if (!this.reading) return false;
    const waits = this.#store.place(now);
    const next = this.drawn === 0 ? 1 : this.drawn + AT_ONCE;
    this.#store.want(this.#numbers.slice(0, Math.min(this.#asked, next)), now);
    return waits;
  }
}
