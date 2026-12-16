// ---------- High, thin cloud ----------
// A sheet of cirrus along the ray (as far as tmax): what it lets through
// (Th), the light it sends to the eye (H, like C of the clouds in main) and
// the distance it comes from (tHigh; negative without any).
// It fills a shell from CI_LO to CI_HI, drawn on CI_LAYERS thin layers
// through it: two decks of cirrus, each reading the ice in a frame of its
// own.
const float CI_LO = 12.2, CI_HI = 12.8;    // km
const float CI_TAU = 4.0;                  // the vertical optical depth of the ice, per unit of it
const float CI_VEIL = 0.4;                 // and of the veil, its mean
const float CI_BAND = 0.8;                 // and of the body of a band of tufts, its median
const float CI_THIN = 0.03;                // and of the thin veil where the cirrus gathers, its median
const float CI_HALO = 0.05;                // which grows into an even veil, the halo's (at the top of the slider)
const float CI_GAP = 0.05;                 // the share of the veil between the forms
const vec4 CI_HALOT = vec4(0.01, 0.08, 0.02, 0.1); // the halo veil's depth over which the ring grows, at night and by day
const vec2 CI_FORM = vec2(0.06, 0.4);       // the ice round about from which the veil is in full
const int CI_LAYERS = 2;
// The decks as volumes (km): the lower from 12.2 to 12.6, the upper from
// 12.35 to 12.8. Each holds its ice by age (ciHeight).
const vec2 CI_DECK[2] = vec2[2](vec2(12.2, 12.6), vec2(12.35, 12.8));
// Near the eye the shell is marched (see highCloud): where the ray enters
// it within CI_NEAR.x km fully, fading out by CI_NEAR.y, over CI_NEAR.z km
// of the ray, in CI_STEPS steps.
const vec3 CI_NEAR = vec3(2.0, 3.5, 3.0);
const int CI_STEPS = Q_CI_STEPS;
// The sheets of a deck near the eye, at fixed heights, where its fibres
// are read (see highCloud).
const int CI_SHEETS = 3;
// The ice is never read over less than this (km): a finer read magnified
// the texels of the ice into rows of beads. (The fibres, ciFibre, are the
// detail finer than that.)
const float CI_MINF = 0.02;
const float CI_ROLL = 1.8;                 // the light scattered forward rolls off towards it
const float CI_METER = 12.0;               // ...and for the meter, towards this many times the light of the sky at the sheet
// The share of the ice's extinction that is diffraction by its crystals
// (some 100 um): light turned by less than a degree, which goes on as if
// not scattered. What lies behind the cirrus (the sky, the sea, the
// clouds) shows through by that share as well, softened; a point (the
// sun, the moon, a star) is spread into the glow round it instead.
const float CI_FWD = 0.4;
const float CI_REFR = 0.02;     // radians: the bend of a ray that grazes the ground, both ways (see cirrusLight)
// The way a low sun's light runs through the shell to reach the ice (km
// a unit of 1 / sin of its height), how wide that read is, and the phase of
// the light that has spread through the sheet (see highCloud).
// And how much of a dense core's own depth the sunlight on it feels, against
// the depth of its body: the light enters the sheet aslant and spreads
// through it over some 0.5 km (see highCloud).
const float CI_SHADE = 0.3;
const float CI_PATH = 0.45, CI_PATHW = 0.3, CI_DIFF = 0.08;
// The light scattered more than once, per unit of its share and path (see
// highCloud): so much that the sheet sends out all the sunlight it takes.
const float CI_MANY = 2.3;
// The ice (uIce, built at start by the ice shader): a tile of ICE_KM
// (40.5 km) of four fields of ice, R: heads with tails, G: sheets and
// streets, B: flocks, A: large systems. Each deck reads it in a frame of
// its own (ciTile), and mixes the fields by the cirrus's map.
uniform sampler2D uIce;
const float ICE_KM = 40.477;   // the tile's side, as in the ice shader
// The way the ice's fibres run, a quarter as wide (built with the ice, see
// iceWay in the ice shader): the gradient of the ice at twice its angle.
uniform sampler2D uIceWay;
// The cirrus's map (built with the ice, see ciMap in the ice shader), over
// the map: R and G, how much cirrus the upper and the lower deck have; B,
// the share of sheets and streets; A, the share of flocks against large
// systems.
uniform sampler2D uCiMap;

// Loops of the cirrus run to bounds the compiler cannot know (uCirrus is
// never negative), so that it keeps them as loops: unrolled, the bends'
// code (and that of the hairs drawn before the fibres) was copied many
// times over, and the driver took
// longer to finish the scene's program, on every page. Such a loop writes
// no array at its index (vectors instead): Direct3D's compiler may have to
// unroll a loop that writes an array at an index it cannot know, and
// cannot unroll one whose bound it cannot know (see the GLSL rules).
#define CI_N(n) ((n) + int(min(uCirrus, 0.0)))

