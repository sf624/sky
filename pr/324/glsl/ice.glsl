#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

// Draws the cirrus's textures once: its map (uZ = -2), its ice (-3), the
// ice's age (-5: the same field), and the way of the ice's fibres and its
// age (-4). Everything repeats. One target a draw: ANGLE on Direct3D 11
// compiles a program again, while the GPU process waits, at its first draw
// into more than one (see warm in the page).
uniform float uZ;
uniform vec2 uSize;
out vec4 outColor;

// An integer hash: Wellons' lowbias32, as in the noise shader.
uint ihash(uint x) {
  x ^= x >> 16u;
  x *= 0x7feb352du;
  x ^= x >> 15u;
  x *= 0x846ca68bu;
  x ^= x >> 16u;
  return x;
}

// ---------- The cirrus's ice ----------
// A tile of ICE_KM square (half a unit of the cirrus's frame). The ice is
// drawn as systems, as photographs show cirrus: a few large, connected
// forms with much blue between, not a sprinkle of tufts. A generating head
// makes ice, which falls out of it into wind that turns with depth: the
// shear draws it into a long tail that curves away (a fall streak: mares'
// tails, the hook of cirrus uncinus). Heads come in groups along a spine,
// and their tails join into a feather or a broad fibrous band. Old ice
// spreads into broad fibrous sheets and long streets.
//
// Everything is drawn in one warped frame, the flow (iceFlowFrame): its
// lines of constant y are the ways the wind draws the ice, and they turn
// slowly over tens of km, so that the strands of neighbouring forms run
// together and their way changes from region to region. In that frame a
// tail is two arcs (a hook, then a long tail that curves gently) whose
// strands fan out from the head; a sheet is noise drawn out along it. Each
// texel is computed by itself, in closed form: the field does not depend
// on the order of the draws, and repeats with the tile.
//
// Four kinds make four fields (the channels of the texture), which the
// scene mixes by the cirrus's map: tails (R), sheets and streets (G),
// flocks of small tufts (B) and large systems (A).
const float ICE_KM = 40.477;     // WEATHER_KM / sqrt(10) / 2
// Loops of the ice run to bounds the compiler cannot know, so that it keeps
// them as loops (uSize is never negative): unrolled, the noise's loop in
// each of its calls and the systems' loops made the program large, and
// the page's first picture waited for the driver to finish it. Such a
// loop writes no array at its index (vectors instead, or a loop of
// constant bounds): Direct3D's compiler may have to unroll a loop that
// writes an array at an index it cannot know, and it cannot unroll one
// whose bound it cannot know (see the GLSL rules in docs/development.md).
#define ICE_N(n) ((n) + int(min(uSize.x, 0.0)))
const float WEATHER_KM = 256.0;

// Lattice words: a point's coordinates and the seed hashed into one word.
uint iceWord(uvec3 c, uint seed) {
  return ihash(c.x * 0x9e3779b9u + c.y * 0x85ebca6bu + c.z * 0xc2b2ae35u + seed * 0x27d4eb2fu);
}

// Gradient noise in 2D, with its gradient. The gradients turn with time t
// (each at a speed of its own, up to a turn per unit), so the pattern
// changes in time. It repeats every `period` cells (whole numbers); the
// lattice wraps by hand (see the GLSL rules on mod()).
float iceNoise(vec2 p, vec2 period, float t, uint seed, out vec2 grad) {
  vec2 i = floor(p), f = p - i;
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  vec2 i0 = i - period * floor((i + 0.5) / period);
  vec2 i1 = i0 + 1.0;
  i1 -= period * floor((i1 + 0.5) / period);
  float n = 0.0;
  grad = vec2(0.0);
  for (int k = 0; k < ICE_N(4); k++) {
    vec2 c = vec2(float(k & 1), float(k >> 1));
    uint h = iceWord(uvec3(uvec2(mix(i0, i1, c) + 0.5), 0u), seed);
    float ang = 6.2831853 * (float(h >> 16u) / 65536.0 + t * (float(h & 1023u) / 511.5 - 1.0));
    vec2 g = vec2(cos(ang), sin(ang)), d = f - c, w = mix(1.0 - u, u, c);
    float v = dot(g, d), wt = w.x * w.y;
    n += wt * v;
    grad += wt * g + v * (2.0 * c - 1.0) * du * w.yx;
  }
  return n;
}

// Four random numbers (0 to 1) from a word.
vec4 iceRandom(uint h) {
  uint h2 = ihash(h);
  return vec4(uvec4(h, h >> 16u, h2, h2 >> 16u) & 65535u) / 65535.0;
}

// Value noise in 2D (0 to 1), not repeating (for the fibres of a head).
float iceValue(vec2 p, uint seed) {
  vec2 i = floor(p), f = p - i, u = f * f * (3.0 - 2.0 * f);
  uvec2 c = uvec2(ivec2(i) + 32768);
  float v00 = float(iceWord(uvec3(c, 0u), seed) >> 8u), v10 = float(iceWord(uvec3(c + uvec2(1u, 0u), 0u), seed) >> 8u);
  float v01 = float(iceWord(uvec3(c + uvec2(0u, 1u), 0u), seed) >> 8u), v11 = float(iceWord(uvec3(c + uvec2(1u, 1u), 0u), seed) >> 8u);
  return mix(mix(v00, v10, u.x), mix(v01, v11, u.x), u.y) / 16777215.0;
}

