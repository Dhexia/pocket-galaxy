/** An element that index.html holds. */
export const element = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

export function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  made.className = className;
  made.textContent = text;
  return made;
}

/** A value of an axis, and its place from 0 to 1. */
export type Tick = readonly [text: string, at: number];

export function drawAxis(axis: Element, ticks: readonly Tick[]): void {
  axis.replaceChildren(...ticks.map(([text, at]) => {
    const tick = make("span", at === 0 ? "start" : at === 1 ? "end" : "", text);
    tick.style.left = `${100 * at}%`;
    return tick;
  }));
}
