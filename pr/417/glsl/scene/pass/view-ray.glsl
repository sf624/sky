uniform float uLandOn;
#ifndef LAND_PASS
uniform highp usampler2D uSurface;
// Zero means sky. The cloud passes still use the intersection with the
// sea sphere to find the near side of their layer: even an upward ray
// can meet a mountain beyond the clouds.
float surfaceEnd(float scale) {
  ivec2 ij = ivec2(min(gl_FragCoord.xy * scale, uRes - 1.0));
  return uintBitsToFloat(texelFetch(uSurface, ij, 0).x);
}
#endif
// The ray of this pixel, of the picture's uRes (scale 2: every second
// pixel's, for the first stage of the clouds' light): from the eye o along
// d to tmax, where it leaves the air or meets the sea (ground).
void viewRay(float scale, float spread, vec2 jitter, out vec3 o, out vec3 d, out float tmax, out bool ground) {
  vec2 uv = ((gl_FragCoord.xy * scale + jitter * spread) * 2.0 - uRes) / uRes.y;
  d = normalize(uCam * vec3(uv * uTan, 1.0));
  o = vec3(0.0, RG + uAlt, 0.0);
  // (0 for a ray from above the air that misses it.)
  tmax = max(raySphere(o, d, RT).y, 0.0);
  vec2 tg = raySphere(o, d, RG);
  ground = tg.x > 0.0 && tg.x < 1e8;
  if (ground) tmax = tg.x;
}