// Gradient noise in 2D (within about -0.7 to 0.7), repeating every `per`
// cells (whole numbers); the lattice wraps by hand (see the GLSL rules).
float ciNoise(vec2 q, vec2 per, uint seed) {
  vec2 i = floor(q), f = q - i, u = f * f * (3.0 - 2.0 * f);
  vec2 i0 = i - per * floor((i + 0.5) / per), i1 = i0 + 1.0;
  i1 -= per * floor((i1 + 0.5) / per);
  float n[4];
  for (int k = 0; k < 4; k++) {
    vec2 c = vec2(float(k & 1), float(k >> 1));
    uvec2 l = uvec2(mix(i0, i1, c) + 0.5);
    uint h = ihash(l.x * 0x9e3779b9u + ihash(l.y + seed));
    vec2 g = vec2(float(h & 65535u), float(h >> 16u)) / 32767.5 - 1.0;
    n[k] = dot(g, f - c);
  }
  return mix(mix(n[0], n[1], u.x), mix(n[2], n[3], u.x), u.y);
}

// The same noise (x) with its gradient over q (yz).
vec3 ciNoiseD(vec2 q, vec2 per, uint seed) {
  vec2 i = floor(q), f = q - i, u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);
  vec2 i0 = i - per * floor((i + 0.5) / per), i1 = i0 + 1.0;
  i1 -= per * floor((i1 + 0.5) / per);
  float n[4];
  vec2 g[4];
  for (int k = 0; k < 4; k++) {
    vec2 c = vec2(float(k & 1), float(k >> 1));
    uvec2 l = uvec2(mix(i0, i1, c) + 0.5);
    uint h = ihash(l.x * 0x9e3779b9u + ihash(l.y + seed));
    g[k] = vec2(float(h & 65535u), float(h >> 16u)) / 32767.5 - 1.0;
    n[k] = dot(g[k], f - c);
  }
  float a = mix(n[0], n[1], u.x), b = mix(n[2], n[3], u.x);
  vec2 ga = mix(g[0], g[1], u.x) + vec2((n[1] - n[0]) * du.x, 0.0);
  vec2 gb = mix(g[2], g[3], u.x) + vec2((n[3] - n[2]) * du.x, 0.0);
  return vec3(mix(a, b, u.y), mix(ga, gb, u.y) + vec2(0.0, (b - a) * du.y));
}

// Bands along x at q bend: the shift across (y) of the place at q, at
// three sizes (`per` cells to a unit and more), and the slope of the bands
// there. With amp 1, the bands turn by some 0.3 rad either way.
vec2 ciBend(vec2 q, float per, float amp, uint seed) {
  // Whole numbers of cells, so that the bends repeat with q.
  vec3 b = vec3(0.0);
  for (int i = 0; i < CI_N(3); i++) {
    float pi = floor((i == 0 ? 1.0 : i == 1 ? 2.7 : 6.7) * per + 0.5);
    b += (i == 0 ? 0.18 : i == 1 ? 0.045 : 0.012) / per * ciNoiseD(q * pi, vec2(pi), seed + uint(i)) * vec3(1.0, pi, pi);
  }
  b *= amp;
  return vec2(b.x, -b.y / max(1.0 + b.z, 0.2));
}

// The density of the body of ice at the last place ciDensity was asked
// about: the ice seen over a wider footprint, as the light inside the
// sheet feels it.
float ciBody = 0.0;
// And the share of that depth in a milky veil (cirrostratus), which draws
// the halo.
float ciVeil = 0.0;
// And its depth over some 10 km, for the glow next to the sun and the moon.
float ciWide = 0.0;
// The share of the glow on the sheet's horizon (the mean light less the
// light through its faces, ciSky) that reaches the ice: it comes in level,
// as a low sun does, between the strands, through the depth over the way
// towards the sun (tauP, ciLowSun), as the low sun's light scattered once.
float ciGlow = 1.0;
// The depth at the last place ciDensity was asked about, without its
// fibres.
float ciPlain = 0.0;

// The ice's tile for deck k at uv on the map: the upper deck (1) along
// (3, 1) and across (-1, 3), two tiles to a unit of 81 km; the lower (0)
// along (1, 1) and across (-1, 1), four tiles to a unit of 181 km, so that
// its forms are a little larger and run 27 degrees from the upper's. Both
// step by whole numbers, so that they repeat with the map. J: the tile's
// coordinates over km on the map. Each deck's tile is shifted so that the
// place where the page starts (and every view without `at`) has some of
// its cirrus overhead: from near the shell a view sees only a few km of
// it, and there the tile had a gap.
const vec2 CI_START[2] = vec2[2](vec2(0.528, 0.851), vec2(0.431, 0.129));
vec2 ciTile(vec2 uv, int k, out mat2 J) {
  vec2 tc;
  if (k == 0) {
    tc = 4.0 * vec2(uv.x + uv.y, uv.y - uv.x);
    J = mat2(1.0, -1.0, 1.0, 1.0) * (4.0 / WEATHER_KM);
  } else {
    tc = 2.0 * vec2(3.0 * uv.x + uv.y, 3.0 * uv.y - uv.x);
    J = mat2(3.0, -1.0, 1.0, 3.0) * (2.0 / WEATHER_KM);
  }
  tc += CI_START[k];
  return tc - floor(tc);
}

