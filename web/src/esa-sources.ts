import esaCode from "./esa.vert.glsl?raw";
import { covers } from "./esa-zone.ts";
import type { Disc } from "./healpix.ts";
import { Slide, still } from "./motion.ts";
import { frameOf, type Chart } from "./sorted.ts";
import type { Sources } from "./sources.ts";
import { StarField } from "./stars.ts";
import { colorLevel, COLOR_STEP } from "./tiles.ts";
import type { View } from "./view.ts";

/** Every source of a disc of the sky, and the chart where they can be sorted. */
export interface EsaRead {
  readonly disc: Disc;
  readonly sources: Sources;
  readonly chart: Chart;
}

// In milliseconds, from the sky to the chart, then back.
const [WAY_OUT, WAY_BACK] = [6000, 3000];
// Sources in a square pixel of the screen: up to the first number each one is lit up, from the second on none is.
const [FEW, CROWD] = [0.015, 0.22];
// Sources in a square pixel of the chart: beyond this, they would melt into a white spot at their full light.
const LEGIBLE = 0.6;
const NOWHERE: Disc = { centre: [0, 0, 0], radius: 0 };

/** The sources read from the files of ESA: over the map while it shows their part of the sky, or sorted. */
export class EsaSources {
  readonly #gl: WebGL2RenderingContext;
  readonly #field: StarField;
  readonly #wake: () => void;
  readonly #shown = new Slide(0);
  #read: EsaRead | null = null;
  #sorts = false;
  #part = 0;

  constructor(gl: WebGL2RenderingContext, wake: () => void) {
    this.#gl = gl;
    this.#field = new StarField(gl, esaCode);
    this.#wake = wake;
  }

  show(read: EsaRead): void {
    this.#read = read;
    this.#field.fill(0, read.sources);
    this.#wake();
  }

  /** True to sort them, false to put them back on the sky. */
  set sorted(sorts: boolean) {
    if (sorts === this.#sorts) return;
    this.#sorts = sorts;
    this.#wake();
  }

  /** Ends their way at once. */
  settle(): void {
    this.#part = this.#sorts ? 1 : 0;
  }

  /** How far they are on their way, from 0, on the sky, to 1, in the chart. */
  get part(): number {
    return this.#part;
  }

  /** The part of the sky that they fill. */
  get disc(): Disc {
    return this.#read?.disc ?? NOWHERE;
  }

  /** From 0 to 1, how much they stand in for the other points of that disc. */
  get shown(): number {
    return this.#shown.at;
  }

  /** Those that a click can find. */
  get inView(): Sources | null {
    return this.#shown.to === 1 ? this.#read!.sources : null;
  }

  /** Moves by one frame. True when it has to go on at the next one. */
  advance(view: View, elapsed: number, visible: boolean): boolean {
    if (!this.#read) return false;
    // Sorted ones go back to the sky before they fade.
    this.#shown.to = covers(this.#read.disc, view) && (visible || this.#part > 0) ? 1 : 0;
    const moves = [this.#shown.advance(elapsed, 250), this.#travel(elapsed)];
    return moves.includes(true);
  }

  draw(view: View, limit: number): void {
    if (!this.#read || this.#shown.at === 0) return;
    const { disc, sources, chart } = this.#read;
    const density = sources.colors.length / (Math.PI * (disc.radius * view.scale) ** 2);
    const few = Math.max(0, Math.min(1, Math.log(CROWD / density) / Math.log(CROWD / FEW)));
    const { bluest, reddest, brightest, faintest } = chart.bounds;
    const { left, top, right, bottom } = frameOf(view);
    const room = Math.min(1, (LEGIBLE * (right - left) * (bottom - top)) / sources.colors.length);
    const across = (x: number): number => (2 * x) / view.width - 1;
    const up = (y: number): number => 1 - (2 * y) / view.height;
    this.#field.draw(view, [[0, this.#shown.at]], (program) => {
      this.#gl.uniform1f(program.at("limit"), limit);
      this.#gl.uniform1f(program.at("few"), few);
      this.#gl.uniform1f(program.at("room"), room);
      this.#gl.uniform1f(program.at("sorted"), this.#part);
      this.#gl.uniform4f(program.at("bounds"), colorLevel(bluest / COLOR_STEP), brightest, colorLevel(reddest / COLOR_STEP), faintest);
      this.#gl.uniform4f(program.at("frame"), across(left), up(top), across(right), up(bottom));
    });
  }

  #travel(elapsed: number): boolean {
    const end = this.#sorts ? 1 : 0;
    if (this.#part === end) return false;
    const step = still.matches ? 1 : elapsed / (this.#sorts ? WAY_OUT : WAY_BACK);
    this.#part = this.#sorts ? Math.min(1, this.#part + step) : Math.max(0, this.#part - step);
    return true;
  }
}
