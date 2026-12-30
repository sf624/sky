// ---------- Sea ----------
// Light scattered back out of clear ocean water, per unit of light going
// in (as a matt surface would), for the twelve wavelengths: blue, and hardly
// any red. (Within what open-ocean water with 0.03 to 0.1 mg of chlorophyll
// per m3 sends back: the reflectance just below the surface of Morel and
// Maritorena, 2001, times 0.529 pi / Q above it, Q 3.5 to 4.5.)
const vec4 SEA[3] = vec4[3](
  vec4(0.026, 0.028, 0.026, 0.019), vec4(0.012, 0.0070, 0.0038, 0.0017), vec4(0.0006, 0.0004, 0.0003, 0.0002));

// The sky as the sea sees it, towards dir: a short march, enough for a
// reflection.
void skyAt(vec3 p0, vec3 dir, float betaM, float extM, out vec4 S[3]) {
  const int NS = Q_SKY_NS;
  S[0] = vec4(0.0); S[1] = vec4(0.0); S[2] = vec4(0.0);
#if Q_AIR_LUT && !defined(SKY_LIGHT)
  // (From the table's slices round LUT_SEA: the sky as the sea sees it,
  // read between them by the height of the light over that place of the
  // sea. Not for the sky's light on the clouds, drawn now and then from
  // their heights.
  // The sharp lobe's phase as the pixel's: with the table's alone, the
  // sun's glow spread wide, and mirrored in the glitter it filled the
  // clouds' shadows on the sea.)
  vec3 odS;
  vec3 up = normalize(p0);
  float dl = asin(clamp(dot(uLutLight, up), -1.0, 1.0)) - asin(clamp(uLutLight.y, -1.0, 1.0));
  airSlice(lutUV(dir, up, LUT_SEA_ALT), LUT_SEA + clamp(dl / lutSeaSpan(), -2.0, 2.0), 1.0, false, vec2(sharpLobe(dot(dir, uSun)), sharpLobe(dot(dir, uMoon))), S, odS);
#else
  float tmax = raySphere(p0, dir, RT).y;
  vec3 phaseSun = phases(dot(dir, uSun));
  vec3 phaseMoon = phases(dot(dir, uMoon));
  vec3 od = vec3(0.0);
  vec4 Tv[3];
  float prev = 0.0;
  for (int i = 0; i < LONG_N(NS); i++) {
    float f = (float(i) + 1.0) / float(NS);
    float t1 = tmax * f * f;
    float dt = t1 - prev;
    vec3 p = p0 + dir * (prev + 0.5 * dt);
    prev = t1;
    float r = length(p);
    float h = max(r - RG, 0.0);
    vec4 dens = densities(h) * vec4(dt, dt, dt, 1.0);
    od += 0.5 * dens.xyz;
    float scM = betaM * dens.y;
    for (int k = 0; k < 3; k++) {
      Tv[k] = exp(-(uBR[k] * od.x + extM * uMA[k] * od.y + uBO[k] * od.z));
    }
    if (uSunI > 0.0) addLight(p, r, h, od, dens, scM, extM, uSun, uSunI, 1.0, vec2(1.0, 0.0), phaseSun, dir, Tv, S);
    if (uMoonI > 0.0 && skyMoon) addLight(p, r, h, od, dens, scM, extM, uMoon, uMoonI, 1.0, vec2(1.0, 0.0), phaseMoon, dir, Tv, S);
    od += 0.5 * dens.xyz;
  }
#endif
}

// How much of a rough sea hides behind its own waves, seen from a direction
// with cosine c to the vertical (Smith's term for Gaussian slopes, in the
// rational form of Walter et al., 2007).
float waveShade(float c, float s2) {
  float a = c / sqrt(s2 * max(1.0 - c * c, 1e-6));
  return a < 1.6 ? (1.0 - 1.259 * a + 0.396 * a * a) / (3.535 * a + 2.181 * a * a) : 0.0;
}

// The reflectance of water (index 1.34) for light that is not polarised, by
// Fresnel's formulas, over Schlick's form of it (0.02 + 0.98 (1 - c)^5), at
// the cosine c of the angle to the face's normal: Schlick's form is too low
// from 30 to 65 degrees (0.0221 against 0.0288 at 45 degrees), and a little
// too high beyond 67.
float waterOverSchlick(float c) {
  float g = sqrt(0.7956 + c * c), a = (g - c) / (g + c), b = (c * (g + c) - 1.0) / (c * (g - c) + 1.0);
  return 0.5 * a * a * (1.0 + b * b) / (0.02 + 0.98 * pow(1.0 - c, 5.0));
}

// Maps of the waves, repeating (drawn at start). Layer 0: R, G: the slope
// of a wind sea along x and z, in units of its rms; B: the slope squared;
// A: streaks. Layer 1: fields of roughness and foam (see the waves shader).
uniform sampler2DArray uWaves;
const vec2 WIND = vec2(0.8944, 0.4472);              // the wind blows this way (x, z)
// Swell from far storms: plane waves with a whole number of crests (x, z)
// in WEATHER_KM, and the amplitude of their slope along x and z. Two
// trains, each spread over its wavelengths and directions, so that the
// crests break into groups (a few crests long and wide) instead of
// running on as parallel lines: twenty waves of about 260 m within some
// 20 degrees, and eight of about 150 m from elsewhere, weaker (rms slopes
// 0.010 and 0.004), each of an amplitude drawn at random.
const int SWELLS = 28;
const vec4 SWELL[SWELLS] = vec4[SWELLS](
  vec4(-747.0, 418.0, -0.0038, 0.0021), vec4(-678.0, 631.0, -0.0025, 0.0023),
  vec4(-721.0, 75.0, -0.0050, 0.0005), vec4(-1023.0, 330.0, -0.0011, 0.0004),
  vec4(-744.0, -228.0, -0.0038, -0.0012), vec4(-729.0, 206.0, -0.0026, 0.0007),
  vec4(-1067.0, 218.0, -0.0015, 0.0003), vec4(-1018.0, 43.0, -0.0023, 0.0001),
  vec4(-834.0, -221.0, -0.0030, -0.0008), vec4(-1094.0, 173.0, -0.0035, 0.0006),
  vec4(-891.0, -145.0, -0.0038, -0.0006), vec4(-727.0, 665.0, -0.0007, 0.0007),
  vec4(-932.0, 88.0, -0.0027, 0.0003), vec4(-918.0, 414.0, -0.0026, 0.0012),
  vec4(-893.0, 137.0, -0.0010, 0.0001), vec4(-1080.0, 294.0, -0.0021, 0.0006),
  vec4(-984.0, -5.0, -0.0014, -0.0000), vec4(-770.0, 187.0, -0.0034, 0.0008),
  vec4(-962.0, 158.0, -0.0037, 0.0006), vec4(-961.0, -160.0, -0.0048, -0.0008),
  vec4(-660.0, -1989.0, -0.0006, -0.0018), vec4(484.0, -1363.0, 0.0010, -0.0029),
  vec4(441.0, -1614.0, 0.0006, -0.0021), vec4(-1472.0, -642.0, -0.0026, -0.0012),
  vec4(-1224.0, -1456.0, -0.0007, -0.0009), vec4(-1106.0, -1134.0, -0.0004, -0.0004),
  vec4(-1616.0, -429.0, -0.0017, -0.0004), vec4(-706.0, -1636.0, -0.0005, -0.0012));