// The flow: x displaced by noise at three sizes (20, 8 and 3.4 km, whole
// numbers to the tile, so that it repeats with it), more across the wind
// than along. Lines of constant y of the result are the ways the ice is
// drawn; they turn by up to some 0.4 rad over 10 to 20 km. The slope of
// the displacement stays well under 1, so the frame never folds.
vec2 iceFlowFrame(vec2 x, uint seed) {
  const vec3 W[3] = vec3[3](vec3(2.0, 2.0, 5.0), vec3(5.0, 0.8, 1.2), vec3(12.0, 0.15, 0.2));
  vec2 d = vec2(0.0), g;
  for (int o = 0; o < ICE_N(3); o++) {
    vec2 per = o == 0 ? vec2(2.0, 1.0) : vec2(W[o].x), q = x * (per / ICE_KM);
    d += W[o].yz * vec2(iceNoise(q, per, 0.0, seed + uint(2 * o), g), iceNoise(q, per, 0.0, seed + uint(2 * o + 1), g));
  }
  return x + d;
}

// Turbulence: the flow's frame w moved by the curl of noise at three sizes
// (some 5.8, 2.5 and 1 km), each read where the larger ones have moved
// it, so that the eddies stir the stirred ice again. The curl moves the ice
// without bunching it (no sinks), and its strength changes from region to
// region (calm patches with smooth streaks, stirred ones where they kink,
// hook and fold). Everything the ice draws is drawn in the stirred frame:
// heads become ragged, tails kink and their edges are irregular at every
// scale, as in photographs; drawn in the smooth flow alone, tails stood as
// airbrushed ribbons and sheets as combed straight lines.
vec2 iceTurb(vec2 w, uint seed) {
  const vec2 O[3] = vec2[3](vec2(7.0, 0.4), vec2(16.0, 0.065), vec2(40.0, 0.015));
  vec2 g, q = w / ICE_KM;
  // (Calm regions are many: stirred all over, long bands at dusk stood as
  // wavy streaks, where photographs show long calm bands.)
  float reg = smoothstep(-0.05, 0.45, iceNoise(q * 3.0, vec2(3.0), 0.0, seed + 40u, g) + 0.5 * iceNoise(q * 7.0, vec2(7.0), 0.0, seed + 41u, g));
  float s = 0.08 + 1.0 * reg;
  vec2 d = vec2(0.0);
  for (int o = 0; o < ICE_N(3); o++) {
    iceNoise((w + d) * (O[o].x / ICE_KM), vec2(O[o].x), 0.0, seed + 42u + uint(o), g);
    d += s * O[o].y * vec2(g.y, -g.x);
  }
  return w + d;
}

// The way from the start of an arc to its point at l km along: the arc
// leaves at the angle th and turns at the rate k (rad per km).
vec2 iceArcEnd(float th, float k, float l) {
  if (abs(k * l) < 1e-3) return l * vec2(cos(th), sin(th));
  return vec2(sin(th + k * l) - sin(th), cos(th) - cos(th + k * l)) / k;
}

// The point of such an arc from p0, l km long, nearest q: (the way along
// it to that point, 0 to l; the place across, signed, to the left; the way
// beyond its ends, negative before p0). Beyond its ends the arc runs on
// straight.
float iceIn = 1.0;
vec3 iceArcNear(vec2 q, vec2 p0, float th, float k, float l) {
  vec2 e = vec2(cos(th), sin(th)), d = q - p0;
  float s = dot(d, e);
  iceIn = 1.0;
  if (abs(k) * l >= 0.02) {
    // About the centre: the angle from p0, the way the arc turns. (iceIn:
    // the distance from the centre over the radius. Near the centre the
    // nearest point jumps from one end of the arc to the other.)
    vec2 a = vec2(e.y, -e.x) / k, b = d + a;
    iceIn = abs(k) * length(b);
    s = atan(a.x * b.y - a.y * b.x, dot(a, b)) / k;
    float turn = 6.2831853 / abs(k);
    if (s < 0.5 * (l - turn)) s += turn;
    if (s >= 0.0 && s <= l) return vec3(s, 1.0 / k - sign(k) * length(b), 0.0);
  } else if (s >= 0.0 && s <= l) {
    return vec3(s, dot(d, vec2(-e.y, e.x)), 0.0);
  }
  float se = s > l ? l : 0.0, te = th + k * se;
  vec2 de = q - p0 - iceArcEnd(th, k, se), ee = vec2(cos(te), sin(te));
  return vec3(se, dot(de, vec2(-ee.y, ee.x)), dot(de, ee));
}

// The point of a tail nearest q (as iceArcNear, the way along from the
// head): its ice leaves the head at hp turned by `hook` from the way th,
// comes round to it over lh km (a comma, the hook of cirrus uncinus), then
// turns by `veer` over the rest of its length L, as it falls into wind of
// another way.
vec3 iceTailNear(vec2 q, vec2 hp, float th, float hook, float lh, float veer, float L) {
  float k1 = -hook / lh;
  vec3 a = iceArcNear(q, hp, th + hook, k1, lh);
  float ia = iceIn;
  vec3 b = iceArcNear(q, hp + iceArcEnd(th + hook, k1, lh), th, veer / (L - lh), L - lh);
  b.x += lh;
  // The nearer of the two, blended where they are nearly as near: on the
  // inside of the bend the nearest point jumps from one arc to the other,
  // and with it the place along the tail, its width and its strands (a hard
  // line with a string of beads, seen from just under the deck).
  float da = length(a.yz), db = length(b.yz), m = smoothstep(-0.25, 0.25, (da - db) / (da + db + 0.05));
  iceIn = mix(ia, iceIn, m);
  return mix(a, b, m);
}

// How fibrous the ice is here, 0 to 1 (iceFibrous): where it is low, the
// ice is a soft milky body and its strands are faint.
float iceFc = 1.0;

