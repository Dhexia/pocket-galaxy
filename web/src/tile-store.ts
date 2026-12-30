import { Atlas } from "./atlas.ts";
import type { LoadedTile } from "./reader.ts";
import { PIXELS, TILE_DEPTH } from "./tiles.ts";

const FADE = 400;
const RETRY_AFTER = 5000;
const FILES_AT_ONCE = 12;
const UPLOADS_PER_FRAME = 3;

type State =
  | { readonly kind: "reading" }
  | { readonly kind: "absent" }
  | { readonly kind: "failed"; readonly until: number }
  | { readonly kind: "read"; readonly tile: LoadedTile }
  | { readonly kind: "placed"; readonly samples: Float32Array; readonly since: number };

interface Actions {
  readonly read: (level: number, tile: number) => Promise<LoadedTile | null>;
  readonly upload: (slot: number, tile: LoadedTile) => void;
  /** Called when a tile has arrived, or can be asked for again. */
  readonly wake: () => void;
}

/** Reads the tiles in view, and keeps in the graphics memory as many as it can hold. */
export class TileStore {
  readonly levels: readonly number[];
  /** Tiles are numbered from one level to the next. This is the first number of each level. */
  readonly firsts: readonly number[];
  readonly count: number;
  readonly #atlas: Atlas;
  readonly #actions: Actions;
  readonly #states = new Map<number, State>();
  #wanted: readonly number[] = [];
  #reading = 0;

  constructor(levels: readonly number[], slots: number, actions: Actions) {
    const counts = levels.map((level) => 12 * 4 ** (level - TILE_DEPTH));
    this.levels = levels;
    this.firsts = counts.map((_, i) => counts.slice(0, i).reduce((a, b) => a + b, 0));
    this.count = counts.reduce((a, b) => a + b);
    this.#atlas = new Atlas(slots);
    this.#actions = actions;
  }

  /** Says which tiles are in view, the most urgent first. The others can lose their place. */
  want(tiles: readonly number[], now: number): void {
    this.#wanted = tiles;
    this.#atlas.see(tiles);
    this.#ask(now);
  }

  /** Sends a few of the tiles that have arrived to the graphics card. True when some are left. */
  place(now: number): boolean {
    let left = UPLOADS_PER_FRAME;
    for (const id of this.#wanted) {
      const state = this.#states.get(id);
      if (state?.kind !== "read") continue;
      if (left-- === 0) return true;
      const slot = this.#atlas.place(id);
      if (slot === undefined) return false;
      this.#actions.upload(slot, state.tile);
      this.#states.set(id, { kind: "placed", samples: state.tile.samples, since: now });
    }
    this.#ask(now);
    return false;
  }

  /** Number, slot and opacity of the tiles in the graphics memory. */
  drawn(now: number): [tile: number, slot: number, opacity: number][] {
    return [...this.#atlas.entries()].map(([id, slot]) => {
      const state = this.#states.get(id);
      const age = state?.kind === "placed" ? now - state.since : 0;
      return [id, slot, Math.min(1, age / FADE)];
    });
  }

  /** True when none of these tiles is still on its way. */
  settled(tiles: readonly number[]): boolean {
    return tiles.every((id) => {
      const kind = this.#states.get(id)?.kind;
      return kind === "placed" || kind === "absent" || kind === "failed";
    });
  }

  /** The samples of the tiles that are drawn, among these. */
  samplesOf(tiles: readonly number[]): Float32Array[] {
    return tiles.flatMap((id) => {
      const state = this.#states.get(id);
      return state?.kind === "placed" ? [state.samples] : [];
    });
  }

  /** The level of the finest tile drawn that holds a pixel, given that pixel at the finest level. */
  levelAt(pixel: number, finest: number): number | null {
    const index = this.levels.findLastIndex((level, i) => {
      const own = Math.floor(pixel / 4 ** (this.levels.at(-1)! - level));
      return level <= finest && this.#atlas.slotOf(this.firsts[i] + Math.floor(own / PIXELS)) !== undefined;
    });
    return this.levels[index] ?? null;
  }

  #missing(id: number, now: number): boolean {
    const state = this.#states.get(id);
    if (!state) return true;
    if (state.kind === "failed") return now >= state.until;
    return state.kind === "placed" && this.#atlas.slotOf(id) === undefined;
  }

  #ask(now: number): void {
    for (const id of this.#wanted) {
      if (this.#reading >= FILES_AT_ONCE) return;
      if (this.#missing(id, now)) void this.#read(id);
    }
  }

  async #read(id: number): Promise<void> {
    const index = this.firsts.findLastIndex((first) => first <= id);
    this.#states.set(id, { kind: "reading" });
    this.#reading++;
    try {
      const tile = await this.#actions.read(this.levels[index], id - this.firsts[index]);
      this.#states.set(id, tile ? { kind: "read", tile } : { kind: "absent" });
    } catch (error) {
      console.warn(error);
      this.#states.set(id, { kind: "failed", until: performance.now() + RETRY_AFTER });
      setTimeout(this.#actions.wake, RETRY_AFTER);
    }
    this.#reading--;
    this.#actions.wake();
  }
}
