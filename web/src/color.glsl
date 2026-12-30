// From blue to red, more saturated than the eye would see. A byte of zero is a missing colour.
vec3 tint(float byte_) {
  if (byte_ < 0.5) return vec3(0.55);
  float color = (byte_ - 21.0) * 0.05;
  vec3 blue = vec3(0.42, 0.60, 1.00), white = vec3(0.86, 0.92, 1.00), cream = vec3(1.00, 0.90, 0.70);
  vec3 orange = vec3(1.00, 0.62, 0.32), red = vec3(1.00, 0.30, 0.16);
  if (color < 0.6) return mix(blue, white, clamp(color + 0.4, 0.0, 1.0));
  if (color < 1.2) return mix(white, cream, (color - 0.6) / 0.6);
  if (color < 2.0) return mix(cream, orange, (color - 1.2) / 0.8);
  return mix(orange, red, min(1.0, (color - 2.0) / 1.6));
}
