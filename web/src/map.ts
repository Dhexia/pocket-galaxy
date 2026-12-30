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
const FADE = 400;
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
  #wanted: PictureName = "journey";
  #view: View;
  #flight: Flight | null = null;
  #drawnAt = 0;
  #scheduled = false;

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

  /** The picture on the screen, or fading in. The journey stays until the other one has something to show. */
  get shown(): PictureName {
    return this.#wanted === "science" && this.science.ready ? "science" : "journey";
  }

  open(picture: PictureName): void {
    this.#wanted = picture;
    this.#redraw();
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
    const elapsed = Math.max(0, Math.min(50, now - this.#drawnAt));
    this.#drawnAt = now;
    const moves = [this.#advance(now), this.#fade(elapsed)];
    const covered = this.#science?.opacity === 1;
    if (!covered) moves.push(this.journey.advance(this.#view, now, elapsed));
    if (this.#wanted === "science") moves.push(this.science.advance(this.#view, now, elapsed));
    if (!covered) this.journey.draw(this.#view, now);
    if (this.#science && this.#science.opacity > 0) this.#science.draw(this.#view, now);
    this.#onDraw();
    if (moves.includes(true)) this.#redraw();
  }

  /** Moves from one picture to the other. True when it has to go on at the next frame. */
  #fade(elapsed: number): boolean {
    if (!this.#science) return false;
    const target = this.shown === "science" ? 1 : 0;
    const step = still.matches ? 1 : elapsed / FADE;
    const left = target - this.#science.opacity;
    this.#science.opacity += Math.max(-step, Math.min(step, left));
    return left !== 0;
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
