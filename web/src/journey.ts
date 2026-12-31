import { CloseSources } from "./close-sources.ts";
import colorCode from "./color.glsl?raw";
import { exposureOf, towards, type Exposure } from "./exposure.ts";
import type { Vector } from "./healpix.ts";
import journeyCode from "./journey.frag.glsl?raw";
import type { Named } from "./landmarks.ts";
import type { Manifest, Picture } from "./map.ts";
import { pull, Slide } from "./motion.ts";
import { namedUpTo } from "./names.ts";
import type { Reader } from "./reader.ts";
import { packSources, type Origin, type Source, type Sources } from "./sources.ts";
import { StarField } from "./stars.ts";
import { TiledSky } from "./tiled-sky.ts";
import { LAYERS, PIXELS } from "./tiles.ts";
import { directionAt, type View } from "./view.ts";
import type { JourneyTile, PixelCounts } from "./worker.ts";

export interface FoundStar {
  readonly kind: "star";
  readonly at: Vector;
  readonly origin: Origin;
  readonly named?: Named | null;
  readonly magnitude: number;
  readonly color: number | null;
  readonly distance: number | null;
}

export interface FoundCounts extends PixelCounts {
  readonly kind: "counts";
  readonly at: Vector;
  readonly level: number;
}

/** The faintest magnitude that the eye sees, under a dark sky. */
export const NAKED_EYE = 6;
// How close to a source a click has to be, in pixels of the screen.
const REACH = 9;
// The pixels keep a third of their light behind the sources drawn one by one.
const LEFT = 0.35;

/** What the shader needs to light every pixel of a layer: a softness, the logarithm of black, and a scale. */
function toneOf({ black, white }: Exposure): [number, number, number] {
  const soft = 0.02 * white;
  const start = Math.log(black + soft);
  return [soft, start, 1 / (Math.log(white + soft) - start)];
}

/** The sources, layer by layer, away from the Sun. */
export class Journey implements Picture {
  readonly #gl: WebGL2RenderingContext;
  readonly #manifest: Manifest;
  readonly #reader: Reader;
  readonly #wake: () => void;
  readonly #sky: TiledSky<JourneyTile, Float32Array>;
  readonly #limit = new Slide(LAYERS - 1);
  readonly #eye = new Slide(0);
  readonly #field: StarField;
  /** The stars that the main table of Gaia lacks, then its brightest sources: the first sets of the field. */
  #lists: readonly Sources[] = [];
  #close: CloseSources | null = null;
  #faintestBright = -Infinity;
  /** Of the two layers around the limit: on the screen, then what the tiles in view ask for. */
  #exposures = new Map<number, Exposure>();
  readonly #wanted = new Map<number, Exposure>();
  #exposedVersion = -1;

