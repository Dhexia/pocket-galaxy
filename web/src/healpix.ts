// HEALPix, nested scheme: Gorski et al. (2005), arxiv.org/abs/astro-ph/0409513
// healpix.glsl holds the same computation of a pixel, for the graphics card.

export type Vector = readonly [x: number, y: number, z: number];

const QUARTER = Math.PI / 2;

/** Unit vector of a position given in degrees, in equatorial coordinates. */
export function direction(ra: number, dec: number): Vector {
  const [a, d] = [(ra * Math.PI) / 180, (dec * Math.PI) / 180];
  return [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
}

/** Right ascension and declination of a unit vector, in degrees. */
export function positionOf([x, y, z]: Vector): [ra: number, dec: number] {
  const degrees = 180 / Math.PI;
  return [(Math.atan2(y, x) * degrees + 360) % 360, Math.atan2(z, Math.hypot(x, y)) * degrees];
}

function spread(bits: number): number {
  let v = bits;
  v = (v | (v << 8)) & 0x00ff00ff;
  v = (v | (v << 4)) & 0x0f0f0f0f;
  v = (v | (v << 2)) & 0x33333333;
  return (v | (v << 1)) & 0x55555555;
}

export function pixelAt(level: number, [x, y, z]: Vector): number {
  const side = 2 ** level;
  const height = Math.abs(z);
  const turn = (Math.atan2(y, x) / QUARTER + 4) % 4;
  let face: number, column: number, row: number;
  if (height <= 2 / 3) {
    const down = Math.floor(side * (0.5 + turn - 0.75 * z));
    const up = Math.floor(side * (0.5 + turn + 0.75 * z));
    const [a, b] = [Math.floor(down / side), Math.floor(up / side)];
    face = a === b ? a | 4 : a < b ? a : b + 8;
    column = up & (side - 1);
    row = side - 1 - (down & (side - 1));
  } else {
    const quarter = Math.min(3, Math.floor(turn));
    // 1 - height loses its digits near a pole. The distance to the axis keeps them.
    const width = side * Math.hypot(x, y) * Math.sqrt(3 / (1 + height));
    const a = Math.min(side - 1, Math.floor((turn - quarter) * width));
    const b = Math.min(side - 1, Math.floor((1 - turn + quarter) * width));
    [face, column, row] = z > 0 ? [quarter, side - 1 - b, side - 1 - a] : [quarter + 8, a, b];
  }
  return face * side * side + spread(column) + 2 * spread(row);
}

/** Valid down to level 24, where a pixel number still fits in a double. */
export function centreOf(level: number, pixel: number): Vector {
  const side = 2 ** level;
  const face = Math.floor(pixel / side ** 2);
  let [rest, column, row] = [pixel - face * side ** 2, 0, 0];
  for (let bit = 1; bit < side; bit *= 2) {
    column += bit * (rest % 2);
    row += bit * (Math.floor(rest / 2) % 2);
    rest = Math.floor(rest / 4);
  }
  // Rings are counted from the north pole. Those of the caps hold fewer pixels.
  const ring = (2 + Math.floor(face / 4)) * side - column - row - 1;
  const cap = Math.min(side, ring, 4 * side - ring);
  const north = 1 - cap ** 2 / (3 * side ** 2);
  const z = cap === side ? (2 * (2 * side - ring)) / (3 * side) : ring < side ? north : -north;
  const away = cap === side ? Math.sqrt(1 - z ** 2) : Math.sqrt(1 - north) * Math.sqrt(1 + north);
  const middle = 2 * (face % 4) + (face >= 4 && face < 8 ? 0 : 1);
  const angle = ((middle * cap + column - row) / (2 * cap)) * QUARTER;
  return [away * Math.cos(angle), away * Math.sin(angle), z];
}
