import "./style.css";
import { moveCursor } from "./chart.ts";
import { drawConstellations } from "./constellations.ts";
import { count, signed } from "./describe.ts";
import { element, make } from "./dom.ts";
import { EverySource } from "./every.ts";
import { listen } from "./gestures.ts";
import { direction, positionOf, type Vector } from "./healpix.ts";
import { NAKED_EYE } from "./journey.ts";
import { nameAt, readLandmarks, type Landmarks, type Rows } from "./landmarks.ts";
import landmarksFile from "./landmarks.json?url";
import { drawLegend } from "./legend.ts";
import { SkyMap, type Manifest, type PictureName } from "./map.ts";
import { still } from "./motion.ts";
import { NameLabels, placeNames, roomOf } from "./names.ts";
import { drawPanel, type State } from "./panel.ts";
import { nameMarks } from "./space-marks.ts";
import { LAYERS } from "./tiles.ts";
import { directionAt, placeOf } from "./view.ts";

// Positions: SIMBAD. The zoom is in times the scale of the whole sky.
const PLACES = [
  { name: "Galactic centre", kind: "Milky Way", target: direction(266.417, -29.008), zoom: 6 },
  { name: "Pleiades", kind: "Open cluster", target: direction(56.601, 24.114), zoom: 16, layer: 2 },
  { name: "Large Magellanic Cloud", kind: "Galaxy", target: direction(80.894, -69.756), zoom: 9 },
  { name: "Omega Centauri", kind: "Globular cluster", target: direction(201.697, -47.48), zoom: 40 },
  { name: "Andromeda", kind: "Galaxy", target: direction(10.685, 41.269), zoom: 25 },
] as const;

function describePosition(target: Vector | null, scale: number): string {
  if (!target) return "";
  const [ra, dec] = positionOf(target);
  // As many decimals as a pixel of the screen can tell apart.
  const decimals = Math.max(2, Math.ceil(Math.log10((scale * Math.PI) / 180)));
  return `RA ${ra.toFixed(decimals)}°, Dec ${signed(dec, decimals)}°`;
}

