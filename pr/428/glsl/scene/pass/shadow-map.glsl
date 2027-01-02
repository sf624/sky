// A layer (uLayer) of a map of the clouds' depths along uDir, uRes texels
// square.
void main() {
  vec3 ax, ay;
  mapAxes(uDir, ax, ay);
  columnOnly = uColumnMap;
#ifdef SHADOW_FOUR
  vec4 o[4];
  shadowFour(gl_FragCoord.xy / uRes * 2.0 - 1.0, uDir, ax, ay, int(uLayer), o);
  outFour[0] = o[0];
  outFour[1] = o[1];
  outFour[2] = o[2];
  outFour[3] = o[3];
#else
  outColor = shadowTexel(gl_FragCoord.xy / uRes * 2.0 - 1.0, uDir, ax, ay, int(uLayer),
    uColumnMap == 0.0 && uLayer == 0.0 && gl_FragCoord.x < 1.0 && gl_FragCoord.y < 1.0);
#endif
}
