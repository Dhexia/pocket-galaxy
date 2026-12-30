uniform sampler2DArray densities, colors;
uniform sampler2D slots;   // Slot and opacity of each tile, level after level.
uniform ivec3 levels, firsts;
uniform vec3 shown;        // Opacity of each level.
uniform mat3 axes;         // Columns: ahead, left and up, in equatorial coordinates.
uniform vec2 size;
uniform float scale, limit;
uniform vec2 exposure;     // Densities drawn black and white.
out vec4 result;

const vec3 OUTSIDE = vec3(0.020, 0.020, 0.031);
const vec3 EMPTY = vec3(0.034, 0.032, 0.040);

// Density and colour of a pixel, between the two layers around the limit.
vec2 look(int slot, int pixel) {
  ivec2 place = ivec2(slot & 15, slot >> 4) * 64 + ivec2(pixel & 63, (pixel >> 6) & 63);
  int near = int(limit), far = min(near + 1, 15);
  float part = fract(limit);
  float density = mix(
    texelFetch(densities, ivec3(place, near), 0).r, texelFetch(densities, ivec3(place, far), 0).r, part);
  float a = texelFetch(colors, ivec3(place, near), 0).r, b = texelFetch(colors, ivec3(place, far), 0).r;
  return vec2(density, 255.0 * (a == 0.0 ? b : b == 0.0 ? a : mix(a, b, part)));
}

float light(float density) {
  float soft = 0.02 * exposure.y;
  float level = log((density + soft) / (exposure.x + soft)) / log((exposure.y + soft) / (exposure.x + soft));
  return pow(clamp(level, 0.0, 1.0), 1.2);
}

void main() {
  // The inverse of Hammer's projection. directionAt in view.ts does the same.
  vec2 place = vec2(0.5 * size.x - gl_FragCoord.x, gl_FragCoord.y - 0.5 * size.y) / scale;
  float square = 1.0 - place.x * place.x / 16.0 - place.y * place.y / 4.0;
  if (square < 0.5) {
    result = vec4(OUTSIDE, 1.0);
    return;
  }
  float z = sqrt(square), cosine = 2.0 * square - 1.0, sine = 0.5 * z * place.x;
  float flat_ = max(length(vec2(cosine, sine)), 1e-6);
  vec3 seen = vec3(cosine * cosine - sine * sine, 2.0 * cosine * sine, z * place.y * flat_) / flat_;
  int finest = pixelAt(1 << levels[2], axes * seen);

  vec3 color = EMPTY;
  for (int i = 0; i < 3; i++) {
    if (shown[i] == 0.0) continue;
    int pixel = finest >> (2 * (levels[2] - levels[i]));
    int tile = firsts[i] + (pixel >> 12);
    vec2 slot = texelFetch(slots, ivec2(tile & 63, tile >> 6), 0).rg;
    if (slot.y == 0.0) continue;
    vec2 found = look(int(255.0 * slot.x + 0.5), pixel);
    color = mix(color, max(EMPTY, tint(found.y) * light(found.x)), slot.y * shown[i]);
  }
  result = vec4(color, 1.0);
}
