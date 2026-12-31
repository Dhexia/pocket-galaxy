// The projection of the 3D view. space.vert.glsl holds the same computation, for the graphics card.
import type { Place } from "./gestures.ts";
import type { Vector } from "./healpix.ts";
import { axesOf, type View } from "./view.ts";

/** Where the visitor stands: the Sun is ahead, in a galactic direction. */
export interface Stand {
  /** Parsecs from the Sun. */
  readonly far: number;
  /** In degrees. */
  readonly longitude: number;
  readonly latitude: number;
}

/** What the visitor sees from there. */
export interface Eye {
  readonly far: number;
  /** The direction of the Sun, and the pixels of the screen for a radian at its centre. */
  readonly view: View;
}

// Of the shorter side of the screen: a field of 58 degrees.
const FOCAL = 0.9;
// In parsecs. Closer than that, a source would fly through the visitor.
export const CLOSEST = 1;

export function eyeOf({ far, longitude, latitude }: Stand, width: number, height: number): Eye {
  const [degree, scale] = [Math.PI / 180, FOCAL * Math.min(width, height)];
  return { far, view: { width, height, scale, longitude: longitude * degree, latitude: latitude * degree } };
}

/** Where a place around the Sun is on the screen, or null behind the visitor. Its axes are equatorial, in parsecs. */
export function placeFrom({ far, view }: Eye, at: Vector): Place | null {
  const [ahead, left, up] = axesOf(view).map((axis) => axis.reduce((sum, part, i) => sum + part * at[i], 0));
  const deep = far + ahead;
  if (deep < CLOSEST) return null;
  return [view.width / 2 - (view.scale * left) / deep, view.height / 2 - (view.scale * up) / deep];
}