// The glitter at night as the eye sees it: separate sparkles, not their
// mean. The sea is cut into facets of FACET km, each with its own slope
// drawn from the slopes the glitter leaves to the ripples (variance s2r);
// a facet sparkles where its slope is within FACET_TOL (of that variance)
// of the one that mirrors the light to the eye (zh), as a spot of SPOT
// facets at a place of its own in the facet. Divided by the mean of that
// over all facets, so that the glitter keeps its light. The spot is read
// over the pixel's footprint (fa, fc; as the foam's breakers), so that it
// shows as a point however far. Where the footprint is wider than a facet,
// the facets are taken four at a time, level by level, as one that
// sparkles four times as often; where it holds more than a few sparkles,
// they are counted (sparkleCount). The facets stay put on the sea: a still
// holds still; in flight zh moves and they twinkle.
const float FACET = 0.0005;
const float GRAIN_FEW = 0.5, GRAIN_CELL = 1.0;       // see footprintTilt
// The variance of the slopes of a sea under a wind of u m/s (Cox and Munk, 1954).
float coxMunk(float u) { return 0.003 + 0.00512 * u; }
// The old sea: under 6 m/s the lengths of the waves follow a wind whose
// square is OLD_SEA (1 - U^2 / 36)^2 more than the wind's, in (m/s)^2 (see
// addSea). SHARP: the wave map is read at this share of the footprint's
// size, where a trilinear read keeps what the mean over the footprint
// keeps (at the footprint's own size it keeps what a box 1.6 times as wide
// would: 0.39 of a band's variance for 6 texels, against 0.66). LIFT: the
// level sea's mirrored direction is lifted by this much of the vertical
// (rough water mirrors a higher part of the sky; see addSea).
const float OLD_SEA = 18.0, SHARP = 0.62, LIFT = 0.3;
const float FACET_TOL = 0.02;
const float SPOT = 0.1;
float sparkleAt(float size, float tol, vec2 x, vec2 zh, float s2r, vec2 fa, vec2 fc, int one) {
  float tau2 = tol * s2r;
  float mean = tau2 / (s2r + tau2) * exp(-dot(zh, zh) / (s2r + tau2));
  float n = round(WEATHER_KM / size);                // facets to the map's side (a power of 2 times 1000)
  vec2 g = x / size, g0 = floor(g);
  vec2 ha = 0.5 * fa / size, hc = 0.5 * fc / size;
  vec3 cov = vec3(ha.x * ha.x + hc.x * hc.x, ha.x * ha.y + hc.x * hc.y, ha.y * ha.y + hc.y * hc.y) + vec3(SPOT * SPOT, 0.0, SPOT * SPOT);
  float det = cov.x * cov.z - cov.y * cov.y;
  float sum = 0.0;
  for (int j = -1; j <= one; j++) {
    for (int i = -1; i <= one; i++) {
      vec2 c = mod(g0 + vec2(i, j), n);
      vec2 lo = mod(c, 1000.0), hi = floor(c / 1000.0);
      vec3 h = vec3(lo, hi.x * 512.0 + hi.y + size * 7919.0);
      float u1 = hash3(h + 0.37), u2 = hash3(h + 0.71);
      vec2 sf = sqrt(-s2r * log(max(u1, 1e-7))) * vec2(cos(2.0 * PI * u2), sin(2.0 * PI * u2));
      float w = exp(-dot(zh - sf, zh - sf) / tau2);
      if (w > 1e-3) {
        vec2 e = g0 + vec2(i, j) + vec2(hash3(h + 0.13), hash3(h + 0.53)) - g;
        sum += w * exp(-0.5 * (cov.z * e.x * e.x - 2.0 * cov.y * e.x * e.y + cov.x * e.y * e.y) / det) / (2.0 * PI * sqrt(det));
      }
    }
  }
  return sum / max(mean, 1e-6);
}
// Many sparkles to a pixel: their count. A cell of the sea of the given
// size holds lam of them on average (p of its facets); its light over the
// mean is drawn as a lognormal of variance GRAIN / lam, from a hash of the
// cell, and read as value noise (bilinear between cells) at GRAIN_N points
// along the footprint. The mean stays 1 at every size; the grain gets finer
// and fainter as the count grows with distance, and holds still on the sea.
const float GRAIN = 4.0;
const int GRAIN_N = 6;
float sparkleCell(vec2 c, float n, float size) {
  c = mod(c, n);
  vec2 lo = mod(c, 1000.0), hi = floor(c / 1000.0);
  vec3 h = vec3(lo, hi.x * 512.0 + hi.y + size * 7919.0);
  return sqrt(-2.0 * log(max(hash3(h + 0.29), 1e-7))) * cos(2.0 * PI * hash3(h + 0.83));
}
float sparkleCount(float size, float p, vec2 x, vec2 fa, int one) {
  float lam = p * (size / FACET) * (size / FACET);
  float v = min(log(1.0 + GRAIN / max(lam, 1e-6)), 2.5), s = sqrt(v);
  float n = round(WEATHER_KM / size);
  float sum = 0.0;
  for (int i = 0; i < GRAIN_N * one; i++) {
    vec2 g = (x + fa * ((float(i) + 0.5) / float(GRAIN_N) - 0.5)) / size - 0.5;
    vec2 g0 = floor(g), f = g - g0;
    vec4 e = exp(s * vec4(sparkleCell(g0, n, size), sparkleCell(g0 + vec2(1.0, 0.0), n, size),
                          sparkleCell(g0 + vec2(0.0, 1.0), n, size), sparkleCell(g0 + 1.0, n, size)) - 0.5 * v);
    sum += mix(mix(e.x, e.y, f.x), mix(e.z, e.w, f.x), f.y);
  }
  return sum / float(GRAIN_N);
}
float sparkle(vec2 x, vec2 zh, float s2r, vec2 fa, vec2 fc) {
  // p: the share of facets that sparkle here. Where the footprint holds
  // few sparkles (counted at the middle of the path, zh = 0), they are
  // drawn one by one; from 1 to 8 they hand over to their count.
  float tau2 = FACET_TOL * s2r;
  float p = tau2 / (s2r + tau2) * exp(-dot(zh, zh) / (s2r + tau2));
  float across = length(fc), along = length(fa);
  float count = smoothstep(0.0, 3.0, log2(along * across / (FACET * FACET) * FACET_TOL / (1.0 + FACET_TOL)));
  float s = 0.0, c = 0.0;
  // The loops below run to a bound the compiler cannot know (one is 1):
  // unrolled, they made the whole shader heavier for the GPU even by day,
  // when no sparkle is drawn (4.5 ms of 17 at 2560 x 1440, November 2026).
  int one = int(step(0.0, uNightEye));
  if (count < 1.0) {
    float level = max(log2(along / FACET), 0.0);
    float k = floor(level), f = level - k;
    float tol = FACET_TOL * exp2(2.0 * k);
    float many = smoothstep(2.0, 32.0, FACET_TOL * exp2(2.0 * level));   // so many facets: their mean
    s = many >= 1.0 ? 1.0 : mix(mix(sparkleAt(FACET * exp2(k), tol, x, zh, s2r, fa, fc, one),
                                    sparkleAt(FACET * exp2(k + 1.0), 4.0 * tol, x, zh, s2r, fa, fc, one), f), 1.0, many);
  }
  if (count > 0.0) {
    // Cells about as wide as the footprint, or a GRAIN_N-th of its length.
    float level = max(log2(max(across, along / float(GRAIN_N)) / FACET), 0.0);
    float k = floor(level), f = level - k;
    float a = sparkleCount(FACET * exp2(k), p, x, fa, one) - 1.0, b = sparkleCount(FACET * exp2(k + 1.0), p, x, fa, one) - 1.0;
    c = max(1.0 + ((1.0 - f) * a + f * b) / sqrt((1.0 - f) * (1.0 - f) + f * f), 0.0);
  }
  return mix(s, c, count);
}

