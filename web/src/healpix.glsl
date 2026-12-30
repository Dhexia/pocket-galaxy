// The same computation as pixelAt in healpix.ts. The comments are there.
const float QUARTER = 1.5707963267948966;

int spread(int v) {
  v = (v | (v << 8)) & 0x00ff00ff;
  v = (v | (v << 4)) & 0x0f0f0f0f;
  v = (v | (v << 2)) & 0x33333333;
  return (v | (v << 1)) & 0x55555555;
}

int numberOf(int side, int face, ivec2 place) {
  return face * side * side + spread(place.x) + 2 * spread(place.y);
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
  return numberOf(side, face, ivec2(column, row));
}

// The four pixels whose centres surround a direction, and the weight of each. With a softness of 0,
// the nearest one takes all.
vec4 pixelsAround(int side, vec3 v, float softness, out int pixels[4]) {
  float n = float(side), height = abs(v.z);
  float turn = mod(atan(v.y, v.x) / QUARTER + 4.0, 4.0);
  vec2 part;
  if (height <= 2.0 / 3.0) {
    // The two diagonals number the pixels around the whole belt, so the faces leave no seam.
    vec2 at = n * (0.5 + turn + vec2(0.75, -0.75) * v.z) - 0.5;
    ivec2 base = ivec2(floor(at)) + 4 * side;
    part = at - floor(at);
    for (int i = 0; i < 4; i++) {
      int up = base.x + (i & 1), down = base.y + (i >> 1);
      int a = down / side, b = up / side;
      // Where only three faces meet, there is no fourth pixel: the one next to it counts twice.
      if (b == a + 2) up--, b--;
      if (a == b + 2) down--, a--;
      int face = a == b ? (a & 3) | 4 : a < b ? a & 3 : (b & 3) + 8;
      pixels[i] = numberOf(side, face, ivec2(up & (side - 1), side - 1 - (down & (side - 1))));
    }
  } else {
    bool north = v.z > 0.0;
    int quarter = min(3, int(turn));
    float along = turn - float(quarter), width = n * length(v.xy) * sqrt(3.0 / (1.0 + height));
    vec2 edges = width * vec2(along, 1.0 - along);
    vec2 at = (north ? n - edges.yx : edges) - 0.5;
    part = at - floor(at);
    for (int i = 0; i < 4; i++) {
      ivec2 place = ivec2(floor(at)) + ivec2(i & 1, i >> 1);
      // Past an edge that leads to the pole, the neighbour is on the next face, turned by a quarter.
      bvec2 past = north ? equal(place, ivec2(side)) : lessThan(place, ivec2(0));
      int pole = north ? side - 1 : 0, turned = 0;
      if (all(past)) turned = 2, place = ivec2(pole);
      else if (north ? past.x : past.y) turned = 1, place = north ? ivec2(place.y, pole) : ivec2(pole, place.x);
      else if (any(past)) turned = 3, place = north ? ivec2(pole, place.x) : ivec2(place.y, pole);
      int face = ((quarter + turned) & 3) + (north ? 0 : 8);
      pixels[i] = numberOf(side, face, clamp(place, 0, side - 1));
    }
  }
  part = clamp((part - 0.5) / max(softness, 0.001) + 0.5, 0.0, 1.0);
  return vec4((1.0 - part.x) * (1.0 - part.y), part.x * (1.0 - part.y), (1.0 - part.x) * part.y, part.x * part.y);
}
