uniform sampler2DArray densities, colors;
uniform float limit;
uniform vec2 exposure;     // Densities drawn black and white.
out vec4 result;

const vec3 OUTSIDE = vec3(0.020, 0.020, 0.031);
const vec3 EMPTY = vec3(0.034, 0.032, 0.040);

// Density and colour of a pixel, between the two layers around the limit.
vec2 look(ivec2 place) {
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
  vec3 direction;
  if (!directionAt(gl_FragCoord.xy, direction)) {
    result = vec4(OUTSIDE, 1.0);
    return;
  }
  int finest = pixelAt(1 << levels[LEVELS - 1], direction);
  vec3 color = EMPTY;
  for (int level = 0; level < LEVELS; level++) {
    ivec2 place;
    float opacity = tileAt(level, finest, place);
    if (opacity == 0.0) continue;
    vec2 found = look(place);
    color = mix(color, max(EMPTY, tint(found.y) * light(found.x)), opacity);
  }
  result = vec4(color, 1.0);
}