// Foam (see addSea). The slope that breaks a crest is that of the middle
// band's longer waves (A of layer 1 of the wave map; given BODY of a
// band's variance), with CAP of the longest band's and of the shortest
// one's (CAP_VAR: the variance of the three, in units of one band's).
// FRESH, AGED: of the whitecaps' cover, the share that is breaking now, and
// the share that carries aged foam; aged foam is read WIDE of the middle
// band's tile wide, with LONG0 of the long band's slope. GROUP: the
// variance that a noise adds to the slope that breaks (the fresh foam's,
// the aged foam's), so that the foam does not repeat with the band's map:
// see addSea. FOAM: what thick
// fresh foam, the lace of aged foam and the plume of bubbles under it send
// back of the light (Whitlock et al., 1982: fresh foam some 0.5 to 0.6;
// their sum over the cover is about a quarter of it, near Koepke's 0.22,
// 1984). PLUME: the plume's colour, white light that has gone some 3 m
// through clear water (the absorption of Pope and Fry, 1997): pale
// blue-green.
const float BODY = 0.36, WIDE = 8.0 / 512.0, LONG0 = 0.3;
const vec2 CAP = vec2(0.25, 0.3), GROUP = vec2(0.5, 0.5);
const float CAP_VAR = BODY + 0.25 * 0.25 + 0.3 * 0.3 + 0.5;
const float FRESH = 0.3, AGED = 0.35;
const vec3 FOAM = vec3(0.5, 0.18, 0.08);
const vec4 PLUME[3] = vec4[3](
  vec4(0.98, 0.98, 0.97, 0.96), vec4(0.93, 0.88, 0.84, 0.76), vec4(0.48, 0.42, 0.33, 0.25));
// The share of a normal variable that lies over t standard deviations (in
// the logistic form of Page, 1977: within 1.4e-4), and the t that a share
// p lies over (that form, solved for t: a cubic with one root).
float tail(float t) { return 1.0 / (1.0 + exp(clamp(1.5976 * t * (1.0 + 0.04417 * t * t), -30.0, 30.0))); }
float tailAt(float p) {
  float r = 0.5 * log(1.0 / p - 1.0) / 0.035283;     // t^3 + t / 0.04417 = r
  return 5.494 * sinh(asinh(r / 41.46) / 3.0);
}

// The facets that mirror the clouds to the eye (see addSea). The slopes of
// a rough sea along the view and across it are normal numbers (Cox and
// Munk, 1954), of which the eye sees those that face it: the slope along
// the view, in standard deviations, is over a bound (turned). mirrorSlope:
// the j-th of four such slopes, one from each quarter of that part of the
// slopes, at jit.x (0 to 1) in the quarter; across the view, all the
// slopes, a quarter apart from jit.y on. mirrorWeight: what a facet counts for, at the cosine c of
// the view to it: its area as the eye sees it, times its reflectance.
vec2 mirrorSlope(int j, vec2 jit, float turned, vec2 ua) {
  float a = (float(j) + jit.x) * 0.25, b = fract(jit.y + 0.25 * float((2 * j + 1) % 5 % 4));
  vec2 z = vec2(tailAt(clamp(a * tail(turned), 1e-4, 0.9999)), tailAt(clamp(b, 1e-3, 0.999)));
  return z.x * ua + z.y * vec2(-ua.y, ua.x);
}
float mirrorWeight(float c) { return c * (0.02 + 0.98 * pow(1.0 - c, 5.0)) * waterOverSchlick(c); }

// The few waves in a footprint. A footprint far wider than a wave holds
// many of them and shows their mean: the slopes it averages away only widen
// the glitter (hidden, in addSea). A footprint about as wide as the waves
// holds a few, and shows those few: one pixel of a photograph is brighter,
// the next darker, down to its finest detail (in the glitter from aircraft
// and from orbit 6 to 20 % of contrast per octave at 1 to 4 px, where the
// mean alone gave the page 1 to 4 %: a blur). The glitter of n waves, each
// tilted by its own slope, differs from the mean of all as that of one
// tilt of a variance n times smaller (to first order). So of the variance
// that a footprint averages away, addSea draws the share of one wave among
// those it holds as a tilt of the whole footprint for the glitter, a
// random one for each place on the sea: two numbers of mean 0 and variance
// 1 for each cell of a grid GRAIN_CELL times as wide as the footprint is
// long (FACET km times a power of 2; read between the cells, and between
// that grid and the next for the widths between), from a hash of the cell.
// They stay put on the sea: a still holds still, and in flight the grain
// moves with the water.
vec3 tiltCell(vec2 c, float n, float k) {
  c -= n * floor((c + 0.5) / n);                     // the map repeats (by hand: see the GLSL rules on mod)
  uint h = ihash(uint(c.x) + ihash(uint(c.y) + ihash(uint(k) + 0x51ed27u)));
  // Each the sum of two bytes: a triangle, near enough to a Gaussian once eight cells are mixed.
  vec4 b = vec4(h & 255u, (h >> 8u) & 255u, (h >> 16u) & 255u, h >> 24u);
  // Swapping either pair leaves the tilt alone. The order of the two
  // bytes gives a sign with mean zero even at a given tilt.
  float contrast = (sign(b.x - b.y) + sign(b.z - b.w)) * 0.707107;
  return vec3((vec2(b.x + b.y, b.z + b.w) - 255.0) / 104.51, contrast);
}
vec3 footprintTilt(vec2 x, float width) {
  // Up to cells of 2 km (FACET 2^12: beyond, a cell is no whole share of the map).
  float level = clamp(log2(width / FACET), 0.0, 12.0), k0 = floor(level), f = level - k0;
  vec3 sum = vec3(0.0);
  // The four cells around the place in each of the two grids, in one loop
  // whose bound the compiler cannot know: one copy of the cell for
  // Direct3D's compiler, not eight (some 230 instructions fewer).
  for (int i = 0; i < LONG_N(8); i++) {
    float up = float(i >> 2), k = k0 + up;
    float size = FACET * exp2(k), n = round(WEATHER_KM / size);
    vec2 g = x / size - 0.5, g0 = floor(g), fr = g - g0, o = vec2(i & 1, (i >> 1) & 1);
    vec2 w = mix(1.0 - fr, fr, o);                   // this cell's share
    vec2 v = fr * fr + (1.0 - fr) * (1.0 - fr);      // what the mixing takes of the variance
    sum += tiltCell(g0 + o, n, k) * (w.x * w.y / sqrt(v.x * v.y) * mix(1.0 - f, f, up));
  }
  return sum / sqrt((1.0 - f) * (1.0 - f) + f * f);
}

