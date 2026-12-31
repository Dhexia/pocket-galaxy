import type { Movable, Place } from "./gestures.ts";
import { eased, Slide, still } from "./motion.ts";
import type { Stand } from "./space-camera.ts";

// In parsecs from the Sun, then in degrees: from above the disc, with the centre of the Galaxy behind the Sun.
const [NEAREST, FARTHEST] = [15, 30_000];
const HOME: Stand = { far: 5400, longitude: 25, latitude: -24 };
// The flight away from the Sun, in milliseconds. It turns by so many degrees, and rises after a part of its way.
const [FLIGHT, FLIGHT_TURN, FLIGHT_LEVEL] = [14_000, 86, 0.35];
// For a pixel of the screen, in degrees.
const TURN = 0.35;
const STEEPEST = 85;
// Milliseconds to come two thirds closer to where the visitor goes.
const SOFTNESS = 70;

const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));

/** The visitor of the 3D view, who turns around the Sun and moves away from it. */
export class Visitor implements Movable {
  /** The scale of the chart: the end of its first layer, and what each next one multiplies. */
  readonly #first: number;
  readonly #ratio: number;
  readonly #at: Slide;
  readonly #longitude = new Slide(HOME.longitude);
  readonly #latitude = new Slide(HOME.latitude);
  readonly #wake: () => void;
  #left: number | null = null;
  #held: Place = [0, 0];

  constructor([first, second]: readonly number[], wake: () => void) {
    this.#first = first;
    this.#ratio = second / first;
    this.#at = new Slide(this.#stepOf(HOME.far));
    this.#wake = wake;
  }

  get stand(): Stand {
    return { far: this.#first * this.#ratio ** this.#at.at, longitude: this.#longitude.at, latitude: this.#latitude.at };
  }

  /** The place of the visitor on the scale of the chart. */
  get at(): number {
    return this.#at.at;
  }

  /** Where the visitor goes, on the same scale. */
  get goal(): number {
    return this.#at.to;
  }

  goTo(at: number): void {
    this.#move(() => (this.#at.to = clamp(at, this.#stepOf(NEAREST), this.#stepOf(FARTHEST))));
  }

  /** Flies away from the Sun. */
  leave(): void {
    this.#left = performance.now();
    this.#wake();
  }

  grab(at: Place): void {
    this.#move(() => (this.#held = at));
  }

  drag(to: Place, factor: number): void {
    this.step([to[0] - this.#held[0], to[1] - this.#held[1]]);
    this.zoom(factor);
    this.#held = to;
  }

  /** The Sun stays at the centre of the screen, so the place does not matter. */
  zoomAt(_: Place, factor: number): void {
    this.zoom(factor);
  }

  step([x, y]: Place): void {
    this.#move(() => {
      this.#longitude.to -= TURN * x;
      this.#latitude.to = clamp(this.#latitude.to - TURN * y, -STEEPEST, STEEPEST);
    });
  }

  zoom(factor: number): void {
    this.goTo(this.#at.to - Math.log(factor) / Math.log(this.#ratio));
  }

  flyHome(): void {
    this.goTo(this.#stepOf(HOME.far));
    // The same direction, without the turns made on the way.
    this.#longitude.to = HOME.longitude + 360 * Math.round((this.#longitude.to - HOME.longitude) / 360);
    this.#latitude.to = HOME.latitude;
  }

  /** Moves by one frame. True when it has to go on at the next one. */
  advance(now: number, elapsed: number): boolean {
    if (this.#left !== null) return this.#fly(now, this.#left);
    return [this.#at, this.#longitude, this.#latitude].map((slide) => slide.advance(elapsed, SOFTNESS)).includes(true);
  }

  #stepOf(far: number): number {
    return Math.log(far / this.#first) / Math.log(this.#ratio);
  }

  /** Any move of the visitor ends the flight. */
  #move(change: () => void): void {
    this.#left = null;
    change();
    this.#wake();
  }

  #fly(now: number, start: number): boolean {
    const time = still.matches ? 1 : clamp((now - start) / FLIGHT, 0, 1);
    const part = eased(time);
    const [first, last] = [this.#stepOf(NEAREST), this.#stepOf(HOME.far)];
    this.#at.jump(first + (last - first) * part);
    this.#longitude.jump(HOME.longitude - FLIGHT_TURN * (1 - part));
    this.#latitude.jump(HOME.latitude * Math.max(0, (part - FLIGHT_LEVEL) / (1 - FLIGHT_LEVEL)));
    if (time === 1) this.#left = null;
    return time < 1;
  }
}
