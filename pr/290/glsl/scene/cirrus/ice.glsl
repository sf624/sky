// ---- The fibres ----
// Cirrus is fibrous at every scale down to what the eye resolves: strands,
// knots and thin places inside a form, and an edge that frays into
// filaments with gaps between them and melts into the sky. The ice's
// texture holds nothing finer than some 100 m, so the scene draws the rest
// itself, as detail that only shapes what the ice gives (after Schneider's
// Nubis, 2023: detail erodes the base shape, most where it is thin): noise
// drawn out along the way the ice runs there, which thins and thickens the
// depth, strongly at thin rims and little in dense cores (ciDensity).
// - The noise is the clouds' (uNoise: Worley cells at three sizes in G, B
//   and A), read twice in a plane, drawn out along the fibres: cells of
//   0.32, 0.16 and 0.08 km across and CI_FIB_LONG.x times as long, then of
//   a eighth of that and CI_FIB_LONG.y times as long (down to some 5 m).
//   Its mipmaps fade each size into its mean as the pixel's footprint
//   grows, so that the fibres neither shimmer nor vanish at a distance:
//   the level is the pixel's footprint across the fibres (or along them,
//   where that is longer for the cells' length), never the step's length
//   along the ray: over that, nothing fine was left from just under a deck.
// - The way: the ice's (uIceWay), and where the ice has none, one way for
//   both decks, between their flows. The tile is cut into patches
//   (CI_FIB_P to a side, some 2.5 km): each has the noise in a frame of its
//   own, turned along the bisector of the way at its anchor and the way at
//   the place, so that its fibres are arcs along a turning flow (a tail's
//   hook keeps its fibres along the hook), and the three patches round a
//   place blend, their variance kept (after Heitz and Neyret, 2018), so
//   that no patch's edge shows. A patch whose way is far from the place's
//   weighs little: blended evenly, two sets of fibres crossed as a weave.
// - Each patch's fibres curve and fan out a little their own way (over
//   km: never a wiggle at a scale near their width), and how fibrous the
//   cirrus is changes over 1 to 3 km (0.45 to 1.4 of the strength): alike
//   and straight everywhere, the fibres stood as combed hair.
// It gives the noise (x, variance 1 when every size shows; its y is the
// variance that the footprint leaves), which ciDensity turns into a factor
// of the depth with the mean 1 whatever the footprint leaves (ciFibShape).
const float CI_FIB_P = 16.0;                   // patches to a side of the tile
const float CI_FIB_KM = 1.28;                  // the noise's tile across the fibres, at the coarse read (km)
const vec2 CI_FIB_LONG = vec2(12.0, 32.0);     // the cells' length over their width, at the coarse and at the fine read
const float CI_FIB_FINE = 0.3;                 // the fine read's weight
const vec3 CI_FIB_W = vec3(1.0, 0.7, 0.45);    // the weights of the noise's G, B and A
const vec3 CI_FIB_B = vec3(1.0, 0.35, 0.32);   // how strongly the fibres shape thin ice, dense ice and the veil
const float CI_FIB_SHIFT = 0.3;                // how far the ice is read moved along the fibres (km, at a spread of 1)
// The mean and the spread of the noise's G, B and A (measured: read back
// from uNoise, each level of its mipmaps), and how much of the spread a
// level keeps.
const vec3 CI_FIB_MEAN = vec3(0.4826, 0.478, 0.478), CI_FIB_STD = vec3(0.099, 0.103, 0.122);
vec3 ciFibKeep(float l) {
  return 1.0 - smoothstep(vec3(2.5, 1.5, 0.5), vec3(6.0, 5.0, 4.0), vec3(l));
}
// A unit vector at half the angle of the unit vector d (the branch cut
// along -x).
vec2 ciHalf(vec2 d) {
  return vec2(sqrt(max(0.5 + 0.5 * d.x, 0.0)), (d.y < 0.0 ? -1.0 : 1.0) * sqrt(max(0.5 - 0.5 * d.x, 0.0)));
}
// The factor the fibres' noise makes of a depth: x, the noise times its
// strength there, and s, the spread of x that the pixel's footprint leaves.
// Below the mean the exponent of x (gaps and thin places, never a hole
// with a hard rim), above it 1 + x (the dense strands only so much
// denser), over the mean of that for a normal x: 1 at s = 0, 1.16 at 1,
// 1.27 at 1.4 (fitted within 1 %), so that the depth keeps its mean
// whatever the footprint leaves. (The exponent on both sides, as at first:
// its long tail drew a few thin bright threads on a dark sky from just
// under a sheet. 1 + x on both sides, cut at 0: dark pits in the forms.)
// In a dense core (core, 0 to 1) the fibres are bright strands alone: 1 +
// x above the mean, 1 below it, over its mean 1 + 0.399 s. (With thin
// places there too, a dense plume seen from just under the deck showed
// the grey shaded layer under it through them, as dark threads, issue
// #234.)
float ciFibShape(float x, float s, float core) {
  return mix((x > 0.0 ? 1.0 + x : exp(x)) / (1.0 + s * s * (0.2 - 0.04 * s)), (1.0 + max(x, 0.0)) / (1.0 + 0.3989 * s), core);
}
// How fibrous the cirrus of deck k is at tc (its tile), seen over a
// footprint of fp (tile units), 0.45 to 1.4 of the strength: the noise
// again (its B: cells of 1.3 km, with 0.6 and 0.3 km on them), so that
// some stretches are a nearly smooth veil and others stranded. (Alike
// everywhere, the fibres stood as combed hair; by each patch's own number,
// 0.25 to 1.35, the patches could show.)
float ciFibrous(vec2 tc, int k, float fp) {
  float n = textureLod(uNoise, vec3(tc * 4.0, k == 0 ? 0.21 : 0.67), log2(512.0 * max(fp, 1e-7))).b;
  return mix(0.45, 1.4, smoothstep(-1.0, 0.4, (n - CI_FIB_MEAN.y) / CI_FIB_STD.y));
}
// The fibres of deck k at tc (its tile; J: tc over km on the map, see
// ciPlace), seen over the pixel's footprint h1, h2 (km on the map); st: how
// fibrous the cirrus is there (ciFibrous).
vec4 ciFibre(vec2 tc, mat2 J, int k, vec2 h1, vec2 h2, float st) {
#if Q_FIBRES
  vec2 g1 = J * h1, g2 = J * h2;
  vec2 pc = tc * CI_FIB_P, pi = floor(pc), pf = pc - pi;
  int lodA = int(log2(float(textureSize(uIceWay, 0).x) / CI_FIB_P) + 0.5);
  // The way the fibres run at the place, over some 1.3 km (at twice the
  // angle of the ice's gradient, as uIceWay holds it). Where the ice has no
  // clear way, both decks' fibres run one way, 13 degrees from each deck's
  // flow: along each deck's own, the veils' fibres of two decks crossed as
  // a weave seen from just under them. (Over some 0.45 km, the way wrapped
  // round the lumps of a head, and the fibres with it: the edge of a plume
  // stood as marbled swirls, and a dense plume seen from below had dark
  // wavy threads, issue #234. There the ways of the lumps cancel over 1.3
  // km, and the way of the plume, or the flow, leads.)
  vec2 flow = vec2(-0.894, k == 0 ? 0.447 : -0.447);
  vec2 wp = textureLod(uIceWay, tc, float(lodA) - 1.0).rg * 2.0 - 1.0;
  wp += 0.6 * (1.0 - min(length(wp) * 2.0, 1.0)) * flow;
  wp /= max(length(wp), 1e-4);
  // The pixel's footprint across and along the fibres (km), and the levels
  // of the noise for it.
  vec2 np = ciHalf(wp);
  float fa = ICE_KM * length(vec2(dot(g1, np), dot(g2, np))), fl = ICE_KM * length(vec2(np.x * g1.y - np.y * g1.x, np.x * g2.y - np.y * g2.x));
  float l1 = log2(128.0 * max(max(fa, fl / CI_FIB_LONG.x) / CI_FIB_KM, 1e-6)) + 0.3;
  float l2 = log2(128.0 * max(8.0 * max(fa, fl / CI_FIB_LONG.y) / CI_FIB_KM, 1e-6)) + 0.3;
  vec3 w2 = CI_FIB_W * CI_FIB_W, k1 = ciFibKeep(l1), k2 = ciFibKeep(l2), wn = CI_FIB_W / CI_FIB_STD;
  float full = (1.0 + CI_FIB_FINE * CI_FIB_FINE) * dot(w2, vec3(1.0));
  float var = dot(w2, k1 * k1) + CI_FIB_FINE * CI_FIB_FINE * dot(w2, k2 * k2);
  float sum = 0.0, sw2 = 0.0;
  // The three patches round the place: the corners of its half of the
  // patch's square. (A loop the compiler unrolls: kept as a loop, CI_N, the
  // frame under a deck took 0.45 ms longer.)
  for (int j = 0; j < 3; j++) {
    vec2 c = j == 0 ? vec2(0.0) : j == 2 ? vec2(1.0) : pf.x > pf.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    float w = j == 0 ? 1.0 - max(pf.x, pf.y) : j == 2 ? min(pf.x, pf.y) : abs(pf.x - pf.y);
    vec2 cell = pi + c, cw = cell - CI_FIB_P * floor((cell + 0.5) / CI_FIB_P);
    vec2 da = texelFetch(uIceWay, ivec2(cw + 0.5), lodA).rg * 2.0 - 1.0;
    da += 0.6 * (1.0 - min(length(da) * 2.0, 1.0)) * flow;
    da /= max(length(da), 1e-4);
    w = w * w * (3.0 - 2.0 * w) * (0.05 + max(dot(da, wp), 0.0));
    // Across the fibres: the anchor's own way (its branch is cut once a
    // patch), turned by half the angle to the bisector of its way and the
    // place's. (By the place's way alone, the fibres curved against the
    // flow's turn; by the anchor's alone, they ran straight through it.)
    vec2 dd = da + wp;
    dd /= max(length(dd), 1e-4);
    vec2 na = ciHalf(da), hf = ciHalf(vec2(dot(dd, da), dd.y * da.x - dd.x * da.y));
    vec2 nn = vec2(na.x * hf.x - na.y * hf.y, na.x * hf.y + na.y * hf.x);
    vec2 r = (pc - cell) / CI_FIB_P;
    float u = (nn.x * r.y - nn.y * r.x) * ICE_KM, v = dot(r, nn) * ICE_KM;
    uint h = ihash(uint(cw.x + 0.5) * 0x9e3779b9u + ihash(uint(cw.y + 0.5) + (k == 0 ? 5100u : 5200u))), h2 = ihash(h);
    vec3 ra = vec3(float(h & 255u), float((h >> 8u) & 255u), float((h >> 16u) & 255u)) / 255.0;
    vec2 rb = vec2(float(h2 & 255u), float((h2 >> 8u) & 255u)) / 255.0;
    // The patch's fibres curve (by up to 0.03 per km) and fan out (by up
    // to 0.1 per km) their own way: bends over km, never at a scale near a
    // fibre's width. (Waved by a sine of 1 to 2 km, and the place moved by
    // the noise over cells of 0.3 to 1.3 km, the fibres wiggled in step
    // with their neighbours, strand after strand: hair, or kelp.)
    v += 0.03 * (2.0 * rb.x - 1.0) * u * u;
    v *= 1.0 + 0.1 * (2.0 * rb.y - 1.0) * u;
    // (A plane of the noise of its own for each patch and deck.)
    float z = ra.z + (k == 0 ? 0.0 : 0.43);
    vec3 n = (textureLod(uNoise, vec3(u / (CI_FIB_KM * CI_FIB_LONG.x) + ra.x, v / CI_FIB_KM + ra.y, z), l1).gba - CI_FIB_MEAN) * wn;
    if (l2 < 6.0) n += CI_FIB_FINE * (textureLod(uNoise, vec3(8.0 * u / (CI_FIB_KM * CI_FIB_LONG.y) + ra.y, 8.0 * v / CI_FIB_KM + ra.x, z + 0.37), l2).gba - CI_FIB_MEAN) * wn;
    sum += w * (n.x + n.y + n.z);
    sw2 += w * w;
  }
  // Each strand starts and ends at a place of its own: the ice is read
  // moved along the fibres by their own noise (CI_FIB_SHIFT km at a spread
  // of 1: the dense strands one way, the thin places the other), so that
  // at a head and at the end of a tail the strands stick out one by one.
  // (Moved by noise of its own, the edge of a dense plume broke into teeth
  // with hard sides, a comb; by 0.5 km, into blades.) (Shaped by the fibres alone, every strand
  // stopped where the ice stopped: a short tail seen along its length stood
  // as a brush mark, its strands ending on one curve, issue #234.) The move
  // is along the fibres' axis times its share of the deck's flow (x in the
  // tile): no sign to choose, so nothing jumps where the axis turns.
  vec2 al = vec2(-np.y, np.x) * np.y;
  return vec4(st * sum / sqrt(sw2 * full), st * st * var / full, al * (CI_FIB_SHIFT / ICE_KM * sum / sqrt(sw2 * full)));
#else
  return vec4(0.0);
#endif
}

