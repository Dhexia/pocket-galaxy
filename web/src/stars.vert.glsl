in vec3 direction;
in vec3 look;              // Magnitude, colour byte and distance layer.
uniform mat3 axes;
uniform vec2 size;
uniform float scale, limit, ratio;
uniform float near, opacity;
uniform float eye;         // 1 to keep only what the eye sees: NAKED_EYE in journey.ts.
out vec3 color;

void main() {
  // Hammer's projection. placeOf in view.ts does the same.
  vec3 seen = direction * axes;
  float flat_ = length(seen.xy), half_ = 0.5 * atan(seen.y, seen.x);
  float z = sqrt(0.5 + 0.5 * flat_ * cos(half_));
  vec2 place = vec2(-2.0 * flat_ * sin(half_), seen.z) / z;
  gl_Position = vec4(2.0 * scale * place / size, 0.0, 1.0);

  // On a wide view, a point grows with the brightness of its star, and a little with the zoom.
  float zoom = clamp(log(scale / (ratio * 300.0)) / log(30.0), 0.0, 1.0);
  float wide = mix(1.2, 3.0, zoom) * clamp(4.2 - 0.36 * look.x, 0.7, 4.0);
  // From close by, there is room for fainter ones to stand out.
  float standing = mix(12.0, 14.5, clamp(log2(scale / (ratio * 12000.0)) / 5.0, 0.0, 1.0));
  float bright = pow(10.0, 0.13 * (standing - look.x));
  float point = mix(wide, clamp(2.6 * bright, 1.0, 14.0), near);
  // For the eye, a star of magnitude 1 stands far above one of magnitude 6.
  float shine = pow(10.0, 0.16 * (3.0 - look.x));
  gl_PointSize = ratio * mix(point, max(point * near, clamp(4.4 * shine, 1.4, 18.0)), eye) + 1.0;
  color = tint(look.y) * mix(mix(mix(0.35, 1.0, zoom), clamp(shine, 0.25, 1.0), eye), min(1.0, bright), near)
    * (look.x < 6.0 ? 1.0 : 1.0 - eye) * opacity * clamp(limit - look.z + 1.0, 0.0, 1.0);
}