// How fibrous the ice is at w (the flow's frame), 0 to 1: noise of some 13
// and 5 km. Real cirrus is a soft, translucent body with fibres in it, of
// very different strength from place to place: some parts nearly smooth,
// some finely fibrous. Drawn fibrous all over (round 16), every form stood
// as crisp lines of even width with blue between, like combed hair.
float iceFibrous(vec2 w, uint seed) {
  vec2 g, q = w / ICE_KM;
  float n = iceNoise(q * vec2(3.0, 4.0), vec2(3.0, 4.0), 0.0, seed, g) + 0.5 * iceNoise(q * vec2(8.0, 11.0), vec2(8.0, 11.0), 0.0, seed + 1u, g);
  return smoothstep(-0.4, 0.5, n);
}

// How much of a pattern of period sp (km) the ice's texels can hold: 0
// where the period is under k texels, 1 over twice that. Strands and
// threads finer than that are drawn as their mean: sampled once a texel,
// they aliased into moire that no filter of the scene could take out
// (ripples across soft bands from the ground, round 13's g3). The scene
// draws what is finer (ciFibre).
float iceFine(float sp, float k) {
  return smoothstep(k, 2.0 * k, sp * uSize.x / ICE_KM);
}

// The strands of a trail: its ice falls in streaks along it. u: the place
// across the trail in units of its half width there, which grows with age,
// so that the strands fan out; al: the place along it; n: strands to a
// half width; sp: the strands' spacing (km). Returns their weight (around
// 1) and the share of the head's
// life that the strand there lives: the strands end one by one, the outer
// ones first, so that a trail tapers and frays out instead of ending
// round.
// How sharp the strands are (0 to 1): soft strands of value noise alone at
// 0, with thin bright threads in them at 1.
float iceSharp = 1.0;
vec2 iceStrands(float u, float a, float al, float n, float sp, uint seed) {
  float v = u * n;
  float life = (0.75 + 0.3 * iceValue(vec2(0.8 * v, 0.5), seed + 4u)) * (1.0 - 0.12 * min(u * u, 5.0));
  // The strands wander from side to side, each group of two or three its
  // own way, so that they cross and braid; and towards the end of its life
  // a strand curls off to one side or the other, as the ice that falls
  // last meets the shear below.
  float wob = 2.0 * iceValue(vec2(0.37 * v + 3.0, 2.5 * al), seed + 6u) - 1.0;
  float curl = 2.0 * iceValue(vec2(0.6 * v, 7.5), seed + 8u) - 1.0;
  float end = smoothstep(0.35 * life, life, a);
  v += (0.6 + 0.6 * a) * wob;
  // Downstream the strands part in groups of some four, each group drifting
  // its own way, and lanes of blue open between the groups, so that a tail
  // splits and fans out instead of widening as one ribbon.
  float grp = iceValue(vec2(0.25 * v + 9.0, 0.5), seed + 14u);
  v += 1.4 * a * a * (2.0 * grp - 1.0);
  float lane = 1.0 - smoothstep(0.0, 0.25, a * a - 1.2 * abs(grp - 0.5));
  v += 2.5 * curl * end * end;
  // (Two sizes: strands of very different widths side by side.)
  float band = 0.65 * iceValue(vec2(v, al), seed) + 0.35 * iceValue(vec2(2.6 * v + 3.1, 1.9 * al), seed + 18u);
  float thr = 1.0 - abs(2.0 * iceValue(vec2(2.7 * v, 3.0 * al) + 5.0, seed + 2u) - 1.0);
  thr *= thr;
  thr *= thr * thr;
  // Patches across the strands: the ice falls in bursts, so that a trail
  // thickens and thins along its length over several strands at once
  // (bands across the streaks), with gaps between.
  float burst = iceValue(vec2(0.12 * v + 11.0, 1.1 * al), seed + 10u);
  burst = 0.15 + 2.2 * burst * burst;
  // Each strand breaks into pieces of its own (some 1 to 3 times the
  // noise's step along), with blue between: a tail is separate fine
  // strands, not one ribbon.
  // (Each group's pieces start at a place of its own: on one lattice,
  // neighbouring strands broke at the same places and stood as a grid of
  // beads seen from near the deck.)
  float seg = smoothstep(0.15, 0.5, iceValue(vec2(0.9 * v + 40.0, 0.8 * al + 3.7 * iceValue(vec2(0.37 * v, 9.0), seed + 16u)), seed + 12u));
  // Strands closer than some three texels, and threads closer than six,
  // are their mean (0.30 and 0.22): see iceFine.
  // (Soft strands are the noise itself, sharp ones its square with threads:
  // the mean stays some 0.42.)
  float b2 = mix(0.30, mix(band, band * band, iceSharp), iceFine(sp, 2.5)), t6 = mix(0.22, thr, iceFine(sp / 2.7, 5.0));
  return vec2((0.04 + 1.6 * b2 + 2.5 * iceSharp * t6) * burst * mix(0.6, seg, iceFine(sp, 2.5)) * lane, life);
}

