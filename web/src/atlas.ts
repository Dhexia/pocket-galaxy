/** Shares a fixed number of places of the graphics memory between the tiles. */
export class Atlas {
  readonly #size: number;
  // From the tile seen the longest ago to the latest.
  readonly #slots = new Map<number, number>();
  #inView: ReadonlySet<number> = new Set();

  constructor(size: number) {
    this.#size = size;
  }

  slotOf(tile: number): number | undefined {
    return this.#slots.get(tile);
  }

  entries(): Iterable<[tile: number, slot: number]> {
    return this.#slots;
  }

  see(tiles: Iterable<number>): void {
    this.#inView = new Set(tiles);
    for (const tile of this.#inView) {
      const slot = this.#slots.get(tile);
      if (slot === undefined) continue;
      this.#slots.delete(tile);
      this.#slots.set(tile, slot);
    }
  }

  /** The slot given to a tile, or undefined when every other tile is in view. */
  place(tile: number): number | undefined {
    let slot: number | undefined;
    if (this.#slots.size < this.#size) {
      slot = this.#slots.size;
    } else {
      const old = this.#slots.keys().find((other) => !this.#inView.has(other));
      if (old === undefined) return undefined;
      slot = this.#slots.get(old)!;
      this.#slots.delete(old);
    }
    this.#slots.set(tile, slot);
    return slot;
  }
}
