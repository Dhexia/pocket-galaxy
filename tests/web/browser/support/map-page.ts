import { expect, type Locator, type Page } from "@playwright/test";

/** The map, as a visitor uses it. */
export class MapPage {
  readonly page: Page;
  readonly sky: Locator;
  readonly slider: Locator;
  readonly card: Locator;

  constructor(page: Page) {
    this.page = page;
    this.sky = page.locator("#sky");
    this.slider = page.getByRole("slider");
    this.card = page.locator("#card");
  }

  async open(): Promise<void> {
    await this.page.goto("/");
    await this.isReady();
  }

  /** Waits for the first image of the sky. */
  async isReady(): Promise<void> {
    await expect(this.page.locator("body")).toHaveClass(/ready/);
  }

  /** Flies to a place of the list. */
  async visit(place: string): Promise<void> {
    await this.page.getByRole("button", { name: place }).click();
    await this.arriveAt(place);
  }

  /** Waits until a place is at the centre of the screen. */
  async arriveAt(place: string): Promise<void> {
    const label = this.page.locator("#labels span", { hasText: place });
    const { width, height } = this.page.viewportSize()!;
    const centre = `translate\\(${width / 2}(\\.\\d+)?px, ${height / 2}(\\.\\d+)?px\\)`;
    await expect(label).toHaveAttribute("style", new RegExp(centre));
  }

  async slideTo(layer: number): Promise<void> {
    await this.slider.fill(String(layer));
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
    const { width, height } = this.page.viewportSize()!;
    await this.page.mouse.move(width / 2, height / 2);
    await this.page.mouse.down();
    for (let i = 1; i <= steps; i++) {
      await this.page.mouse.move(width / 2 + (x * i) / steps, height / 2 + (y * i) / steps);
      await this.page.waitForTimeout(12);
    }
    await this.page.mouse.up();
  }
}
