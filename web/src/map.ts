import type { Vector } from "./healpix.ts";
import { Journey } from "./journey.ts";
import { still } from "./motion.ts";
import { Reader } from "./reader.ts";
import { Science } from "./science.ts";
import { lookAt, resized, wholeSky, zoomed, type View } from "./view.ts";

export interface Manifest {
  readonly sources: number;
  readonly levels: { readonly journey: readonly number[]; readonly science: readonly number[] };
  readonly layer_bounds: readonly number[];
  readonly slice_bounds: readonly number[];
  /** Over all the tiles: the sources of each layer, then those of each slice and their known distances. */
  readonly layer_sources: readonly number[];
  readonly slice_sources: readonly number[];
  readonly slice_known: readonly number[];
}

/** One way to show the sky. */
export interface Picture {
  /** The finest level that the view needs. */
  readonly level: number;
  /** True once something of the sky can be drawn. */
  readonly ready: boolean;
  /** The step of the slider that is drawn, between two of them on the way from one to the other. */
  readonly at: number;
  /** Moves by one frame. True when it has to go on at the next one. */
  advance(view: View, now: number, elapsed: number): boolean;
  draw(view: View, now: number): void;
}

export type PictureName = "journey" | "science";

interface Flight {
  readonly from: View;
  readonly to: View;
  readonly start: number;
  readonly duration: number;
}

const FLIGHT = 1800;
const MAX_RATIO = 2;

/** The map of the sky: where it looks, and the moves from one view to the next. */
export class SkyMap {
  readonly journey: Journey;
  readonly #canvas: HTMLCanvasElement;
  readonly #manifest: Manifest;
  readonly #reader = new Reader();
  readonly #gl: WebGL2RenderingContext;
  readonly #onDraw: () => void;
  #science: Science | null = null;
  #shown: PictureName = "journey";
  /** The hidden picture, while it gets ready, and who waits for it. */
  #next: PictureName | null = null;
  readonly #waiting: (() => void)[] = [];
  #view: View;
  #flight: Flight | null = null;
  #drawnAt = 0;
  #scheduled = false;
  #resting = true;

  constructor(canvas: HTMLCanvasElement, manifest: Manifest, onDraw: () => void) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false });
    if (!gl) throw new Error("This map needs WebGL 2, which this browser does not provide.");
    this.#canvas = canvas;
    this.#manifest = manifest;
    this.#gl = gl;
    this.#onDraw = onDraw;
    this.#view = wholeSky(canvas.clientWidth, canvas.clientHeight);
    this.journey = new Journey(gl, manifest, this.#reader, () => this.#redraw());
    new ResizeObserver(() => this.#resize()).observe(canvas);
    // A phone can take back the graphics memory of a hidden page.
    canvas.addEventListener("webglcontextlost", (event) => event.preventDefault());
    canvas.addEventListener("webglcontextrestored", () => location.reload());
  }

  /** Its tiles and its share of the graphics memory wait for the first visitor who asks for them. */
  get science(): Science {
    this.#science ??= new Science(this.#gl, this.#manifest, this.#reader, () => this.#redraw());
    return this.#science;
  }

  get shown(): PictureName {
    return this.#shown;
  }

  /** Loads a hidden picture where the visitor looks. Resolves once it can be drawn. */
  async prepare(picture: PictureName): Promise<void> {
    if (picture === this.#shown) return;
    this.#next = picture;
    this.#redraw();
    await new Promise<void>((resolve) => this.#waiting.push(resolve));
  }

  open(picture: PictureName): void {
    this.#shown = picture;
    this.#next = null;
    this.#frame(performance.now());
  }

  get view(): View {
    return this.#view;
  }

  /** Shows a view at once, as when the visitor drags the sky. */
  show(view: View): void {
    this.#flight = null;
    this.#view = view;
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

  #home(): View {
    return wholeSky(this.#view.width, this.#view.height);
  }

  #resize(): void {
    const { clientWidth: width, clientHeight: height } = this.#canvas;
    if (width === 0 || height === 0) return;
    const ratio = Math.min(MAX_RATIO, devicePixelRatio);
    this.#canvas.width = Math.round(width * ratio);
    this.#canvas.height = Math.round(height * ratio);
    this.#gl.viewport(0, 0, this.#canvas.width, this.#canvas.height);
    const fit = (view: View): View =>
      view.scale > 0 ? resized(view, width, height) : wholeSky(width, height);
    this.#view = fit(this.#view);
    if (this.#flight) this.#flight = { ...this.#flight, from: fit(this.#flight.from), to: fit(this.#flight.to) };
    // A new size empties the canvas: without this, the screen would blink.
    this.#frame(performance.now());
  }

  #redraw(): void {
    if (this.#scheduled) return;
    this.#scheduled = true;
    requestAnimationFrame((now) => this.#frame(now));
  }

  #frame(now: number): void {
    this.#scheduled = false;
    // After a rest, the first frame starts a move. It has nothing to catch up.
    const elapsed = this.#resting ? 8 : Math.max(0, Math.min(50, now - this.#drawnAt));
    this.#drawnAt = now;
    const flies = this.#advance(now);
    const picture = this[this.#shown];
    const moves = [flies, picture.advance(this.#view, now, elapsed), this.#getReady(now, elapsed)];
    picture.draw(this.#view, now);
    this.#onDraw();
    this.#resting = !moves.includes(true);
    if (!this.#resting) this.#redraw();
  }

  /** Follows the view with the hidden picture until it has all it needs. True when it has to go on. */
  #getReady(now: number, elapsed: number): boolean {
    if (!this.#next) return false;
    const picture = this[this.#next];
    const moves = picture.advance(this.#view, now, elapsed);
    if (!picture.ready) return moves;
    this.#waiting.splice(0).forEach((resolve) => resolve());
    if (!moves) this.#next = null;
    return moves;
  }

  /** Moves along the flight. True when it has to go on at the next frame. */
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
    if (time === 1) this.#flight = null;
    return true;
  }
}
