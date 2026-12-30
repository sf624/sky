// ---------- Mist under and over a closed low deck ----------
// Under a stratus or stratocumulus the air is mixed: its relative humidity
// rises to 100 % at the base, the haze's particles swell in it, and sight
// fails towards the base. How wet that air is, uWet (low.wet in the JS: 0 a
// dry overcast, 1 rain), says how much. The extinction x km under the base
// is mistOf.x / (1 + x / MIST_X) per km: near saturation the extinction grows
// about as 1 / (1 - humidity), and the humidity falls by some 0.045 for each
// 100 m under the base. At the base MIST.x * (MIST.y^uWet - 1)
// per km, from 0 in dry weather to 9 in rain (sight 430 m, 1.37 per km
// 100 m under the base and 0.2 at the sea).
// Over the base, where the cloud itself takes over, it is gone within
// MIST_UP km. Round the tops lies a second, thinner mist, MIST_TOP.x per km
// at their mean level and e times less each MIST_TOP.y km over it (MIST_IN
// under it: a longer tail lay bright over the far base): a smooth
// sheet (uLow.w) dissolves into it, over cells there is MIST_TOP.z of it.
// The mist is grey: droplets of a micrometre and more take all colours
// alike. The haze slider's aerosol takes part by the power MIST_HAZE (at a
// given water, sight falls with the droplets' number to the power 0.65).
// It is there as far as the layer is a sheet (its form) and closes over
// (deckCover, squared): none among heaps, all of it under a closed deck.
const vec3 MIST_TOP = vec3(2.05, 0.32, 0.05);
const float MIST_IN = 0.03;
// The light down through a deck stands even in the mist: the share of it
// that goes back up there (throughDeck's r).
const float MIST_BACK = 0.35;
vec2 mistOf = vec2(0.0);   // on this ray: the extinction at the base and at the tops, per km
vec2 mistAt = vec2(0.0);   // the levels of the base and of the tops, km
// What each sends to the eye where it hides all behind it.
vec4 mistJ[3] = vec4[3](vec4(0.0), vec4(0.0), vec4(0.0)), mistK[3] = vec4[3](vec4(0.0), vec4(0.0), vec4(0.0));
// The angular factor of the light at the base, for a reflection on the sea.
float mistEscape(float cosine) { return throughDeck(0.0, 1.0, cosine, MIST_BACK).y; }
float mistView = 1.0;
// The two extinctions at h km (sum false), or their sums over the heights from their levels.
vec2 mistLaw(float h, bool sum) {
  vec2 x = h - mistAt;
  float y = clamp(1.0 - x.x / MIST_UP, 0.0, 1.0), g = 1.0 + max(-x.x, 0.0) / MIST_X, s = x.y > 0.0 ? MIST_TOP.y : MIST_IN, e = exp(-abs(x.y) / s);
  return mistOf * (sum ? vec2(x.x < 0.0 ? -MIST_X * log(g) : MIST_UP / 3.0 * (1.0 - y * y * y), sign(x.y) * s * (1.0 - e))
                       : vec2(mistLevel(x.x), e));
}
// The mist from t0 to t1 along the ray. Its depths are the mean over the
// heights between the ends, times the way. Returns what the eye gets of the
// lower one's light (x) and of the upper one's (y), the nearer first, the
// depth of both (z), and that with the lower one as thick all the way as
// where the piece starts (w), for the air's light: of a long way the eye gets
// only the near end's, and with the mean the horizon stood as an edge, rays to
// the base through thicker mist on its one side, to the sea on the other.
vec4 mistStep(vec3 d, float t0, float t1) {
  if (mistOf.x <= 0.0 || t1 <= t0) return vec4(0.0);
  float h0 = heightAt(d * t0), h1 = heightAt(d * t1), dh = h1 - h0;
  vec2 m = max((t1 - t0) * (abs(dh) > 0.002 ? (mistLaw(h1, true) - mistLaw(h0, true)) / dh : mistLaw(0.5 * (h0 + h1), false)), 0.0);
  vec2 e = exp(-m);
  return vec4((1.0 - e) * (dh > 0.0 ? vec2(1.0, e.x) : vec2(e.y, 1.0)), m.x + m.y,
              m.y + (h0 < mistAt.x ? (t1 - t0) * mistLaw(h0, false).x : m.x));
}
// Of the light scattered along a uniform path of optical depth own,
// what is left if a second medium of depth other is mixed through it.
// Use it both ways, for the air in mist and for the mist in air.
vec4 mistShare(vec4 own, vec4 other) {
  own = max(own, vec4(1e-4));
  return (own / (own + other)) * (1.0 - exp(-own - other)) / (1.0 - exp(-own));
}
// The mist of this ray (o, d; its end at tmax): the layer and the light
// where the ray first meets it (at the eye, from inside or below). Returns
// that distance.
float mistFor(vec3 o, vec3 d, float tmax) {
  if (uWet <= 0.0 || uCloud <= 0.4) return 0.0;
  float t0 = 0.0, over = CB + 0.3 + uLow.x + 1.1 * uLow.y + 3.0 * MIST_TOP.y;
  if (uAlt > over) {
    t0 = eyeSphere(o, d, over).x;
    if (t0 < 0.0 || t0 > tmax) return 0.0;
  }
  vec3 p = o + d * t0;
  float cover = deckCover(p.xz);
  Layer a = cloudLayer(p.xz + uDrift, 6.0, cloudAt(p.xz));
  mistOf.x = mistBase(cover, a.form);
  mistOf.y = cover * cover * (1.0 - a.form) * pow(uHaze, MIST_HAZE) * MIST_TOP.x * mix(MIST_TOP.z, 1.0, uLow.w) * uWet;
  if (mistOf.x <= 0.0) return t0;
  // (A closed sheet's tops stand at some three quarters of the layer's depth: tTop in cloudShape.)
  mistAt = vec2(a.level, a.level + 0.75 * a.depth);
  vec3 up = normalize(p);
  float mu0 = max(dot(up, uLight), 0.0), tDown = mix(1.0, UNDER, cover), spread = baseSpread(dot(up, uSun), tDown, 1.0, p.xz);
  // Below: the light of the deck, as its base is lit (throughDeck,
  // baseSpread), by its mean depth: that which leaves the air under it
  // UNDER of the sky's light (underAt).
  mistView = mistEscape(dot(d, up));
  vec2 below = throughDeck(mu0, tDown, dot(d, up), MIST_BACK) * vec2(1.0 - spread, 1.0 + spread);
  // The upper mist gets the deck's diffuse light. A second forward lobe
  // all the way along a grazing ray painted a yellow band at the horizon.
  vec2 above = vec2(0.23 * sqrt(mu0) / PI, 1.6);
//[ middle clouds
  below *= midUnder(0.0);
  above *= midUnder(0.0);
//]
  bool lit = uLightI > 0.0 && raySphere(p, uLight, RG).y < 0.0;
  vec3 ol = lit ? depthToTop(p, uLight) : vec3(0.0);
  float extM = BETA_M * uHaze * MIE_EXT;
  vec4 msS[3], msM[3];
  cloudSky(CB, dot(up, uSun), msS);
  cloudSky(CB, dot(up, uMoon), msM);
  for (int k = 0; k < 3; k++) {
    vec4 unit = uSkyEnc * textureLod(uSkyLight, vec2(0.5 / 16.0, (float(k) + 0.5) / 3.0), 0.0);
    vec4 sky = 2.0 * uSunI * unit * msS[k] + SKY_UNIT * (2.0 * uMoonI * msM[k] + 0.5 * uNight * pow(uWL[k], vec4(-3.0)));
    vec4 beam = lit ? uLightI * exp(-(uBR[k] * ol.x + extM * uMA[k] * ol.y + uBO[k] * ol.z)) : vec4(0.0);
    mistJ[k] = below.x * beam + below.y * sky;
    mistK[k] = above.x * beam + above.y * sky;
  }
  return t0;
}
