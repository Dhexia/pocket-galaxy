in vec3 color;
out vec4 result;

void main() {
  float away = length(2.0 * gl_PointCoord - 1.0);
  result = vec4(color * smoothstep(1.0, 0.35, away), 1.0);
}
