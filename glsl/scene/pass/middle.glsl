// The middle clouds along each ray, before the scene, which reads them as
// its third layer: what gets through (Tm), the light they send to the eye
// per unit of the light's (sSun) and of the sky's on a white matt surface
// (sAmb), the mean distance it comes from (tMid; negative: none), and how
// far about that mean it comes from (tWide, the standard deviation).
// The light at each sample, from optical depths alone: towards the light
// (five steps that grow, then the column's share aslant), and the column
// over and under the place (midColumn).
//  - scattered once, through tauS;
//  - the aureole and two octaves of the next orders, through thin cloud;
//  - two streams through the layer as a slab that keeps all it scatters
//    (midThrough): what goes on away from the light (seen from the far
//    side: a base by day, white where the column is thin, grey where it is
//    deep), and what comes back (seen from the light's side: the tops by
//    day), the more the more cloud lies behind the place.
void midClouds(vec3 o, vec3 d, float ta, float tb, float plan, float jitter, out float Tm, out float sSun, out float sAmb, out float tMid, out float tWide) {
  const int MID_STEPS = 128;
  const float DS_REL = 0.006, K = COLUMN;
  // (The shortest step: 20 m from outside the layer, 40 m from within it, where every ray starts in the layer and the
  // first steps were most of the pass's time; changing over the first 150 m outside. With it goes the noise's level of
  // detail, and so the crisp heaps near the eye: from within, the cells near the eye are soft.)
  float outside = smoothstep(0.0, 0.15, max(uMid.z - uAlt, uAlt - uMid.z - uMid.w)), DS_NEAR = mix(0.04, 0.02, outside), above = smoothstep(0.0, 0.15, uAlt - uMid.z - uMid.w);
  Tm = 1.0; sSun = 0.0; sAmb = 0.0; tMid = -1.0; tWide = 0.0;
  float pix = 2.0 * uTan / uRes.y * PASS_PIX;
  float knee = DS_NEAR / DS_REL;
  // (Planned to where the ray leaves the layer's top, or twice as far as it goes, if that is less: a ray that just
  // meets the base ends at half the way to the top, and the steps do not jump there, a line across the picture.)
  float rel = max(DS_REL, log(max(plan, knee) / max(ta, knee)) / 88.0);
  // (And ten steps at least through the layer where the ray crosses it (cross): the steps grow with the distance, and
  // from 20 km over the layer and more one was longer than the ray's whole way through it. A ray then met a cell in
  // some frames and none in others, by its jitter: from 40 km the cells were a dim grey-blue grain, white and solid from
  // 11 km, in a checker of the jitter where the mean over the frames holds to the frame.)
  float cross = (tb - ta) / 10.0;
  float ds = max(DS_NEAR, min(ta * rel, cross));
  float extPrev = -1.0, sunPrev = 0.0, ambPrev = 0.0, came = jitter * 2.5 * ds, t = ta + came, wsum = 0.0, tsum = 0.0, t2sum = 0.0, walk = 0.0;
  float mu = dot(d, uLight);
  // (A level layer seen aslant: a pixel covers more of it along the view, and the noise is read that much smoother, up to
  // 2.5 times: at 70 to 80 degrees from the zenith the cells were a shimmer of dots.)
  float steep = abs(dot(d, normalize(o + d * ta))), aslant = min(inversesqrt(max(steep, 0.03)), 2.5);
  // (Through the thinnest cloud in longer steps, on a shallow ray only: along the layer thin cloud is smooth for a long
  // way; across it the soft base is a few steps deep, and longer ones made it flicker from frame to frame.)
  // Inside the layer, keep short steps through the wisps near the eye. A change of stride at the
  // density of a wisp moves the next sample across its shadow and draws a line along it.
  float thinStep = mix(1.0, 2.5, outside * (1.0 - smoothstep(0.1, 0.3, steep)));
  // (Towards the sun the march goes on through thick cloud: its disc shows through a depth of 10. Elsewhere it ends where
  // 0.03 gets through: from there on the samples take no light, see below.)
  float least = mu > 0.9995 ? 1e-6 : 0.03;
  float ph = 0.5 * hg(mu, 0.9) + 0.4 * hg(mu, 0.6) + 0.1 * hg(mu, -0.3), phWide = hg(mu, 0.45);
  for (int i = 0; i < LONG_N(MID_STEPS); i++) {
    if (t >= tb || Tm < least) break;
    // (A sheet is smooth: three times the steps, and three steps towards the light.)
    // (Half as long again from some 10 km on: the far field, where a step is still a fraction of a cell.)
    ds = max(DS_NEAR, min(t * rel * (1.0 + 0.5 * smoothstep(4.0, 10.0, t)), cross)) * mix(3.0, 1.0, uMid.y);
    // (From over the layer, the noise as fine as a pixel within 1.5 km, by degrees to 5 km, and down to an eighth of a
    // step: the tops just under the eye were smooth, without billows. From within, no finer than a quarter of a step:
    // there the cloud about the eye is most of the picture, and finer noise than the steps meet is its grain. Nor from
    // below: so fine, the cells 5 km over the eye counted as near (near2 in midDensity), all heap, with torn outlines.)
    float lod = log2(max(0.8 * pix * t * mix(aslant, 1.0, above * (1.0 - smoothstep(1.5, 5.0, t))), mix(0.25, 0.12, above) * ds) / TEXEL_KM);
    vec3 p = d * t;
    float den = midDensity(p, lod, true, true), lump = midLump, gap = midGap, colCells = midCol;
    vec2 sides = midSides;
    if (den >= 0.06 && came > 1.5 * ds) {
      // Strode into a cloud: back, and walk.
      walk = t;
      t -= came - ds;
      came = ds;
      continue;
    }
    // (Clear air: a stride of 2.5 steps only where the column has no cloud, or none within the stride's rise or fall
    // (midGap); else a step. Striding wherever a sample was clear, the march stepped over thin sheets in some frames and
    // met them in others: a flicker in flight, and less cloud in the picture than in the field. And after stepping back,
    // steps as far as the place of the hit. Each sample counts for the way come to it (came).)
    if (den <= 0.0) {
      if (extPrev > 0.0) {
        // (Out of the cloud: the way come counts too, lit as the last sample.)
        float a = 1.0 - exp(-0.5 * extPrev * came), w = Tm * a, tw = t - 0.5 * came;
        sSun += w * sunPrev;
        sAmb += w * ambPrev;
        wsum += w;
        tsum += w * tw;
        t2sum += w * tw * tw;
        Tm *= 1.0 - a;
      }
      extPrev = 0.0;
      came = (t < walk || gap < 2.5 * ds * steep + 0.03 ? 1.0 : 2.5) * ds;
      t += came;
      continue;
    }
    float len = ds * (den < 0.06 ? thinStep : 1.0);
    // (The way come, at the mean of the densities at its two ends: at the sample's own alone, what a ray took from a soft
    // edge a few steps wide hung on where its samples fell, anew each frame: a grain that the mean over the frames cannot
    // take from cloud near the eye in flight, see the scene. The first sample's way counts at its own.)
    float ext = midExtinction(den), a = 1.0 - exp(-0.5 * (ext + (extPrev < 0.0 ? ext : extPrev)) * came), w = Tm * a;
    extPrev = ext;
    if (Tm > 0.03) {
      vec3 P = o + p, upv = normalize(P);
      float sunUp = dot(upv, uLight);
      // (fromUp: how far the light comes from above the level here, 0 to 1, over 3 degrees each way. The column the light
      // goes through is the share over the place (from above) or under it (from below): switched at the level, the side
      // of the layer that the light had set just over the horizon met the side that it had just under it in a straight
      // seam across the layer, pink against lavender, fixed in the world, while the sun stood at 0 degrees.)
      float fromUp = smoothstep(-0.05, 0.05, sunUp);
      float tf = clamp((heightAt(p) - uMid.z) / uMid.w, 0.0, 1.0);
      // (The steps end where the light's line leaves the layer, at the latest: grown with the distance alone, the last and
      // longest stood outside it from some 10 km on, and the layer was lit there as if thin, from an arc across the sky on.)
      // (Among cells, where it leaves the cell's own top or floor, and the share is the cell's: the steps then span the cell
      // the place is in, whatever its height. Planned to the layer's top, the last and longest step stood over a cell of
      // 150 m, the depth towards the light came out a third too small, and a cell from below was white to its middle.)
      float towards = mix(sides.x, sides.y, fromUp), share = mix(mix(tf, 1.0 - tf, fromUp), towards / (sides.x + sides.y), uMid.y);
      // (And MID_SHADE.z up at the least: a place on a cell's top or side has its column's top just over it, the steps
      // ended there, and no cell shaded its neighbour or its own far side: from above at a low sun the field was white
      // all over, without relief.)
      float reach = mix(tf, 1.0 - tf, fromUp) * uMid.w;
      reach = mix(reach, max(towards, min(reach, MID_SHADE.z)), uMid.y) / max(abs(sunUp), 0.1);
      // (Each step `longer` times the one before, 5 in a sheet, which is smooth, and 3 among cells, by the form; the
      // first so long that three of them reach as far. Among cells two, which reach as far: a cell is a few steps deep,
      // and with the floor under the cells the third was a twelfth of the frame from below on Direct3D 11.)
      float longer = mix(5.0, 3.0, uMid.y);
      float tauS = 0.0, s = min(max(0.03, 0.004 * t), reach / mix(1.0 + longer + longer * longer, 1.0 + longer, uMid.y)), acc = 0.0;
      // In a cell's thinnest cloud the column alone tells how much light gets through. Fade the
      // steps in by density, in both their depth and the distance they cover: starting them all at
      // once moved the end, where the column is read, by up to a cell. Inside the layer this drew
      // hard outlines on the wisps all round the eye. In a sheet keep the steps in full.
      float traced = uMid.y > 0.0 ? smoothstep(0.025 * uMid.y, 0.175 * uMid.y, den) : 1.0;
      for (int k = 0; k < LONG_N(traced <= 0.0 ? 0 : Tm < mix(0.3, 1.01, uMid.y) ? 2 : 3); k++) {
        // (The first with the cells' fine noise: the lumps shade one another.)
        // (Among cells half a level and a level finer than in a sheet: read over three and more cells, the depth towards
        // the light was the same on a cell's lit side and on its far side.)
        tauS += midExtinction(midDensity(p + uLight * (acc + 0.5 * s), lod + mix(1.5 + float(k), 0.5 + 0.5 * float(k), uMid.y), k < 1, false)) * s;
        acc += s;
        s *= longer;
      }
      // (Past the steps, the rest of the layer on that side as a slab.)
      tauS *= traced;
      vec3 pe = p + uLight * (acc * traced);
      float te = clamp((heightAt(pe) - uMid.z) / uMid.w, 0.0, 1.0), slant = max(abs(sunUp), 0.1);
      // (Less among cells: light comes in through the gaps between them.)
      tauS += mix(1.0, 0.4, uMid.y) * midColumn(o + pe) * mix(te, 1.0 - te, fromUp) / slant;
      float cv = dot(d, upv);
      // (The column by the lumps: the map of the columns is of the field without them. Only seen from under or over the
      // layer and from some way off: from within and aslant, a lump's column showed as a grey disc.)
      // (A cell's own column, of its map at this very place (midCol), MID_SHADE times: the light's map is too coarse for
      // cells some kilometres off, and with its columns a field from below was white lumps with grey blots that kept to
      // no cell. So the pass shades each cell by itself: grey in its thick middle, white where it is thin, at its rim.
      // More than its depth alone says: a cell's sides let light out, and its middle is the greyer for it.)
      // (own: only where the view is not level, or from some kilometres on. The column straight up says how deep a cell
      // is for an eye under it or over it; seen level from within the layer, a cell near the eye wore its thick middle as
      // a grey disc with a hard rim on its side, a barrel. There the layer's column from the light's map stands in, as
      // in a sheet, and the cell is a soft white puff.)
      float own = uMid.y * max(smoothstep(0.05, 0.25, abs(cv)), smoothstep(3.0, 8.0, t)), greyer = mix(1.0, MID_SHADE.x, own);
      float col = mix(own < UNSEEN(1.0) ? midColumn(P) : 0.0, MID_SHADE.x * colCells, own) * mix(1.0, max(2.0 * lump, 0.1), 0.4 * smoothstep(0.15, 0.5, abs(cv)) * smoothstep(0.3, 1.5, t));
      // (The light's cosine to the layer, for the light that falls on it: no less than 0.35 for cells, whose sides a low
      // light falls on. For a sheet, m, for what goes through to its base, by the light's height alone: a level
      // sheet, however it swells, takes no more of a beam than the beam brings to a level plane over it. With no less
      // than MID_SHEET_SUN, as until #146, a sun 0 to 3 degrees up brought the base 4 to 8 times that, of its red
      // light, and the sheet from below was an even salmon wall where photographs show it slate grey, warm only
      // towards the sun. mTop, for what comes back out of its top, keeps MID_SHEET_SUN: the top from above at sunset
      // stays as it was, lit pink.)
      // (slab: a sheet seen from below, by the form and the view (wd: how far the view looks up), and wherever the eye
      // is under the layer: a far base seen a few degrees up is a base too.)
      float wd = smoothstep(-0.25, 0.25, cv), slab = max(wd, smoothstep(0.0, 0.15, uMid.z - uAlt)) * (1.0 - uMid.y);
      float mTop = max(abs(sunUp), mix(MID_SHEET_SUN, 0.35, uMid.y)), m = mix(mTop, abs(sunUp), slab);
      // Two streams through the layer as a slab that keeps all it scatters
      // (Eddington's): of the light on its sun side, e0 / (1 + K col) comes
      // out of the far side; at a place with `over` of the column behind it
      // towards the light, the stream away from the light is that times
      // 1 + K (col - over), and the stream back K (col - over) times it.
      // The eye sees the first looking towards the light's side of the
      // layer, less the light not yet scattered (that is the first term
      // below), and the second from that side: by the view's cosine to the
      // middle between the light and the layer's normal on its side (a
      // cell's side towards the sun shows what comes back, from below too).
      // So a cell seen from below is white where it is thin and a soft grey
      // in its thick middle.
      // (The depth behind a place is the less of its own share of the column and the depth along the light, upright: the
      // lumps shade one another, and along a low sun's line the depth is many cells', not the layer's.)
      // (Upright: times the cosine that the column aslant was divided by, for a sheet. Times m, whose floor is higher,
      // the depth of an even sheet under a sun lower than 20 degrees came out more than its own column, as if a
      // neighbour shaded it: the sun's light through it fell away as the sun sank (to a fifth at 8 degrees, through a
      // depth of 8), the sky's stayed, and the sheet turned blue. Cells keep m: their look was set with it.)
      // (greyer: among cells the depth towards the light counts as often as the cell's column does, MID_SHADE.)
      float upright = greyer * tauS * mix(slant, m, uMid.y);
      float over = min(upright, col * share), e0 = midThrough(col, m);
      // (What lies towards the light beyond the place's own column, a neighbour or a lump, shades both, softly. Little
      // in a sheet: the light spreads sideways in it on its way through, and a thick place does not shade the
      // base of its neighbour as a cell shades a cell.)
      // (Among cells much, and with some light left in the deepest shade; low: less of the sky's light and of what
      // comes back in the seams and troughs, which the cells about them hide from the sky. MID_RELIEF.)
      float shade = 1.0 / (1.0 + mix(1.0, MID_RELIEF.z, uMid.y) * K * max(upright - over, 0.0));
      shade += MID_SHADOW * uMid.y * (1.0 - shade);
      float low = 1.0 - (1.0 - MID_RELIEF.x) * own * (1.0 - smoothstep(0.0, MID_RELIEF.y, sides.x));
      float on = shade * min(e0 * (1.0 + K * (col - over)), 1.0), onD = max(on - exp(-tauS), 0.0), up = low * shade * midThrough(col, mTop) * K * (col - over);
      float c = clamp(0.5 + 0.9 * dot(d, normalize((2.0 * fromUp - 1.0) * upv + uLight)), 0.0, 1.0);
      // (A sheet seen from the side away from the light shows what came through it whichever way the eye looks: its
      // base, looking up and away from a low sun, took a share of the stream that goes back, nothing there, and was
      // darker and bluer than towards the sun.)
      c = mix(c, 1.0, mix(1.0 - wd, wd, fromUp) * (1.0 - uMid.y));
      // (limb: what comes through a thick slab leaves it brighter straight down than aslant, by 1 + 1.5 times the
      // view's cosine to the vertical over 2 (Eddington's, as the two streams; a flux the same as an even radiance's,
      // for a base seen from below, slab). Even, as until #146, the far base near the horizon was as bright as the
      // base overhead, the haze before it took the blue of its light away and gave back less than it took, and the
      // sheet from 0.3 km at noon turned cream towards the horizon where photographs go grey to blue-grey and darker.)
      float limb = mix(1.0, 0.5 + 0.75 * max(cv, 0.0), slab);
      // Scattered once; the aureole (the droplets send half of what they
      // scatter on within a degree: that light fades half as fast, and is
      // the small glow round a sun seen through a veil); then the next
      // orders as two octaves of the first (Wrenninge's: each of half the
      // light, through 0.4 of the depth, with half the forward lean): the
      // glow of thin cloud about the sun and the light in a cell's rim;
      // then the two streams.
      float sun = ph * exp(-tauS) + 0.2 * hg(mu, 0.98) * (exp(-0.5 * tauS) - exp(-tauS)) + mix(1.0, shade, MID_RELIEF.w * uMid.y) * (0.5 * phWide * exp(-0.4 * tauS) + 0.25 * hg(mu, 0.2) * exp(-0.16 * tauS)) + limb / PI * mix(mTop * up, m * onD, c);
      // The sky's light, as two streams too: from above, and what the sea,
      // the low clouds and the air below send up.
      float above = col * (1.0 - tf), under = col * tf, thru = 1.0 / (1.0 + K * col);
      float down = (1.0 + K * under) * thru, upG = (1.0 + K * above) * thru;
      float ground = groundAt(p.xz);
      // (In the unit the low clouds' sky light was set in against photographs, SKYV.x: with the slab's alone, a fifth
      // to a half of theirs, the middle clouds at dusk, lit by the sky alone, were darker than the low cumulus under
      // them and than the sea between them, though higher up and nearer the light.)
      float amb = SKYV.x * (low * mix(down - thru, down, wd) + ground * mix(upG, upG - thru, wd));
      // A sheet seen from below (sheet: by the form and the view) is lit through itself alone: of the sky's light on
      // its top, what the slab lets through, once, not SKYV.x times; and of all that came down through it, the sun's
      // and the sky's, what the sea and the low clouds send back up and the sheet sends down again (back), each in
      // its own colour. (With SKYV.x and the ground's share counted in the sky's light alone, the sky's blue was 2.5
      // times what a slab lets through: a third to a half of the sheet's light with the sun at 19 degrees, where
      // photographs of an altostratus from below are grey at every height of the sun. Cells keep it: the sky lights
      // their bases through the gaps between them.)
      float back = ground * (upG - thru), sheet = slab;
      amb = mix(amb, (down + thru * back) * limb, sheet);
      sun += sheet * fromUp * m / PI * shade * e0 * back * limb;
      // (Light from under the level here, from a sun just under it: on its way it went down through the layer further
      // towards the sun, and on under it; of a sheet it lights the base only where the layer there lets it through,
      // at the far edge of a sheet or through a gap: midSlant reads the column along that way. Without it, the base
      // was lit from below wherever the sun stood under the level at its place, through no cloud at all: half the
      // sheet in view was salmon with the sun 0 degrees up.)
      // (For a base seen from below, slab: from above, the top keeps its light as it was.)
      if (fromUp < 1.0 && slab > 0.0) {
        float mf, cf = midSlant(P, 1, 0.5, mf);
        sun *= mix(1.0, mix(exp(-cf / mf), 1.0, fromUp), slab);
      }
      sSun += w * sun;
      sAmb += w * amb;
      sunPrev = sun;
      ambPrev = amb;
    }
    wsum += w;
    tsum += w * t;
    t2sum += w * t * t;
    Tm *= 1.0 - a;
    came = len;
    t += len;
  }
  if (Tm < least) Tm = 0.0;
  if (wsum > 1e-4) {
    tMid = tsum / wsum;
    tWide = sqrt(max(t2sum / wsum - tMid * tMid, 0.0));
  }
}
void main() {
  vec3 o, d;
  float tmax;
  bool ground;
  viewRay(Q_PASS, Q_PASS, uJitter, o, d, tmax, ground);
  // Measure the light going straight to the eye in one extra row
  // (see draw in renderer.js). Use the same cloud as the picture,
  // even in a hole much smaller than a column of the shadow map.
  // The rays stay with the sun when it leaves the field of view.
  bool beam = gl_FragCoord.y > ceil(uRes.y / Q_PASS);
  float jitter = ign(gl_FragCoord.xy + 5.588238 * uPass);
  if (beam) {
    float n = float(sunSamples()), i = gl_FragCoord.x;
    if (i >= n || uSunI <= 0.0) discard;
    // Spread the rays over the disc (a golden angle apart) and
    // stagger the start of the march. Keep both steady in flight.
    vec3 x, y;
    mapAxes(uSun, x, y);
    float a = 2.39996323 * i;
    d = normalize(uSun + SUN_R * sqrt(i / n) * (cos(a) * x + sin(a) * y));
    float hit = raySphere(o, d, RG).x;
    ground = hit > 0.0 && hit < 1e8;
    jitter = fract(i * 0.41421356);
  }
  float Tm = 1.0, tMid = -1.0, sSun = 0.0, sAmb = 0.0, tWide = 0.0;
  float lo = uMid.z, hi = uMid.z + uMid.w;
  vec2 top = eyeSphere(o, d, hi), base = eyeSphere(o, d, lo);
  bool down = base.x > 0.0 && base.x < 1e8;
  float ta = uAlt > hi ? (top.x > 0.0 && top.x < 1e8 ? top.x : 1e9) : uAlt < lo ? (ground ? 1e9 : base.y) : 0.0;
  float reach = marchReach(400.0, hi), tb = min(uAlt >= lo && down ? base.x : top.y, reach);
  // The extra row looks along the sun's rays, not along a screen ray.
  if (!beam && uLandOn > 1.0) {
    float t = surfaceEnd(Q_PASS);
    if (t > 0.0) tb = min(tb, t);
  }
  if (uMid.x > 0.0 && tb > ta) midClouds(o, d, ta, tb, min(min(top.y, 2.0 * tb), reach), jitter, Tm, sSun, sAmb, tMid, tWide);
  // The sun's disc through the layer. The picture's sun is SUN_DIM times
  // dimmer than the real one (SUN_L against ISUN over the disc's solid
  // angle), white on the screen all the same; so through cloud it stays
  // white as long as the real one would, to a depth of ln SUN_DIM, 5, and
  // fades from there: a small white disc in a grey veil up to a depth of 10.
  const float SUN_DIM = ISUN / (PI * SUN_R * SUN_R) / SUN_L;
  if (!beam && length(cross(d, uSun)) < SUN_R + 0.0004 && dot(d, uSun) > 0.0) Tm = min(Tm * SUN_DIM, 1.0);
  outMid = floatBitsToUint(vec4(tMid, sSun, sAmb, tWide));
  gl_FragDepth = Tm;
}