  constructor(gl: WebGL2RenderingContext, manifest: Manifest, reader: Reader, wake: () => void) {
    this.#gl = gl;
    this.#manifest = manifest;
    this.#reader = reader;
    this.#wake = wake;
    this.#field = new StarField(gl);
    this.#sky = new TiledSky(
      gl,
      {
        levels: manifest.levels.journey,
        read: (level, tile) => reader.read("journeyTile", `journey/${level}/${tile}.parquet`, level),
        textures: [
          { name: "densities", images: LAYERS, numbers: "half floats", of: ({ density }) => density },
          { name: "colors", images: LAYERS, numbers: "bytes", of: ({ color }) => color },
        ],
        shader: colorCode + journeyCode,
        keep: ({ samples }) => samples,
      },
      wake,
    );
  }

  async loadStars(missing: readonly Source[]): Promise<void> {
    const { points, layer_bounds } = this.#manifest;
    const bright = await this.#reader.read("brightSources", "bright.parquet", layer_bounds);
    this.#lists = [packSources("other list", missing, layer_bounds), ...bright ? [bright] : []];
    this.#lists.forEach((list, set) => this.#field.fill(set, list));
    // The list goes from the brightest source to the faintest.
    this.#faintestBright = bright?.looks.at(-3) ?? -Infinity;
    this.#close = new CloseSources(this.#field, this.#lists.length, points.tile_level, (tile) =>
      this.#reader.read("closeSources", `points/${tile}.parquet`, points.level, this.#faintestBright, layer_bounds), this.#wake);
    this.#wake();
  }

  /** How many stars the eye sees. */
  get visible(): number {
    return this.#lists.flatMap(({ looks }) => [...looks.filter((magnitude, i) => i % 3 === 0 && magnitude < NAKED_EYE)]).length;
  }

  /** The magnitude of the faintest sources drawn one by one. */
  get faintest(): number {
    if (this.#eye.to === 1) return NAKED_EYE;
    return this.#close && this.#close.near > 0 ? this.#manifest.points.faintest : this.#faintestBright;
  }

  get level(): number {
    return this.#sky.level;
  }

  get ready(): boolean {
    return this.#exposures.size > 0;
  }

  get at(): number {
    return this.#limit.at;
  }

  /** The last layer to show, or a place between two of them. */
  set limit(layer: number) {
    this.#limit.to = layer;
    this.#wake();
  }

  /** True to keep only what the eye sees. */
  set eye(only: boolean) {
    this.#eye.to = only ? 1 : 0;
    this.#wake();
  }

  advance(view: View, now: number, elapsed: number): boolean {
    const moves = [
      this.#limit.advance(elapsed, 80),
      this.#eye.advance(elapsed, 150),
      this.#sky.advance(view, now, elapsed),
      this.#expose(elapsed),
      this.#close?.advance(view, now, elapsed, this.#eye.at < 1) ?? false,
    ];
    return moves.includes(true);
  }

  draw(view: View, now: number): void {
    if (!this.ready) return;
    const near = this.#close?.near ?? 0;
    const tones = this.#around().flatMap((layer) => toneOf(this.#exposures.get(layer)!));
    this.#sky.draw(view, now, (program) => {
      this.#gl.uniform1f(program.at("limit"), this.#limit.at);
      this.#gl.uniform1f(program.at("eye"), this.#eye.at);
      this.#gl.uniform3fv(program.at("tones"), tones);
      this.#gl.uniform1f(program.at("left"), 1 - near * (1 - LEFT));
    });
    this.#field.draw(view, this.#limit.at, near, this.#eye.at, [...this.#lists.map((_, set) => [set, 1] as const), ...this.#close?.drawn(now) ?? []]);
  }

  async find(view: View, x: number, y: number): Promise<FoundStar | FoundCounts | null> {
    const target = directionAt(view, x, y);
    if (!target) return null;
    const star = this.#starAt(view, target);
    // The eye sees no pixel.
    if (star || this.#eye.to === 1) return star;
    const place = this.#sky.pixelAt(target);
    if (!place) return null;
    const { level, pixel } = place;
    const path = `journey/${level}/${Math.floor(pixel / PIXELS)}.parquet`;
    const counts = await this.#reader.read("journeyPixel", path, pixel);
    return counts && counts.totals.at(-1)! > 0 ? { kind: "counts", at: target, level, ...counts } : null;
  }

  #starAt(view: View, [x, y, z]: Vector): FoundStar | null {
    // On the coarsest tiles, a bright source is close to every place: only the stars with a name count.
    const coarse = this.level === this.#manifest.levels.journey[0];
    const faintest = this.#eye.to === 1 ? NAKED_EYE : coarse ? namedUpTo(view) : Infinity;
    let [closest, found]: [number, FoundStar | null] = [REACH / view.scale, null];
    for (const { origin, directions, looks, colors, distances } of [...this.#lists, ...this.#close?.sources ?? []]) {
      for (let i = 0; i < colors.length; i++) {
        if (looks[3 * i + 2] > this.#limit.to || looks[3 * i] >= faintest) continue;
        const [a, b, c] = [directions[3 * i], directions[3 * i + 1], directions[3 * i + 2]];
        const gap = Math.hypot(a - x, b - y, c - z);
        if (gap >= closest) continue;
        closest = gap;
        found = { kind: "star", at: [a, b, c], origin, magnitude: looks[3 * i], color: colors[i], distance: distances[i] };
      }
    }
    return found;
  }

  #around(): number[] {
    const near = Math.floor(this.#limit.at);
    return [near, Math.min(near + 1, LAYERS - 1)];
  }

  #expose(elapsed: number): boolean {
    // The sky appears at once, not tile after tile.
    if (!this.ready && !this.#sky.ready) return false;
    if (this.#exposedVersion !== this.#sky.version) this.#wanted.clear();
    this.#exposedVersion = this.#sky.version;
    const part = pull(elapsed, 180);
    this.#exposures = new Map(this.#around().map((layer) => {
      const wanted = this.#wanted.get(layer) ?? exposureOf(this.#sky.kept, layer);
      this.#wanted.set(layer, wanted);
      // A layer comes in without any weight, so it can start where it has to be.
      return [layer, towards(this.#exposures.get(layer) ?? wanted, wanted, part)];
    }));
    return [...this.#exposures].some(([layer, exposure]) => exposure !== this.#wanted.get(layer));
  }
}