// How much veil (cirrostratus) the slider c and the map m make: from c =
// 0.35 it grows to CI_VEIL of vertical depth at its median.
float veilOn0(float c, float m) {
  return CI_VEIL * pow(smoothstep(0.35, 1.0, c), 1.6) * m;
}
// The thin, even veil (the crystals that draw the halo): CI_THIN from 0.15
// to 0.45, growing to CI_HALO by 1 (ciHaloGrow, 0 to 1).
float ciHaloGrow(float c) {
  return smoothstep(0.55, 1.0, c);
}
float ciThin(float c) {
  return CI_THIN * smoothstep(0.15, 0.45, c) + (CI_HALO - CI_THIN) * ciHaloGrow(c);
}

// The cirrus at x on the map (km), on deck k (0: the lower, 1: the upper),
// seen over a footprint with the axes f1 and f2 (km on the map). In units
// of the vertical optical depth of the whole shell: the deck's share of
// it. Without `fibres`, as the light of the sun feels it over a wide
// footprint, where the veil's noise averages out: the code that reads it
// is left out. fibIn: the fibres there (ciFibre, read by the caller at the
// place it chose; 0 for none). `lite`: the depth alone, for the steps of the march near the eye
// and the second read of a long crossing; ciBody, ciVeil and ciWide
// are not set. Each call is a copy of this code for the compiler,
// and the page's first picture waits for it.
// Where the cirrus gathers (ciEnv, 0 to 1): broad bands along the wind (some 80 by
// 27 km and 40 by 12 km) in groups of some 130 and 50 km, whose share of the
// sky grows with the slider, from some two fifths at 0.15 to three quarters
// at 0.6 and all of it by 0.95. The tails, sheets and the bands' body lie in them,
// with wide clear or thinly veiled sky between: spread evenly over the sky,
// mid amounts stood as a crowd of similar streaks to one vanishing point,
// where photographs show a few broad bands and groups of tails. ciGather
// sums the noise of it (x) and of where the tails are (y, below) at uv on
// the map for deck k, in one loop over the sizes (each call of ciNoise is a
// copy for the compiler). Coarse (for the light of the sun over a wide
// footprint), the two smaller sizes are left out.
const vec4 CI_GATHER[6] = vec4[6](vec4(1.0, 3.0, 0.6, 0.0), vec4(2.0, 7.0, 0.3, 0.0), vec4(2.0, 2.0, 1.0, 1.0),
  vec4(5.0, 5.0, 0.5, 1.0), vec4(6.0, 6.0, 1.0, 2.0), vec4(13.0, 13.0, 0.5, 2.0));
