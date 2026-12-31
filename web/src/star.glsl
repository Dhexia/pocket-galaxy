// A source drawn as a point: what the shaders of all of them share.
in vec3 direction;
in vec3 look;              // Magnitude, colour level and distance layer.
uniform mat3 axes;
uniform vec2 size;
uniform float scale, ratio, limit, opacity;
out vec3 color;

// Hammer's projection, from -1 to 1 across the screen. placeOf in view.ts does the same.
vec2 placeOnScreen() {
  vec3 seen = direction * axes;
  float flat_ = length(seen.xy), half_ = 0.5 * atan(seen.y, seen.x);
  float z = sqrt(0.5 + 0.5 * flat_ * cos(half_));
  return 2.0 * scale * vec2(-2.0 * flat_ * sin(half_), seen.z) / z / size;
}

// From close by, there is room for fainter sources to stand out.
float brightnessOf(float magnitude) {
  float standing = mix(12.0, 14.5, clamp(log2(scale / (ratio * 12000.0)) / 5.0, 0.0, 1.0));
  return pow(10.0, 0.13 * (standing - magnitude));
}

float widthOf(float brightness) {
  return clamp(2.6 * brightness, 1.0, 14.0);
}

// A layer comes in between two steps of the slider.
float shareOfLayer() {
  return clamp(limit - look.z + 1.0, 0.0, 1.0);
}
