// The part of the panel that offers every source of the screen, then sorts them.
import { about, count } from "./describe.ts";
import { element } from "./dom.ts";
import { ELSEWHERE, OMEGA_CENTAURI, PLEIADES, type Cluster } from "./esa-clusters.ts";
import { filesOf, regionsOf, type Region, type RegionSizes } from "./esa-files.ts";
import sizesFile from "./esa-files.json?url";
import { readEsa } from "./esa-reader.ts";
import type { EsaRead } from "./esa-sources.ts";
import { estimateRead, type Estimate } from "./esa-weight.ts";
import { covers, zoneOf, zoomOn } from "./esa-zone.ts";
import { inDisc, type Disc } from "./healpix.ts";
import type { SkyMap } from "./map.ts";
import { boundsOf, SortedChart } from "./sorted.ts";
import { fitScale, type View } from "./view.ts";

/** What a click would read. */
interface Offer extends Estimate {
  readonly disc: Disc;
  readonly regions: readonly Region[];
}

/** What a click has read. */
interface Read extends EsaRead {
  readonly seconds: number;
  /** What to say of them once sorted. */
  readonly story: string;
}

type State =
  | { readonly name: "far" }
  | { readonly name: "close"; readonly offer: Offer }
  | { readonly name: "reading"; readonly offer: Offer; readonly bytes: number; readonly stop: AbortController }
  | { readonly name: "failed"; readonly offer: Offer }
  | { readonly name: "read"; readonly read: Read }
  | { readonly name: "sorted"; readonly read: Read; readonly view: View };

// In radians, 2 degrees. At the mean density of the sky, a wider disc weighs more than a read may.
const WIDEST = Math.PI / 90;
// In bytes.
const HEAVIEST = 30_000_000;
// In milliseconds. The offer changes once the map rests, not all along a move.
const REST = 150;

const megabytes = (bytes: number): string => about(bytes / 1e6, 2);
const offerOf = ({ bytes }: Offer): string => `Read them (about ${megabytes(bytes)} MB)`;

/** What the panel says in a state, then its button. */
function wordsOf(state: State): [text: string, button: string] {
  switch (state.name) {
    case "far":
      return ["From close by, this map can read all of them, straight from the files of ESA. No server in between.", "Go to Omega Centauri"];
    case "close":
      return [`About ${about(Math.round(state.offer.sources))} sources in this part of the sky.`, offerOf(state.offer)];
    case "reading":
      return [`Reading: ${megabytes(state.bytes)} of about ${megabytes(state.offer.bytes)} MB`, offerOf(state.offer)];
    case "failed":
      return ["The files of ESA do not answer. Try again in a moment.", offerOf(state.offer)];
    case "read": {
      const { sources, seconds } = state.read;
      return [`${count(sources.colors.length)} sources, read from the files of ESA in ${seconds.toFixed(1)}\u00a0s. Click one of them.`, "Sort them by colour and brightness"];
    }
    case "sorted":
      return [state.read.story, "Put them back on the sky"];
  }
}

/** Whether two views show the same place from as close, whatever the size of the screen. */
function samePlace(one: View, other: View): boolean {
  const zoom = ({ width, height, scale }: View): number => scale / fitScale(width, height);
  return one.longitude === other.longitude && one.latitude === other.latitude && Math.abs(zoom(one) / zoom(other) - 1) < 1e-9;
}

async function readSizes(): Promise<RegionSizes> {
  const answer = await fetch(sizesFile);
  if (!answer.ok) throw new Error(`${sizesFile}: HTTP ${answer.status}`);
  return (await answer.json()) as RegionSizes;
}

/** Offers to read every source on the screen once they weigh little enough, then to sort them. */
export class EverySource {
  readonly #map: SkyMap;
  readonly #layerBounds: readonly number[];
  readonly #onGo: () => void;
  readonly #chart: SortedChart;
  readonly #text = element("every-text");
  readonly #button = element("every-button");
  readonly #second = element("every-second");
  #state: State = { name: "far" };
  /** The last read, which waits for the visitor to come back to its part of the sky. */
  #read: Read | null = null;
  /** The list of files, asked once, the first time that the map is close enough. */
  #sizes: Promise<RegionSizes> | null = null;
  #rest = 0;

  /** `onGo` runs before each flight to a cluster. */
  constructor(map: SkyMap, sky: HTMLCanvasElement, layerBounds: readonly number[], onGo: () => void) {
    this.#map = map;
    this.#layerBounds = layerBounds;
    this.#onGo = onGo;
    this.#chart = new SortedChart(sky);
    this.#button.addEventListener("click", () => this.#act());
    this.#second.addEventListener("click", () => this.#goTo(PLEIADES));
    this.#become(this.#state);
  }

