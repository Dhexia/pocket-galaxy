import type { Movable, Place } from "./gestures.ts";
import type { Vector } from "./healpix.ts";
import { Journey } from "./journey.ts";
import { eased, still } from "./motion.ts";
import { Reader } from "./reader.ts";
import { Science } from "./science.ts";
import { canDrawSpace } from "./space-field.ts";
import { Space } from "./space.ts";
import { directionAt, hold, lookAt, resized, wayBetween, wholeSky, zoomed, type View, type Way } from "./view.ts";

export interface Manifest {
  readonly sources: number;
  readonly levels: { readonly journey: readonly number[]; readonly science: readonly number[] };
  /** The sources that can be drawn one by one: their tiles, the level of their positions, and the faintest. */
  readonly points: { readonly tile_level: number; readonly level: number; readonly faintest: number };
  /** Those of the 3D view: how many there are, and the files that share them. */
  readonly space: { readonly files: number; readonly faintest: number; readonly sources: number; readonly bytes: number };
  readonly layer_bounds: readonly number[];
  readonly slice_bounds: readonly number[];
  /** Over all the tiles: the sources of each layer, then those of each slice and their known distances. */
  readonly layer_sources: readonly number[];
  readonly slice_sources: readonly number[];
  readonly slice_known: readonly number[];
}

/** One way to show the sky. */
export interface Picture {
  /** What the gestures move, if it is not the view of the sky. */
  readonly visitor?: Movable;
  /** True once something of the sky can be drawn. */
  readonly ready: boolean;
  /** The step of the slider that is drawn, between two of them on the way from one to the other. */
  readonly at: number;
  /** Moves by one frame. True when it has to go on at the next one. */
  advance(view: View, now: number, elapsed: number): boolean;
  draw(view: View, now: number): void;
}

export type PictureName = "journey" | "science" | "space";

interface Flight {
  readonly from: View;
  readonly to: View;
  readonly way: Way;
  readonly start: number;
  readonly duration: number;
}

// Milliseconds for a unit of length of the way, then the shortest and the longest flight.
const [PACE, SHORTEST, LONGEST] = [430, 700, 2800];
// The same for the other two moves: a turn of the zoom, and a step of the arrows.
const [ZOOM, STEP] = [300, 200];
const MAX_RATIO = 2;

/** The map of the sky: where it looks, and the moves from one view to the next. */
export class SkyMap implements Movable {
  readonly journey: Journey;
  readonly #canvas: HTMLCanvasElement;
  readonly #manifest: Manifest;
  readonly #reader = new Reader();
  readonly #gl: WebGL2RenderingContext;
  readonly #onDraw: () => void;
  #science: Science | null = null;
  #space: Space | null = null;
  #shown: PictureName = "journey";
  /** The hidden picture, while it gets ready, and who waits for it. */
  #next: PictureName | null = null;
  readonly #waiting: (() => void)[] = [];
  #view: View;
  #flight: Flight | null = null;
  /** What a drag keeps under the pointer. */
  #held: Vector | null = null;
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

  /** The same for its files. */
  get space(): Space {
    this.#space ??= new Space(this.#gl, this.#manifest, this.#reader, () => this.#redraw());
    return this.#space;
  }

  get hasSpace(): boolean {
    return canDrawSpace(this.#gl);
  }

  get shown(): PictureName {
    return this.#shown;
  }

  /** What the gestures move in the picture on the screen. */
  get moved(): Movable {
    const picture: Picture = this[this.#shown];
    return picture.visitor ?? this;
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

  fly(to: View, duration?: number): void {
    if (still.matches) return this.show(to);
    const way = wayBetween(this.#view, to);
    duration ??= Math.max(SHORTEST, Math.min(LONGEST, PACE * way.length));
    this.#flight = { from: this.#view, to, way, start: performance.now(), duration };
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
    this.fly(zoomed(this.#flight?.to ?? this.#view, factor), ZOOM);
  }

  grab(at: Place): void {
    this.show(this.#view);
    this.#held = directionAt(this.#view, ...at);
  }

  drag(to: Place, factor: number): void {
    const view = zoomed(this.#view, factor);
    this.show(this.#held ? hold(view, this.#held, ...to) : view);
  }

  zoomAt(at: Place, factor: number): void {
    const view = zoomed(this.#view, factor);
    const under = directionAt(this.#view, ...at);
    this.show(under ? hold(view, under, ...at) : view);
  }

  step([x, y]: Place): void {
    const [left, top] = [this.#view.width / 2, this.#view.height / 2];
    const centre = directionAt(this.#view, left, top);
    if (centre) this.fly(hold(this.#view, centre, left + x, top + y), STEP);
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
    if (this.#flight) {
      const [from, to] = [fit(this.#flight.from), fit(this.#flight.to)];
      this.#flight = { ...this.#flight, from, to, way: wayBetween(from, to) };
    }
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
    const { way, start, duration } = this.#flight;
    const time = Math.max(0, Math.min(1, (now - start) / duration));
    this.#view = way.at(eased(time));
    if (time === 1) this.#flight = null;
    return true;
  }
}