// Systems of heads with tails, in the flow's frame (w, km), one to a cell
// of `cells` to the tile (along the flow, across): tails len.x to len.y km
// long (many short, a few long), their width at the end wid.x to wid.y of
// their length (fans, which have lost their head, twice that); heads of
// some `head` km, up to `heads` of them to a system, along a spine across
// the flow (their tails join into a broad band of fibres) or along it
// (ribs off a spine: cirrus vertebratus). Groups of systems (noise of some
// 20 and 8 km at the head) are strong, weak or missing (gate: the noise's
// range from none to all but `empty` of the cells), so that the forms come
// in clusters with wide gaps of blue between. Returns the ice, and in age
// the ice times its age (0 at a head, 1 at the end of a tail): the ice
// falls as it ages, so its heads are high and its tails hang below them.
//
// A tail reaches no further than 1.8 cells down the flow from its head, 0.8
// up it and 0.85 across, so that the twelve cells searched (two up, one
// down, one to each side) hold every head whose ice can be here: a cut at
// the edge of the cells searched drew straight seams across the sky.
float iceSystems(vec2 w, vec2 cells, vec2 len, vec2 wid, float head, float heads, float empty, vec2 gate, float feathers, uint seed, out float age) {
  vec2 C = ICE_KM / cells, c0 = floor(w / C);
  float sum = 0.0;
  age = 0.0;
  for (int ci = 0; ci < ICE_N(12); ci++) {
    vec2 cell = c0 + vec2(float(ci % 4) - 2.0, float(ci / 4) - 1.0);
    vec2 wc = cell - cells * floor((cell + 0.5) / cells);
    uint h = iceWord(uvec3(uvec2(wc + 0.5), 9u), seed);
    vec4 r = iceRandom(h), r2 = iceRandom(h ^ 0x68e31da4u), r3 = iceRandom(h ^ 0x2f6b9a17u), r4 = iceRandom(h ^ 0x9e3779b9u), r5 = iceRandom(h ^ 0x51ed270bu);
    vec2 hp = (cell + vec2(0.1, 0.2) + vec2(0.6, 0.6) * r.xy) * C, g;
    float group = iceNoise(hp * (2.0 / ICE_KM), vec2(2.0), 0.0, seed + 21u, g) + 0.5 * iceNoise(hp * (5.0 / ICE_KM), vec2(5.0), 0.0, seed + 22u, g);
    float on = smoothstep(gate.x, gate.y, group);
    if (r2.x >= (1.0 - empty) * on) continue;
    // The system's way and turn: from noise over the tile (a group's tails
    // run and curve alike, as in photographs of mares' tails), and a little
    // of its own. Long tails turn less (they would leave the cells searched).
    float tilt = iceNoise(hp * (2.0 / ICE_KM), vec2(2.0), 0.0, seed + 23u, g);
    float bend = iceNoise(hp * (3.0 / ICE_KM), vec2(3.0), 0.0, seed + 24u, g);
    float L = len.x * pow(len.y / len.x, r.z);
    float sz = log(L / len.x) / log(len.y / len.x);
    bool fan = r2.w < 0.3, feather = !fan && r5.x < feathers;
    float r0 = head * (0.5 + 0.8 * r.w) * (0.5 + 0.7 * sz) * (fan ? 0.6 : 1.0);
    float th = 0.4 * tilt + 0.3 * (r3.x - 0.5);
    float veer = clamp(2.0 * bend + 0.8 * (r3.z - 0.5), -1.0, 1.0) * min(1.4 * C.y / L, 1.8) * (feather ? 0.4 : 1.0);
    // (A feather has no hook and turns less: its barbs reach far across,
    // and near the centre of a tight turn they were cut, as U-shaped holes.)
    // The hook turns the same way as the tail (a fall streak curves one
    // way, as the shear below it turns): hooked the other way, tails stood
    // as S-shaped folds.
    float hook = (fan ? 0.3 : feather ? 0.0 : 0.4 + 0.8 * sz) * (0.4 + 0.6 * r3.w) * (veer > 0.0 ? -1.0 : 1.0);
    float str = 0.5 * (0.25 + r2.y * r2.y) * (0.5 + 0.7 * smoothstep(gate.x, gate.y + 0.4, group));
    // The heads of the system along its spine.
    float nh = 1.0 + floor(r4.y * heads);
    bool ribs = r4.z < 0.3;
    float sa = ribs ? th + 0.3 * (r4.w - 0.5) : th + 1.5708 + 0.8 * (r4.w - 0.5);
    vec2 spine = (ribs ? 1.6 : 1.1) * r0 * (1.0 + r4.x) * vec2(cos(sa), sin(sa));
    for (int j = 0; j < ICE_N(6); j++) {
      if (float(j) >= nh) break;
      vec4 rj = iceRandom(h + uint(j) * 0x85ebca6bu + 0x1234567u);
      vec2 hj = hp + spine * (float(j) - 0.5 * (nh - 1.0) + 0.3 * (rj.z - 0.5));
      // (Faded by the place against the system's own head, which lies in its cell.)
      vec2 dl = w - hj, dp = w - hp;
      float far = smoothstep(-C.x, -0.8 * C.x, dp.x) * (1.0 - smoothstep(1.8 * C.x, 2.0 * C.x, dp.x)) * (1.0 - smoothstep(0.85 * C.y, C.y, abs(dp.y)));
      if (far <= 0.0) continue;
      float Lj = L * (j == 0 ? 1.0 : 0.55 + 0.45 * rj.x), rj0 = r0 * (j == 0 ? 1.0 : 0.6 + 0.5 * rj.y);
      float lh = (0.06 + 0.1 * r3.y) * Lj + 2.0 * rj0;
      Lj = max(Lj, 1.5 * lh);
      // (Within the cells searched: cut there, a long tail ended blunt.)
      Lj = min(Lj, max(1.6 * C.x - lh, 1.2 * lh));
      float w1 = Lj * mix(wid.x, wid.y, r4.x) * (fan ? 2.0 : 1.0), w0 = (feather ? 1.0 : 0.4) * rj0;
      // (A feather is wider, but stays within the cells searched.)
      if (feather) w1 = min(1.6 * w1, 0.18 * C.y);
      // The hook turns no tighter than some 2.5 widths of the tail where it
      // ends: tighter, the outer strands on its inside folded back over
      // the head (a liquid curl in wide plumes).
      float hk = hook * (j == 0 ? 1.0 : 0.6 + 0.6 * rj.x), hkMax = lh / (2.5 * (w0 + (w1 - w0) * pow(min(lh / Lj, 1.0), 0.8)));
      hk = clamp(hk, -hkMax, hkMax);
      // Quick reject: farther than the tail can reach (5 of its widths, 7 for
      // a feather, at 1.4 times its mean width: cut nearer, it drew a hard
      // curved line with a string of beads seen from just under the deck).
      float reach = Lj + lh + (feather ? 10.0 : 7.0) * (w1 + rj0);
      if (dot(dl, dl) > reach * reach) continue;
      vec3 t = iceTailNear(w, hj, th + (j == 0 ? 0.0 : 0.15 * (rj.w - 0.5)), hk, lh, veer, Lj);
      float T = t.x / Lj;
      // (None near the centre of a tight turn, where the nearest point of
      // the tail jumps: from just under the deck, a large system drew a hard
      // line with a string of beads there.)
      float inner = smoothstep(0.25, 0.55, iceIn);
      if (inner <= 0.0) continue;
      // The width changes along the tail (some 0.6 to 1.4 of its mean, over
      // a quarter of its length): ice falls in bursts, and a tail swells and
      // pinches instead of widening evenly.
      float wv = 0.6 + 0.8 * iceValue(vec2(4.0 * T + 13.0 * rj.z, 3.5), seed + 111u);
      float wd = (w0 + (w1 - w0) * pow(T, 0.8)) * mix(1.0, wv, smoothstep(0.0, 0.2, T));
      float u = t.y / wd, hd2 = dot(dl, dl) / (rj0 * rj0);
      // (The tail ends at 4.5 of its widths, 5 for a feather, and fades to
      // nothing before: a strong tail cut there drew a hard edge seen from
      // just under the deck.)
      float U = feather ? 5.0 : 4.5, edge = 1.0 - smoothstep(0.7 * U, U, abs(u));
      if (edge <= 0.0 && hd2 > 12.0) continue;
      // (Strands of very different widths from tail to tail.)
      float ns = fan ? 5.0 + 8.0 * r2.z : 2.0 + 7.0 * r2.z * r2.z, sp = wd / ns, prof;
      // How fibrous this part of the tail is: the region's (iceFc), changing
      // along the tail, so that a form is smooth in parts and fibrous in
      // others; the strands are sharper where it is more fibrous.
      // (A feather keeps its barbs: smooth, it stood as a soft blob.)
      float fcl = clamp(iceFc * (0.45 + 1.1 * iceValue(vec2(2.5 * T + 9.0 * rj.z, 6.5), seed + 117u)), feather ? 0.5 : 0.0, 1.0);
      iceSharp = fcl;
      // (The strands' arguments by the branch, and one call: each call is a
      // copy for the compiler, and the page's first picture waits for it.)
      vec4 sa = vec4(u, T, t.x / 2.5 + 31.0 * r.x + 7.0 * rj.y, ns);
      uint ss = seed + 201u + uint(j);
      if (feather) {
        // A feather: fine barbs leave the spine aslant and sweep back (some
        // 40 to 60 degrees, curving with the distance out), on one side or
        // both; each barb ends at a place of its own. The spine is a thin
        // dense line along the tail.
        float bsp = (0.1 + 0.15 * r5.w) * (0.6 + 0.6 * sz) * (head / 0.5);
        float sd = r5.z < 0.6 ? (rj.z < 0.5 ? -1.0 : 1.0) : 0.0;
        float vb = (t.x - (0.9 + 0.7 * r5.y) * abs(t.y) - 0.35 * t.y * t.y / wd) / bsp;
        // (The barbs wander, merge and part: drawn evenly they stood as a
        // fish bone.)
        vb += 1.6 * (iceValue(vec2(0.3 * vb, abs(t.y) / (2.0 * bsp)), seed + 225u) - 0.5);
        // (Their spacing changes along the spine, some 0.6 to 4 times: evenly
        // spaced, they stood as a fish bone.)
        vb += 3.0 * iceValue(vec2(t.x / (6.0 * bsp), 4.0 + sd), seed + 227u);
        sa = vec4(vb / 4.0, 0.4 * abs(u), abs(t.y) / 0.6 + 17.0 * r5.x, 4.0);
        ss = seed + 221u + uint(j);
        sp = bsp;
        // (The barbs' lengths differ as much as the feather is fibrous there,
        // and their ends are soft: a smooth feather cut barb by barb stood as
        // a hand of fingers with hard outlines.)
        float bl = (sd == 0.0 ? 1.0 : 1.8) * mix(1.0, 0.4 + 1.4 * iceValue(vec2(0.7 * vb, 2.0), seed + 223u), fcl);
        prof = exp(-0.5 * (u - 1.1 * sd) * (u - 1.1 * sd) / 1.4) * (sd == 0.0 ? 1.0 : smoothstep(-0.9, 0.5, u * sd)) * (1.0 - smoothstep(0.4 * bl, 1.2 * bl, abs(u)));
        prof += 0.5 * exp(-0.5 * u * u / 0.02);
      } else {
        // The tail: strands that fan out with it, end one by one, curl,
        // braid, break and part (iceStrands), thinning as the tail widens.
        // A soft body round the strands (some 1.6 times as wide, faint):
        // the thin edge fades into the blue instead of ending as lines.
        prof = 0.8 * exp(-0.5 * u * u) + 0.2 * exp(-0.2 * u * u);
      }
      vec2 st = iceStrands(sa.x, sa.y, sa.z, sa.w, sp, ss);
      float life = (0.65 + 0.35 * rj.w) * (feather ? 1.0 : st.y);
      float keep = 1.0 - smoothstep(0.45 * life, life, T);
      // The strands from the start: a tail is fine strands all along, a
      // dense head only a little softer.
      // (The strands are a texture on the body, as strong as the tail is
      // fibrous there: everywhere at their full strength (round 16), the
      // forms were crisp lines with blue between.)
      // (Fainter in the core, under half a width: a dense tail is a soft
      // bright body whose fibres show at its thin edges; as strong in the
      // core, its strands stood as a braided rope seen from below.)
      float fib = mix(1.0, st.x / 0.42, (0.3 + 0.55 * fcl) * (0.4 + 0.6 * smoothstep(0.3, 1.6, abs(u))));
      // Before the head the strands stick out each by its own way (the
      // front of a tuft is ragged, not round).
      float fr = iceValue(vec2(3.0 * u + 7.0 * rj.x, 1.5), seed + 115u);
      float ends = exp(-0.5 * t.z * t.z / (wd * wd * (0.15 + 2.5 * fr * fr)));
      float tail = (fan ? smoothstep(0.0, 0.12, T) : 1.0) * prof * edge * pow(w0 / wd, 0.5) * keep * fib * ends;
      // The head: the start of the tail, dense along its hook (a comma, not
      // a ball), and made of ragged tufts (noise at a third, an eighth and a
      // twentieth of its size, cut: knots with blue between and frayed
      // edges); a fan has none. A round head drew comets, a smooth one
      // tadpoles.
      float hd = 0.0;
      if (!fan && !feather && t.x < 4.0 * lh) {
        // (Gradient noise, each size turned: value noise, cut, stood as
        // blocks with straight edges along its lattice, seen from below.)
        vec2 hq = dl / rj0, gq, hr = mat2(0.8, 0.6, -0.6, 0.8) * hq;
        float lump = 0.55 * iceNoise(hq * 3.0 + 17.0 * r.xy, vec2(4096.0), 0.0, seed + 107u, gq) + 0.3 * iceNoise(hr * 8.0 + 5.0 * r.yx, vec2(4096.0), 0.0, seed + 109u, gq) + 0.15 * iceNoise(hq.yx * 20.0 + 3.0 * r.zw, vec2(4096.0), 0.0, seed + 113u, gq);
        float tuft = smoothstep(-0.08, 0.22, lump);
        // (The heads of the large systems are a quarter as lumpy: seen from
        // just under the deck, their knots stood as a cauliflower of puffs.)
        hd = (0.5 + 1.5 * r2.z) * exp(-0.5 * u * u - t.x / (0.4 * lh)) * ends * edge * mix(0.95, 0.15 + 2.0 * tuft * tuft, 1.0 - 0.75 * smoothstep(0.5, 1.2, head)) * mix(1.0, st.x / 0.42, 0.4 * fcl);
      }
      float val = str * far * inner * (tail + hd);
      sum += val;
      age += str * far * inner * tail * T;
    }
  }
  return sum;
}

