// The cirrus along each ray, before the scene: its program alone is the
// size of the rest of the scene's, and ANGLE on Direct3D 11 compiles the
// two at once, where the whole took minutes (Microsoft's compiler takes
// far longer than twice as long for a program twice the size).
void main() {
  vec2 uv = ((gl_FragCoord.xy + CI_JIT) * Q_CI_PASS * 2.0 - uRes) / uRes.y;
  vec3 d = normalize(uCam * vec3(uv * uTan, 1.0));
  vec3 o = vec3(0.0, RG + uAlt, 0.0);
  float tmax = max(raySphere(o, d, RT).y, 0.0);
  vec2 tg = raySphere(o, d, RG);
  if (tg.x > 0.0 && tg.x < 1e8) tmax = tg.x;
  float Th, tHigh, lkA;
  vec4 lkL;
  highCloud(o, d, tmax, Th, tHigh, lkA, lkL);
  // With both lights on (the moon in the twilight), each light's two
  // numbers as halves; with one, as floats.
  uvec2 lb = uCiLights.x > 0.0 && uCiLights.y > 0.0 ? uvec2(packHalf2x16(lkL.xy), packHalf2x16(lkL.zw))
                                                     : floatBitsToUint(uCiLights.x > 0.0 ? lkL.xy : lkL.zw);
  outCirrus = uvec4(floatBitsToUint(tHigh), packUnorm2x16(vec2(lkA, ciGlow)), lb);
  gl_FragDepth = Th;
}