// The water's body: the sea's (SEA), or with ?land=1 the map's colour of the
// water where it has one (landAt), set before addSea.
#ifdef LAND
vec4 seaBody[3];
#define SEA_BODY(k) seaBody[k]
#else
#define SEA_BODY(k) SEA[k]
#endif

// The sea at pg, at distance t along d, behind air of depth od and under
// clouds of depth tau towards the light: the glitter of the sun on the
// waves, the mirrored sky, and the blue light from below.
// The slopes of the waves have the variance of Cox and Munk (1954). The
// waves long enough for the picture to show tilt the surface: swell, and
// three bands of the wind sea from the map. What a pixel's footprint
// averages away stays in the variance, so that the light of the glitter
// is the same from near and far.
// G: the glitter alone (for the meter).
void addSea(vec3 pg, vec3 d, float t, vec3 od, float betaM, float extM, float vis, float tau, vec2 down, inout vec4 L[3], inout vec4 G[3]) {
  vec3 n = normalize(pg);
  vec3 ps = pg + n * 0.001;
  float cv = max(dot(n, -d), 0.0);
  float pix = 2.0 * uTan / uRes.y * Q_FRAME;
  // Axes on the sea along the map's x and z, and the footprint of the pixel
  // on them: fa along the view (long when seen aslant), fc across.
  vec3 ex = normalize(vec3(1.0, 0.0, 0.0) - n * n.x), ez = cross(ex, n);
  vec2 x = pg.xz + uDrift;
  vec2 dh = vec2(dot(d, ex), dot(d, ez));
  float dl = length(dh);
  vec2 ua = dl > 1e-4 ? dh / dl : vec2(1.0, 0.0);
  float across = pix * t, along = across / max(cv, 0.02);
  vec2 fa = along * ua, fc = across * vec2(-ua.y, ua.x);

  // The wind varies: gusts and calms over kilometres (the weather map),
  // more so in light airs, and streaks within them. Within those, patches
  // of rougher and smoother water from some 50 m to 3 km (cat's paws,
  // gusts), stronger in light airs: from high up they mottle the glitter,
  // as in photographs, where before it was an even blur (layer 1, R, read
  // at two sizes). Rows along the wind (B: windrows, some 25 to 100 m
  // apart) where the water is a little smoother.
  float gust = textureLod(uWeather, x / WEATHER_KM, log2(max(along / (WEATHER_KM / 1024.0), 1.0))).b;
  float streak = textureGrad(uWaves, vec3(x * (40.0 / WEATHER_KM), 0.0), fa * (40.0 / WEATHER_KM), fc * (40.0 / WEATHER_KM)).a;
  const float RP1 = 32.0 / WEATHER_KM, RP2 = 192.0 / WEATHER_KM, RS = 24.0 / WEATHER_KM, RW = 128.0 / WEATHER_KM;
  float p1 = textureGrad(uWaves, vec3(x * RP1 + 0.21, 1.0), fa * RP1, fc * RP1).r;
  float p2 = textureGrad(uWaves, vec3(x * RP2 + 0.63, 1.0), fa * RP2, fc * RP2).r;
  vec2 sl = textureGrad(uWaves, vec3(x * RS + 0.47, 1.0), fa * RS, fc * RS).gb;
  float rows = textureGrad(uWaves, vec3(x * RW + 0.11, 1.0), fa * RW, fc * RW).b;
  float patches = 7.2 * (p1 - 0.5) + 3.6 * (p2 - 0.5);  // rms 1, mostly the larger
  float wind = uWind * exp(mix(1.2, 0.4, smoothstep(2.0, 9.0, uWind)) * (2.0 * gust - 1.0) + 0.3 * (streak - 0.5)
                         + mix(0.3, 0.12, smoothstep(2.0, 9.0, uWind)) * patches);
  float s2 = coxMunk(wind);
  // Slicks: films on the water damp the short waves, to the slopes of
  // Cox and Munk's slick sea (0.008 + 0.00156 U), in meandering lines some
  // 200 m wide where a smooth noise (G) crosses its mean; waves of over
  // 7 m/s break them up. Seen from far, a line is spread over the
  // footprint, with its share kept.
  float ns = 8.0 * (sl.x - 0.5);
  float gs = 3.0 * 2.0 * PI * RS;                      // the noise's slope per km, about
  float ws = 0.35, wf = sqrt(ws * ws + gs * gs * (0.25 * along * along + 0.25 * across * across));
  float slick = 0.6 * smoothstep(0.45, 0.65, p1) * ws / wf * (1.0 - smoothstep(0.0, wf, abs(ns))) * (1.0 - smoothstep(4.0, 8.0, wind));
  s2 = mix(s2, min(0.008 + 0.00156 * wind, s2), slick) * exp(0.07 * 8.0 * (rows - 0.5));

  // Wind waves. The longest are as long as a grown sea has them
  // (0.9 U^2 metres), ten to a tile of the map; each band reaches down to a
  // sixth of that, and holds the same variance (0.0075, from the constant
  // of Phillips), up to a fifth of the whole. slope: the tilt of the
  // footprint; hidden: the variance within it.
  float share = min(0.0075 / s2, 0.2) * s2;
  // The sea remembers the wind of the days before: in light airs its
  // waves are still those that a breeze of some 4 m/s left (the old sea),
  // and only from 6 m/s on are they the wind's own. w2: the square of the
  // wind that the lengths of the waves follow (the slopes stay those of
  // the wind that blows). Before, a sea at 2 m/s had no wave longer than
  // 3.8 m: from 0.3 km it was a flat gradient.
  float calm = 1.0 - min(uWind * uWind / 36.0, 1.0), w2 = uWind * uWind + OLD_SEA * calm * calm;
  float rep = max(round(WEATHER_KM / (0.0096 * w2)), 1.0) / WEATHER_KM;
  vec2 slope = vec2(0.0);
  float hidden = 0.0, rep1 = 6.0 * rep;
  // For the breakers (see the foam): x, the slope down the wind of the long
  // band and of the short one, weighed (CAP); y, what the footprint hides of
  // the breakers' slope: of those two, and of the middle band's longer
  // waves (BODY: it hides them once it has hidden the shorter ones: none
  // of them while it hides under 0.45 of the band, all from 0.9, measured
  // on the map); z, how far the middle band has faded into its mean; w, of
  // y, the share of the few waves in the footprint (as few). long0: the
  // long band's slope down the wind, and what the footprint hides of it.
  vec4 steep = vec4(0.0);
  vec2 long0 = vec2(0.0);
  // few: of what the footprint averages away, the share of one wave among
  // those it holds (footprintTilt): GRAIN_FEW of it while the footprint is
  // no longer and no wider than the longest waves of a band (the waves just
  // under its size are few, the shorter ones many), then less: as their
  // length over the footprint's, along the view and across it, each on its
  // own (a footprint seen aslant is long: it holds many waves one behind
  // the other, though it is narrower than one).
  float few = 0.0;
  // A footprint as wide as the waves averages them all (R, G 0.5, B 0.125).
  // The read still has some of the longest in it at 0.12 of the map: it
  // fades into that mean over the factor of three before, so that no edge
  // shows where the read stops. The fade is of R, G and B, and h is taken
  // after it: what slope loses, hidden gains.
  for (int i = 0; i < 3; i++) {
    float far = smoothstep(-1.585, 0.0, log2(along * rep / 0.12));
    vec4 w = vec4(0.5, 0.5, 0.125, 0.0);
    if (far < 1.0) w = mix(textureGrad(uWaves, vec3(x * rep + 0.37 * float(i), 0.0), fa * (SHARP * rep), fc * (SHARP * rep)), w, far);
    vec2 s = 8.0 * w.rg - 4.0;
    float h = max(8.0 * w.b - dot(s, s), 0.0);
    slope += s;
    hidden += h;
    float one = GRAIN_FEW * min(0.1 / (rep * along), 1.0) * min(0.1 / (rep * across), 1.0);   // the longest: a tenth of the tile
    few += h * one;
    float cap = i == 0 ? CAP.x : i == 2 ? CAP.y : 0.0, hc = i == 1 ? BODY * clamp((h - 0.45) / 0.45, 0.0, 1.0) : cap * cap * h;
    steep += vec4(-cap * dot(s, WIND), hc, i == 1 ? far : 0.0, hc * one);
    if (i == 0) long0 = vec2(-dot(s, WIND), h);
    rep *= 6.0;
  }
  slope *= sqrt(share);
  hidden *= share;
  few *= share;
  float micro = s2 - 3.0 * share;
  // Swell, smoothed over the footprint. Currents bend its crests: the map
  // of the streaks, read wide, shifts it by up to some 200 m.
  vec2 xs = (x + (textureLod(uWaves, vec3(x * (5.0 / WEATHER_KM), 0.0), 2.0).a - 0.5) * vec2(0.24, 0.32)) / WEATHER_KM;
  // (Of a swell, the share that tilts the footprint, as of a band above: the two trains' lengths, 0.26 and 0.15 km.)
  vec2 swellFew = GRAIN_FEW * min(vec2(0.26, 0.15) / along, 1.0) * min(vec2(0.26, 0.15) / across, 1.0);
  for (int i = 0; i < SWELLS; i++) {
    vec2 k = SWELL[i].xy * (2.0 * PI / WEATHER_KM);
    float keep = exp(-0.125 * (dot(k, fa) * dot(k, fa) + dot(k, fc) * dot(k, fc)));
    float var = 0.5 * dot(SWELL[i].zw, SWELL[i].zw);
    slope += SWELL[i].zw * (keep * cos(2.0 * PI * fract(dot(SWELL[i].xy, xs))));
    hidden += var * (1.0 - keep * keep);
    few += var * (1.0 - keep * keep) * (i < 20 ? swellFew.x : swellFew.y);
    micro -= var;
  }
  // What is left for the ripples no picture shows.
  float s2r = max(micro, 0.1 * s2) + hidden;
  // The few waves in the footprint tilt it for the glitter (tilt, and s2g:
  // what is left to spread the glitter's light). The glitter is the light
  // of the rare faces that mirror the sun: a small tilt changes their
  // number much, most at its edges. The mirrored sky is the light of all
  // the faces, whose slopes are spread far wider than the tilt: it keeps
  // its mean (slope and s2r, as before). With the tilt on the mirror too
  // (the first state of #163), the far sea from 0.3 km away from the sun
  // was a grain of bright dots that drowned the forms of the waves, twice
  // the contrast of photographs from low level (11, 9, 6 % per octave at 1
  // to 4 px against 5, 3, 2 %, which is what the waves drawn give), and up
  // to 2 levels lighter. Seen aslant, the tilt stays small against the
  // slope of the view (an rms of a third of cv along each axis: the eye
  // sees the faces turned towards it). The cells are as wide as the
  // footprint is long: seen aslant they are streaks along the horizon, a
  // pixel high, as the crests one behind the other are.
  // In sunlight give a quarter less of the variance to the tilt, which
  // otherwise shows as a grainy ring around a smooth centre. The moon
  // has its own sparkles. uLightI is uLightShare for the sun and at
  // most 2.5e-6 times as much for the moon (see celestial).
  bool sunGlitter = uLightI > 0.5 * uLightShare;
  few = min(sunGlitter ? 0.75 * few : few, 0.22 * cv * cv);
  vec3 grain = footprintTilt(x, GRAIN_CELL * along);
  vec2 tilt = sqrt(0.5 * few) * grain.xy;
  float s2g = s2r - few;

  // Whitecaps: foam where the waves drawn break, and where they broke.
  // Fresh foam is white (FOAM.x of the light): where the slope of the
  // waves down the wind is over a threshold, on the steep front of a crest.
  // The slope is that of the middle band's longer waves (A of layer 1 of
  // the map, read where the band is read: without the band's shortest
  // waves, whose crests alone would break the foam into specks), with CAP
  // of the long band's and of the short one's (steep): waves of some metres
  // break, more of them on the front of a long wave, and the short ones
  // fray the edge. So a breaker is a ragged piece of the crest it lies on,
  // from a speck to some metres, and stands where the waves of the picture
  // stand. (The middle band's map repeats every ten of its longest waves,
  // and without more, a quarter of the breakers stood again one tile on:
  // so a noise of another tile counts as slope too, GROUP: it says which
  // of the crests break.) The threshold is the one that a share FRESH of Monahan and
  // O'Muircheartaigh's cover (1980: 2.95e-6 U^3.52) of a normal field
  // passes; a footprint that hides waves shows the share of it that is
  // over the threshold (from the mean and the variance hidden in it), and
  // far off that is the cover itself: one expression from a crest seen
  // sharp to the mean of the sea. A footprint that holds a few of the
  // waves it hides shows those few, as the glitter does (footprintTilt):
  // their share of the hidden variance moves the footprint's slope by a
  // number drawn for the place, so that foam too small to show stays
  // separate specks, some pixels white and most none, not a pale wash.
  // Aged foam lies where crests broke of late: the share of the water
  // around (the middle band read WIDE of its tile wide, 8 texels, and up
  // to 20 along the wind in a strong wind, a little down the wind: the
  // crest has run on; with LONG0 of the long band's slope) that is over a lower threshold, AGED of the cover on average
  // (dens). A patch has no sharp edge, and some lie where no crest breaks
  // now. A noise field (R of layer 1) above the threshold for drift
  // gives a lace of surface foam (FOAM.y). The wind stretches the
  // pattern into streaks in a gale. Bubbles left in the water give a
  // smooth pale blue-green (FOAM.z times PLUME).
  // Before, a breaker was a white blob of
  // a size and place drawn by lot in a cell of a grid, the same comet
  // everywhere: a head with a combed trail up the wind.
  float white = min(2.95e-6 * pow(wind, 3.52), 1.0);
  vec2 foam = vec2(0.0);                             // white light, and the plume's
  if (white > 1e-6) {
    const float DOWN = 0.761;                        // of a band's slopes, the share down the wind
    // Which crests break: a noise counts as slope too (R of layer 1, 0.6
    // of the middle band's tile to a tile, so that the two do not repeat
    // together: some 6 to 46 m at 12 m/s), for the fresh foam and for the
    // aged (GROUP of a band's variance). gk: what the footprint keeps of it.
    float z = steep.x, some = 0.0, gk = 0.0, lim = sqrt(DOWN * CAP_VAR);
    if (steep.z < 1.0) {
      float rg = max(round(WEATHER_KM / (9.6e-4 * w2)), 1.0) / WEATHER_KM, gl = along * rg, gs = max(across * rg, gl / 8.0);
      gk = (1.0 - steep.z) * inversesqrt((1.0 + 453.0 * gl * gl) * (1.0 + 453.0 * gs * gs));
      some = (1.0 - steep.z) * 8.5 * (textureGrad(uWaves, vec3(x * rg + 0.19, 1.0), fa * rg, fc * rg).r - 0.5);
      z += sqrt(DOWN * GROUP.x) * some + sqrt(DOWN * BODY) * (1.0 - steep.z) * (8.0 * textureGrad(uWaves, vec3(x * rep1 + 0.37, 1.0), fa * (SHARP * rep1), fc * (SHARP * rep1)).a - 4.0);
    }
    float hid = steep.y + GROUP.x * (1.0 - gk);
    float fresh = tail((lim * tailAt(FRESH * white) - z - sqrt(DOWN * steep.w) * grain.y) / max(sqrt(DOWN * (hid - steep.w)), 0.08));
    vec4 wb = vec4(0.5, 0.5, 0.125, 0.0);
    if (steep.z < 1.0) {
      vec2 wx = vec2(-WIND.y, WIND.x), wa = vec2(WIDE * mix(1.0, 2.5, smoothstep(8.0, 18.0, wind)), WIDE);
      vec2 fu = vec2(dot(fa, WIND), dot(fc, WIND)) * rep1, fw = vec2(dot(fa, wx), dot(fc, wx)) * rep1;
      wb = mix(textureGrad(uWaves, vec3(x * rep1 + 0.37 + 0.4 * wa.x * WIND, 0.0), WIND * sqrt(wa.x * wa.x + dot(fu, fu)), wx * sqrt(wa.y * wa.y + dot(fw, fw))), wb, steep.z);
    }
    vec2 sb = 8.0 * wb.rg - 4.0;
    float dens = tail((sqrt(DOWN * (1.0 + LONG0 * LONG0 + GROUP.y)) * tailAt(AGED * white) - LONG0 * long0.x + dot(sb, WIND) - sqrt(DOWN * GROUP.y) * some)
                      / max(sqrt(DOWN * (LONG0 * LONG0 * long0.y + max(8.0 * wb.b - dot(sb, sb), 0.0) + GROUP.y * (1.0 - gk))), 0.08));
    // Wind draws the thin surface foam away from the crests. Move up
    // to a quarter of its cover out of the breaking wave groups and
    // into the gaps as streaks. Keep the submerged bubbles with dens.
    float drift = mix(dens, AGED * white, 0.25 * smoothstep(10.0, 15.0, uWind));
    float lace = drift;
    if (steep.z < 1.0 && drift > 1e-3) {
      // The noise in a frame along the wind (a whole number of tiles along
      // it and across it in the weather map: it repeats), some U^2 / 8 m
      // wide; keep: the share of its variance that the footprint keeps.
      float kc = max(round(WEATHER_KM / (2.7e-4 * w2)), 1.0), ka = max(round(kc / mix(1.0, 4.0, smoothstep(10.0, 20.0, uWind))), 1.0);
      vec2 ja = vec2(ka * (2.0 * fa.x + fa.y), kc * (2.0 * fa.y - fa.x)) / WEATHER_KM, jc = vec2(ka * (2.0 * fc.x + fc.y), kc * (2.0 * fc.y - fc.x)) / WEATHER_KM;
      float wl = max(length(ja), length(jc)), ws = max(min(length(ja), length(jc)), wl / 8.0);
      float keep = inversesqrt((1.0 + 453.0 * wl * wl) * (1.0 + 453.0 * ws * ws));
      float nl = textureGrad(uWaves, vec3(vec2(ka * (2.0 * x.x + x.y), kc * (2.0 * x.y - x.x)) / WEATHER_KM, 1.0), ja, jc).r;
      lace = tail((tailAt(clamp(drift, 1e-4, 0.9999)) - 8.5 * (nl - 0.5)) / max(sqrt(1.0 - keep), 0.15));
    }
    foam = vec2(FOAM.x * fresh + FOAM.y * lace * (1.0 - fresh), FOAM.z * dens * (1.0 - fresh));
  }

  vec4 T[3], lit[3];
  for (int k = 0; k < 3; k++) {
    T[k] = vis * exp(-(uBR[k] * od.x + extM * uMA[k] * od.y + uBO[k] * od.z));
    lit[k] = vec4(0.0);
  }
  // A cloud blocks the direct light, but lets diffuse light through (down:
  // the light's and the sky's, see main).
  float soft = down.x;
  float c = dot(n, uLight);
  if (uLightI > 0.0 && c > 0.0) {
    vec3 ol = depthToTop(ps, uLight);
    // Glitter: the share of the waves tilted so as to mirror the light to
    // the eye. That takes the slope zh; the ripples spread around the tilt
    // of the footprint.
    vec3 hv = normalize(uLight - d);
    float ch = max(dot(hv, n), 1e-3);
    vec2 zh = -vec2(dot(hv, ex), dot(hv, ez)) / ch - slope - tilt;
    float F = 0.02 + 0.98 * pow(1.0 - clamp(dot(hv, -d), 0.0, 1.0), 5.0);
    float z = exp(-dot(zh, zh) / s2g);
    // Even two patches with the same mean tilt can have different
    // numbers of faces pointing at the sun. Vary the centre as well as
    // the sides of the bell, keeping its integral and its variance
    // (see design). The variation dies away with the tilt.
    float contrast = sunGlitter ? min(0.6, 1.85 * sqrt(few / s2r)) * clamp(grain.z, -1.0, 1.0) : 0.0;
    float density = z * (1.0 + contrast * (0.5 + z * (4.5 * z - 4.0)));
    float glint = F * density
                / (4.0 * PI * s2g * max(cv, 1e-3) * ch * ch * ch * ch)
                / (1.0 + waveShade(max(cv, 1e-3), s2) + waveShade(c, s2));
#if Q_SPARKLE
    if (uNightEye > 0.0) glint *= mix(1.0, sparkle(x, zh, s2g, fa, fc), uNightEye);
#endif
    float direct = exp(-tau);
    for (int k = 0; k < 3; k++) {
      lit[k] = uLightI * exp(-(uBR[k] * ol.x + extM * uMA[k] * ol.y + uBO[k] * ol.z));
      vec4 g = T[k] * lit[k] * direct * glint;
      G[k] += g;
      L[k] += g + T[k] * lit[k] * soft * c / PI * (SEA_BODY(k) + foam.x + foam.y * PLUME[k]);
    }
  }
  // The sky, mirrored by the tilted footprint. Rough water mirrors less at
  // grazing angles than flat water (the mean Fresnel factor of Bruneton et
  // al., 2010, from the spread of the slopes along the view: half the
  // variance), and mirrors a higher part of the sky.
  vec3 nr = normalize(n - slope.x * ex - slope.y * ez);
  float sigma = sqrt(0.5 * s2r);
  // (The factor is fitted to Schlick's form of the reflectance, which is a
  // fifth too low about 45 degrees: times Fresnel's own over it, where that
  // is over 1.)
  // A rounded dot product just above 1 makes the base of the power negative.
  // Bound the cosine for the footprint and for each of its four facets below.
  float cm = clamp(dot(nr, -d), 0.0, 1.0);
  float Fm = (0.02 + 0.98 * pow(1.0 - cm, 5.0 * exp(-2.69 * sigma)) / (1.0 + 22.7 * pow(sigma, 1.5))) * max(waterOverSchlick(cm), 1.0);
  // (The lift is the level sea's: the slope of the footprint then turns the
  // mirrored direction by its whole angle. Lifted after the turn, as
  // before, a slope moved the mirrored sky by two thirds of its turn at 45
  // degrees down. The sea's mean light stays as it was. A lift that falls
  // off with the view's slant, as the faces that the eye sees give it
  // (the slopes' variance over the cosine of the view), mirrors a lower and
  // lighter sky from 10 to 40 degrees down, as a model of a real sea asks
  // (see the document), but the sea was then 5 to 28 % lighter from 0.3
  // and 1 km, most at dusk: not taken.)
  vec3 lvl = reflect(d, n);
  lvl += max(0.02 - dot(lvl, n), 0.0) * n;           // never into the sea
  vec3 up = normalize(lvl + LIFT * n) + reflect(d, nr) - reflect(d, n);
  up = normalize(up + max(0.02 - dot(up, n), 0.0) * n);
  vec4 S[3], msS[3], msM[3];
  skyAt(ps, up, betaM, extM, S);
  multiScatter(0.0, dot(n, uSun), msS);
  multiScatter(0.0, dot(n, uMoon), msM);
  // Clouds in the mirror. The waves too small to show (s2r) spread what the
  // sea mirrors over some ten to twenty degrees each way, so it shows the
  // mean light of a wide patch of the clouds, more of it the more the view
  // grazes, never their single cells. (Mirrored along one direction, the
  // cells of a deck came out as sharp dark ovals on a pale sheet: wet sand,
  // not a sea.) Four facets stand for the spread, drawn anew for each pixel
  // and frame from all the slopes that face the eye, so that the mean over
  // the frames covers it (mirrorSlope), each weighed by how much of it the
  // eye sees and by its own reflectance. (They were four fixed slopes, plus
  // or minus sigma along the view and across it. Seen aslant, the two
  // turned away from the eye count for nothing, and the other two mirror
  // one height of the sky, some 18 degrees: the sea near the horizon showed
  // each gap and each cloud there as a patch with a sharp edge, an island
  // or a lake.) Each reads the cloud straight up through the shell
  // where it meets the clouds' middle (four reads), smoothed over the patch
  // it stands for: what is left of the sky behind it (seen), and the light
  // of the base there as clouds draws it (throughDeck, from the depth
  // overhead), seen aslant.
  vec4 mir[3];
  float seen = 1.0;
  for (int k = 0; k < 3; k++) mir[k] = 0.75 * (uSunI * msS[k] + uMoonI * msM[k]) + 0.035 * soft * c * lit[k];
//[ middle clouds
  // (With middle clouds alone too: the same four directions, and no read of the low clouds.)
  if (uCloud > 0.0 || uMid.x > 0.0) {
//| without
  if (uCloud > 0.0) {
//]
    float wsum = 0.0, seenArea = 0.0;
    float turned = -(cv + dl * dot(slope, ua)) / max(sigma * dl, 1e-4);
    // (New each frame by the steps of Roberts' R2, which spread soonest over the square: the mean in flight holds some
    // ten frames. ign moved by 4.27 pixels a frame goes on by .4996: ten frames had few places of their own.)
    vec2 jit = fract(vec2(ign(gl_FragCoord.xy + 37.0), ign2(gl_FragCoord.xy + 11.0)) + mod(uPass, 4096.0) * vec2(0.754878, 0.569840));
    mir[0] = vec4(0.0); mir[1] = vec4(0.0); mir[2] = vec4(0.0);
    vec3 wSky = vec3(0.0);
    // The air between the sea and a base (the clouds' mirrored light passes through it, aslant): what it takes of the
    // base's light, its own light gives back. haze: that light where the air is so deep that nothing comes through,
    // from the mirrored sky's (S) and that sky's own depth. (The more a facet leans away from the eye, the lower the
    // sky it mirrors and the more air stands before the base. Without that light a base low in the sky was half to a
    // third as bright in the mirror as it is drawn; the faces that mirror more, by Fresnel, mirrored so much less light
    // that the waves near the eye had next to no relief under a closed sheet.)
    vec3 olu = depthToTop(ps, up), olb = depthToTop(ps, n) - depthToTop(ps + CB * n, n);
    vec4 haze[3];
    for (int k = 0; k < 3; k++) haze[k] = S[k] / (1.0 - exp(-(uBR[k] * olu.x + extM * uMA[k] * olu.y + uBO[k] * olu.z)));
    for (int j = 0; j < 4; j++) {
      vec2 o = slope + sigma * mirrorSlope(j, jit, turned, ua);
      vec3 nk = normalize(n - o.x * ex - o.y * ez);
      float ca = clamp(dot(nk, -d), 0.0, 1.0), wk = mirrorWeight(ca);
      seenArea += ca;
      vec3 uk = reflect(d, nk);
      uk = normalize(uk + max(0.03 - dot(uk, n), 0.0) * n);
      float ck = dot(uk, n), dist = (CB + 0.5) / ck;
      // The patch on the clouds that this direction stands for: the spread
      // of a quarter of the slopes (some 2 sigma of angle) at that distance
      // and slant. The field is smoothed over it, but its edge is not made
      // as wide (that is for a pixel's footprint across an outline): read
      // so, a deck far off let nearly all the light through, and the sea
      // towards the horizon mirrored a white sky.
      float lodk = log2(max(2.0 * sigma * dist / ck, 0.06) / TEXEL_KM);
      vec3 xk = ps - eye() + uk * dist;
      float tv = 0.0, form = 1.0;
//[ middle clouds
      for (int i = 0; i < LONG_N(uCloud > 0.0 ? 4 : 0); i++) {
//| without
      for (int i = 0; i < LONG_N(4); i++) {
//]
        vec2 h = i == 0 ? vec2(-0.275, 0.25) : i == 1 ? vec2(0.0, 0.3) : i == 2 ? vec2(0.375, 0.45) : vec2(1.3, 1.4);
        float y, bump, body, edge;
        float f = cloudField(xk + n * h.x, lodk, false, y, bump, body, edge);
        if (f > 0.0) {
          tv += cloudExtinction(f, min(lodk, 2.0), y, body, edge) * h.y;
          form = min(form, formAt);
        }
      }
      float tDown = 1.0 / (1.0 + COLUMN * tv);
      // The reflected ray sees the bottom of the column. Use its full
      // depth and the most sheet-like of its cloudy samples.
      float slab = baseSlab(1.0 - smoothstep(0.5, 0.7, form), tv, ck);
      float spread = baseSpread(dot(n, uSun), tDown, slab);
      vec2 deck = throughDeck(max(c, 0.0), tDown, ck, 0.0) * vec2(1.0 - spread, 1.0 + spread);
      // The mist between sea and cloud along the reflected ray. The column to the
      // base divided by the cosine, with the same angular light as the view above.
      wsum += wk;
      if (mistOf.x > 0.0) {
        float wm = wk * (1.0 - exp(mistLaw(0.0, true).x / ck));
        for (int k = 0; k < 3; k++) mir[k] += wm * mistJ[k] * (mistEscape(ck) / mistView);
        wk -= wm;
      }
      float sk = exp(-tv / ck);
      vec4 tb[3];
      for (int k = 0; k < 3; k++) tb[k] = exp(-(uBR[k] * olb.x + extM * uMA[k] * olb.y) / ck);
      vec3 thr = vec3(dot(tb[0], vec4(0.25)), dot(tb[1], vec4(0.25)), dot(tb[2], vec4(0.25)));
//[ middle clouds
      // (Behind the low clouds, the middle clouds: their base over what is left of the sky; and they dim the low bases,
      // which they light as a sky, with half of what they scatter on downwards, as the scene does (midDown). Without it,
      // the low bases in the mirror were lit by the clear sky's blue light alone: dark blue streaks on a pale grey sea.
      // They stay darker than the layer's base there, as the low bases are.)
      // (Their base through the air under them, aslant: what the air takes of it, the air's own light gives back, lit
      // through the layer. Half the air's molecules lie under the layer, and nearly all its haze.)
      vec3 mb, ola = olu * (dot(up, n) / ck);
      float sm = midMirror(ps, uk, ck, c, mb);
      for (int k = 0; k < 3; k++) {
        vec4 sky2 = 2.0 * (uSunI * msS[k] + uMoonI * msM[k]), ta = exp(-(0.5 * uBR[k] * ola.x + extM * uMA[k] * ola.y));
        vec4 base = mb.z * deck.x * lit[k] + deck.y * 0.5 * mb.x * lit[k];
        base = mix(down.y * haze[k], base, tb[k]);
        mir[k] += wk * mix(base, mix(mix(mb.z * haze[k], mb.x * lit[k] + mb.y * sky2, ta), S[k], sm), sk);
      }
      wSky += wk * (1.0 - sk) * mb.z * deck.y * thr;
//| without
      for (int k = 0; k < 3; k++) mir[k] += wk * mix(mix(down.y * haze[k], deck.x * lit[k], tb[k]), S[k], sk);
      wSky += wk * (1.0 - sk) * deck.y * thr;
//]
    }
    // The sky's light through the base, as main draws it on a deck: 2
    // cloudSky at the base, times the white surface's light there
    // (uSkyLight); by the moon SKY_UNIT of 2 cloudSky, and the night sky's
    // own light. Each light only when it shines, and only where the
    // directions saw a base (wSky, their weights through it), once after
    // them. (It was 2 multiScatter at sea level, the air's mean light
    // there: kept so after #204 moved the deck's own sky light from 2
    // cloudSky to this unit, the sea under an overcast deck came out
    // brighter than the deck it mirrors. Read before the directions and
    // kept through them, it made the frame up to 6 % slower on Direct3D 11
    // where the sea showed.)
    if (wSky.x + wSky.y + wSky.z > UNSEEN(0.0)) {
      vec4 dSky[3], cS[3], cM[3];
      for (int k = 0; k < 3; k++) dSky[k] = SKY_UNIT * 0.5 * (uNight * pow(uWL[k], vec4(-3.0)) + (uAurora > 0.0 ? uAurLight[k] : vec4(0.0)));
      if (uSunI > 0.0) {
        cloudSky(CB, dot(n, uSun), cS);
        for (int k = 0; k < 3; k++) dSky[k] += 2.0 * uSunI * uSkyEnc * textureLod(uSkyLight, vec2(0.5 / 16.0, (float(k) + 0.5) / 3.0), 0.0) * cS[k];
      }
      if (uMoonI > 0.0) {
        cloudSky(CB, dot(n, uMoon), cM);
        for (int k = 0; k < 3; k++) dSky[k] += 2.0 * SKY_UNIT * uMoonI * cM[k];
      }
      for (int k = 0; k < 3; k++) mir[k] += wSky[k] * dSky[k];
    }
    for (int k = 0; k < 3; k++) mir[k] /= max(wsum, 1e-6);
    // The mean reflectance of the same facets: with the light each mirrors weighed by its own, the two make the mean of
    // their product. (Within 3 % of the fitted Fm, which a clear sky keeps; it answers a slope a tenth more.)
    Fm = wsum / max(seenArea, 1e-6);
    seen = 0.0;
  }
  // Restore contrast of visible slopes at steep angles where air and
  // light from the water wash out the reflected sky. At grazing angles
  // the Fresnel term already carries the relief. No boost to the glitter.
  float face = dot(slope, vec2(dot(d, ex), dot(d, ez)));
  // As whitecaps spread they carry the relief themselves. Brightening the
  // surrounding faces too joined separate breakers into white patches.
  float clear = 1.0 - smoothstep(0.002, 0.02, white);
  float relief = 1.0 + clear * smoothstep(0.12, 0.62, cv) * clamp(-6.0 * face, -0.66, 0.66);
  // Under a cloud less light comes down to the water, of any kind.
  for (int k = 0; k < 3; k++) {
    vec4 sky = uSunI * msS[k] + uMoonI * msM[k];
    if (uAurora > 0.0) {
      sky += 0.25 * uAurLight[k];
      // (Its mirror image, without form: of the sky some 15 degrees and
      // more over the horizon, as the waves are turned, dim there through the air.)
      L[k] += T[k] * relief * Fm * down.y * (0.07 + 0.35 * max(-d.y, 0.0)) * aurFrom(k, normalize(vec3(d.x, max(-d.y, 0.0) + 0.25, d.z)));
    }
    L[k] += T[k] * (relief * Fm * mix(mir[k], S[k], seen) + down.y * 1.6 * (SEA_BODY(k) + foam.x + foam.y * PLUME[k]) * sky);
  }
}
