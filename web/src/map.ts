import { exposureOf, type Exposure } from "./exposure.ts";
import { pixelAt, type Vector } from "./healpix.ts";
import { Reader, type BrightSources, type PixelCounts } from "./reader.ts";
import { Renderer, SLOTS } from "./renderer.ts";
import { TileStore } from "./tile-store.ts";
import { LAYERS, PIXELS } from "./tiles.ts";
import { directionAt, levelFor, lookAt, placeOf, tilesInView, wholeSky, zoomed, type View } from "./view.ts";

export interface Manifest {
  readonly sources: number;
  readonly levels: { readonly journey: readonly number[] };
  readonly layer_bounds: readonly number[];
}

export interface FoundStar {
  readonly kind: "star";
  readonly magnitude: number;
  readonly color: number | null;
  readonly distance: number | null;
}

export interface FoundPixel extends PixelCounts {
  readonly kind: "pixel";
  readonly level: number;
}

interface Flight {
  readonly from: View;
  readonly to: View;
  readonly start: number;
  readonly duration: number;
}

const FLIGHT = 1800;
const PLAN_EVERY = 100;
const MAX_RATIO = 2;

const still = matchMedia("(prefers-reduced-motion: reduce)");

/** Share of the way to a target covered in a time, whatever the number of frames. */
const pull = (elapsed: number, time: number): number =>
  still.matches ? 1 : 1 - Math.exp(-elapsed / time);

/** The map of the sky: what it shows, the tiles it needs, and the moves from one state to the next. */
export class SkyMap {
  readonly #canvas: HTMLCanvasElement;
  readonly #manifest: Manifest;
  readonly #onDraw: () => void;
  readonly #reader = new Reader();
  readonly #store: TileStore;
  readonly #renderer: Renderer;
  #stars: BrightSources | null = null;

  #view: View;
  #flight: Flight | null = null;
  #limit = LAYERS - 1;
  #limitWanted = LAYERS - 1;
  #level: number;
  #inView: readonly number[] = [];
  readonly #coarsest: readonly number[];
  /** Opacity of each level. */
  #shown: number[];
  #exposure: Exposure | null = null;
  #exposureWanted: Exposure | null = null;

  #moved = true;
  #plannedAt = -Infinity;
  #drawnAt = 0;
  #scheduled = false;