// Sheets and streets (G): old ice, spread by the shear into broad fibrous
// sheets and long streets. In the flow's frame (w): a body of noise (sheets
// of some 20 by 7 km; streets some 15 to 40 km long and 1 to 2.5 km wide,
// a few km apart; regions of 40 by 20 km have the one or the other) made of
// strands. The strands run their own way in each cell of 8.1 by 5.8 km (the
// region's way, from noise over some 15 to 30 km, up to some 0.5 rad off
// the flow, and up to 0.55 rad of the cell's own, less in a street), and
// curve; between cells the two ways blend, so that strands of different
// headings overlap and tangle. Drawn along the flow alone, long straight
// strands stood as a radial fan (a zoom blur) seen from below, and as
// straight spokes from near the deck. The body's edge breaks up along the
// strands. A faint trace (a streaky veil) lies under it all: the scene
// takes it off except near the top of the slider. Returns the ice, and in
// age the ice times its age.
float iceSheets(vec2 w, uint seed, out float age) {
  vec2 g, q = w / ICE_KM;
  float region = iceNoise(q * vec2(1.0, 2.0), vec2(1.0, 2.0), 0.0, seed + 1u, g);
  float sh = iceNoise(q * vec2(2.0, 6.0), vec2(2.0, 6.0), 0.0, seed + 2u, g) + 0.5 * iceNoise(q * vec2(4.0, 13.0), vec2(4.0, 13.0), 0.0, seed + 3u, g);
  float sn = iceNoise(q * vec2(1.0, 13.0), vec2(1.0, 13.0), 0.0, seed + 4u, g) + 0.3 * iceNoise(q * vec2(3.0, 31.0), vec2(3.0, 31.0), 0.0, seed + 10u, g);
  float run = smoothstep(-0.15, 0.25, iceNoise(q * vec2(3.0, 5.0), vec2(3.0, 5.0), 0.0, seed + 5u, g));
  float street = smoothstep(0.35, 0.9, 1.0 - 2.0 * abs(sn)) * run;
  float sheet = smoothstep(0.0, 0.45, sh);
  float env = mix(street, max(sheet, 0.5 * street), smoothstep(-0.25, 0.25, region));
  float thF = 0.8 * iceNoise(q * 2.0, vec2(2.0), 0.0, seed + 12u, g) + 0.4 * iceNoise(q * 5.0, vec2(5.0), 0.0, seed + 13u, g);
  float spread = 0.75 * (1.0 - 0.7 * street);
  // The strands of the four nearest cells, blended (smoothly, by the place
  // in the cell): each is noise of some 3 km by 0.2 km (strands, squared:
  // gaps between them) and 1.2 km by 75 m (threads; their mean where the
  // texels cannot hold them), in the cell's turned and bent frame.
  const vec2 CN = vec2(5.0, 7.0);
  vec2 C = ICE_KM / CN, cf = w / C - 0.5, c0 = floor(cf), fr = cf - c0;
  fr = fr * fr * (3.0 - 2.0 * fr);
  vec4 fs, ws;
  float fib = 0.0;
  for (int k = 0; k < ICE_N(4); k++) {
    vec2 o = vec2(float(k & 1), float(k >> 1)), cell = c0 + o;
    vec2 wc = cell - CN * floor((cell + 0.5) / CN);
    vec4 r = iceRandom(iceWord(uvec3(uvec2(wc + 0.5), 30u), seed));
    float th = thF + spread * (r.x - 0.5);
    vec2 e = vec2(cos(th), sin(th)), d = w - (cell + 0.5) * C;
    float xl = dot(d, e), yl = dot(d, vec2(-e.y, e.x)) + (r.y - 0.5) * 0.08 * dot(d, e) * dot(d, e);
    float a1 = iceValue(vec2(xl / 3.0, yl / 0.2) + 31.0 * r.zw, seed + 40u);
    float a2 = iceValue(vec2(xl / 1.2, yl / 0.075) + 17.0 * r.wz, seed + 41u);
    // (A texture on the body, as strong as the sheet is fibrous there.)
    fs[k] = mix(1.0, (0.25 + 1.5 * a1 * a1 + 0.9 * mix(0.33, a2 * a2, iceFine(0.075, 2.5))) / 1.05, 0.25 + 0.55 * iceFc);
    ws[k] = mix(1.0 - fr.x, fr.x, o.x) * mix(1.0 - fr.y, fr.y, o.y);
    ws[k] *= ws[k] * ws[k];
  }
  // (The weights cubed, so that the cells blend over narrow zones: blended
  // evenly, two sets of strands at different angles crossed as a grid of
  // beads seen from near the deck.)
  float wsum = ws[0] + ws[1] + ws[2] + ws[3];
  for (int k = 0; k < ICE_N(4); k++) {
    ws[k] /= wsum;
    fib += ws[k] * fs[k];
  }
  // The body's edge breaks up along the strands.
  float dens = smoothstep(0.1, 0.7, env + 0.15 * (fib - 1.0)) * smoothstep(0.0, 0.3, env);
  float thick = 0.4 + 1.2 * smoothstep(-0.5, 0.5, iceNoise(q * vec2(6.0, 18.0), vec2(6.0, 18.0), 0.0, seed + 11u, g));
  float sc = 0.12 * dens * thick + 0.012;
  float val = sc * fib;
  age = val * (0.35 + 0.35 * env);
  return val;
}

