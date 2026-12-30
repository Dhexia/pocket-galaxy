// Where the data of a point of the screen is. LEVELS is the number of levels of the view.
uniform sampler2D slots;   // Slot and opacity of each tile, level after level.
uniform int levels[LEVELS], firsts[LEVELS];
uniform float shown[LEVELS];   // Opacity of each level.
uniform mat3 axes;         // Columns: ahead, left and up, in equatorial coordinates.
uniform vec2 size;
uniform float scale;

// The inverse of Hammer's projection, false outside the sky. directionAt in view.ts does the same.
bool directionAt(vec2 point, out vec3 direction) {
  vec2 place = vec2(0.5 * size.x - point.x, point.y - 0.5 * size.y) / scale;
  float square = 1.0 - place.x * place.x / 16.0 - place.y * place.y / 4.0;
  direction = vec3(0.0);
  if (square < 0.5) return false;
  float z = sqrt(square), cosine = 2.0 * square - 1.0, sine = 0.5 * z * place.x;
  float flat_ = max(length(vec2(cosine, sine)), 1e-6);
  direction = axes * (vec3(cosine * cosine - sine * sine, 2.0 * cosine * sine, z * place.y * flat_) / flat_);
  return true;
}

// Opacity of a level at a pixel of the finest one, and the place of its data in the textures.
float tileAt(int level, int finest, out ivec2 place) {
  int pixel = finest >> (2 * (levels[LEVELS - 1] - levels[level]));
  int tile = firsts[level] + (pixel >> 12);
  vec2 found = texelFetch(slots, ivec2(tile & 63, tile >> 6), 0).rg;
  int slot = int(255.0 * found.x + 0.5);
  place = ivec2(slot & 15, slot >> 4) * 64 + ivec2(pixel & 63, (pixel >> 6) & 63);
  return found.y * shown[level];
}
