import { Program } from "./gl.ts";
import healpixCode from "./healpix.glsl?raw";
import { pixelAt, type Vector } from "./healpix.ts";
import { pull } from "./motion.ts";
import { TileStore } from "./tile-store.ts";
import tilesCode from "./tiles.glsl?raw";
import { levelFor, tilesInView, type View } from "./view.ts";

// A texture holds 16 * 16 tiles of 64 * 64 pixels.
const SLOTS = 256;
const SIDE = 1024;
const TILE_SIDE = 64;
const SLOT_COLUMNS = 64;
const PLAN_EVERY = 100;

const FULL_SCREEN = `
void main() {
  gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0);
}`;

/** Images of each tile, one behind the other, under a name that the shader reads. */
interface Texture<T> {
  readonly name: string;
  readonly images: number;
  readonly numbers: "half floats" | "bytes";
  readonly of: (tile: T) => ArrayBufferView;
}

/** What a view brings: its tiles, and the shader that gives them a colour. */
export interface Tiling<T, K> {
  readonly levels: readonly number[];
  readonly read: (level: number, tile: number) => Promise<T | null>;
  readonly textures: readonly Texture<T>[];
  readonly shader: string;
  /** What the page still needs of a tile once the graphics card has it. */
  readonly keep: (tile: T) => K;
}

/** The sky of one view: the tiles that the screen needs, from the coarsest level to the finest. */
export class TiledSky<T, K = void> {
  readonly #gl: WebGL2RenderingContext;
  readonly #tiling: Tiling<T, K>;
  readonly #store: TileStore<T, K>;
  readonly #program: Program;
  readonly #textures: readonly WebGLTexture[];
  readonly #slots: WebGLTexture;
  readonly #slotRows: number;
  readonly #coarsest: readonly number[];
  #inView: readonly number[] = [];
  /** Opacity of each level. */
  #shown: number[];
  #level: number;
  #planned: View | null = null;
  #plannedAt = -Infinity;
  #ready = false;
  /** Grows each time the tiles in view, or their data, are not the same. */
  version = 0;

  constructor(gl: WebGL2RenderingContext, tiling: Tiling<T, K>, wake: () => void) {
    const { levels, textures, shader } = tiling;
    this.#gl = gl;
    this.#tiling = tiling;
    this.#store = new TileStore<T, K>(levels, SLOTS, {
      read: tiling.read,
      upload: (slot, tile) => this.#upload(slot, tile),
      wake,
    });
    const { firsts, count } = this.#store;
    this.#level = levels[0];
    this.#coarsest = Array.from({ length: firsts[1] }, (_, tile) => tile);
    this.#shown = levels.map((_, i) => (i === 0 ? 1 : 0));

    const define = `#define LEVELS ${levels.length}\n`;
    this.#program = new Program(gl, FULL_SCREEN, define + healpixCode + tilesCode + shader);
    this.#textures = textures.map(({ images, numbers }) => {
      const texture = this.#texture(gl.TEXTURE_2D_ARRAY);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, numbers === "bytes" ? gl.R8 : gl.R16F, SIDE, SIDE, images);
      return texture;
    });
    this.#slots = this.#texture(gl.TEXTURE_2D);
    this.#slotRows = Math.ceil(count / SLOT_COLUMNS);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG8, SLOT_COLUMNS, this.#slotRows);
  }

  get level(): number {
    return this.#level;
  }

  /** True once the coarsest level covers the sky. */
  get ready(): boolean {
    // It stays true while a tile that failed is read again.
    return (this.#ready ||= this.#store.settled(this.#coarsest));
  }

  /** What is kept of the tiles in view, or of the coarsest ones until those arrive. */
  get kept(): readonly K[] {
    const own = this.#store.keptOf(this.#inView);
    return own.length > 0 ? own : this.#store.keptOf(this.#coarsest);
  }

  /** The smallest pixel drawn in a direction. */
  pixelAt(target: Vector): { level: number; pixel: number } | null {
    const level = this.#store.levelAt(pixelAt(this.#store.levels.at(-1)!, target), this.#level);
    return level === null ? null : { level, pixel: pixelAt(level, target) };
  }

  /** Follows the view for one frame. True when there is more to do at the next one. */
  advance(view: View, now: number, elapsed: number): boolean {
    const moves = [this.#plan(view, now), this.#store.place(now), this.#fade(elapsed)];
    return moves.includes(true) || this.#store.drawn(now).some(([, , opacity]) => opacity < 1);
  }

  draw(view: View, now: number, colours: (program: Program) => void): void {
    const gl = this.#gl;
    const slots = new Uint8Array(SLOT_COLUMNS * this.#slotRows * 2);
    for (const [tile, slot, opacity] of this.#store.drawn(now)) {
      slots.set([slot, Math.round(255 * opacity)], 2 * tile);
    }
    this.#program.use(view);
    this.#textures.forEach((texture, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
      gl.uniform1i(this.#program.at(this.#tiling.textures[unit].name), unit);
    });
    gl.activeTexture(gl.TEXTURE0 + this.#textures.length);
    gl.bindTexture(gl.TEXTURE_2D, this.#slots);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SLOT_COLUMNS, this.#slotRows, gl.RG, gl.UNSIGNED_BYTE, slots);
    gl.uniform1i(this.#program.at("slots"), this.#textures.length);
    gl.uniform1iv(this.#program.at("levels"), this.#store.levels);
    gl.uniform1iv(this.#program.at("firsts"), this.#store.firsts);
    gl.uniform1fv(this.#program.at("shown"), this.#shown);
    colours(this.#program);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  #plan(view: View, now: number): boolean {
    if (view === this.#planned) return false;
    if (now - this.#plannedAt < PLAN_EVERY) return true;
    this.#plannedAt = now;
    const { levels, firsts } = this.#store;
    this.#level = levelFor(view, this.#gl.drawingBufferWidth / view.width, levels);
    const first = firsts[levels.indexOf(this.#level)];
    this.#inView = tilesInView(view, this.#level).map((tile) => first + tile);
    // The coarsest level comes first and always stays: it fills any gap that the finer ones leave.
    const { ready } = this;
    this.#store.want(ready ? [...new Set([...this.#coarsest, ...this.#inView])] : this.#coarsest, now);
    if (ready) this.#planned = view;
    this.version++;
    return false;
  }

  #fade(elapsed: number): boolean {
    const targets = this.#store.levels.map((level) => (level <= this.#level ? 1 : 0));
    this.#shown = this.#shown.map((opacity, i) => {
      const next = opacity + (targets[i] - opacity) * pull(elapsed, 120);
      return Math.abs(targets[i] - next) < 0.004 ? targets[i] : next;
    });
    return this.#shown.some((opacity, i) => opacity !== targets[i]);
  }

  #upload(slot: number, tile: T): K {
    const gl = this.#gl;
    const [x, y] = [(slot % 16) * TILE_SIDE, Math.floor(slot / 16) * TILE_SIDE];
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.#tiling.textures.forEach(({ images, numbers, of }, i) => {
      const type = numbers === "bytes" ? gl.UNSIGNED_BYTE : gl.FLOAT;
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.#textures[i]);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, x, y, 0, TILE_SIDE, TILE_SIDE, images, gl.RED, type, of(tile));
    });
    this.version++;
    return this.#tiling.keep(tile);
  }

  #texture(target: number): WebGLTexture {
    const gl = this.#gl;
    const texture = gl.createTexture();
    gl.bindTexture(target, texture);
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return texture;
  }
}
