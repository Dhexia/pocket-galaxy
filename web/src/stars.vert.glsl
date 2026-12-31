uniform float near;        // From 0, for a wide view, to 1, for a close one.
uniform float eye;         // 1 to keep only what the eye sees: NAKED_EYE in journey.ts.
uniform vec4 zone;         // Centre and radius of a disc where every source has another point,
uniform float covered;     // and how far these ones have left it, from 0 to 1.

void main() {
  gl_Position = vec4(placeOnScreen(), 0.0, 1.0);

  // On a wide view, a point grows with the brightness of its star, and a little with the zoom.
  float zoom = clamp(log(scale / (ratio * 300.0)) / log(30.0), 0.0, 1.0);
  float wide = mix(1.2, 3.0, zoom) * clamp(4.2 - 0.36 * look.x, 0.7, 4.0);
  float bright = brightnessOf(look.x);
  float point = mix(wide, widthOf(bright), near);
  // For the eye, a star of magnitude 1 stands far above one of magnitude 6.
  float shine = pow(10.0, 0.16 * (3.0 - look.x));
  gl_PointSize = ratio * mix(point, max(point * near, clamp(4.4 * shine, 1.4, 18.0)), eye) + 1.0;
  color = tint(look.y) * mix(mix(mix(0.35, 1.0, zoom), clamp(shine, 0.25, 1.0), eye), min(1.0, bright), near)
    * (look.x < 6.0 ? 1.0 : 1.0 - eye) * opacity * shareOfLayer()
    * (distance(direction, zone.xyz) < zone.w ? 1.0 - covered : 1.0);
}
