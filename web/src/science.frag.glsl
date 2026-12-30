uniform sampler2DArray values;   // Shares up to each slice, then the limits. See limits.ts.
uniform float slice, share;      // The slice to show, and how much of the shares over the limits.
uniform float opacity;           // Of the whole picture, over the journey.
uniform vec3 ramp[5];
uniform vec3 none, below, never; // No value, and the limits out of the slices.
out vec4 result;

vec3 paint(ivec2 place, int image) {
  float byte_ = 255.0 * texelFetch(values, ivec3(place, image), 0).r;
  if (byte_ < 0.5) return none;
  if (byte_ < 1.5) return below;
  if (byte_ > 254.5) return never;
  float at = 4.0 * (byte_ - 2.0) / 252.0;
  int stop = min(3, int(at));
  return mix(ramp[stop], ramp[stop + 1], at - float(stop));
}

void main() {
  vec3 direction;
  if (!directionAt(gl_FragCoord.xy, direction)) {
    result = vec4(vec3(1.0), opacity);
    return;
  }
  int finest = pixelAt(1 << levels[LEVELS - 1], direction);
  vec3 color = none;
  for (int level = 0; level < LEVELS; level++) {
    ivec2 place;
    float shown = tileAt(level, finest, place);
    if (shown == 0.0) continue;
    int near = int(slice);
    vec3 shares = mix(paint(place, near), paint(place, min(near + 1, SLICES - 1)), fract(slice));
    color = mix(color, mix(paint(place, SLICES), shares, share), shown);
  }
  result = vec4(color, opacity);
}
