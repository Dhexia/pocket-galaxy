uniform float few;         // From 0, for a crowd on the screen, to 1, when few sources share it.
uniform float room;        // From 1, for a chart as large as its sources need, towards 0, for a small one.
uniform float sorted;      // From 0, on the sky, to 1, in the chart.
uniform vec4 bounds;       // Colour level and magnitude of two corners of the chart, top left then bottom right,
uniform vec4 frame;        // and their places, from -1 to 1 across the screen.

// In magnitudes, so that the faintest sources show when they are few. It gives them 15 times more light.
const float BOOST = 4.5;
// In pixels. A smaller point would twinkle as it moves: it is drawn this wide, and paler.
const float SMALLEST = 3.4;

void main() {
  vec2 sky = placeOnScreen();
  vec2 spot = (look.yx - bounds.xy) / (bounds.zw - bounds.xy);
  // The others fade where they are. A level of 0 is a missing colour, and 1 can be bluer than what it says.
  bool sortable = look.y > 1.0 && spot == clamp(spot, 0.0, 1.0);
  vec2 way = sortable ? mix(frame.xy, frame.zw, spot) - sky : vec2(0.0);
  // Each source leaves in its turn, on a curve.
  float turn = fract(0.618034 * float(gl_VertexID));
  float gone = smoothstep(0.0, 1.0, clamp(1.5 * sorted - 0.5 * turn, 0.0, 1.0));
  gl_Position = vec4(sky + gone * way + 0.22 * sin(3.14159 * gone) * vec2(-way.y, way.x), 0.0, 1.0);

  // In the chart, the many faint sources are paler, and more so in a small one: their crowd draws the shape.
  float bright = brightnessOf(look.x - BOOST * few);
  float pale = mix(1.0, mix(0.2, 0.55, few), smoothstep(13.0, 17.5, look.x)) * pow(room, smoothstep(12.0, 16.0, look.x));
  float width = ratio * mix(widthOf(bright), mix(1.7, 3.4, few), gone) + 1.0;
  float share = min(1.0, width / SMALLEST);
  gl_PointSize = max(width, SMALLEST);
  color = tint(look.y) * mix(min(1.0, bright), sortable ? pale : 0.0, gone) * share * share * opacity * shareOfLayer();
}
