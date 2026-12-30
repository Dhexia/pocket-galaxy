import { pixelAt, type Vector } from "./healpix.ts";
import { TILE_DEPTH } from "./tiles.ts";

/** What the screen shows. The angles are galactic, in radians, and the scale is in pixels per radian. */
export interface View {
  readonly width: number;
  readonly height: number;
  readonly longitude: number;
  readonly latitude: number;
  readonly scale: number;
}

// From equatorial to galactic axes: Hipparcos catalogue, volume 1, section 1.5.3.
const GALACTIC = [
  [-0.0548755604162154, -0.873437090234885, -0.4838350155487132],
  [0.4941094278755837, -0.4448296299600112, 0.7469822444972189],
  [-0.8676661490190047, -0.1980763734312015, 0.4559837761750669],
] as const;

// The projection is Hammer's: an oval that keeps areas, so it keeps densities, and does not distort
// its centre. In radians, the oval is 4 * sqrt(2) wide and half as high.
const OVAL_WIDTH = 4 * Math.SQRT2;
const MARGIN = 0.94;
// Half a second of arc in a pixel of the screen.
const MAX_SCALE = 400_000;

const clamp = (value: number, low: number, high: number): number =>
  Math.max(low, Math.min(high, value));

/** The scale where the whole sky fits in the screen. */
export const fitScale = (width: number, height: number): number =>
  (MARGIN * Math.min(width, 2 * height)) / OVAL_WIDTH;

export const wholeSky = (width: number, height: number): View => ({
  width,
  height,
  longitude: 0,
  latitude: 0,
  scale: fitScale(width, height),
});

/** The same place in a screen of another size, at as many times the scale of the whole sky. */
export const resized = (view: View, width: number, height: number): View => ({
  ...view,
  width,
  height,
  scale: (view.scale / fitScale(view.width, view.height)) * fitScale(width, height),
});

export const zoomed = (view: View, factor: number): View => ({
  ...view,
  scale: clamp(view.scale * factor, fitScale(view.width, view.height), MAX_SCALE),
});

function galacticAngles([x, y, z]: Vector): [longitude: number, latitude: number] {
  const [a, b, c] = GALACTIC.map((row) => row[0] * x + row[1] * y + row[2] * z);
  return [Math.atan2(b, a), Math.atan2(c, Math.hypot(a, b))];
}

export function lookAt(view: View, target: Vector): View {
  const [longitude, latitude] = galacticAngles(target);
  return { ...view, longitude, latitude };
}

/** Rows: towards the centre of the view, towards its left, and towards its top. */
export function axesOf({ longitude, latitude }: View): [Vector, Vector, Vector] {
  const [c, s] = [Math.cos(longitude), Math.sin(longitude)];
  const [C, S] = [Math.cos(latitude), Math.sin(latitude)];
  const turn = ([a, b, c]: Vector): Vector => {
    const at = (i: 0 | 1 | 2): number => a * GALACTIC[0][i] + b * GALACTIC[1][i] + c * GALACTIC[2][i];
    return [at(0), at(1), at(2)];
  };
  return [turn([C * c, C * s, S]), turn([-s, c, 0]), turn([-S * c, -S * s, C])];
}

/** The direction drawn at a place of the screen, or null outside the sky. */
export function directionAt(view: View, x: number, y: number): Vector | null {
  const left = (view.width / 2 - x) / view.scale;
  const up = (view.height / 2 - y) / view.scale;
  const square = 1 - left ** 2 / 16 - up ** 2 / 4;
  if (square < 0.5) return null;
  const z = Math.sqrt(square);
  const [cosine, sine] = [2 * square - 1, (z * left) / 2];
  const flat = Math.max(Math.hypot(cosine, sine), 1e-12);
  const seen = [(cosine ** 2 - sine ** 2) / flat, (2 * cosine * sine) / flat, z * up] as const;
  const [ahead, east, north] = axesOf(view);
  const at = (i: 0 | 1 | 2): number => seen[0] * ahead[i] + seen[1] * east[i] + seen[2] * north[i];
  return [at(0), at(1), at(2)];
}

export function placeOf(view: View, target: Vector): [x: number, y: number] {
  const [a, b, c] = axesOf(view).map((axis) => axis.reduce((sum, v, i) => sum + v * target[i], 0));
  const flat = Math.hypot(a, b);
  const half = Math.atan2(b, a) / 2;
  const z = Math.sqrt((1 + flat * Math.cos(half)) / 2);
  const left = (2 * flat * Math.sin(half)) / z;
  return [view.width / 2 - left * view.scale, view.height / 2 - (c / z) * view.scale];
}

