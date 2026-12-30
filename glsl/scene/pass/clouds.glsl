// The low clouds along each ray, before the scene, which reads them: on
// its own, the march and the light of the clouds compile in a time of their
// own on Direct3D 11 (ANGLE), beside the scene's (see the cirrus's pass).
void main() {
  shadowAxes();
  vec3 o, d;
  float tmax;
  bool ground;
  viewRay((uStage == 0.0 ? 2.0 : 1.0) * Q_PASS, Q_PASS, uStage == 0.0 ? uMapJitter + uMapNewShift - 0.5 : uJitter, o, d, tmax, ground);
  float Tc = 1.0, tBar = -1.0, sOne = 0.0, sMany = 0.0, sAmb = 0.0, sLean = 0.0;
  vec4 mapA = vec4(cloudMiss(ground)), mapB = vec4(0.0);
  vec2 top = raySphere(o, d, RG + CT), base = raySphere(o, d, RG + CB);
  float ta = max(uAlt > CT ? top.x : uAlt < CB ? base.y : 0.0, 0.0);
  float tb = min(ground ? (uAlt < CB ? -1.0 : base.x) : top.y, uAlt > ORBIT_KM.x ? marchReach(600.0, CT) : 600.0);
  if (uLandOn > 1.0 && uStage == 1.0) {
    float t = surfaceEnd(Q_PASS);
    if (t > 0.0) tb = min(tb, t);
  }
  if (uCloud > 0.0 && tb > ta) {
    // (Q_GOLD: the march's jitters over the frames, here and for the
    // light's point (tauStar), step by the golden ratio and the plastic
    // number. IGN shifted along the diagonal each frame runs through its
    // values unevenly at each pixel; with low's long steps the light's point
    // stayed in the mean at rest as a fine diagonal hatch over the bases.)
#if Q_GOLD
    float jitter = fract(ign(gl_FragCoord.xy) + 0.618034 * mod(uPass, 4096.0));
#else
    float jitter = ign(gl_FragCoord.xy + 5.588238 * uPass);
#endif
    clouds(o, d, ta, tb, jitter, Tc, sOne, sMany, sAmb, sLean, tBar, mapA, mapB);
  }
  if (uStage == 0.0) {
    outClouds = uvec4(halfPair(mapA.xy), halfPair(mapA.zw), halfPair(mapB.xy), halfPair(mapB.zw));
  } else {
    outClouds = floatBitsToUint(vec4(tBar, sOne + sMany, sAmb, sLean));
    gl_FragDepth = Tc;
  }
}
