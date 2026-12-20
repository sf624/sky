// The middle clouds' depth straight up, layer 4 of the light's map (see
// midColumns), uRes texels square: of the field as it is (x), smoothed
// over some 300 m (y) and over a kilometre (z).
void main() {
  vec2 w = gl_FragCoord.xy / uRes * 2.0 - 1.0, v = SHADOW_K * w / (1.0 - abs(w));
  vec2 texel = mapTexel(v, uRes, SHADOW_K);
  // (v along the axes of midColumns: -z and -x; the plane lies level at the eye, each sample on the sphere of its
  // own height, as midColumns looks a place up by its place across. On a parabola of RG, the map was marched too
  // high far off: 0.45 km at 1000 km from under the eye, 2.3 km at 1500, and from some 1000 to 1200 km on it read
  // no column at all. Up to ORBIT_KM.x the parabola still, as the views there were tuned: the sphere moved them by
  // up to 5 levels in a few pixels, the march's own noise, and the places there are within some 1000 km. From
  // there to ORBIT_KM.y it goes over to the sphere (orbitShare), with no jump at 40 km.)
  float vv = dot(v, v);
  float lod = max(log2(0.5 * max(texel.x, texel.y) / TEXEL_KM), 0.0);
  vec3 tau = vec3(0.0);
  const int N = 8;
  for (int i = 0; i < LONG_N(3 * N); i++) {
    float hh = uMid.z + uMid.w * (float(i / 3) + 0.5) / float(N);
    float r = RG + hh;
    float par = -vv / (2.0 * RG) + (hh - uAlt);
    vec3 q = vec3(-v.y, uAlt > ORBIT_KM.x ? mix(par, hh - uAlt - vv / (r + sqrt(max(r * r - vv, 0.0))), orbitShare()) : par, -v.x);
    float den = midExtinction(midDensity(q, max(lod, i % 3 == 0 ? 0.0 : i % 3 == 1 ? 1.8 : 4.0), false, false)) * uMid.w / float(N);
    tau += den * vec3(equal(ivec3(i % 3), ivec3(0, 1, 2)));
  }
  outColor = vec4(tau / (tau + SHADOW_ENC), 0.0);
}