// Deck k's tile at x on the map (km): its coordinates there (ciTile), and
// J, them over km on the map.
// (Not kept from call to call: kept, the last place and its warp
// (ciWarp) took Microsoft's compiler (ANGLE on Direct3D 11) more than half
// as long again over the cirrus's pass.)
// The wind turns from region to region. The places the cirrus is read at
// (its ice, its map, its bands) are moved by a smooth displacement over the
// map, so that its forms turn with the region by some 0.3 rad (a standard
// deviation), and up to some 0.7, over 30 to 60 km: with one way for the whole sky, every streak
// ran to one vanishing point, a radial fan seen from below (round 18's g3,
// c3). The displacement is four shear waves (CI_WAVES: whole waves to the
// map along (x, y), and a phase), each moving the place across its own way
// by CI_SHEAR of its wavelength over 2 pi: shear moves without bunching or
// folding (it keeps areas), and four of them in different ways do not
// stand as a pattern. (Noise of some 128 and 51 km did as well, at four
// times the cost of the frame under the shell.) It is 0 at the place where
// the page starts. ciWarpM: the displaced place over the place (km over
// km), for the footprints.
const vec3 CI_WAVES[4] = vec3[4](vec3(1.0, 2.0, 0.7), vec3(3.0, -1.0, 2.1), vec3(2.0, 3.0, 4.0), vec3(4.0, 1.0, 5.3));
const float CI_SHEAR = 0.3;
mat2 ciWarpM = mat2(1.0);
vec2 ciWarp(vec2 x) {
  vec2 uv = x / WEATHER_KM, w = vec2(0.0);
  mat2 g = mat2(0.0);
  // (Unrolled: as a loop, the frame under the shell took some 0.4 ms more.)
  for (int i = 0; i < 4; i++) {
    vec3 wv = CI_WAVES[i];
    float kl = length(wv.xy), ph = 6.2831853 * dot(wv.xy, uv) + wv.z;
    vec2 kn = wv.xy / kl, across = vec2(-kn.y, kn.x);
    w += CI_SHEAR * WEATHER_KM / (6.2831853 * kl) * (sin(ph) - sin(wv.z)) * across;
    g += CI_SHEAR * cos(ph) * outerProduct(across, kn);
  }
  ciWarpM = mat2(1.0) + g;
  return x + w;
}
vec2 ciPlace(vec2 x, int k, out mat2 J) {
  vec2 tc = ciTile(ciWarp(x) / WEATHER_KM, k, J);
  J = J * ciWarpM;
  return tc;
}

// The veil's thickness at tc (tile units of deck k's frame, where x runs
// with the wind), seen over a footprint of gl: noise at eight sizes, as
// the exponent of the depth, so that the depth spreads as cloud depths do
// (log-normal: some 0.2 to 5 times its median). Bands along the wind from
// 40 by 10 km down to 250 by 13 m, the largest no more than 4 times as
// long as wide (longer, they stood as a fan of streaks to the vanishing
// point), the smaller ones longer for their width (fibres), and waves
// across the wind of some 2 km; the amplitude
// falls by 0.8 an octave, as the spectrum of cloud does (-5/3), so that
// seen from near the shell the veil still has thick and thin patches. An
// octave fades out before its bands get narrower than a few footprints.
const int CI_VEIL_N = 9;
const vec3 CI_VEIL_OCT[CI_VEIL_N] = vec3[CI_VEIL_N](vec3(1.0, 4.0, 0.9), vec3(4.0, 10.0, 0.7), vec3(20.0, 5.0, 0.25),
  vec3(8.0, 24.0, 0.35), vec3(12.0, 80.0, 0.3), vec3(24.0, 200.0, 0.3), vec3(40.0, 500.0, 0.25), vec3(80.0, 1200.0, 0.2), vec3(160.0, 3000.0, 0.15));
float ciVeilNoise(vec2 tc, float gl, uint seed) {
  float n = 0.0;
  // The bands bend and wave (by some 0.4 rad over 20, 7.5 and 3 km), so
  // that they do not run straight to a vanishing point.
  tc.y += ciBend(tc, 2.0, 3.0, seed + 50u).x;
  // Its fibres (the sizes under some 0.5 km across) are as strong as the
  // veil is fibrous there (noise of some 13 by 10 km): a milky body, smooth
  // in parts, finely fibrous in others. Fibrous all over, the veil stood as
  // a fan of streaks to the vanishing point.
  float fr = 0.2 + 0.6 * smoothstep(-0.2, 0.45, ciNoise(tc * vec2(3.0, 4.0), vec2(3.0, 4.0), seed + 90u));
  for (int o = 0; o < CI_N(CI_VEIL_N); o++) {
    vec3 oc = CI_VEIL_OCT[o];
    float vis = smoothstep(2.0, 4.0, 1.0 / (oc.y * gl));
    if (vis <= 0.0) break;
    n += oc.z * vis * (o >= 4 ? fr : 1.0) * ciNoise(tc * oc.xy, oc.xy, seed + uint(o));
  }
  return n;
}