/** Turns the sky so that a direction comes to a place of the screen, with the galactic north up. */
export function hold(view: View, held: Vector, x: number, y: number): View {
  const [longitude, latitude] = galacticAngles(held);
  let next = view;
  // Moving the centre also bends the projection a little: each pass removes most of what is left.
  for (let pass = 0; pass < 6; pass++) {
    const under = directionAt(next, x, y);
    if (!under) break;
    const [l, b] = galacticAngles(under);
    const turn = Math.atan2(Math.sin(longitude - l), Math.cos(longitude - l));
    next = {
      ...next,
      longitude: next.longitude + turn,
      latitude: clamp(next.latitude + latitude - b, -Math.PI / 2, Math.PI / 2),
    };
  }
  return next;
}

/** A way from one view to another. Its length grows with what the eye has to follow. */
export interface Way {
  readonly length: number;
  /** The view at a part of the way, from 0 to 1. */
  at(part: number): View;
}

// How much a way prefers to step back rather than to move from close by.
const STEP_BACK = 1.3;

/**
 * Steps back, moves, then comes closer, so that the sky never rushes by.
 * J. J. van Wijk and W. A. A. Nuij, Smooth and efficient zooming and panning, 2003.
 */
export function wayBetween(from: View, to: View): Way {
  const turn = Math.atan2(Math.sin(to.longitude - from.longitude), Math.cos(to.longitude - from.longitude));
  const rise = to.latitude - from.latitude;
  const far = Math.hypot(turn * Math.cos((from.latitude + to.latitude) / 2), rise);
  // Radians of sky across the screen, at both ends.
  const [start, end] = [from.width / from.scale, to.width / to.scale];
  const between = (part: number, across: number): View => ({
    ...to,
    // The way back would show more than the whole sky.
    scale: Math.max(to.width / across, fitScale(to.width, to.height)),
    longitude: from.longitude + turn * part,
    latitude: from.latitude + rise * part,
  });
  if (far < 1e-6) {
    const length = Math.abs(Math.log(end / start)) / STEP_BACK;
    return { length, at: (part) => (part === 1 ? to : between(part, start * (end / start) ** part)) };
  }
  const bend = (across: number, sign: 1 | -1): number =>
    -Math.asinh((end ** 2 - start ** 2 + sign * STEP_BACK ** 4 * far ** 2) / (2 * across * STEP_BACK ** 2 * far));
  const [first, last] = [bend(start, 1), bend(end, -1)];
  return {
    length: (last - first) / STEP_BACK,
    at: (part) => {
      if (part === 1) return to;
      const now = first + (last - first) * part;
      const moved = (start / STEP_BACK ** 2) * (Math.cosh(first) * Math.tanh(now) - Math.sinh(first));
      return between(moved / far, (start * Math.cosh(first)) / Math.cosh(now));
    },
  };
}

/** Side of a pixel, or of a tile when given its own level, in pixels of the screen. */
export const pixelSize = (view: View, level: number): number =>
  view.scale * Math.sqrt(Math.PI / 3) * 2 ** -level;

// Room for the 192 tiles of level 8 that cover the whole sky.
const MAX_TILES = 200;

/** The finest level that the screen can show, and that few enough tiles can fill. */
export function levelFor(view: View, ratio: number, levels: readonly number[]): number {
  const suits = (level: number): boolean => {
    const tile = pixelSize(view, level - TILE_DEPTH);
    const needed = (view.width / tile + 1.5) * (view.height / tile + 1.5);
    const all = 12 * 4 ** (level - TILE_DEPTH);
    return pixelSize(view, level) * ratio >= 1 && Math.min(needed, all) <= MAX_TILES;
  };
  return levels.findLast(suits) ?? levels[0];
}

/** The tiles of a level that touch the screen, starting from its centre. */
export function tilesInView(view: View, level: number): number[] {
  const step = Math.max(8, pixelSize(view, level - TILE_DEPTH) / 5);
  const [columns, rows] = [Math.ceil(view.width / step), Math.ceil(view.height / step)];
  const nearest = new Map<number, number>();
  for (let i = 0; i <= columns; i++) {
    for (let j = 0; j <= rows; j++) {
      const [x, y] = [(i / columns) * view.width, (j / rows) * view.height];
      const found = directionAt(view, x, y);
      if (!found) continue;
      const tile = pixelAt(level - TILE_DEPTH, found);
      const distance = Math.hypot(x - view.width / 2, y - view.height / 2);
      if (distance < (nearest.get(tile) ?? Infinity)) nearest.set(tile, distance);
    }
  }
  return [...nearest].sort((a, b) => a[1] - b[1]).map(([tile]) => tile);
}
