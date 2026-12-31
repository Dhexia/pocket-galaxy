import type { Manifest, Picture } from "./map.ts";
import type { Reader } from "./reader.ts";
import { eyeOf, type Eye } from "./space-camera.ts";
import { SpaceField } from "./space-field.ts";
import { Pace } from "./space-pace.ts";
import { Samples } from "./space-samples.ts";
import { Visitor } from "./space-visitor.ts";
import { LAYERS } from "./tiles.ts";
import type { View } from "./view.ts";

// The chart of this view has no bar for the sources without a distance.
const LAST_BAR = LAYERS - 2;
// In milliseconds without a move. A hand that hesitates is not at rest.
const REST = 150;

/** What the panel says of this view. */
export interface SpaceState {
  /** The step of the chart where the visitor goes. */
  readonly step: number;
  /** Where the visitor is, in parsecs from the Sun. */
  readonly far: number;
  /** What is drawn, and whether more is on its way. */
  readonly samples: number;
  readonly sources: number;
  readonly reading: boolean;
}

/** The bright sources with a known distance, seen from anywhere around the Sun. */
export class Space implements Picture {
  readonly visitor: Visitor;
  readonly samples: Samples;
  readonly #field: SpaceField;
  readonly #pace = new Pace();
  readonly #sources: number;
  #movedAt = -Infinity;

  constructor(gl: WebGL2RenderingContext, { space, points, layer_bounds }: Manifest, reader: Reader, wake: () => void) {
    this.visitor = new Visitor(layer_bounds, wake);
    this.#field = new SpaceField(gl);
    this.#sources = space.sources;
    this.samples = new Samples(
      space.files,
      (sample) => reader.read("spaceSample", `space/${sample}.parquet`, points.level),
      (slot, sample) => this.#field.fill(slot, sample),
      wake,
    );
  }

  get ready(): boolean {
    return this.samples.drawn > 0;
  }

  get at(): number {
    return Math.max(-1, Math.min(LAST_BAR, this.visitor.at));
  }

  get state(): SpaceState {
    const { drawn: samples, sources, reading } = this.samples;
    const step = Math.max(0, Math.min(LAST_BAR, Math.round(this.visitor.goal)));
    return { step, far: this.visitor.stand.far, samples, sources, reading };
  }

  /** What the visitor sees in a screen as large as the view of the sky. */
  eye({ width, height }: View): Eye {
    return eyeOf(this.visitor.stand, width, height);
  }

  advance(_: View, now: number, elapsed: number): boolean {
    const reads = this.samples.advance(now);
    if (this.visitor.advance(now, elapsed)) {
      this.#pace.follow(elapsed, this.#samplesAt(now));
      this.#movedAt = now;
    }
    return reads || this.#moves(now);
  }

  draw(view: View, now: number): void {
    if (this.ready) this.#field.draw(this.eye(view), this.#samplesAt(now), this.#sources);
  }

  #moves(now: number): boolean {
    return now - this.#movedAt < REST;
  }

  /** Every sample at rest, and during a move those that the graphics card can hold. */
  #samplesAt(now: number): number {
    return Math.min(this.samples.drawn, this.#moves(now) ? this.#pace.held : Infinity);
  }
}
