/** Whether the visitor asked for no animation. */
export const still = matchMedia("(prefers-reduced-motion: reduce)");

/** Share of the way to a target covered in a time, whatever the number of frames. */
export const pull = (elapsed: number, time: number): number =>
  still.matches ? 1 : 1 - Math.exp(-elapsed / time);

/** The part of a flight at a part of its time, from 0 to 1: it starts and stops slowly. */
export const eased = (time: number): number => time * time * (3 - 2 * time);

/** A number that follows another one instead of jumping to it. */
export class Slide {
  to: number;
  #at: number;

  constructor(start: number) {
    this.#at = this.to = start;
  }

  get at(): number {
    return this.#at;
  }

  jump(to: number): void {
    this.#at = this.to = to;
  }

  /** Moves for one frame. True when it has to go on at the next one. */
  advance(elapsed: number, time: number): boolean {
    const left = this.to - this.#at;
    if (Math.abs(left) < 0.004) {
      this.#at = this.to;
      return left !== 0;
    }
    this.#at += left * pull(elapsed, time);
    return true;
  }
}
