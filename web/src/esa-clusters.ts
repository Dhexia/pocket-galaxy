// Two clusters to visit, and what the chart of their stars says.
import { direction, type Vector } from "./healpix.ts";
import type { Chart } from "./sorted.ts";

export interface Cluster {
  readonly target: Vector;
  /** Of the part to read, in radians. */
  readonly radius: number;
  readonly chart: Chart;
  readonly story: string;
}

const radians = (degrees: number): number => (degrees * Math.PI) / 180;

export const OMEGA_CENTAURI: Cluster = {
  target: direction(201.697, -47.48),
  radius: radians(0.11),
  chart: {
    bounds: { bluest: -0.5, reddest: 2.5, brightest: 10.5, faintest: 20.5 },
    branches: [
      { name: "Red giants", story: "swollen and cool, near their end", color: 1.62, magnitude: 12.1 },
      { name: "Horizontal branch", story: "past the giant stage, they burn helium", color: -0.12, magnitude: 14.1 },
      { name: "The way out", story: "no hydrogen left in the core: they start to swell", color: 1.42, magnitude: 16.3 },
      { name: "Main sequence", story: "still burning hydrogen, like the Sun", color: 1.42, magnitude: 18.9 },
    ],
  },
  story: "All these stars are at the same distance, so the brighter one looks, the brighter it is. Sorted, they draw how a star grows old.",
};

export const PLEIADES: Cluster = {
  target: direction(56.75, 24.15),
  radius: radians(0.45),
  chart: { bounds: { bluest: -0.5, reddest: 4.5, brightest: 2, faintest: 21 }, branches: [] },
  story: "The Pleiades are all at the same distance, so they draw one line, from the bright blue stars down to the faint red ones. The crowd below that line lies far behind them.",
};

/** What the chart of any other part of the sky says. */
export const ELSEWHERE = "Colour goes from left to right, brightness from top to bottom. Stars at the same distance draw a clear line. The others are scattered.";