// Erosion: noise at some 1.35 by 0.27 km and 0.58 by 0.12 km, drawn out
// along the flow, for eating the thin edges of the ice (see iceField).
float iceErode(vec2 w, uint seed) {
  vec2 g, q = w / ICE_KM;
  return iceNoise(q * vec2(30.0, 150.0), vec2(30.0, 150.0), 0.0, seed, g) + 0.5 * iceNoise(q * vec2(70.0, 350.0), vec2(70.0, 350.0), 0.0, seed + 1u, g);
}

// The four fields of ice at x (km in the tile), all in one flow.
const float ICE_STORE = 1.0;   // the ice stored: sqrt(x / ICE_STORE)
// ages: the four fields weighed by the age of their ice (in units of a
// life), for its mean age (see iceWay).
vec4 iceField(vec2 x, uint seed, out vec4 ages) {
  vec2 wf = iceFlowFrame(x, seed + 1u), w = iceTurb(wf, seed + 2u);
  vec4 f;
  iceFc = iceFibrous(w, seed + 5u);
  // (The sheets and streets are stirred by 0.3: long calm bands, as at
  // dusk in photographs.)
  f.y = iceSheets(mix(wf, w, 0.3), seed + 200u, ages.y);
  // The systems: tails (R), flocks (B) and large systems (A), in one loop
  // (each call of iceSystems is a copy for the compiler, which the page's
  // first picture waited for). The large systems are stirred less, and
  // thinner: from just under the deck, their wide plumes stirred in full
  // stood as folded, marbled curtains, and as opaque white masses where
  // photographs show translucent streaky sheets.
  for (int i = 0; i < ICE_N(3); i++) {
    float A = float(i == 2);
    float ag, v = (1.0 - 0.2 * A) * iceSystems(mix(w, wf, 0.7 * A),
      i == 0 ? vec2(3.0, 4.0) : i == 1 ? vec2(12.0) : vec2(2.0, 3.0),
      i == 0 ? vec2(4.0, 24.0) : i == 1 ? vec2(0.3, 3.0) : vec2(10.0, 36.0),
      i == 0 ? vec2(0.045, 0.12) : i == 1 ? vec2(0.1, 0.3) : vec2(0.07, 0.2),
      i == 0 ? 0.5 : i == 1 ? 0.12 : 1.2, i == 0 ? 3.0 : i == 1 ? 1.0 : 4.0, i == 0 ? 0.45 : i == 1 ? 0.3 : 0.4,
      i == 0 ? vec2(-0.25, 0.3) : i == 1 ? vec2(0.15, 0.45) : vec2(-0.3, 0.2), i == 0 ? 0.06 : 0.0,
      seed + (i == 0 ? 100u : i == 1 ? 300u : 400u), ag);
    ag *= 1.0 - 0.2 * A;
    if (i == 0) { f.x = v; ages.x = ag; }
    else if (i == 1) { f.z = v; ages.z = ag; }
    else { f.w = v; ages.w = ag; }
  }
  // The thin ice is eaten by fine noise (the denser, the less), so that
  // edges are ragged and blue shows through them at every scale.
  float e = iceErode(w, seed + 3u);
  // (Softly: eaten hard, the thin ice ended in streaks with blue between.)
  vec4 keep = smoothstep(vec4(-0.75), vec4(0.25), 0.7 * e + 5.0 * f);
  ages *= keep;
  return f * keep;
}