  /** Follows the map, at each of its frames. */
  follow(): void {
    if (this.#state.name === "sorted" && !samePlace(this.#state.view, this.#map.view)) this.putBack();
    this.#drawChart();
    clearTimeout(this.#rest);
    this.#rest = setTimeout(() => void this.#look(), REST);
  }

  /** Puts sorted sources back on the sky. */
  putBack(): void {
    if (this.#state.name === "sorted") this.#become({ name: "read", read: this.#state.read });
  }

  /** Stops a read and a sort, when the visitor opens the other view. */
  leave(): void {
    clearTimeout(this.#rest);
    if (this.#state.name === "reading") this.#become({ name: "close", offer: this.#state.offer });
    this.putBack();
    this.#map.journey.esa.settle();
    this.#drawChart();
  }

  /** Does what the button says. */
  #act(): void {
    const state = this.#state;
    switch (state.name) {
      case "far": return this.#goTo(OMEGA_CENTAURI);
      case "close":
      case "failed": return void this.#start(state.offer);
      case "reading": return;
      case "read": return this.#become({ name: "sorted", read: state.read, view: this.#map.view });
      case "sorted": return this.putBack();
    }
  }

  #goTo({ target, radius }: Cluster): void {
    this.#onGo();
    this.#map.flyTo(target, zoomOn(radius, this.#map.view));
  }

  #drawChart(): void {
    if (this.#read) this.#chart.draw(this.#map.view, this.#read.chart, this.#map.journey.esa.part);
  }

  /** Looks at what this part of the sky can offer. */
  async #look(): Promise<void> {
    const [state, { view }] = [this.#state, this.#map];
    if ((state.name === "reading" || state.name === "failed") && covers(state.offer.disc, view)) return;
    if (this.#read && covers(this.#read.disc, view)) {
      if (state.name !== "sorted") this.#become({ name: "read", read: this.#read });
      return;
    }
    const offer = await this.#offerFor(view);
    // The list of files can take longer than the visitor to move on.
    if (view === this.#map.view) this.#become(offer ? { name: "close", offer } : { name: "far" });
  }

  async #offerFor(view: View): Promise<Offer | null> {
    const disc = zoneOf(view);
    if (disc.radius > WIDEST) return null;
    this.#sizes ??= readSizes().catch((error: unknown) => {
      // The next look asks again.
      this.#sizes = null;
      throw error;
    });
    const regions = regionsOf(disc, await this.#sizes);
    const estimate = estimateRead(disc, regions, this.#map.journey.counts);
    return estimate && estimate.bytes <= HEAVIEST ? { disc, regions, ...estimate } : null;
  }

  async #start(offer: Offer): Promise<void> {
    const { disc, regions } = offer;
    const [began, stop] = [performance.now(), new AbortController()];
    const progress = (bytes: number): void => this.#become({ name: "reading", offer, bytes, stop });
    progress(0);
    try {
      const request = { disc, files: regions.flatMap(filesOf), layerBounds: this.#layerBounds };
      const sources = await readEsa(request, stop.signal, progress);
      const seconds = (performance.now() - began) / 1000;
      const { chart, story } = [OMEGA_CENTAURI, PLEIADES].find(({ target }) => inDisc(disc, target))
        ?? { chart: { bounds: boundsOf(sources), branches: [] }, story: ELSEWHERE };
      this.#read = { disc, sources, chart, seconds, story };
      this.#map.journey.esa.show(this.#read);
      this.#become({ name: "read", read: this.#read });
    } catch (error) {
      if (stop.signal.aborted) return;
      console.error(error);
      this.#become({ name: "failed", offer });
    }
  }

  #become(state: State): void {
    // Whatever ends a read also stops its downloads.
    if (this.#state.name === "reading" && state.name !== "reading") this.#state.stop.abort();
    this.#state = state;
    const [text, button] = wordsOf(state);
    this.#text.textContent = text;
    this.#button.textContent = button;
    // The progress would be read aloud at each step, and the offer at each move.
    this.#text.ariaBusy = String(state.name === "reading");
    this.#text.ariaLive = state.name === "far" || state.name === "close" ? "off" : "polite";
    // A button that is disabled would lose the focus.
    this.#button.ariaDisabled = String(state.name === "reading");
    if (state.name !== "far" && document.activeElement === this.#second) this.#button.focus();
    this.#second.hidden = state.name !== "far";
    document.body.classList.toggle("sorting", state.name === "sorted");
    this.#map.journey.esa.sorted = state.name === "sorted";
  }
}
