import type { Vector } from "./healpix.ts";
import type { SkyMap } from "./map.ts";
import { directionAt, hold, zoomed } from "./view.ts";

type Place = readonly [x: number, y: number];

const CLICK = 5;
const STEP = 80;
const MOVES: Readonly<Record<string, Place>> = {
  ArrowLeft: [STEP, 0],
  ArrowRight: [-STEP, 0],
  ArrowUp: [0, STEP],
  ArrowDown: [0, -STEP],
};

/** Drag, wheel, pinch, keyboard and click. The place under the pointer stays under it. */
export function listen(canvas: HTMLCanvasElement, map: SkyMap, onClick: (x: number, y: number) => void): void {
  const pointers = new Map<number, Place>();
  let held: Vector | null = null;
  let spread = 0;
  let travelled = 0;

  const middle = (): Place => {
    const places = [...pointers.values()];
    const sum = (i: 0 | 1): number => places.reduce((total, place) => total + place[i], 0);
    return [sum(0) / places.length, sum(1) / places.length];
  };
  const gap = (): number => {
    const [a, b] = [...pointers.values()];
    return b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0;
  };
  const grab = (): void => {
    held = pointers.size > 0 ? directionAt(map.view, ...middle()) : null;
    spread = gap();
  };
  const at = (event: MouseEvent): Place => [event.offsetX, event.offsetY];

  canvas.addEventListener("pointerdown", (event) => {
    canvas.setPointerCapture(event.pointerId);
    if (pointers.size === 0) travelled = 0;
    pointers.set(event.pointerId, at(event));
    map.show(map.view);
    grab();
  });
  canvas.addEventListener("pointermove", (event) => {
    const before = pointers.get(event.pointerId);
    if (!before) return;
    const now = at(event);
    travelled += Math.hypot(now[0] - before[0], now[1] - before[1]);
    pointers.set(event.pointerId, now);
    const factor = spread > 0 ? gap() / spread : 1;
    spread = gap();
    const view = zoomed(map.view, factor);
    map.show(held ? hold(view, held, ...middle()) : view);
  });
  for (const name of ["pointerup", "pointercancel"] as const) {
    canvas.addEventListener(name, (event) => {
      if (!pointers.delete(event.pointerId)) return;
      grab();
      if (name === "pointerup" && pointers.size === 0 && travelled < CLICK) onClick(...at(event));
    });
  }

  canvas.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      // A pinch on a trackpad arrives as a wheel with the control key, in smaller steps.
      const speed = event.ctrlKey ? 0.012 : 0.0025;
      const turn = event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1);
      const view = zoomed(map.view, Math.exp(-Math.max(-120, Math.min(120, turn)) * speed));
      const under = directionAt(map.view, ...at(event));
      map.show(under ? hold(view, under, ...at(event)) : view);
    },
    { passive: false },
  );

  canvas.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { width, height } = map.view;
    const move = MOVES[event.key];
    if (move) {
      const centre = directionAt(map.view, width / 2, height / 2);
      if (centre) map.fly(hold(map.view, centre, width / 2 + move[0], height / 2 + move[1]), 200);
    } else if (event.key === "+" || event.key === "=") map.zoom(1.6);
    else if (event.key === "-") map.zoom(1 / 1.6);
    else if (event.key === "0") map.flyHome();
    else if (event.key === "Enter") onClick(width / 2, height / 2);
    else return;
    event.preventDefault();
  });
}
