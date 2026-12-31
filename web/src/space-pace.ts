import { FIRST_SAMPLES } from "./space-samples.ts";

// In milliseconds. A move looks smooth when 95% of its frames come within the first one. A card that is too
// slow aims at the second one: less than a frame of a common screen, since the next view can cost more.
const [LATE, GOAL] = [25, 12];
// It judges so many frames together. The first ones do not count: the card can still be at work on those
// that it was given before.
const [FRAMES, SETTLING] = [10, 3];

/**
 * How many samples the graphics card can draw at each frame of a move, learned from the time between them.
 * It never goes back up: to try again would make the image stutter again.
 */
export class Pace {
  #held = Infinity;
  #lengths: number[] = [];

  get held(): number {
    return this.#held;
  }

  /** Learns from a frame of a move: its length, and the samples that it drew. */
  follow(length: number, samples: number): void {
    this.#lengths.push(length);
    if (this.#lengths.length < FRAMES) return;
    const judged = this.#lengths.slice(SETTLING);
    this.#lengths = [];
    // A single one can be late for another reason.
    if (judged.filter((each) => each > LATE).length < 2) return;
    const mean = judged.reduce((sum, each) => sum + each) / judged.length;
    this.#held = Math.max(FIRST_SAMPLES, Math.floor((samples * GOAL) / mean));
  }
}
