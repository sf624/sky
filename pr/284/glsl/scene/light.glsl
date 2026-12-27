float cornetteShanks(float g, float mu) {
  return 3.0 / (8.0 * PI) * ((1.0 - g * g) * (1.0 + mu * mu)) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
}
// The boundary layer's sharp lobe (see MIE_PHASE), its share of the light
// in.
float sharpLobe(float mu) { return MIE_PHASE.x * cornetteShanks(MIE_PHASE.y, mu); }
// The air's, the boundary layer's and the higher aerosol's; broad: without
// that sharp lobe (the air's table keeps its light apart, see Q_AIR_LUT).
vec3 phases(float mu, bool broad) {
  return vec3(3.0 / (16.0 * PI) * (1.0 + mu * mu),
              (1.0 - MIE_PHASE.x) * cornetteShanks(MIE_PHASE.z, mu) + (broad ? 0.0 : sharpLobe(mu)),
              cornetteShanks(MIE_G_UP, mu));
}
vec3 phases(float mu) { return phases(mu, false); }

#ifdef AIR_LUT
// The light scattered once that addLight has added while onceOn (from the
// light whose shadows the clouds' map holds: the part they take): the air's
// table keeps it (see Q_AIR_LUT).
vec4 lightOnce[3] = vec4[3](vec4(0.0), vec4(0.0), vec4(0.0));
bool onceOn = false;
#endif
//[ middle clouds
// The light that the middle clouds scatter down on the air under them, from
// all sides, per unit of the light on them, times the phase (see midDeck;
// the caller sets it for each light).
float airDeck = 0.0;
//]
// Light from one source (sun or moon) scattered towards the eye at p:
// scattered once (times `direct`: less in the shadow of a cloud), plus what
// was already scattered (the table).
void addLight(vec3 p, float r, float h, vec3 od, vec4 dens, float scM, float extM,
              vec3 dir, float gain, float direct, vec2 sky, vec3 phase, vec3 view, in vec4 Tv[3], inout vec4 L[3]) {
  vec4 ms[3];
  float mus = dot(p, dir) / r;
  multiScatter(h, mus, ms);
  vec3 up = p / r, side = dir - mus * up;
  float sl = length(side);
  float cv = dot(view, up), ch = sl > 1e-5 ? dot(view, side) / sl : 0.0;
  // The air scatters that light by its own phase function, 3 / 4 (1 + the
  // cosine squared): as much again along the line the light comes along as
  // across it. So it takes the mean light plus 3 / 4 of the light's second
  // moment along the view, less an even light's (msShape): in twilight,
  // when most of the light comes level from the glow, more towards a view
  // along that line (towards the glow, and away from it: the sky opposite
  // the sun), less across it and looking down. The table's light taken as
  // even, the sky opposite a sun 4 to 5 degrees down was 0.73 to 0.88 of the
  // reference's, and the air seen from above 1.2 to 1.4 times too red.
  vec4 qh, qv, qc;
  msShape(h, mus, qh, qv, qc);
  float cz = max(1.0 - ch * ch - cv * cv, 0.0);
  vec4 q = 0.75 * (qh * (ch * ch - cz) + qv * (cv * cv - cz) + 2.0 * qc * ch * cv);
  vec4 shape[3] = vec4[3](mix(q.xxxx, q.yyyy, vec4(0.0, 0.25, 0.5, 0.75)), mix(q.yyyy, q.zzzz, vec4(0.0, 1.0, 2.0, 3.0) / 3.0),
                          mix(q.zzzz, q.wwww, vec4(0.25, 0.5, 0.75, 1.0)));
  // The aerosol scatters it by its own phase function too, forwards: its
  // share by the view, from its table (msHaze), between the same four
  // wavelengths.
  // A gap preserves the angular distribution of the open sky.
  // The light through an overcast has already scattered in the
  // cloud. Giving it the same forward peak painted a bright
  // orange line on the horizon even under a closed deck.
  q = mix(msHaze(h, mus, ch, cv), vec4(1.0), sky.y);
  vec4 haze[3] = vec4[3](mix(q.xxxx, q.yyyy, vec4(0.0, 0.25, 0.5, 0.75)), mix(q.yyyy, q.zzzz, vec4(0.0, 1.0, 2.0, 3.0) / 3.0),
                         mix(q.zzzz, q.wwww, vec4(0.25, 0.5, 0.75, 1.0)));
  bool lit = raySphere(p, dir, RG).y < 0.0;          // not behind the planet
  vec3 odl = lit ? od + depthToTop(p, dir) : vec3(0.0);
  for (int k = 0; k < 3; k++) {
    vec4 sc = uBR[k] * dens.x, sm = scM * uMA[k];
    vec4 a = Tv[k] * (sc * (1.0 + shape[k]) + sm * haze[k]) * ms[k] * sky.x;
    if (lit) {
//[ middle clouds
      vec4 tl = exp(-(uBR[k] * odl.x + extM * uMA[k] * odl.y + uBO[k] * odl.z));
      vec4 once = direct * tl * (sc * phase.x + sm * mix(phase.z, phase.y, dens.w));
      a += once + airDeck * tl * (sc + sm);
//| without
      vec4 once = direct * exp(-(uBR[k] * odl.x + extM * uMA[k] * odl.y + uBO[k] * odl.z)) * (sc * phase.x + sm * mix(phase.z, phase.y, dens.w));
      a += once;
//]
#ifdef AIR_LUT
      if (onceOn) lightOnce[k] += gain * once;
#endif
    }
    L[k] += gain * a;
  }
}
#ifdef AIR_LUT
// The light of the boundary layer's sharp lobe from dir, scattered once at
// p towards the eye, without its phase (sharpLobe): the part of addLight's
// once that the air's table keeps apart (see Q_AIR_LUT).
void addSharp(vec3 p, vec3 od, vec4 dens, float scM, float extM, vec3 dir, float gain, inout vec4 S[3]) {
  if (raySphere(p, dir, RG).y >= 0.0) return;          // behind the planet
  vec3 odl = od + depthToTop(p, dir);
  for (int k = 0; k < 3; k++) S[k] += gain * scM * dens.w * uMA[k] * exp(-(uBR[k] * odl.x + extM * uMA[k] * odl.y + uBO[k] * odl.z));
}
#endif
