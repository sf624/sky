// The distance along this pixel's view ray at which it enters the air
// (airIn): 0 from an eye inside the air. The air is marched, and its table
// read, from there.
float tAir = 0.0;
// The pixel's view ray and its constants for the table's slices (lutRayOf),
// where they count the heights the ray passes (see lutQ).
vec3 lutD = vec3(0.0, -1.0, 0.0);
vec4 lutRay = vec4(0.0);

#if Q_AIR_LUT || defined(AIR_LUT)
// ---------- The air's light as a table (Q_AIR_LUT) ----------
// At the levels with a table, the scene marches the air of each pixel no
// more: the light the air scatters
// towards the eye and its optical depth are made ahead, for the view rays of
// LUT_AZ by LUT_EL directions round the eye and LUT_S distances along each
// (AIR_LUT, a program of fs of its own), as Hillaire (2020) makes his
// sky-view and aerial-perspective tables, and the scene reads them where
// each layer and the end of its ray lie. Directions: the azimuth from the
// sun's, squeezed towards it (the glow), and the elevation from the
// horizon, squeezed towards it (the horizon at v = LUT_VH). Distances: from
// LUT_T0 to LUT_T1, evenly in their log (from 12 km up the slices also
// count the heights the ray passes: lutQ). Five more slices hold the sky as
// the sea sees it (from its surface, the whole way: skyAt), round LUT_SEA,
// and one the whole ray, to the sea or out of the air (LUT_END). The sea's
// five are for places on the sea where the light stands higher or lower
// than over the eye's (lutSeaSpan): the sea seen from 40 km reaches 700
// km, 6 degrees round the Earth, and one slice made under the eye, at the
// light's height there, left the sea towards a setting sun mirroring a sky
// too dark (from 40 km, 2 to 7 degrees below the horizon, 8 levels darker
// than a march of many samples). All in one 3D texture: thirteen parts of
// its depth, LUT_S + 6 slices each (LUT_N), hold the
// three vec4 of the light (0 to 2), the depth (3), the three vec4 of the
// part of the light scattered once that the clouds' shadows take (4 to 6),
// and three vec4 each of the light of the boundary layer's sharp lobe from
// the sun (7 to 9) and from the moon (10 to 12); and two spare layers at
// its end, which nothing reads (see LUT_DRAWS). (Parts along the depth, not
// side by side in its width: AIR_LUT draws straight into the slices, each a
// layer, where a part beside another had to be drawn apart and copied in,
// 462 copies a table that took Direct3D 11 some 2 s.)
// That lobe's light is kept without its phase (sharpLobe), which the scene
// applies for each pixel: it is some 4 degrees wide round the light, where
// the table's texels lie 1 to 3 degrees apart high in the sky, too far
// apart for its peak. (Before, the scene marched the air within 8 degrees
// of the sun and the moon: a second way through the air, which Direct3D 11
// took 1.5 s longer to compile.) The rest of the light, with the broad
// lobes and the air's phase, is the table's.
// The light is divided by uLutScale (the light of the air the stronger of
// the sun and the moon makes) to keep half floats' range by night.
// The sizes are the level's (`airLut` in QUALITY).
const float LUT_AZ = float(Q_LUT_AZ), LUT_EL = float(Q_LUT_EL), LUT_S = float(Q_LUT_S), LUT_T0 = 0.05, LUT_T1 = 1200.0;
const float LUT_SEA = LUT_S + 2.0, LUT_END = LUT_S + 5.0, LUT_N = LUT_S + 6.0, LUT_PARTS = 13.0, LUT_SEA_ALT = 0.002;
// The light's height over the sea at the sea's slices LUT_SEA - 2 to + 2,
// in steps of lutSeaSpan, against over the eye: a half of the angle to the
// farthest sea seen.
float lutSeaSpan() { return 0.5 * max(acos(clamp(RG / (RG + uAlt), 0.0, 1.0)), 1e-3); }
uniform float uLutScale;
// The stronger light (the sun's or the moon's direction), which the
// azimuth is measured from: the table's seam, behind it, then lies where its
// light is the same on either side (from the sun's, the moonlit sky stepped
// there).
uniform vec3 uLutLight;
// The light's way along the ground at a place whose up is `up`, and the way across it.
void lutAxes(vec3 up, out vec3 sh, out vec3 side) {
  sh = uLutLight - up * dot(uLutLight, up);
  sh = dot(sh, sh) > 1e-8 ? normalize(sh) : normalize(cross(up, vec3(0.0, 0.0, 1.0)));
  side = cross(up, sh);
}
// The horizon's elevation (radians, negative) at a height of alt km.
float lutHorizon(float alt) { return -acos(clamp(RG / (RG + max(alt, 0.0)), 0.0, 1.0)); }
// Above the horizon, v's share of the rows above it for x, the
// elevation's share of the way from the horizon to the zenith: its square
// root (dense near the horizon), and from above 1.6 km more rows where the
// rays graze the boundary layer's top (BL.x): along such a ray the haze
// ends within some 0.6 km of height, and the ray's depth and light change
// several times over within a degree. With the square root alone a row
// spanned 0.8 km of that height at 4 km, 1.5 km at 11 km: the table mixed
// rays on either side of the top, and the sky at the horizon in twilight
// showed a band, the lower edge of a setting sun a red row (its depth from
// the table some 50 % too deep in the haze). An arctangent step adds some
// 5 rows there (LUT_WARP); a twelfth of the rows comes from below the
// horizon, where the sky changes slowly but near the horizon (LUT_VH: the
// horizon at 5/12 of the rows, not half).
const float LUT_VH = floor(LUT_EL * 5.0 / 12.0 + 0.5) / LUT_EL, LUT_WARP = 0.05;
float lutWarp(float x, float alt) {
  float c = LUT_WARP * smoothstep(1.6, 2.6, alt);
  float r0 = RG + alt, hor = lutHorizon(alt), span = 0.5 * PI - hor;
  float el0 = -acos(min((RG + BL.x) / r0, 1.0));     // the ray that grazes the top
  float x0 = (el0 - hor) / span, w = 0.6 / (r0 * max(sin(-el0), 1e-3) * span);
  return (sqrt(x) + c * (atan((x - x0) / w) - atan(-x0 / w))) / (1.0 + c * (atan((1.0 - x0) / w) - atan(-x0 / w)));
}
vec2 lutUV(vec3 d, vec3 up, float alt) {
  vec3 sh, side;
  lutAxes(up, sh, side);
  float phi = atan(dot(d, side), dot(d, sh));
  float el = asin(clamp(dot(d, up), -1.0, 1.0)), hor = lutHorizon(alt);
  float v = el >= hor ? LUT_VH + (1.0 - LUT_VH) * lutWarp((el - hor) / (0.5 * PI - hor), alt) : LUT_VH * (1.0 - sqrt((hor - el) / (hor + 0.5 * PI)));
  return vec2(0.5 + 0.5 * sign(phi) * sqrt(abs(phi) / PI), v);
}
vec3 lutDir(vec2 uv, vec3 up, float alt) {
  vec3 sh, side;
  lutAxes(up, sh, side);
  float s = uv.x - 0.5, hor = lutHorizon(alt);
  float phi = PI * sign(s) * 4.0 * s * s;
  float q = 1.0 - uv.y / LUT_VH, el = hor - (hor + 0.5 * PI) * q * q;
  if (uv.y >= LUT_VH) {
    // (lutWarp turned back, by halving.)
    float lo = 0.0, hi = 1.0, t = (uv.y - LUT_VH) / (1.0 - LUT_VH);
    for (int i = 0; i < 24; i++) {
      float m = 0.5 * (lo + hi);
      if (lutWarp(m, alt) < t) lo = m; else hi = m;
    }
    el = hor + (0.5 * PI - hor) * 0.5 * (lo + hi);
  }
  return cos(el) * (cos(phi) * sh + sin(phi) * side) + sin(el) * up;
}
// From high up, the slices lie by the heights the ray comes through, not
// by its distance alone. Evenly in log t, counted from where the ray enters
// the air, a ray straight down from 200 km spent 48 of its 64 slices on the
// thin air above 7 km, and the next slice ran from there to the sea, where
// most of the air is. Mixed linearly in t between two such slices, the
// air's transmittance to a deck at 1.3 km was up to 6 % off in green, most
// just before the next slice, and the slices' values changed fast from
// one direction of the table to the next where they ended in the dense air:
// round the nadir lay rings at fixed angles (about 24, 38 and 47 degrees),
// the same from 40 to 400 km, 4 to 6 levels deep against a march of the air
// (straight down at a sun of 10 degrees). The coordinate of the slices (lutQ)
// mixes the old log t with the heights the ray has passed: the sum of the
// changes of lutV, the log of the height plus LUT_H0 km, from where the slices
// start to t (down to the ray's lowest point, then up again), as a share of
// that from the eye's height (or the top of the air) to the sea. Straight
// down from orbit a slice then spans 8 % of the height plus 1 km: 0.17 km
// at the deck, where it spanned 16 km of the ray. The share of the heights
// (lutHeightShare) rises from LUT_UP.x to LUT_UP.y km; below, the slices are
// as before, where the air is densest near the eye: along the horizon, the
// heights hardly change for hundreds of km.
const vec2 LUT_UP = vec2(12.0, 40.0);
const float LUT_H0 = 1.0;
float lutHeightShare() { return smoothstep(LUT_UP.x, LUT_UP.y, uAlt); }
float lutV(float h) { return -log(max(h, 0.0) + LUT_H0); }
// Along the ray from o along d, the slices starting at t0 + LUT_T0: that
// start, the ray's lowest point (its nearest to the Earth's centre, not
// before the start), and lutV at both.
vec4 lutRayOf(vec3 o, vec3 d, float t0) {
  float ts = t0 + LUT_T0, tc = max(-dot(o, d), ts);
  return vec4(ts, tc, lutV(length(o + d * ts) - RG), lutV(length(o + d * tc) - RG));
}
// The slice (0 to LUT_S - 1) at t along the ray (from o, not before ray.x),
// with the heights' share beta. The distance's part runs linearly in t
// between two slices of the log, exactly as lutZ reads the table below
// LUT_UP.x: with the log itself, a point between two slices sat up to 0.02
// of a slice elsewhere just above 12 km than just below, a step as the eye
// climbed past it.
float lutQ(vec3 o, vec3 d, float t, vec4 ray, float beta) {
  float ql = 0.0;
  if (beta < 1.0) {
    float s = max(t - ray.x + LUT_T0, LUT_T0);
    float i = min(floor(clamp(log(s / LUT_T0) / log(LUT_T1 / LUT_T0), 0.0, 1.0) * (LUT_S - 1.0)), LUT_S - 2.0);
    float ti = LUT_T0 * pow(LUT_T1 / LUT_T0, i / (LUT_S - 1.0)), tj = LUT_T0 * pow(LUT_T1 / LUT_T0, (i + 1.0) / (LUT_S - 1.0));
    ql = (i + clamp((s - ti) / (tj - ti), 0.0, 1.0)) / (LUT_S - 1.0);
  }
  float vh = lutV(length(o + d * t) - RG), vm = t <= ray.y ? vh : ray.w;
  float c = abs(vm - ray.z) + abs(vm - vh);
  return clamp(mix(ql, c / log(min(uAlt, RT - RG) / LUT_H0 + 1.0), beta), 0.0, 1.0) * (LUT_S - 1.0);
}
// The distance from t0 at which slice k ends where the heights count (lutQ
// turned back, by halving in log t: the log of the distance and the heights
// have no closed form together). (A closed form for the heights alone, from
// LUT_UP.y up, took no measurable time off the frame from 400 km, and it
// changed how the compiler built AIR_LUT: the table below 12 km came out a
// bit apart from before.)
float lutSliceT(vec3 o, vec3 d, float t0, float k) {
  float beta = lutHeightShare();
  vec4 ray = lutRayOf(o, d, t0);
  float lo = 0.0, hi = 1.0;
  for (int i = 0; i < 26; i++) {
    float m = 0.5 * (lo + hi);
    if (lutQ(o, d, t0 + LUT_T0 * pow(LUT_T1 / LUT_T0, m), ray, beta) < k) lo = m; else hi = m;
  }
  return LUT_T0 * pow(LUT_T1 / LUT_T0, 0.5 * (lo + hi));
}
#endif
#if Q_AIR_LUT
uniform highp sampler3D uAirLut;
// The air's light and depth along the direction at uv in slice z (between
// two slices, a mix of them), times f; sh: the sharp lobe's phase towards
// the sun and the moon there (sharpLobe). once: the light only, part 4 (the
// part scattered once) and the sharp lobe's of the light the clouds' map
// is of; else part 0, the sharp lobe's of both, and the depth.
void airSlice(vec2 uv, float z, float f, bool once, vec2 sh, out vec4 La[3], out vec3 oda) {
  // (Between two slices of a part, the filter mixes them; the end slices
  // are read at their centres, so a part never mixes with the next.)
  vec2 xy = vec2(clamp(uv.x, 0.5 / LUT_AZ, 1.0 - 0.5 / LUT_AZ), uv.y);
  const float N = LUT_N;
  bool moonMap = once && dot(uLight, uSun) < 0.999;
  float z0 = once ? 4.0 : 0.0, zs = moonMap ? 10.0 : 7.0, ws = moonMap ? sh.y : sh.x;
  for (int k = 0; k < 3; k++) {
    vec4 l = textureLod(uAirLut, vec3(xy, ((z0 + float(k)) * N + z + 0.5) / (LUT_PARTS * N + 2.0)), 0.0)
           + ws * textureLod(uAirLut, vec3(xy, ((zs + float(k)) * N + z + 0.5) / (LUT_PARTS * N + 2.0)), 0.0);
    if (!once) l += sh.y * textureLod(uAirLut, vec3(xy, ((10.0 + float(k)) * N + z + 0.5) / (LUT_PARTS * N + 2.0)), 0.0);
    La[k] = f * uLutScale * l;
  }
  oda = once ? vec3(0.0) : f * textureLod(uAirLut, vec3(xy, (3.0 * N + z + 0.5) / (LUT_PARTS * N + 2.0)), 0.0).xyz;
}
// The slice and the factor that airSlice reads the air from the eye to t
// km with: between the slices on either side, linearly in t (a little
// nearer the march than mixed evenly in log t); from high up, linearly in
// lutQ, which counts the heights too. (Each read of the table in the scene
// is one airSlice: Direct3D 11 compiles every call apart, and the scene
// took longer to compile.) The slices' distances count from where the ray
// enters the air (tAir: 0 from an eye inside it).
vec2 lutZ(float t) {
  float beta = lutHeightShare();
  if (beta > 0.0) return vec2(lutQ(vec3(0.0, RG + uAlt, 0.0), lutD, max(t, tAir + LUT_T0), lutRay, beta), clamp((t - tAir) / LUT_T0, 0.0, 1.0));
  t -= tAir;
  float f = 1.0;
  if (t < LUT_T0) { f = max(t, 0.0) / LUT_T0; t = LUT_T0; }
  float q = clamp(log(t / LUT_T0) / log(LUT_T1 / LUT_T0), 0.0, 1.0) * (LUT_S - 1.0);
  float i = min(floor(q), LUT_S - 2.0);
  float ti = LUT_T0 * pow(LUT_T1 / LUT_T0, i / (LUT_S - 1.0)), tj = LUT_T0 * pow(LUT_T1 / LUT_T0, (i + 1.0) / (LUT_S - 1.0));
  return vec2(i + clamp((t - ti) / (tj - ti), 0.0, 1.0), f);
}
#endif
