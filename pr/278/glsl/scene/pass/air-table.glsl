// One texel of the air's table (see Q_AIR_LUT), slice uLutSlice: the air
// marched from the eye along the texel's direction to the slice's distance
// (or to the end of the ray, if nearer), as main marches it with
// LUT_NV, LUT_NSHADE and LUT_NFAR samples (the level's own, but at least 14,
// 6 and 10: more than low's; with 14 at max, the air seen from 40 km, whose
// light comes from the far end of the ray where the samples are sparse,
// was a little darker than the march's), and
// without the clouds' shadows; in the slices round LUT_SEA, from the sea's
// surface up through the whole air, under the light raised by (k -
// LUT_SEA) lutSeaSpan; in LUT_END, from the eye to the end of the ray.
uniform float uLutSlice;
// Each slice in two draws with seven targets (Q_LUT_MRT 7): 0, the parts 0
// to 6 of the table; 1, the sharp lobe's (7 to 12). With four, in four: 0,
// the light and the depth (0 to 3); 1, the light scattered once (4 to 6);
// 2 and 3, the sharp lobe's (7 to 10, 11 and 12). A draw of the sharp
// lobe's light marches the same samples, but only for that light.
uniform float uLutPart;
const int LUT_NV = Q_NV > 14 ? Q_NV : 14, LUT_NSHADE = Q_NSHADE > 6 ? Q_NSHADE : 6, LUT_NFAR = Q_NFAR > 10 ? Q_NFAR : 10;
void main() {
  vec2 uv = vec2(mod(gl_FragCoord.x, LUT_AZ), gl_FragCoord.y) / vec2(LUT_AZ, LUT_EL);
  bool sea = abs(uLutSlice - LUT_SEA) < 2.5;
  float alt = sea ? LUT_SEA_ALT : uAlt;
  // (The sea's slices: the sky turned about the axis square to the
  // light's vertical, the light raised by (k - LUT_SEA) lutSeaSpan, as
  // over a place on the sea that far towards it or away.)
  vec3 lh = vec3(uLutLight.x, 0.0, uLutLight.z);
  lh = dot(lh, lh) > 1e-8 ? normalize(lh) : vec3(1.0, 0.0, 0.0);
  float rot = sea ? (uLutSlice - LUT_SEA) * lutSeaSpan() : 0.0;
  vec3 ax = cross(lh, vec3(0.0, 1.0, 0.0));
  vec3 sunD = cos(rot) * uSun + sin(rot) * cross(ax, uSun) + (1.0 - cos(rot)) * dot(ax, uSun) * ax;
  vec3 moonD = cos(rot) * uMoon + sin(rot) * cross(ax, uMoon) + (1.0 - cos(rot)) * dot(ax, uMoon) * ax;
  vec3 o = vec3(0.0, RG + alt, 0.0), d = lutDir(uv, vec3(0.0, 1.0, 0.0), alt);
  vec2 top = raySphere(o, d, RT);
  float tmax = max(top.y, 0.0);
  vec2 tg = raySphere(o, d, RG);
  if (tg.x > 0.0 && tg.x < 1e8) tmax = tg.x;
  // From above the air, the ray is marched from where it enters it (t0; 0
  // from inside), and the slices' distances count from there (see lutZ).
  float t0 = min(max(top.x, 0.0), tmax);
  // (From high up, by the heights too: see lutQ.)
  float tk = LUT_T0 * pow(LUT_T1 / LUT_T0, uLutSlice / (LUT_S - 1.0));
  if (lutHeightShare() > 0.0) tk = lutSliceT(o, d, t0, uLutSlice);
  if (uLutSlice < LUT_S - 0.5) tmax = min(tmax, t0 + tk);
  float betaM = BETA_M * uHaze, extM = betaM * MIE_EXT;
  vec3 phaseSun = phases(dot(d, sunD), true), phaseMoon = phases(dot(d, moonD), true);
  bool sharp = uLutPart > (Q_LUT_MRT > 4 ? 0.5 : 1.5);
  vec3 od = vec3(0.0);
  vec4 L[3], Tv[3], S[3], M[3];   // S, M: the sharp lobe's light from the sun, the moon
  for (int k = 0; k < 3; k++) { L[k] = vec4(0.0); S[k] = vec4(0.0); M[k] = vec4(0.0); }
  float sa = tmax, sb = tmax, prev = t0;
  // A long ray has more samples, up to 4 times the level's: with 20 from
  // the eye to the end of a ray that runs 1000 km to the top along the
  // horizon, the first steps were 2.5, 7.5 and 12.5 km long, where a
  // slice of 150 km had steps of 0.4 to 3 km. In haze the light of the air
  // comes from those first km: the whole ray's light (LUT_END) came out
  // darker than a slice's, and clouds at the horizon, whose air is read
  // from the slices, stood out pale against the haze beside them. The
  // first step is now some 0.4 km on every ray.
  float more = clamp(sqrt((tmax - t0) / 150.0), 1.0, 4.0);
  int nv = int(ceil(float(LUT_NV) * more)), ns = int(ceil(float(LUT_NSHADE) * more)), nf = int(ceil(float(LUT_NFAR) * more));
  int n = nv, j = 0;
  if (uSunI > 0.0 && shadowSpan(o, d, tmax, sunD, sa, sb)) {
    // (A shadow wholly before the air is none.)
    if (sb <= t0) { sa = tmax; sb = tmax; }
    else {
      sa = max(sa, t0);
      n = sb < tmax ? nv + ns + nf : nv + ns;
      if (sa <= t0) j = nv;
    }
  }
  float gain = 1.0 / max(uLutScale, 1e-30);
  bool sunLight = dot(uLight, uSun) > 0.999;
  // The samples spread as from orbit already where the slices count the
  // heights (lutHeightShare): there many slices end in the dense air near
  // the sea, far from the eye, where f^2 left the last steps longest. With
  // f^2 up to 40 km, a deck straight down from 40 km came out 1.2 levels
  // brighter than a march of six times the samples, heaps 25 to 30 degrees
  // down 2.5 darker; with this, within 0.4 from 20 km up.
  float runShare = max(orbitShare(), lutHeightShare());
  for (int i = 0; i < LONG_N(4 * (LUT_NV + LUT_NSHADE + LUT_NFAR)); i++) {
    if (j >= n) break;
    float t1;
    if (j < nv) {
      float f = (float(j) + 1.0) / float(nv);
      t1 = t0 + (sa - t0) * f * f;
      if (runShare > 0.0) t1 = t0 + (sa - t0) * airRunOf(f, o, d, t0, sa, runShare);
    } else if (j < nv + ns) {
      float f = (float(j - nv) + 1.0) / float(ns);
      t1 = sa + (sb - sa) * f * f;
      if (runShare > 0.0) t1 = sa + (sb - sa) * airRunOf(f, o, d, sa, sb, runShare);
    } else {
      float f = (float(j - nv - ns) + 1.0) / float(nf);
      t1 = sb + (tmax - sb) * f * f;
      if (runShare > 0.0) t1 = sb + (tmax - sb) * airRunOf(f, o, d, sb, tmax, runShare);
    }
    j++;
    float dt = t1 - prev;
    vec3 p = o + d * (prev + 0.5 * dt);
    prev = t1;
    float r = length(p);
    float h = max(r - RG, 0.0);
    vec4 dens = densities(h) * vec4(dt, dt, dt, 1.0);
    od += 0.5 * dens.xyz;
    float scM = betaM * dens.y;
    // The clouds' shadows, by their mean (shadeMean): below the tops, a deck
    // lets through little of the light (the table has no place for them;
    // without this, the air under a deck shone orange at its far edge at dusk).
    float direct = shadeMean(p, h);
    if (sharp) {
      if (uSunI > 0.0) addSharp(p, od, dens, scM, extM, sunD, uSunI * gain * (sunLight ? direct : 1.0), S);
      if (uMoonI > 0.0) addSharp(p, od, dens, scM, extM, moonD, uMoonI * gain * (sunLight ? 1.0 : direct), M);
    } else {
      for (int k = 0; k < 3; k++) Tv[k] = exp(-(uBR[k] * od.x + extM * uMA[k] * od.y + uBO[k] * od.z));
//[ middle clouds
      float low = 1.0 - smoothstep(0.6, 2.0, h), sky = (low > 0.0 ? mix(1.0, underAt(p.xz), low) : 1.0) * midUnder(h);
      // (What the layer scatters down, from the light its shadows are of: see midDeck.)
      airDeck = sunLight ? midDeck(h, dot(p, sunD) / r, p.xz) : 0.0;
//| without
      float low = 1.0 - smoothstep(0.6, 2.0, h), sky = low > 0.0 ? mix(1.0, underAt(p.xz), low) : 1.0;
//]
      onceOn = sunLight;
      if (uSunI > 0.0) addLight(p, r, h, od, dens, scM, extM, sunD, uSunI * gain, sunLight ? direct : 1.0, sky, phaseSun, d, Tv, L);
      onceOn = !sunLight;
//[ middle clouds
      airDeck = sunLight ? 0.0 : midDeck(h, dot(p, moonD) / r, p.xz);
//]
      if (uMoonI > 0.0) addLight(p, r, h, od, dens, scM, extM, moonD, uMoonI * gain, sunLight ? 1.0 : direct, sky, phaseMoon, d, Tv, L);
//[ middle clouds
      airDeck = 0.0;
//]
    }
    od += 0.5 * dens.xyz;
  }
#if Q_LUT_MRT > 4
  outLut0 = sharp ? S[0] : L[0];
  outLut1 = sharp ? S[1] : L[1];
  outLut2 = sharp ? S[2] : L[2];
  outLut3 = sharp ? M[0] : vec4(od, 0.0);
  outLut4 = sharp ? M[1] : lightOnce[0];
  outLut5 = sharp ? M[2] : lightOnce[1];
  outLut6 = lightOnce[2];
#else
  int part = int(uLutPart + 0.5);
  outLut0 = part == 0 ? L[0] : part == 1 ? lightOnce[0] : part == 2 ? S[0] : M[1];
  outLut1 = part == 0 ? L[1] : part == 1 ? lightOnce[1] : part == 2 ? S[1] : M[2];
  outLut2 = part == 0 ? L[2] : part == 1 ? lightOnce[2] : S[2];
  outLut3 = part == 0 ? vec4(od, 0.0) : M[0];
#endif
}
