import { expect, type Locator, type Page } from "@playwright/test";

type View = "Journey" | "Known distances" | "3D";

// What the class of the page says of the view on the screen.
const SHOWN: Readonly<Record<View, RegExp>> = {
  Journey: /^(?!.*(science|space))/, "Known distances": /science/, "3D": /space/,
};

/** The map, as a visitor uses it. */
export class MapPage {
  readonly page: Page;
  readonly sky: Locator;
  readonly slider: Locator;
  /** The setting on the screen, and what the last click found. */
  readonly value: Locator;
  readonly found: Locator;
  /** Of the stars, on the map. */
  readonly names: Locator;

  constructor(page: Page) {
    this.page = page;
    this.sky = page.locator("#sky");
    this.slider = page.getByRole("slider");
    this.value = page.locator("#value");
    this.found = page.locator("#found");
    this.names = page.locator("#labels .star:visible");
  }

  async open(): Promise<void> {
    await this.page.goto("/");
    await this.isReady();
  }

  /** Waits for the first image of the sky. */
  async isReady(): Promise<void> {
    await expect(this.page.locator("body")).toHaveClass(/ready/);
  }

  tab(view: View): Locator {
    return this.page.getByRole("button", { name: view, exact: true });
  }

  /** Changes the view, and waits until it is alone on the screen. */
  async show(view: View): Promise<void> {
    await this.tab(view).click();
    await expect(this.page.locator("body")).toHaveClass(SHOWN[view]);
    await this.page.waitForFunction(() => document.getAnimations().length === 0);
  }

  /** The button of a place, in their list. */
  place(name: string): Locator {
    return this.page.locator("#places").getByRole("button", { name });
  }

  /** Flies to a place of the list. */
  async visit(place: string): Promise<void> {
    await this.place(place).click();
    await this.arriveAt(place);
  }

  /** Waits until a place is at the centre of the screen. */
  async arriveAt(place: string): Promise<void> {
    const label = this.page.locator("#labels span", { hasText: place });
    const { width, height } = await this.size();
    await expect.poll(async () => {
      const [x, y] = await this.#placeOf(label);
      return Math.hypot(x - width / 2, y - height / 2);
    }).toBeLessThan(1);
  }

  async #placeOf(label: Locator): Promise<number[]> {
    return (await label.getAttribute("style"))!.match(/-?[\d.]+(?=px)/g)!.map(Number);
  }

  /** Clicks where its name says that a star is. */
  async clickStar(name: string): Promise<void> {
    // The names move with the next image.
    await this.page.evaluate(() => new Promise(requestAnimationFrame));
    const [x, y] = await this.#placeOf(this.names.getByText(name, { exact: true }));
    await this.clickSky(x, y);
  }

  /** Of the map, without the panel. */
  async size(): Promise<{ width: number; height: number }> {
    return (await this.sky.boundingBox())!;
  }

  /** The middle of the map, from the corner of the page. */
  async middle(): Promise<[x: number, y: number]> {
    const { x, y, width, height } = (await this.sky.boundingBox())!;
    return [x + width / 2, y + height / 2];
  }

  async slideTo(layer: number): Promise<void> {
    await this.slider.fill(String(layer));
  }

  /** The middle of a bar of the chart, which is also the slider. */
  async bar(step: number, steps: number): Promise<[x: number, y: number]> {
    const { x, y, width, height } = (await this.slider.boundingBox())!;
    return [x + ((step + 0.5) * width) / steps, y + height / 2];
  }

  /** What the panel says under a name, for the last click. */
  fact(name: string): Locator {
    return this.found.locator("dl div", { hasText: name }).locator("dd");
  }

  async clickSky(x: number, y: number): Promise<void> {
    await this.sky.click({ position: { x, y } });
  }

  async wheel(turns: number, delta: number): Promise<void> {
    for (let i = 0; i < turns; i++) {
      await this.page.mouse.wheel(0, delta);
      await this.page.waitForTimeout(20);
    }
  }

  async drag(x: number, y: number, steps: number): Promise<void> {
    const [left, top] = await this.middle();
    await this.page.mouse.move(left, top);
    await this.page.mouse.down();
    for (let i = 1; i <= steps; i++) {
      await this.page.mouse.move(left + (x * i) / steps, top + (y * i) / steps);
      await this.page.waitForTimeout(12);
    }
    await this.page.mouse.up();
  }
}