  constructor(canvas: HTMLCanvasElement, manifest: Manifest, onDraw: () => void) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false });
    if (!gl) throw new Error("This map needs WebGL 2, which this browser does not provide.");
    const levels = manifest.levels.journey;
    this.#canvas = canvas;
    this.#manifest = manifest;
    this.#onDraw = onDraw;
    this.#store = new TileStore(levels, SLOTS, {
      read: (level, tile) => this.#reader.tile(this.#url(`journey/${level}/${tile}.parquet`), level),
      upload: (slot, tile) => {
        this.#renderer.upload(slot, tile);
        this.#exposureWanted = null;
      },
      wake: () => this.#redraw(),
    });
    this.#renderer = new Renderer(gl, levels, this.#store.firsts, this.#store.count);
    this.#view = wholeSky(canvas.clientWidth, canvas.clientHeight);
    this.#level = levels[0];
    this.#coarsest = Array.from({ length: this.#store.firsts[1] }, (_, tile) => tile);
    this.#shown = levels.map((_, i) => (i === 0 ? 1 : 0));
    new ResizeObserver(() => this.#resize()).observe(canvas);
    // A phone can take back the graphics memory of a hidden page.
    canvas.addEventListener("webglcontextlost", (event) => event.preventDefault());
    canvas.addEventListener("webglcontextrestored", () => location.reload());
  }

  async loadStars(): Promise<void> {
    this.#stars = await this.#reader.bright(this.#url("bright.parquet"), this.#manifest.layer_bounds);
    if (this.#stars) this.#renderer.setStars(this.#stars);
    this.#redraw();
  }

  get view(): View {
    return this.#view;
  }

  get level(): number {
    return this.#level;
  }

  /** True once something of the sky is on the screen. */
  get ready(): boolean {
    return this.#exposure !== null;
  }

  /** The last layer to show. */
  set limit(layer: number) {
    this.#limitWanted = layer;
    this.#exposureWanted = null;
    this.#redraw();
  }

  /** Shows a view at once, as when the visitor drags the sky. */
  show(view: View): void {
    this.#flight = null;
    this.#view = view;
    this.#moved = true;
    this.#redraw();
  }

  fly(to: View, duration = FLIGHT): void {
    if (still.matches) return this.show(to);
    this.#flight = { from: this.#view, to, start: performance.now(), duration };
    this.#redraw();
  }

  /** Goes to a direction, at so many times the scale of the whole sky. */
  flyTo(target: Vector, zoom: number): void {
    this.fly(zoomed(lookAt(this.#home(), target), zoom));
  }

  flyHome(): void {
    this.fly(this.#home());
  }

  zoom(factor: number): void {
    this.fly(zoomed(this.#flight?.to ?? this.#view, factor), 300);
  }

  /** The bright source or the pixel at a place of the screen, or null where there is none. */
  async find(x: number, y: number): Promise<FoundStar | FoundPixel | null> {
    const target = directionAt(this.#view, x, y);
    if (!target) return null;
    const star = this.#starAt(x, y);
    if (star) return star;
    const finest = this.#store.levels.at(-1)!;
    const level = this.#store.levelAt(pixelAt(finest, target), this.#level);
    if (level === null) return null;
    const pixel = pixelAt(level, target);
    const url = this.#url(`journey/${level}/${Math.floor(pixel / PIXELS)}.parquet`);
    const counts = await this.#reader.pixel(url, pixel);
    return counts && counts.totals.at(-1)! > 0 ? { kind: "pixel", level, ...counts } : null;
  }

  #starAt(x: number, y: number): FoundStar | null {
    // On the whole sky, a bright source is close to every place.
    if (!this.#stars || this.#level === this.#store.levels[0]) return null;
    const { directions, looks, colors, distances } = this.#stars;
    let [best, closest] = [-1, 9];
    for (let i = 0; i < colors.length; i++) {
      if (looks[3 * i + 2] > this.#limitWanted) continue;
      const [a, b, c] = directions.subarray(3 * i, 3 * i + 3);
      const [left, top] = placeOf(this.#view, [a, b, c]);
      const gap = Math.hypot(left - x, top - y);
      if (gap < closest) [best, closest] = [i, gap];
    }
    if (best < 0) return null;
    return { kind: "star", magnitude: looks[3 * best], color: colors[best], distance: distances[best] };
  }

  #home(): View {
    return wholeSky(this.#view.width, this.#view.height);
  }

  #url(path: string): string {
    return new URL(import.meta.env.BASE_URL + path, document.baseURI).href;
  }

  #resize(): void {
    const { clientWidth: width, clientHeight: height } = this.#canvas;
    if (width === 0 || height === 0) return;
    const ratio = Math.min(MAX_RATIO, devicePixelRatio);
    this.#canvas.width = Math.round(width * ratio);
    this.#canvas.height = Math.round(height * ratio);
    const zoom = this.#view.width > 0 ? this.#view.scale / this.#home().scale : 1;
    this.show({ ...this.#view, width, height, scale: wholeSky(width, height).scale * zoom });
  }

  #redraw(): void {
    if (this.#scheduled) return;
    this.#scheduled = true;
    requestAnimationFrame((now) => this.#frame(now));
  }

  #frame(now: number): void {
    this.#scheduled = false;
    const elapsed = Math.min(50, now - this.#drawnAt);
    this.#drawnAt = now;
    const moves = [
      this.#advance(now),
      this.#slide(elapsed),
      this.#plan(now),
      this.#store.place(now),
      this.#fade(elapsed),
      this.#expose(elapsed),
    ];
    const tiles = this.#store.drawn(now);
    if (this.#exposure) {
      const [view, limit, exposure, shown] = [this.#view, this.#limit, this.#exposure, this.#shown];
      this.#renderer.draw({ view, limit, exposure, shown, tiles });
    }
    this.#onDraw();
    if (moves.includes(true) || tiles.some(([, , opacity]) => opacity < 1)) this.#redraw();
  }

  // Each step below moves one thing, and says whether it has to go on at the next frame.

  #advance(now: number): boolean {
    if (!this.#flight) return false;
    const { from, to, start, duration } = this.#flight;
    const time = Math.max(0, Math.min(1, (now - start) / duration));
    const part = time < 0.5 ? 4 * time ** 3 : 1 - (2 - 2 * time) ** 3 / 2;
    const scale = from.scale * (to.scale / from.scale) ** part;
    // The centre moves on the sky in proportion to what the screen shows.
    const zooms = Math.abs(to.scale / from.scale - 1) > 1e-6;
    const way = zooms ? (1 / scale - 1 / from.scale) / (1 / to.scale - 1 / from.scale) : part;
    const angle = to.longitude - from.longitude;
    const turn = Math.atan2(Math.sin(angle), Math.cos(angle));
    this.#view = {
      ...to,
      scale,
      longitude: from.longitude + turn * way,
      latitude: from.latitude + (to.latitude - from.latitude) * way,
    };
    this.#moved = true;
    if (time === 1) this.#flight = null;
    return true;
  }

  #slide(elapsed: number): boolean {
    const left = this.#limitWanted - this.#limit;
    if (Math.abs(left) < 0.004) {
      this.#limit = this.#limitWanted;
      return left !== 0;
    }
    this.#limit += left * pull(elapsed, 110);
    return true;
  }

  #plan(now: number): boolean {
    if (!this.#moved) return false;
    if (now - this.#plannedAt < PLAN_EVERY) return true;
    this.#plannedAt = now;
    const { levels, firsts } = this.#store;
    this.#level = levelFor(this.#view, this.#canvas.width / this.#view.width, levels);
    const first = firsts[levels.indexOf(this.#level)];
    this.#inView = tilesInView(this.#view, this.#level).map((tile) => first + tile);
    // The coarsest level comes first and always stays: it fills any gap that the finer ones leave.
    const started = this.#store.settled(this.#coarsest);
    this.#store.want(started ? [...new Set([...this.#coarsest, ...this.#inView])] : this.#coarsest, now);
    this.#moved = !started;
    this.#exposureWanted = null;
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

  #expose(elapsed: number): boolean {
    // The sky appears at once, not tile after tile.
    if (!this.#exposure && !this.#store.settled(this.#coarsest)) return false;
    if (!this.#exposureWanted) {
      const own = this.#store.samplesOf(this.#inView);
      const samples = own.length > 0 ? own : this.#store.samplesOf(this.#coarsest);
      this.#exposureWanted = exposureOf(samples, this.#limitWanted);
    }
    const wanted = this.#exposureWanted;
    this.#exposure ??= wanted;
    const part = pull(elapsed, 180);
    const { black, white } = this.#exposure;
    const near = Math.abs(Math.log(wanted.white / white)) < 0.002 && Math.abs(wanted.black - black) < 0.002 * white;
    this.#exposure = near
      ? wanted
      : { black: black + (wanted.black - black) * part, white: white * (wanted.white / white) ** part };
    return !near;
  }
}
