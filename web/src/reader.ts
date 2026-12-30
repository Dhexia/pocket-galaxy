import type { Stars } from "./renderer.ts";
import type { Tile } from "./tiles.ts";

export interface LoadedTile extends Tile {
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

export type Request =
  | { readonly kind: "tile"; readonly url: string; readonly level: number }
  | { readonly kind: "pixel"; readonly url: string; readonly pixel: number }
  | { readonly kind: "bright"; readonly url: string; readonly bounds: readonly number[] };

type Result = LoadedTile | PixelCounts | BrightSources | null;
export type Answer = { readonly id: number } & ({ readonly result: Result } | { readonly error: string });

/** Asks the worker for a file. The answer is null when the site does not have it. */
export class Reader {
  readonly #worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  readonly #waiting = new Map<number, (answer: Answer) => void>();
  #last = 0;

  constructor() {
    this.#worker.addEventListener("message", ({ data }: MessageEvent<Answer>) => {
      this.#waiting.get(data.id)?.(data);
      this.#waiting.delete(data.id);
    });
  }

  tile(url: string, level: number): Promise<LoadedTile | null> {
    return this.#ask({ kind: "tile", url, level });
  }

  pixel(url: string, pixel: number): Promise<PixelCounts | null> {
    return this.#ask({ kind: "pixel", url, pixel });
  }

  bright(url: string, bounds: readonly number[]): Promise<BrightSources | null> {
    return this.#ask({ kind: "bright", url, bounds });
  }

  #ask<T extends Result>(request: Request): Promise<T> {
    const id = ++this.#last;
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, (answer) => {
        if ("error" in answer) reject(new Error(answer.error));
        else resolve(answer.result as T);
      });
      this.#worker.postMessage({ id, request });
    });
  }
}