// ---------- The cirrus's map ----------
// Where the cirrus is and of what kind, over the map (WEATHER_KM, 1 km a
// texel): R and G, how much there is for the upper and the lower deck
// (patches of some 85 and 35 km, and bands along the wind of 40 by 8 km
// and 27 by 5 km); B, the share of sheets; A, the share of flocks against
// the large systems (both over some 100 km). The bands run in the cirrus's
// frame (along (3, 1), across (-1, 3)), with whole numbers, so that the
// map repeats.
vec4 ciMap(vec2 uv) {
  vec2 g, c = vec2(dot(uv, vec2(3.0, 1.0)), dot(uv, vec2(-1.0, 3.0)));
  vec2 w;
  for (int k = 0; k < ICE_N(2); k++) {
    uint s = 400u + 10u * uint(k);
    vec2 o = k == 0 ? vec2(0.0) : vec2(0.383, 0.617);
    float patches = iceNoise((uv + o) * 3.0, vec2(3.0), 0.0, s, g) + 0.5 * iceNoise((uv + o) * 7.0, vec2(7.0), 0.0, s + 1u, g);
    float bands = iceNoise(c * vec2(2.0, 10.0), vec2(2.0, 10.0), 0.0, s + 2u, g)
                + 0.5 * iceNoise(c * vec2(3.0, 16.0), vec2(3.0, 16.0), 0.0, s + 3u, g);
    w[k] = 0.5 + 0.9 * patches + 0.6 * bands;
  }
  float rows = iceNoise(uv * 2.0, vec2(2.0), 0.0, 421u, g) + 0.5 * iceNoise(uv * 5.0, vec2(5.0), 0.0, 422u, g);
  float flocks = iceNoise(uv * 3.0, vec2(3.0), 0.0, 431u, g) + 0.5 * iceNoise(uv * 6.0, vec2(6.0), 0.0, 432u, g);
  return clamp(vec4(w, 0.5 + 0.9 * rows, 0.5 + 0.9 * flocks), 0.0, 1.0);
}

