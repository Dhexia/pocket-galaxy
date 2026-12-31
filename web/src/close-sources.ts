import { Slide } from "./motion.ts";
import type { Sources } from "./sources.ts";
import type { StarField } from "./stars.ts";
import { TileStore } from "./tile-store.ts";
import { TILE_DEPTH } from "./tiles.ts";
import { pixelSize, tilesInView, type View } from "./view.ts";

// Enough for the largest screens, where a tile is at least 576 pixels wide.
const TILES = 48;
// Sizes on the screen of a pixel of the finest level: its tiles are read, then the sources come out.
const READ_FROM = 9;
const SEEN_FROM = 12;

/** The sources of the tiles in view, one by one, once the visitor is close enough to tell them apart. */
export class CloseSources {
  readonly #firstSet: number;
  readonly #level: number;
  readonly #store: TileStore<Sources, Sources>;
  readonly #near = new Slide(0);
  #inView: readonly number[] = [];
  #planned: View | null = null;
  #reads = true;

  /** Fills the sets of the field from a first one. */
  constructor(
    field: StarField, firstSet: number, tileLevel: number,
    read: (tile: number) => Promise<Sources | null>, wake: () => void,
  ) {
    this.#firstSet = firstSet;
    this.#level = tileLevel + TILE_DEPTH;
    this.#store = new TileStore<Sources, Sources>([this.#level], TILES, {
      read: (_, tile) => read(tile),
      upload: (slot, sources) => {
        field.fill(firstSet + slot, sources);
        return sources;
      },
      wake,
    });
  }

  /** From 0, where only the pixels are drawn, to 1. */
  get near(): number {
    return this.#near.at;
  }

  get sources(): readonly Sources[] {
    return this.#near.to > 0 ? this.#store.keptOf(this.#inView) : [];
  }

  /** The sets to draw, and their opacity. */
  drawn(now: number): [set: number, opacity: number][] {
    return this.#store.drawn(now)
      .filter(([tile]) => this.#inView.includes(tile))
      .map(([, slot, opacity]) => [this.#firstSet + slot, opacity * this.#near.at]);
  }

  /** Follows the view for one frame, and reads its tiles or not. True when there is more to do at the next one. */
  advance(view: View, now: number, elapsed: number, reads: boolean): boolean {
    const size = pixelSize(view, this.#level);
    if (view !== this.#planned || reads !== this.#reads) {
      [this.#planned, this.#reads] = [view, reads];
      this.#inView = !reads || size < READ_FROM ? [] : tilesInView(view, this.#level);
      this.#store.want(this.#inView, now);
    }
    const waits = this.#store.place(now);
    // They come out together. After that, a tile on its way does not hide the others.
    if (this.#near.to > 0 || this.#store.settled(this.#inView)) {
      this.#near.to = Math.max(0, Math.min(1, Math.log2(size / SEEN_FROM)));
    }
    const moves = this.#near.advance(elapsed, 120);
    return waits || moves || this.drawn(now).some(([, opacity]) => opacity < this.#near.at);
  }
}
