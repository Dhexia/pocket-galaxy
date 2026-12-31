import type { Locator, Page } from "@playwright/test";

const COLUMNS = 32;
const ROWS = 18;

/** Light of each block of the screen, from 0 to 765, in one frame. */
export type Frame = readonly number[];

/** Keeps each drawing readable after its frame. To call before the page opens. */
export async function keepDrawings(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext as (kind: string, options?: object) => unknown;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, options?: object) {
      return getContext.call(this, kind, kind === "webgl2" ? { ...options, preserveDrawingBuffer: true } : options);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
}

/** Red, green and blue of the sky at some places of the screen, from 0 to 255, in one image. Needs keepDrawings. */
export async function colorsAt(page: Page, places: readonly (readonly [x: number, y: number])[]): Promise<number[][]> {
  return page.evaluate(
    (all) => all.map(([left, top]) => {
      const context = document.createElement("canvas").getContext("2d")!;
      context.drawImage(document.getElementById("sky") as HTMLCanvasElement, -left, -top);
      return Array.from(context.getImageData(0, 0, 1, 1).data.slice(0, 3));
    }),
    places,
  );
}

/** The same at one place. */
export async function colorAt(page: Page, x: number, y: number): Promise<number[]> {
  return (await colorsAt(page, [[x, y]]))[0];
}

/** Reads the light of the screen at every frame, for as long as an action lasts. */
export async function recordLight(page: Page, action: () => Promise<void>): Promise<Frame[]> {
  const recorder = await page.evaluateHandle(
    ([columns, rows]) => {
      const sky = document.getElementById("sky") as HTMLCanvasElement;
      const small = Object.assign(document.createElement("canvas"), { width: columns, height: rows });
      const context = small.getContext("2d", { willReadFrequently: true })!;
      const state = { on: true, frames: [] as number[][] };
      const read = (): void => {
        context.drawImage(sky, 0, 0, columns, rows);
        const { data } = context.getImageData(0, 0, columns, rows);
        state.frames.push(Array.from({ length: columns * rows }, (_, i) => data[4 * i] + data[4 * i + 1] + data[4 * i + 2]));
        if (state.on) requestAnimationFrame(read);
      };
      requestAnimationFrame(read);
      return state;
    },
    [COLUMNS, ROWS] as const,
  );
  await action();
  return recorder.evaluate((state) => {
    state.on = false;
    return state.frames;
  });
}

/** The places of the top of an element, at every frame, for as long as an action lasts. */
export async function recordTops(element: Locator, action: () => Promise<void>): Promise<number[]> {
  const recorder = await element.evaluateHandle((node) => {
    const state = { on: true, tops: new Set<number>() };
    const read = (): void => {
      state.tops.add(node.getBoundingClientRect().y);
      if (state.on) requestAnimationFrame(read);
    };
    read();
    return state;
  });
  await action();
  return recorder.evaluate((state) => {
    state.on = false;
    return [...state.tops];
  });
}

/** How many times the light of the whole screen turns back, by more than the eye forgives: a flicker. */
export function turnsOf(frames: readonly Frame[]): number {
  const lights = frames.map((frame) => frame.reduce((sum, light) => sum + light, 0) / frame.length);
  let [turns, way, edge] = [0, 0, lights[0]];
  for (const light of lights) {
    // From the last extreme, a small step back is not a turn.
    if (way * (light - edge) >= 0) edge = light;
    else if (Math.abs(light - edge) > 0.01 * edge) [turns, way, edge] = [turns + 1, -way, light];
    if (way === 0) way = Math.sign(light - lights[0]);
  }
  return turns;
}

/** Among the blocks lit at both ends of a recording, the share of their light that the darkest moment keeps. */
export function darkestMoment(frames: readonly Frame[], lit: number): { blocks: number; kept: number } {
  const [first, last] = [frames[0], frames.at(-1)!];
  const shares = first.flatMap((light, block) => {
    const normal = Math.min(light, last[block]);
    return normal < lit ? [] : [Math.min(...frames.map((frame) => frame[block])) / normal];
  });
  return { blocks: shares.length, kept: Math.min(...shares) };
}

/** Times between two frames, in milliseconds and in increasing order, for as long as an action lasts. */
export async function recordGaps(page: Page, action: () => Promise<void>): Promise<number[]> {
  const recorder = await page.evaluateHandle(() => {
    const state = { on: true, last: 0, gaps: [] as number[] };
    const tick = (now: number): void => {
      if (state.last > 0) state.gaps.push(now - state.last);
      state.last = now;
      if (state.on) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    return state;
  });
  await action();
  const gaps = await recorder.evaluate((state) => {
    state.on = false;
    return state.gaps;
  });
  return gaps.sort((a, b) => a - b);
}
