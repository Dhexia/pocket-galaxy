// What gives a scale to the 3D view: a few places that people know, and rings around the Sun.
import { direction, type Vector } from "./healpix.ts";
import { labelAt, type Label } from "./names.ts";
import { placeFrom, type Eye } from "./space-camera.ts";
import { axesOf } from "./view.ts";

interface Mark {
  readonly name: string;
  /** Parsecs from the Sun, in equatorial coordinates. */
  readonly at: Vector;
  /** How far the visitor has to be to see this name, in parsecs. */
  readonly from: number;
  readonly to: number;
}

/** The radius of each ring, in parsecs. */
export const RINGS = [100, 1000, 5000];

// Towards the centre of the Galaxy, and towards its rotation.
const [AHEAD, LEFT] = axesOf({ width: 0, height: 0, scale: 0, longitude: 0, latitude: 0 });

const along = ([x, y, z]: Vector, far: number): Vector => [far * x, far * y, far * z];

/** The points of a ring, in the plane of the Galaxy. */
export const ringAround = (radius: number, points: number): Vector[] =>
  Array.from({ length: points }, (_, point) => {
    const angle = (2 * Math.PI * point) / points;
    const [ahead, left] = [along(AHEAD, radius * Math.cos(angle)), along(LEFT, radius * Math.sin(angle))];
    return [ahead[0] + left[0], ahead[1] + left[1], ahead[2] + left[2]];
  });

/** A name shows while its place is neither out of the screen nor lost in the light of the Sun's neighbours. */
const markAt = (name: string, towards: Vector, far: number): Mark =>
  ({ name, at: along(towards, far), from: 0.6 * far, to: 14 * far });

// From the most important name to the least. Positions: SIMBAD. Distances: Gaia DR4, and for the centre
// of the Galaxy GRAVITY Collaboration (2019), arXiv 1904.05721.
const MARKS: readonly Mark[] = [
  { name: "Sun", at: [0, 0, 0], from: 0, to: Infinity },
  { ...markAt("Galactic centre", direction(266.417, -29.008), 8178), from: 2500, to: Infinity },
  markAt("Pleiades", direction(56.601, 24.114), 135),
  markAt("Gaia BH1", direction(262.171, -0.581), 473),
  markAt("Gaia BH3", direction(294.828, 14.931), 586),
  markAt("Gaia BH2", direction(207.57, -59.239), 1180),
  ...RINGS.map((radius) => markAt(radius < 1000 ? `${radius} pc` : `${radius / 1000} kpc`, along(LEFT, -1), radius)),
];

/** The names on the screen, and never one over another. */
export function nameMarks(eye: Eye): Label[] {
  const labels: Label[] = [];
  for (const { name, at, from, to } of MARKS) {
    const place = eye.far >= from && eye.far <= to ? placeFrom(eye, at) : null;
    const label = place && labelAt(name, place, eye.view, labels);
    if (label) labels.push(label);
  }
  return labels;
}