async function start(): Promise<void> {
  const answer = await fetch("manifest.json");
  if (!answer.ok) throw new Error("The tiles of the map are missing.");
  const manifest = (await answer.json()) as Manifest;

  const [canvas, pin, slider] = [element<HTMLCanvasElement>("sky"), element("pin"), element<HTMLInputElement>("slider")];
  const state: State = {
    picture: "journey", layer: LAYERS - 1, quantity: "limit", slice: 9, eye: false, found: null,
    space: { step: 0, far: 0, samples: 0, sources: 0, reading: false },
  };
  const labels = PLACES.map(({ name }) => make("span", "", name));
  element("labels").append(...labels);
  const [starLabels, figures] = [new NameLabels(element("labels")), element<HTMLCanvasElement>("figures")];
  const [showNames, eye, lines] = ["names", "eye", "lines"].map((id) => element<HTMLInputElement>(id));
  let landmarks: Landmarks = { names: [], missing: [], constellations: [] };

  const put = (mark: HTMLElement, target: Vector): void => {
    const [x, y] = placeOf(map.view, target);
    mark.style.transform = `translate(${x}px, ${y}px)`;
  };
  const drawPin = (): void => {
    pin.hidden = !state.found;
    if (state.found) put(pin, state.found.at);
  };
  const map = new SkyMap(canvas, manifest, () => {
    const { shown } = map;
    document.body.classList.toggle("ready", map[shown].ready);
    document.body.classList.toggle("science", shown === "science");
    document.body.classList.toggle("space", shown === "space");
    document.body.classList.toggle("far", shown !== "space" && map[shown].level === manifest.levels[shown][0]);
    moveCursor(element("chart"), map[shown].at);
    PLACES.forEach(({ target }, i) => put(labels[i], target));
    drawPin();
    if (shown === "journey") {
      drawLandmarks();
      every.follow();
    }
    if (shown === "space") drawMarks();
  });
  const drawLandmarks = (): void => {
    const shown = { layer: state.layer, faintest: map.journey.faintest };
    const places = PLACES.map(({ name, target }) => roomOf(name, ...placeOf(map.view, target)));
    const names = showNames.checked ? placeNames(map.view, landmarks.names, shown, places) : [];
    starLabels.draw(names);
    // The constellations stay drawn until they have faded.
    if (getComputedStyle(figures).visibility === "visible") {
      drawConstellations(figures, canvas, map.view, landmarks.constellations, [...places, ...names]);
    }
  };

  const drawMarks = (): void => {
    starLabels.draw(nameMarks(map.space.eye(map.view)));
    // The panel follows the visitor, and the samples as they arrive.
    const { state: space } = map.space;
    if (JSON.stringify(space) !== JSON.stringify(state.space)) change({ space });
  };

  const change = (changes: Partial<State>): void => {
    Object.assign(state, changes);
    if (state.picture === "journey") map.journey.limit = state.layer;
    if (state.picture === "science") map.science.upTo = state.quantity === "limit" ? null : state.slice;
    drawPanel(state, manifest);
    drawPin();
  };
  const every = new EverySource(map, canvas, manifest.layer_bounds, () => change({ found: null, layer: LAYERS - 1 }));
  element("sources").textContent = `${count(manifest.sources)} sources of Gaia DR4`;
  drawLegend();
  change({});

  let turns = 0;
  for (const tab of document.querySelectorAll<HTMLElement>("button[data-picture]")) {
    const picture = tab.dataset.picture as PictureName;
    if (picture === "space") tab.hidden = !map.hasSpace;
    // The other view gets ready as soon as the visitor comes near its name.
    for (const event of ["pointerenter", "focus"]) tab.addEventListener(event, () => map.prepare(picture));
    tab.addEventListener("click", async () => {
      const turn = ++turns;
      if (picture === state.picture) return;
      tab.ariaBusy = "true";
      await map.prepare(picture);
      tab.ariaBusy = null;
      if (turn !== turns) return;
      const open = (): void => {
        every.leave();
        change({ picture, found: null });
        map.open(picture);
      };
      if (still.matches || !document.startViewTransition) open();
      else document.startViewTransition(open);
    });
  }
  for (const button of document.querySelectorAll<HTMLElement>("button[data-quantity]")) {
    button.addEventListener("click", () => change({ quantity: button.dataset.quantity as State["quantity"] }));
  }
  const slide: Readonly<Record<PictureName, (at: number) => void>> = {
    journey: (at) => {
      change({ layer: Math.round(at) });
      map.journey.limit = at;
    },
    science: (at) => {
      change({ slice: Math.round(at) });
      map.science.upTo = at;
    },
    space: (at) => map.space.visitor.goTo(at),
  };
  // The map follows a pointer between two steps, then settles on the nearest one. Keys go step by step.
  slider.addEventListener("pointerdown", () => (slider.step = "any"));
  slider.addEventListener("keydown", () => (slider.step = "1"));
  slider.addEventListener("input", () => slide[state.picture](Number(slider.value)));
  slider.addEventListener("change", () => {
    slider.value = String(Math.round(Number(slider.value)));
    slide[state.picture](Number(slider.value));
  });
  element("leave").addEventListener("click", () => map.space.visitor.leave());
  element("draw-all").addEventListener("click", () => map.space.samples.readAll());
  showNames.addEventListener("change", () => map.show(map.view));
  const drawEye = (): void => {
    element("lines-choice").hidden = !eye.checked;
    document.body.classList.toggle("lines", eye.checked && lines.checked);
    map.journey.eye = eye.checked;
  };
  lines.addEventListener("change", drawEye);
  eye.addEventListener("change", () => {
    drawEye();
    if (eye.checked) every.putBack();
    // The eye sees no distance: the journey starts again from the whole sky.
    change({ eye: eye.checked, found: null, ...eye.checked && { layer: LAYERS - 1 } });
  });
  for (const place of PLACES) {
    const [item, button] = [make("li"), make("button")];
    button.append(make("span", "", place.name), " ", make("small", "", place.kind));
    button.addEventListener("click", () => {
      change({ found: null, ...state.picture === "journey" && { layer: "layer" in place && !state.eye ? place.layer : LAYERS - 1 } });
      map.flyTo(place.target, place.zoom);
    });
    item.append(button);
    element("places").append(item);
  }
  element("close").addEventListener("click", () => change({ found: null }));
  element("home").addEventListener("click", () => map.moved.flyHome());
  element("closer").addEventListener("click", () => map.moved.zoom(1.8));
  element("farther").addEventListener("click", () => map.moved.zoom(1 / 1.8));

  let clicks = 0;
  listen(canvas, () => map.moved, async (x, y) => {
    const [click, { picture }] = [++clicks, state];
    if (picture === "space") return;
    const found = await map[picture].find(map.view, x, y);
    // The visitor may have moved on while the counts were read.
    if (click !== clicks || picture !== state.picture) return;
    change({ found: found?.kind === "star" ? { ...found, named: nameAt(landmarks.names, found.at) } : found });
    if (found) element("found").scrollIntoView({ block: "nearest" });
  });
  canvas.addEventListener("pointermove", ({ offsetX, offsetY }) => {
    element("position").textContent = describePosition(directionAt(map.view, offsetX, offsetY), map.view.scale);
  });
  canvas.addEventListener("pointerleave", () => {
    element("position").textContent = "";
  });
  // The first image of the sky does not wait for them.
  landmarks = readLandmarks((await (await fetch(landmarksFile)).json()) as Rows, manifest.layer_bounds);
  await map.journey.loadStars(landmarks.missing);
  element("names-note").textContent = `${landmarks.names.length} names, once you zoom in`;
  element("missing").textContent = String(landmarks.missing.length);
  element("eye-note").textContent = `${count(map.journey.visible)} stars, down to magnitude ${NAKED_EYE}`;
}

start().catch((error: unknown) => {
  element("message").textContent = error instanceof Error ? error.message : String(error);
  document.body.classList.add("failed");
});
