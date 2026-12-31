// The projection of the 3D view. placeFrom in space-camera.ts does the same.
uniform mat3 axes;         // Columns: ahead, left and up, in equatorial coordinates.
uniform vec2 size;
uniform float scale;       // Pixels of the screen for a radian at its centre.
uniform float far;         // Parsecs from the visitor to the Sun, which is ahead.

// The last number is the distance ahead of the visitor.
vec4 positionOf(vec3 place) {
  vec3 seen = place * axes;
  return vec4(2.0 * scale * vec2(-seen.y, seen.z) / size, 0.0, far + seen.x);
}