vec2 ciGather(vec2 uv, int k, bool coarse) {
  vec2 q[3];
  q[0] = vec2(dot(uv, vec2(3.0, 1.0)), dot(uv, vec2(-1.0, 3.0))) + (k == 0 ? vec2(0.31, 0.57) : vec2(0.0));
  q[1] = uv + (k == 0 ? vec2(0.62, 0.57) : vec2(0.8, 0.11));
  q[2] = uv + (k == 0 ? vec2(0.88, 0.73) : vec2(0.08, 0.65));
  vec2 e = vec2(0.0);
  for (int i = 0; i < CI_N(6); i++) {
    vec4 g = CI_GATHER[i];
    if (coarse && (i == 1 || i == 5)) continue;
    int j = int(g.w);
    float n = g.z * ciNoise(q[j] * g.xy, g.xy, 841u + 10u * uint(k) + uint(i));
    if (j < 2) e.x += n; else e.y += n;
  }
  return e;
}
float ciEnv(float e) {
  float t = 0.1 - 0.5 * uCirrus - 0.1 * smoothstep(0.5, 1.0, uCirrus);
  return smoothstep(t - 0.12, t + 0.12, e);
}
// Where in them the tails are (0 to 1), from that noise: groups of some 40
// and 20 km, a third of the sky up to 0.4, nearly all of it by 1. (Fall
// streaks hang from generating cells, which come in groups; at every place
// in the bands, the tails were the crowd of streaks.)
float ciTailsAt(float e) {
  float t = 0.09 - 0.36 * smoothstep(0.4, 1.0, uCirrus);
  return smoothstep(t - 0.1, t + 0.1, e);
}
// Where the tufts gather (see ciDensity): in bands (x) and, with little
// cirrus, in fields (y), at uv on the map, for deck k; and where the cirrus
// gathers (z, ciEnv) and the noise of where its tails are (w, ciGather). The bands are noise of
// some 80 by 20 km with weaker noise of some 40 by 7 and 27 by 3.5 km on it:
// led by the 40 by 7 km, as up to round 18, they were many narrow bands
// evenly spaced, a crowd of streaks seen from below.
vec4 ciFields(vec2 uv, int k, vec2 gat) {
  vec2 cfr = vec2(dot(uv, vec2(3.0, 1.0)), dot(uv, vec2(-1.0, 3.0))) + (k == 0 ? vec2(0.31, 0.57) : vec2(0.0));
  // The bands bend (by some 0.4 rad over 27, 10 and 4 km).
  cfr.y += ciBend(cfr, 3.0, 2.0, k == 0 ? 831u : 832u).x;
  float n5 = ciNoise(uv * 5.0, vec2(5.0), k == 0 ? 811u : 812u);
  float bandN = ciNoise(cfr * vec2(1.0, 4.0), vec2(1.0, 4.0), k == 0 ? 825u : 826u) + 0.45 * ciNoise(cfr * vec2(2.0, 12.0), vec2(2.0, 12.0), k == 0 ? 821u : 822u) + 0.25 * ciNoise(cfr * vec2(3.0, 23.0), vec2(3.0, 23.0), 823u) + 0.5 * n5;
  float widen = 0.7 * min(uCirrus, 0.4) + 0.4 * clamp(uCirrus - 0.4, 0.0, 0.35);
  return vec4(smoothstep(0.25 - widen, 0.55 - widen, bandN),
              smoothstep(-0.25, 0.25, n5 + 0.5 * ciNoise(uv * 11.0, vec2(11.0), 813u)), ciEnv(gat.x), gat.y);
}
vec4 ciFieldsOut = vec4(0.0);

