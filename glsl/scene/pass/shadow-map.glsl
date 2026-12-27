// A layer (uLayer) of a map of the clouds' depths along uDir, uRes texels
// square.
void main() {
  vec3 ax, ay;
  mapAxes(uDir, ax, ay);
  columnOnly = uColumnMap;
  outColor = shadowTexel(gl_FragCoord.xy / uRes * 2.0 - 1.0, uDir, ax, ay, int(uLayer),
    uColumnMap == 0.0 && uLayer == 0.0 && gl_FragCoord.x < 1.0 && gl_FragCoord.y < 1.0);
}