// The ice, read back to find the way its fibres run (uZ = -4), and its age.
uniform sampler2D uIceIn;
uniform sampler2D uAgeIn;

// The ice's four fields summed at texel n of the 5 x 5 round uv.
float iceSum(vec2 uv, int n, float lod) {
  return dot(textureLod(uIceIn, uv + (vec2(n % 5, n / 5) - 2.0) / uSize, lod), vec4(1.0));
}

// The way the ice's fibres run at uv: the structure tensor of the ice (its
// four fields together; the mean of its gradient times itself over 3 x 3
// texels of this texture, from the ice at the same size), as
// (Jxx - Jyy, 2 Jxy) over its trace. That is the gradient's direction at
// twice its angle, so that a gradient and its opposite add up and the mean
// over a footprint (the mipmaps) is the way most of it runs, with a length
// below 1 where it runs many ways. The fibres run across it.
vec4 iceWay(vec2 uv) {
  float lod = log2(float(textureSize(uIceIn, 0).x) / uSize.x);
  vec3 j = vec3(0.0);
  // (The neighbours are read where they are needed, not kept in an array:
  // see ICE_N.)
  for (int i = 0; i < ICE_N(9); i++) {
    int x = i % 3 + 1, y = i / 3 + 1, c = y * 5 + x;
    float w = (x == 2 ? 2.0 : 1.0) * (y == 2 ? 2.0 : 1.0);
    float gx = 0.5 * (iceSum(uv, c + 1, lod) - iceSum(uv, c - 1, lod)), gy = 0.5 * (iceSum(uv, c + 5, lod) - iceSum(uv, c - 5, lod));
    j += w * vec3(gx * gx, gy * gy, gx * gy);
  }
  // And the mean age of the ice here, over this texel (see iceAge).
  return vec4(0.5 + 0.5 * vec2(j.x - j.y, 2.0 * j.z) / (j.x + j.y + 1e-4), textureLod(uAgeIn, uv, lod).rg);
}

// The mean age of the ice (its four kinds weighed as the scene mostly
// mixes them), from the sums iceField made: the ice falls as it ages, so
// its age says how deep in its deck it lies. Stored with its weight (G, how
// much ice; R, G times the age), so that the mipmaps average it where
// there is ice.
vec4 iceAge(vec4 f, vec4 ag) {
  const vec4 W = vec4(1.0, 1.0, 0.5, 1.0);
  float tot = dot(f, W), w = tot / (tot + 0.02);
  return vec4(w * clamp(dot(ag, W) / max(tot, 1e-6), 0.0, 1.0), w, 0.0, 1.0);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  if (uZ < -3.5 && uZ > -4.5) {
    outColor = iceWay(uv);
  } else if (uZ < -2.5) {
    // (One call of iceField for both: each call is a copy for the compiler.)
    vec4 ag, f = iceField(uv * ICE_KM, 1000u, ag);
    outColor = uZ < -4.5 ? iceAge(f, ag) : sqrt(clamp(f / ICE_STORE, 0.0, 1.0));
  } else {
    outColor = ciMap(uv);
  }
}