// The weights of the ice's four kinds (see ciDensity), by the bands and
// fields, where the cirrus and its tails gather (env, tl), the shares of
// sheets (sr) and of flocks (sf), and how banded the cirrus is. Little
// cirrus (under 0.45) is fewer tails and thinner large systems: a few
// translucent sweeps, as photographs of thin cirrus show; with the tails'
// full weight, their dense cores alone passed the floor (see ciDensity)
// and stood as many small spindles with sharp ends, and with the large
// systems at 1.8 (round 18) the sweeps were opaque white. The tails lie
// in their groups, and in the bands once the cirrus is banded; the sheets
// and streets weigh 0.15 up to 0.6 and fully by 0.95: their short streaks
// were most of the crowd at mid amounts, where the bands' body now carries
// the cover.
vec4 ciKinds(float fields, float spread, float env, float tl, float sr, float sf, float banded) {
  float few = 1.0 - smoothstep(0.1, 0.45, uCirrus);
  return vec4(1.0 - 0.55 * few, 1.0, 1.0, 1.0 - 0.2 * few) * vec4(env * tl, env, 0.3 + 0.7 * env, (0.1 + 0.9 * env) * (0.3 + 0.7 * tl)) * vec4((1.0 - 0.5 * sr) * mix(0.15 + 1.1 * spread, 0.05 + 0.75 * fields, banded),
              (0.25 + 0.9 * sr) * smoothstep(0.15, 0.65, uCirrus) * (0.15 + 0.85 * smoothstep(0.6, 0.95, uCirrus)) * mix(1.0, 0.4 + 0.8 * fields, banded), 0.5 * sf,
              (1.2 - 0.6 * sf) * (1.0 + 1.0 * smoothstep(0.15, 0.85, uCirrus)) * mix(1.0, 0.1 + 0.8 * fields, banded));
}

