uniform sampler2DArray densities, colors;
uniform float limit;
uniform float eye;         // 1 to put out the pixels: the eye sees only the brightest stars.
uniform vec3 tones[2];     // See toneOf in journey.ts. For the layer before the limit, then after.
uniform float left;        // Share of the light of the pixels that stays behind the sources drawn one by one.
out vec4 result;

const float FACE = 1.0233267;   // Width of a face of HEALPix: the square root of its area, pi / 3.
const vec3 OUTSIDE = vec3(0.020, 0.020, 0.031);
const vec3 EMPTY = vec3(0.034, 0.032, 0.040);

vec3 paint(ivec2 place, int layer, vec3 tone) {
  float density = texelFetch(densities, ivec3(place, layer), 0).r;
  float light = pow(clamp((log(density + tone.x) - tone.y) * tone.z, 0.0, 1.0), 1.2);
  return max(EMPTY, tint(255.0 * texelFetch(colors, ivec3(place, layer), 0).r) * light);
}

// Each layer keeps its own exposure, so the light goes straight from one to the next.
vec3 look(ivec2 place) {
  int near = int(limit);
  vec3 color = paint(place, near, tones[0]);
  return fract(limit) == 0.0 ? color : mix(color, paint(place, min(near + 1, 15), tones[1]), fract(limit));
}

// Pixels stay sharp while they are too small to be seen, then melt into each other.
float softnessOf(int level) {
  return clamp((scale * FACE / float(1 << levels[level]) - 3.0) / 3.0, 0.0, 1.0);
}

void main() {
  vec3 direction;
  if (!directionAt(gl_FragCoord.xy, direction)) {
    result = vec4(OUTSIDE, 1.0);
    return;
  }
  int finest = pixelAt(1 << levels[LEVELS - 1], direction);
  // From the finest level, until nothing of the coarser ones would show.
  vec3 color = vec3(0.0);
  float behind = 1.0;
  for (int level = LEVELS - 1; level >= 0 && behind > 0.001; level--) {
    if (shown[level] == 0.0) continue;
    float softness = softnessOf(level);
    int pixels[4] = int[4](finest >> (2 * (levels[LEVELS - 1] - levels[level])), 0, 0, 0);
    vec4 weights = vec4(1.0, 0.0, 0.0, 0.0);
    if (softness > 0.0) weights = pixelsAround(1 << levels[level], direction, softness, pixels);
    vec4 sum = vec4(0.0);
    for (int i = 0; i < 4; i++) {
      if (weights[i] == 0.0) continue;
      ivec2 place;
      float part = weights[i] * tileAt(level, pixels[i], place);
      if (part > 0.0) sum += part * vec4(look(place), 1.0);
    }
    color += behind * sum.rgb;
    behind *= 1.0 - sum.a;
  }
  result = vec4(mix(left * (color + behind * EMPTY), EMPTY, eye), 1.0);
}
