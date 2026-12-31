in vec3 place;             // Parsecs from the Sun.
in vec2 look;              // Colour byte, then magnitude in tenths, seen from the Sun.
uniform float ratio;
uniform float share;       // How many sources a point stands for: more than one until every sample is drawn.
uniform float light;       // What a source as far as the Sun adds to the glow of the crowd.
out vec3 color;

float log10(float value) {
  return log(value) / log(10.0);
}

void main() {
  gl_Position = positionOf(place);
  float deep = max(gl_Position.w, 1.0);
  // The magnitude for the visitor, with the light of all the sources that the point stands for.
  float magnitude = 0.1 * look.y + 5.0 * log10(deep / length(place)) - 2.5 * log10(share);
  // A bright source stands out as a star. All of them add up to a glow, the nearest ones more.
  float star = pow(10.0, 0.13 * (5.5 - magnitude));
  float near = min(far / deep, 2.5);
  gl_PointSize = ratio * clamp(2.4 * star, 1.0, 9.0);
  color = tint(look.x) * (light * share * near * near + min(star * star, 1.3));
}