// The ice over a footprint of many pixels (g1 along the ray's way, g2
// across, in tile units): the mean of eight reads, four along it and two
// across, each at the level of half their spacing. (Read by the anisotropic
// filter, the number of its reads changed with the footprint's shape, and
// the mean jumped there: arcs and straight edges in the glow round the
// sun, issue #54. Eight reads along g1 alone drew the glow out into streaks
// towards the horizon. The glow is some 15 % fainter than the filter's,
// which read finer than the footprint; read as finely, the ice's forms
// stood in the glow several times over, side by side.)
vec4 ciIceWide(vec2 tc, vec2 g1, vec2 g2) {
  float lod = log2(float(textureSize(uIce, 0).x) * max(0.5 * length(g2), 0.25 * length(g1))) - 1.0;
  vec4 s = vec4(0.0);
  for (int i = 0; i < CI_N(8); i++) s += textureLod(uIce, tc + g1 * ((float(i % 4) - 1.5) / 4.0) + g2 * ((float(i / 4) - 0.5) / 2.0), lod);
  return 0.125 * s;
}

float ciDensityAll(vec2 x, int k, vec2 f1, vec2 f2, bool fibres, bool lite, vec4 fieldsIn, vec4 fibIn) {
  ciBody = 0.0;
  ciVeil = 0.0;
  ciWide = 0.0;
  ciPlain = 0.0;
  // (The map and the bands turn with the ice: see ciWarp.)
  vec2 uv = ciWarp(x) / WEATHER_KM;
  float lod = log2(max(max(length(f1), length(f2)), 1.0));
  // The map: how much cirrus this deck has here, and of what kinds. The
  // lower deck reads another place of it and needs more, so that the decks
  // come and go apart. Over some 16 km it tells where there is none, and
  // most of the sky costs little.
  vec2 muv = k == 0 ? uv + vec2(0.383, 0.617) : uv;
  float thr = 0.72 - 0.85 * uCirrus + (k == 0 ? 0.12 : 0.0);
  vec4 cf = textureLod(uCiMap, muv, max(lod, 4.0));
  float near = smoothstep(thr - 0.5, thr - 0.38, k == 0 ? cf.g : cf.r);
  if (near <= 0.0) return 0.0;
  vec4 cm = textureLod(uCiMap, muv, lod);
  float m = smoothstep(thr - 0.3, thr + 0.15, k == 0 ? cm.g : cm.r) * near;
  // The kinds: tails everywhere, fewer where sheets are many; sheets
  // and streets, which come in from 0.2 to 0.75 (so that little cirrus
  // is a few tails, more is streets and sheets); flocks or large systems.
  float sr = smoothstep(0.35, 0.75, cm.b), sf = smoothstep(0.45, 0.8, cm.a);
  // The tufts gather in bands along the wind, some 40 km long and a few
  // km wide, with clear lanes between (noise in the cirrus's frame, over
  // the map), and in fields of some 50 km: seen from below, far off, they
  // close up into long thin bands, as cirrus does at dusk; spread evenly
  // (round 10), they stood in rows like the scales of a fish. As the
  // slider goes up, the bands widen and join.
  // (Without the fibres, for the sun's light over a wide footprint, their
  // mean: the code is left out of those copies.)
  // Little cirrus is tufts in fields of some 50 km (spread: round 10's,
  // kept: from the ground they stand apart with blue between); from 0.3
  // the bands take over, though a field's tufts keep most of their weight.
  // (Read once per deck and pixel, and passed to the march's reads as
  // fieldsIn: they change over tens of km.)
  vec2 gat = lite && fibres ? vec2(0.0) : ciGather(uv, k, !fibres);
  vec4 fsp = !fibres ? vec4(0.55, 0.55, ciEnv(gat.x), gat.y) : lite ? vec4(max(fieldsIn.xyz, 0.0), fieldsIn.w) : ciFields(uv, k, gat);
  ciFieldsOut = fsp;
  float fields = fsp.x, spread = fsp.y, env = fsp.z, tl = ciTailsAt(fsp.w);
  float banded = smoothstep(0.3, 0.6, uCirrus);
  vec4 wk = ciKinds(fields, spread, env, tl, sr, sf, banded);
  // The ice in the deck's frame. The footprint's axes go along, through
  // the mipmaps and the anisotropic filter.
  mat2 J;
  vec2 tc = ciPlace(x, k, J) + fibIn.zw, g1 = J * f1, g2 = J * f2;
  vec4 si = textureGrad(uIce, tc, g1, g2);
  // A tuft of a flock is crisp: its thin edge is cut off and its core
  // made denser, so that it stands as a small, bright, ragged cell. Only
  // where the footprint is finer than the tufts (some 0.1 km): over a wider
  // one the cut fell on their mean, which it either erased or cut into a
  // hard-edged lump, issue #234.
  vec4 q = si * si;
  q.b *= mix(2.0 * smoothstep(0.01, 0.08, q.b), 1.0, smoothstep(0.05, 0.3, max(length(f1), length(f2))));
  // The faint trace under the sheets (a streaky veil) shows only near the
  // top of the slider.
  q.g = max(q.g - 0.035 * (1.0 - smoothstep(0.6, 0.95, uCirrus)), 0.0);
  float ice = dot(q, wk), F = 1.0;
  // How dense the ice is, from 0 to 1, for the fibres' strength.
  float dense = 1.0 - exp(-7.0 * ice);
  // The fibres (ciFibre, read by the caller at the place it chose) shape
  // the depth (ciFibShape: gaps and thin places below the mean, strands
  // above it, the mean kept for the variance the pixel's footprint leaves,
  // so that the ice keeps its depth on average at any distance).
  // Thin ice by CI_FIB_B.x (a rim frays into filaments with gaps between,
  // and thin ice is fibres all through), dense cores by CI_FIB_B.y (soft
  // and milky, with strands and thin places), from 0.015 to 0.23 of ice.
  // In the densest cores (from 0.05 to 0.33 of ice) bright strands alone.
  float fb = mix(CI_FIB_B.x, CI_FIB_B.y, smoothstep(0.1, 0.8, dense));
  F = ciFibShape(fb * fibIn.x, fb * sqrt(fibIn.y), smoothstep(0.3, 0.9, dense));
  // The optical depth follows the ice: thin almost everywhere (some 0.05
  // to 0.5 seen straight up), the cores 1 to 2. Little cirrus is the same
  // ice less a floor: the weak tails and the thin edges go first, and
  // what is left fades in from nothing along its own fibres, with no
  // outline of its own. The floor is soft (a square at first), so that the
  // depth grows smoothly from 0. The fibres shape the depth after the floor:
  // laid on the ice before it, at a thin edge the cores of the hairs drawn
  // up to issue #9's fibres alone passed it and stood as short bright
  // dashes beyond the body (from 11 to 12 km, looking out at the edge of a
  // plume). (Where the cirrus gathers does
  // much of what the floor did: at 0.1 (1 - c)^6, as up to round 18, the
  // thin fibrous sides of the few forms of little cirrus were cut off.)
  float c = uCirrus;
  float floor0 = 0.04 * pow(1.0 - c, 6.0) + 0.02 * (1.0 - m), knee = 0.5 * floor0 + 0.004;
  float gain = CI_TAU * (0.6 + 0.8 * c) * (0.3 + 0.7 * m);
  float y = max(ice - floor0, 0.0);
  // Dense cores up to 1.5 times as deep (from 0.04 to 0.3 of ice above the
  // floor): a tuft has a dense white body under its feathered edges, as
  // photographs show; the edges, and so the cover, are as before. (Twice
  // as deep, large plumes near the deck stood as opaque white masses.)
  float d = gain * y * y / (y + knee) * (1.0 + 0.5 * smoothstep(0.04, 0.3, y)) * F;
  // The veil (cirrostratus), and in the bands a body of ice (from 0.2):
  // both have the veil's banded noise as the exponent of their depth, so
  // that a band is long and continuous with streaks along it, and tufts
  // in it, not a row of separate dabs. Seen from below at dusk, the
  // bodies are the long lit bands of photographs: at half the depth, under
  // the sheets' streaks and the tails' commas, they did not show. Both lie
  // where the cirrus gathers, with a thin veil there (from 0.15 to 0.45,
  // CI_THIN, less outside the bands): the milky sky between the bands.
  float vn = fibres && (veilOn0(c, m) > 0.0 || banded > 0.0) ? ciVeilNoise(tc, max(max(length(g1), length(g2)), 1e-7), k == 0 ? 600u : 700u) : 0.0;
  // (It follows the ice's own texture: thinner in the lanes between the
  // patches of strands, so that a deck seen from near it is streaky, not a
  // fog of soft blobs; up to 0.45 by half, 0.5 + 0.75 tex: by all of it, as
  // up to round 18, the shapes of the tails and the streaks were drawn into
  // it. From 0.45 to 0.85 (fk) the space between the forms opens: there
  // only CI_GAP of it, and in full only over ice of CI_FORM.y, so that much
  // cirrus is more and longer strands with blue between them, as
  // photographs show. Evened out over the sky, as up to issue #9, 90 % of
  // a view towards the sun at 0.85 was deeper than 0.78: a milky sheet.)
  // (Far off, the ice over some 0.4 km, read below for the body the light
  // feels: following the ice at the pixel, the veil and the bands took up
  // its strands and stood as streaks.)
  float gl = max(max(length(g1), length(g2)), 1e-7);
  float sb = max(4.0, 0.01 / gl);
  vec4 sbs = lite ? si : textureGrad(uIce, tc, g1 * sb, g2 * sb);
  float fk = smoothstep(0.45, 0.85, c), gap = mix(0.5, CI_GAP, fk);
  float tex = smoothstep(fk * CI_FORM.x, mix(0.08, CI_FORM.y, fk), lite ? ice : dot(sbs * sbs, wk));
  float body = CI_BAND * smoothstep(0.2, 0.6, c) * fields * fields * env * m * exp(2.2 * vn - 0.4) * (gap + (1.25 - gap) * tex);
  // Much cirrus (from 0.7 to 1) closes up: the veil fills the lanes between
  // the bands (where there is ice) and its patches even out, and the thin
  // veil (ciThin) spreads over the whole sky, the even sheet the moon's
  // ring shows on; with lanes, much cirrus at night stood as dark lanes
  // across the moonlit veil, and the ring had no even sheet to show on. It keeps
  // faint streaks (its noise and the fibres weaker by only a little): from
  // 0.55, the even veil wiped out the texture of the decks seen from near
  // the shell (round 14's k5, c2).
  float even = smoothstep(0.7, 1.0, c);
  // The veil, the bands' body and the thin veil take the fibres by
  // CI_FIB_B.z (less as the veil evens out): a milky body with fine
  // streaks. As strongly as the ice, a deck seen from just under it was all
  // hair, where photographs show soft streaks.
  float fv = CI_FIB_B.z * (1.0 - 0.35 * even), Fv = ciFibShape(fv * fibIn.x, fv * sqrt(fibIn.y), 0.0);
  // The veil is thicker and thinner over tens of km (0.55 to 1.45 of its
  // depth, by the noise of where the tails are: thicker round the
  // generating cells): even all over, a deck seen from just under it was a
  // featureless grey (round 18's k4, s3). Until it evens
  // out, it lies where the cirrus gathers (0.15 of it elsewhere), and comes
  // in sooner there (its floor less by 0.6). The thin veil does not follow
  // the forms: it is the sheet of smooth crystals that draws the halo.
  float vary = 0.55 + 0.9 * smoothstep(-0.3, 0.3, fsp.w);
  float thinAt = ciThin(c) * mix(env * (0.25 + 0.75 * fields), 1.0, even) * m;
  float thin = thinAt * exp((1.6 - 0.8 * even) * vn - 0.3);
  float sheet0 = (veilOn0(c, m) * vary * mix(0.15 + 0.85 * env, 1.0, even) * (0.1 + 1.2 * even + 1.5 * fields * fields) * max(exp((2.2 - 0.6 * even) * vn - 0.4) - 6.0 * pow(1.0 - c, 1.5) * (1.2 - fields) * (1.0 - 0.6 * env), 0.0) * (gap + (1.2 - gap) * tex) + body + thin);
  if (lite) return d + sheet0 * Fv;
  // The ice over some 0.4 km (or four footprints, if that is wider, sbs,
  // above): the body that the light inside the sheet feels.
  float yb = max(dot(sbs * sbs, wk) - floor0, 0.0);
  float db = gain * yb * yb / (yb + knee);
  // Much cirrus also makes a veil (cirrostratus): the same ice at twice
  // the size, read at another place and softened over some 0.15 km, so
  // that the veil has bands and fibres of its own, thick patches and clear
  // lanes (its depth from some 0.1 to 3), instead of an even sheet. It
  // comes in by degrees from 0.5; from 0.85 a trace of it fills the lanes.
  float s3 = max(1.0, 0.25 / gl);
  vec4 svb = ciIceWide(tc, g1 * s3, g2 * s3);
  // (The depth over some 10 km weighs the kinds by bands and fields evened
  // out by most of the way: by the local ones, the moonlit veil, which
  // follows it, stood in lanes at night.)
  float vb = dot(svb * svb, ciKinds(mix(fields, 0.6, 0.8), mix(spread, 0.6, 0.8), mix(env, 0.6, 0.8), mix(tl, 0.6, 0.8), sr, sf, banded));
  float veilOn = veilOn0(c, m);
  // Without the fibres (the sun's light through the sheet, over a wide
  // footprint) the veil's noise averages out: its median is enough, and
  // the code is left out of those copies.
  float sheet = sheet0 * Fv;
  float yw = max(vb - floor0, 0.0);
  // The glow round the sun and the moon reads the veil's mean (and the
  // thin veil's).
  float sheetM = veilOn + thinAt;
  // (The body the light feels, the halo's veil and the column that shades
  // the march's steps are those without the fibres: the read far off
  // leaves the fibres out where the march covers the deck.)
  ciBody = db + sheet0;
  ciVeil = thin;
  ciPlain = d / F + sheet0;
  ciWide = gain * yw * yw / (yw + knee) + sheetM;
  return d + sheet;
}
// The same, as much of it as the weather at large leaves at the place (bigShare: none read where no place in view
// may be thinned, uBigOn.x 0). The depth and the reads beside it (ciBody, ciVeil, ciPlain, ciWide) by the same
// share: thinned in the depth alone, a sky the weather at large had cleared of cirrus still drew its glow round the
// sun, its shading and the halo's veil at full strength.
float ciDensity(vec2 x, int k, vec2 f1, vec2 f2, bool fibres, bool lite, vec4 fieldsIn, vec4 fibIn) {
  float d = ciDensityAll(x, k, f1, f2, fibres, lite, fieldsIn, fibIn);
  if (uBigOn.x > 0.0 && d + ciBody + ciVeil + ciWide > 0.0) {
    float s = bigShare(x - uDrift, BIG_CI.xy, BIG_CI.zw);
    d *= s;
    ciBody *= s;
    ciVeil *= s;
    ciPlain *= s;
    ciWide *= s;
  }
  return d;
}

// The height (km) of the ice of deck k by its age: the heads near the top
// of the deck, the ice lower as it ages (it falls), down to near the
// deck's base by 0.6 of a life. And the spread round that height (the
// standard deviation of a Gaussian, km): wider for older ice.
float ciHeight(int k, float age) {
  vec2 dk = CI_DECK[k];
  return dk.y - (dk.y - dk.x) * (0.15 + 0.7 * clamp(age / 0.6, 0.0, 1.0));
}
float ciSpread(int k, float age) {
  vec2 dk = CI_DECK[k];
  return (dk.y - dk.x) * (0.08 + 0.14 * clamp(age / 0.6, 0.0, 1.0));
}
