// Names on the map, next to what they name.
import { make } from "./dom.ts";
import type { Place } from "./gestures.ts";
import type { Named } from "./landmarks.ts";
import { fitScale, placeOf, type View } from "./view.ts";

/** Of the map, in pixels. */
interface Size {
  readonly width: number;
  readonly height: number;
}

/** Room taken on the screen by a line of text. */
export interface Room {
  readonly left: number;
  readonly y: number;
  readonly width: number;
}

export interface Label extends Room {
  readonly name: string;
  /** The place that has this name. The text goes to its right, or to its left near the edge of the screen. */
  readonly x: number;
  readonly turned: boolean;
}

const MOST = 36;
// Of a letter and of a line, in pixels, with some air around.
const [LETTER, LINE, AIR] = [7.2, 20, 18];

export const roomOf = (text: string, left: number, y: number): Room => ({ left, y, width: text.length * LETTER + AIR });

const covers = (one: Room, other: Room): boolean =>
  one.left < other.left + other.width && other.left < one.left + one.width && Math.abs(one.y - other.y) < LINE;

/** The nearest free room, two lines above or below at most. */
export function freeRoom(room: Room, taken: readonly Room[]): Room | null {
  for (const lines of [0, 1, -1, 2, -2]) {
    const moved = { ...room, y: room.y + lines * LINE };
    if (!taken.some((other) => covers(moved, other))) return moved;
  }
  return null;
}

/** A name next to its place, or null out of the screen and where it would cover another one. */
export function labelAt(name: string, [x, y]: Place, { width, height }: Size, taken: readonly Room[]): Label | null {
  if (x < 0 || y < 0 || x > width || y > height) return null;
  const room = roomOf(name, x, y);
  const turned = x + room.width > width;
  const label = { ...room, left: turned ? x - room.width : x, name, x, turned };
  return taken.some((other) => covers(label, other)) ? null : label;
}

/** The magnitude from which a star has no name yet. The whole sky has none, then each doubling of the scale brings fainter stars. */
export function namedUpTo(view: View): number {
  const zoom = Math.log2(view.scale / fitScale(view.width, view.height));
  return zoom < 0.4 ? -Infinity : 2 + 1.6 * zoom;
}

/** Where the names go: the brightest stars first, and never one name over another. */
export function placeNames(
  view: View, names: readonly Named[], shown: { readonly layer: number; readonly faintest: number }, taken: readonly Room[],
): Label[] {
  const faintest = Math.min(shown.faintest, namedUpTo(view));
  const labels: Label[] = [];
  for (const { name, at, magnitude, layer } of names) {
    if (labels.length === MOST || magnitude >= faintest) break;
    if (layer > shown.layer) continue;
    const label = labelAt(name, placeOf(view, at), view, [...taken, ...labels]);
    if (label) labels.push(label);
  }
  return labels;
}

/** Keeps the same few elements from one frame to the next. */
export class NameLabels {
  readonly #elements = Array.from({ length: MOST }, () => make("span"));

  constructor(root: HTMLElement) {
    root.append(...this.#elements);
  }

  draw(labels: readonly Label[]): void {
    this.#elements.forEach((element, i) => {
      element.hidden = i >= labels.length;
      if (element.hidden) return;
      const { name, x, y, turned } = labels[i];
      if (element.textContent !== name) element.textContent = name;
      element.className = turned ? "star turned" : "star";
      element.style.transform = `translate(${x}px, ${y}px)${turned ? " translateX(-100%)" : ""}`;
    });
  }
}
