uniform sampler2DArray densities, colors;
uniform float limit;
uniform vec4 exposures;    // Densities drawn black and white, for the layer before the limit, then after.
out vec4 result;

const float FACE = 1.0233267;   // Width of a face of HEALPix: the square root of its area, pi / 3.
const vec3 OUTSIDE = vec3(0.020, 0.020, 0.031);
const vec3 EMPTY = vec3(0.034, 0.032, 0.040);

float light(float density, vec2 exposure) {
  float soft = 0.02 * exposure.y;
  float level = log((density + soft) / (exposure.x + soft)) / log((exposure.y + soft) / (exposure.x + soft));
  return pow(clamp(level, 0.0, 1.0), 1.2);
}

vec3 paint(ivec2 place, int layer, vec2 exposure) {
  float density = texelFetch(densities, ivec3(place, layer), 0).r;
  return max(EMPTY, tint(255.0 * texelFetch(colors, ivec3(place, layer), 0).r) * light(density, exposure));
}

// Each layer keeps its own exposure, so the light goes straight from one to the next.
vec3 look(ivec2 place) {
  int near = int(limit);
  return mix(paint(place, near, exposures.xy), paint(place, min(near + 1, 15), exposures.zw), fract(limit));
}

// Pixels stay sharp while they are as small as those of the screen, then melt into each other.
float softnessOf(int level) {
  return clamp((scale * FACE / float(1 << levels[level]) - 1.5) / 4.5, 0.0, 1.0);
}

void main() {
  vec3 direction;
  if (!directionAt(gl_FragCoord.xy, direction)) {
    result = vec4(OUTSIDE, 1.0);
    return;
  }
  vec3 color = EMPTY;
  for (int level = 0; level < LEVELS; level++) {
    if (shown[level] == 0.0) continue;
    int pixels[4];
    vec4 weights = pixelsAround(1 << levels[level], direction, softnessOf(level), pixels);
    vec4 sum = vec4(0.0);
    for (int i = 0; i < 4; i++) {
      ivec2 place;
      float part = weights[i] * tileAt(level, pixels[i], place);
      if (part > 0.0) sum += part * vec4(look(place), 1.0);
    }
    color = color * (1.0 - sum.a) + sum.rgb;
  }
  result = vec4(color, 1.0);
}
