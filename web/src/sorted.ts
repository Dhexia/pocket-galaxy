// The chart where sources are sorted: colour from left to right, brightness from top to bottom.
import { make } from "./dom.ts";
import type { Sources } from "./sources.ts";
import type { View } from "./view.ts";

/** BP - RP on the left and on the right, magnitude G at the top and at the bottom. */
export interface Bounds {
  readonly bluest: number;
  readonly reddest: number;
  readonly brightest: number;
  readonly faintest: number;
}

/** A name on the chart, where its text starts. */
export interface Branch {
  readonly name: string;
  readonly story: string;
  readonly color: number;
  readonly magnitude: number;
}

export interface Chart {
  readonly bounds: Bounds;
  readonly branches: readonly Branch[];
}

/** Room for any source of the catalogue, but the rarest. */
export const WIDE: Bounds = { bluest: -0.5, reddest: 4.5, brightest: 2, faintest: 21 };

// The share of the sources that the chart leaves out on each side: they would leave the others little room.
const RARE = 0.005;

/** The ends of some values without the rarest ones, on whole steps. */
function endsOf(values: readonly number[], step: number): [low: number, high: number] {
  const sorted = Float64Array.from(values).sort();
  const rare = Math.round(RARE * (sorted.length - 1));
  const low = Math.floor(sorted[rare] / step) * step;
  return [low, Math.max(low + step, Math.ceil(sorted[sorted.length - 1 - rare] / step) * step)];
}

/** What a chart of these sources has to hold. */
export function boundsOf({ colors, looks }: Sources): Bounds {
  const known = colors.flatMap((color, i) => (color === null ? [] : [{ color, magnitude: looks[3 * i] }]));
  if (known.length === 0) return WIDE;
  const [bluest, reddest] = endsOf(known.map(({ color }) => color), 0.5);
  const [brightest, faintest] = endsOf(known.map(({ magnitude }) => magnitude), 1);
  return { bluest, reddest, brightest, faintest };
}

/** The sides of the chart, in pixels of the screen. */
export interface Frame {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

const isNarrow = ({ width }: View): boolean => width < 600;

export const frameOf = (view: View): Frame => isNarrow(view)
  ? { left: 40, top: 40, right: view.width - 76, bottom: view.height - 56 }
  : { left: 84, top: 56, right: view.width - 84, bottom: view.height - 64 };

const [LINE, NIGHT, TEXT] = ["#ffffff47", "#050508", "#a3a8ae"];
const [BLUE, RED] = ["#8fb2ff", "#ff9a6a"];
const [NAME, STORY] = ["#f3f4f5", "#c3c8ce"];
// The axes come in at the end of the way of the sources.
const [SEEN_FROM, SEEN_AT] = [0.78, 0.98];

/** The values of an axis: every step between its ends. */
const stepsOf = (low: number, high: number, step: number): number[] =>
  Array.from({ length: Math.floor(high / step) - Math.ceil(low / step) + 1 }, (_, i) => (Math.ceil(low / step) + i) * step);

/** The axes of the chart and the names of its branches, on a canvas over the sky. */
export class SortedChart {
  readonly #canvas = make("canvas");
  readonly #sky: HTMLCanvasElement;

  constructor(sky: HTMLCanvasElement) {
    this.#sky = sky;
    this.#canvas.id = "sorted";
    this.#canvas.ariaHidden = "true";
    sky.after(this.#canvas);
  }

  /** `part` tells how far the sources are, from 0, on the sky, to 1, in the chart. */
  draw(view: View, chart: Chart, part: number): void {
    const [canvas, { width, height }] = [this.#canvas, this.#sky];
    canvas.hidden = part === 0;
    if (canvas.hidden) return;
    if (canvas.width !== width || canvas.height !== height) [canvas.width, canvas.height] = [width, height];
    const pen = canvas.getContext("2d")!;
    const ratio = width / view.width;
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    pen.clearRect(0, 0, view.width, view.height);
    pen.globalAlpha = Math.max(0, Math.min(1, (part - SEEN_FROM) / (SEEN_AT - SEEN_FROM)));
    if (pen.globalAlpha > 0) drawAxes(pen, view, chart);
  }
}

function drawAxes(pen: CanvasRenderingContext2D, view: View, { bounds, branches }: Chart): void {
  const { bluest, reddest, brightest, faintest } = bounds;
  const { left, top, right, bottom } = frameOf(view);
  const across = (color: number): number => left + ((color - bluest) / (reddest - bluest)) * (right - left);
  const down = (magnitude: number): number => top + ((magnitude - brightest) / (faintest - brightest)) * (bottom - top);
  const narrow = isNarrow(view);

  pen.lineJoin = "round";
  const write = (text: string, x: number, y: number, color: string, align: CanvasTextAlign = "left", weight = 400): void => {
    pen.font = `${weight} ${narrow ? 12 : 13}px system-ui, sans-serif`;
    pen.textAlign = align;
    pen.textBaseline = "middle";
    pen.lineWidth = 4;
    pen.strokeStyle = NIGHT;
    pen.strokeText(text, x, y);
    pen.fillStyle = color;
    pen.fillText(text, x, y);
  };

  pen.lineWidth = 1;
  pen.strokeStyle = LINE;
  pen.stroke(new Path2D(`M${left} ${top}V${bottom}H${right}`));
  for (const magnitude of stepsOf(brightest, faintest, faintest - brightest > 12 ? 4 : 2)) write(String(magnitude), left - 10, down(magnitude), TEXT, "right");
  for (const color of stepsOf(bluest, reddest, reddest - bluest > 4 ? 1 : 0.5)) write(color.toFixed(1).replace("-", "−"), across(color), bottom + 14, TEXT, "center");
  write("Magnitude G", narrow ? 8 : left - 60, top - 24, TEXT);
  write("Hotter, bluer", left, bottom + 38, BLUE);
  write("Colour BP − RP", (left + right) / 2, bottom + 38, TEXT, "center");
  write("Cooler, redder", right, bottom + 38, RED, "right");
  for (const { name, story, color, magnitude } of branches) {
    write(name, across(color), down(magnitude), NAME, "left", 600);
    if (!narrow) write(story, across(color), down(magnitude) + 19, STORY);
  }
}
