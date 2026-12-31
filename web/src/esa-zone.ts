// The part of the sky to read for a view.
import { inDisc, type Disc } from "./healpix.ts";
import { axesOf, fitScale, type View } from "./view.ts";

// In halves of the diagonal of the screen. A read goes just beyond its corners, and is kept while it holds most of it.
const [READ, KEPT] = [1.04, 0.7];

const halfDiagonal = ({ width, height }: View): number => Math.hypot(width, height) / 2;

export const zoneOf = (view: View): Disc => ({ centre: axesOf(view)[0], radius: (READ * halfDiagonal(view)) / view.scale });

/** Whether a disc still holds most of the screen. */
export const covers = ({ centre, radius }: Disc, view: View): boolean =>
  inDisc({ centre, radius: radius - (KEPT * halfDiagonal(view)) / view.scale }, axesOf(view)[0]);

/** How close to come for a zone of this radius, in times the scale of the whole sky. */
export const zoomOn = (radius: number, view: View): number =>
  (READ * halfDiagonal(view)) / radius / fitScale(view.width, view.height);
