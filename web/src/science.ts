import type { Vector } from "./healpix.ts";
import { ASIDE, RAMP, SLICES, type PixelShares, type ScienceTile } from "./limits.ts";
import type { Manifest, Picture } from "./map.ts";
import { Slide } from "./motion.ts";
import type { Reader } from "./reader.ts";
import scienceCode from "./science.frag.glsl?raw";
import { TiledSky } from "./tiled-sky.ts";
import { PIXELS } from "./tiles.ts";
import { directionAt, type View } from "./view.ts";

export interface FoundShares extends PixelShares {
  readonly kind: "shares";
  readonly at: Vector;
  readonly level: number;
}

const rgb = (hex: string): number[] => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);

/** How faint a source can be before its distance is lost, or the share of known distances up to a magnitude. */
export class Science implements Picture {
  readonly #gl: WebGL2RenderingContext;
  readonly #bounds: readonly number[];
  readonly #reader: Reader;
  readonly #wake: () => void;
  readonly #sky: TiledSky<ScienceTile>;
  readonly #slice = new Slide(SLICES - 1);
  readonly #share = new Slide(0);
  /** Of the picture over the journey. */
  opacity = 0;

  constructor(gl: WebGL2RenderingContext, manifest: Manifest, reader: Reader, wake: () => void) {
    this.#gl = gl;
    this.#bounds = manifest.slice_bounds;
    this.#reader = reader;
    this.#wake = wake;
    this.#sky = new TiledSky(
      gl,
      {
        levels: manifest.levels.science,
        read: (level, tile) =>
          reader.read("scienceTile", `science/${level}/${tile}.parquet`, level, manifest.slice_bounds),
        textures: [{ name: "values", images: SLICES + 1, numbers: "bytes", of: ({ values }) => values }],
        shader: `#define SLICES ${SLICES}\n${scienceCode}`,
        keep: () => {},
      },
      wake,
    );
  }

  get level(): number {
    return this.#sky.level;
  }

  get ready(): boolean {
    return this.#sky.ready;
  }

  /** The last slice of the share to show, or null for the limit magnitude. */
  set upTo(slice: number | null) {
    if (slice !== null) this.#slice.to = slice;
    this.#share.to = slice === null ? 0 : 1;
    this.#wake();
  }

  advance(view: View, now: number, elapsed: number): boolean {
    const moves = [
      this.#slice.advance(elapsed, 110),
      this.#share.advance(elapsed, 110),
      this.#sky.advance(view, now, elapsed),
    ];
    return moves.includes(true);
  }

  draw(view: View, now: number): void {
    const gl = this.#gl;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.#sky.draw(view, now, (program) => {
      gl.uniform1f(program.at("slice"), this.#slice.at);
      gl.uniform1f(program.at("share"), this.#share.at);
      gl.uniform1f(program.at("opacity"), this.opacity);
      gl.uniform3fv(program.at("ramp"), RAMP.flatMap(rgb));
      for (const [name, color] of Object.entries(ASIDE)) gl.uniform3fv(program.at(name), rgb(color));
    });
    gl.disable(gl.BLEND);
  }

  async find(view: View, x: number, y: number): Promise<FoundShares | null> {
    const target = directionAt(view, x, y);
    const place = target && this.#sky.pixelAt(target);
    if (!place) return null;
    const { level, pixel } = place;
    const path = `science/${level}/${Math.floor(pixel / PIXELS)}.parquet`;
    const shares = await this.#reader.read("sciencePixel", path, level, pixel, this.#bounds);
    return shares && shares.totals.at(-1)! > 0 ? { kind: "shares", at: target, level, ...shares } : null;
  }
}
