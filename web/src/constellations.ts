// The lines of the constellations and their names, over the map.
import type { Constellation } from "./landmarks.ts";
import { freeRoom, roomOf, type Room } from "./names.ts";
import { placeOf, type View } from "./view.ts";

const [LINE, NAME, NIGHT] = ["rgba(127, 163, 214, 0.55)", "#8fb0dd", "#050508"];
// A line stops before its stars, by this many pixels at most.
const GAP = 7;
// Pixels in a degree of sky from which the names of each rank have room.
const ROOM = [0, 7, 11, 16];

type Pen = CanvasRenderingContext2D;

function drawLines(pen: Pen, view: View, { lines }: Constellation): void {
  for (const line of lines) {
    const places = line.map((star) => placeOf(view, star));
    for (const [i, [x, y]] of places.entries()) {
      if (i === 0) continue;
      const [left, top] = places[i - 1];
      const length = Math.hypot(x - left, y - top);
      // A line that leaves the sky on one side comes back on the other.
      if (length === 0 || length > view.scale) continue;
      const cut = Math.min(GAP / length, 1 / 3);
      pen.moveTo(left + (x - left) * cut, top + (y - top) * cut);
      pen.lineTo(x - (x - left) * cut, y - (y - top) * cut);
    }
  }
}

/** Draws on a canvas laid over the one of the sky, with as many pixels. The names leave the rooms taken by others. */
export function drawConstellations(
  canvas: HTMLCanvasElement, sky: HTMLCanvasElement, view: View, constellations: readonly Constellation[], taken: readonly Room[],
): void {
  if (canvas.width !== sky.width || canvas.height !== sky.height) [canvas.width, canvas.height] = [sky.width, sky.height];
  const pen = canvas.getContext("2d")!;
  const ratio = sky.width / view.width;
  pen.setTransform(ratio, 0, 0, ratio, 0, 0);
  pen.clearRect(0, 0, view.width, view.height);

  pen.strokeStyle = LINE;
  pen.lineWidth = 1.2;
  pen.beginPath();
  for (const constellation of constellations) drawLines(pen, view, constellation);
  pen.stroke();

  pen.font = "13px system-ui, sans-serif";
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  pen.lineJoin = "round";
  pen.lineWidth = 4;
  pen.strokeStyle = NIGHT;
  pen.fillStyle = NAME;
  const degree = (view.scale * Math.PI) / 180;
  const rooms = [...taken];
  for (const { name, at, rank } of constellations) {
    if (degree < ROOM[rank]) continue;
    const [middle, line] = placeOf(view, at);
    const { width } = roomOf(name, 0, 0);
    const room = freeRoom({ left: middle - width / 2, y: line, width }, rooms);
    if (!room) continue;
    rooms.push(room);
    // Words that stay on whole pixels do not tremble.
    const [x, y] = [Math.round(middle), Math.round(room.y)];
    pen.strokeText(name, x, y);
    pen.fillText(name, x, y);
  }
}
