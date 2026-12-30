// The same computation as pixelAt in healpix.ts. The comments are there.
const float QUARTER = 1.5707963267948966;

int spread(int v) {
  v = (v | (v << 8)) & 0x00ff00ff;
  v = (v | (v << 4)) & 0x0f0f0f0f;
  v = (v | (v << 2)) & 0x33333333;
  return (v | (v << 1)) & 0x55555555;
}

int pixelAt(int side, vec3 v) {
  float n = float(side);
  float height = abs(v.z);
  float turn = mod(atan(v.y, v.x) / QUARTER + 4.0, 4.0);
  int face, column, row;
  if (height <= 2.0 / 3.0) {
    int down = int(floor(n * (0.5 + turn - 0.75 * v.z)));
    int up = int(floor(n * (0.5 + turn + 0.75 * v.z)));
    int a = down / side, b = up / side;
    face = a == b ? a | 4 : a < b ? a : b + 8;
    column = up & (side - 1);
    row = side - 1 - (down & (side - 1));
  } else {
    int quarter = min(3, int(turn));
    float part = turn - float(quarter);
    float width = n * length(v.xy) * sqrt(3.0 / (1.0 + height));
    int a = min(side - 1, int(part * width));
    int b = min(side - 1, int((1.0 - part) * width));
    face = v.z > 0.0 ? quarter : quarter + 8;
    column = v.z > 0.0 ? side - 1 - b : a;
    row = v.z > 0.0 ? side - 1 - a : b;
  }
  return face * side * side + spread(column) + 2 * spread(row);
}
