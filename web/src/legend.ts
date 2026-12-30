// The colour scale of the science view, and the colours that are not on it.
import { drawAxis, element, make } from "./dom.ts";
import { ASIDE, LIMIT_RANGE, RAMP } from "./limits.ts";

const ASIDE_TEXTS = {
  below: "Below one half from the first slice",
  never: "Never below one half",
  none: "Too few sources",
} as const;

const [LOW, HIGH] = LIMIT_RANGE;
const placeOf = (limit: number): number => (limit - LOW) / (HIGH - LOW);

export function drawLegend(): void {
  element("ramp").style.background = `linear-gradient(90deg, ${RAMP.join(", ")})`;
  drawAxis(element("limit-ticks"), [14, 15, 16, 17, 18].map((limit, i) => [i === 0 ? `G = ${limit}` : String(limit), placeOf(limit)]));
  drawAxis(element("share-ticks"), [0, 25, 50, 75, 100].map((share) => [`${share}%`, share / 100]));
  for (const name of ["below", "never", "none"] as const) {
    const [item, key] = [make("li"), make("i")];
    key.style.background = ASIDE[name];
    item.append(key, ASIDE_TEXTS[name]);
    // The share up to a magnitude always has a place on the scale.
    if (name !== "none") item.dataset.quantity = "limit";
    element("asides").append(item);
  }
}

/** Shows where the pixel of the last click is on the scale: its limit or its share, or null without one. */
export function markLegend(quantity: "limit" | "share", value: number | null): void {
  const mark = element("ramp-mark");
  mark.hidden = value === null || !Number.isFinite(value);
  if (mark.hidden) return;
  const at = quantity === "limit" ? placeOf(value!) : value!;
  mark.style.left = `${100 * Math.max(0, Math.min(1, at))}%`;
}
