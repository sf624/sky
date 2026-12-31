// Light that came down through cloud which lets tDown of it through (two
// streams), as it leaves the base at a cosine cv to the vertical: per unit
// of sunlight with the sun at a cosine mu0 over the top (x), and per unit of
// the sky's light, 2 ms (y). A slab lets the sun's light through a little
// more with the sun high (0.5 + 0.75 mu0), and a base is brighter overhead
// than aslant (as 1 + 2 cos, the overcast sky of the CIE). The sun's part
// has the gain DECK_LIGHT.x; the sky's part DECK_LIGHT.y, the 6 % the sea
// sends back up (DECK_LIGHT in the script, which the white balance takes
// for the light under a deck: one source).
// Inside the cloud, part of that light goes back up (r of the light going
// down there): looking down, the eye sees it. The light then varies with
// the cosine, as 1 + 2 cv for the stream down and 1 - 2 cv for the stream
// up (Eddington's form), from a base looking down on the dark sea to the
// same grey all round deep in a thick deck. (Inside, the light looking
// down was that of the horizon, and a line ran across the fog there.)
vec2 throughDeck(float mu0, float tDown, float cv, float r) {
  float esc = (3.0 / 7.0) * max(1.0 + 2.0 * cv + r * (1.0 - 2.0 * cv), 0.3 + 0.7 * r);
  return vec2(DECK_LIGHT.x * mu0 * min((0.5 + 0.75 * mu0) * tDown, 1.0) * esc / PI, DECK_LIGHT.y * tDown * esc);
}

// Slab light applies at the base of a sheet with some depth above,
// fading out for rays that graze the underside.
float baseSlab(float sheet, float depth, float cv) {
  return sheet * smoothstep(2.0, 6.0, depth) * smoothstep(0.0, 0.25, cv);
}

// How much of a thick base's beam gives way to skylight, under
// the base and in its reflection on the water.
float baseSpread(float sun, float tDown, float slab, vec2 xe) {
  float day = max(sun, 0.0);
  // Light through gaps has not crossed a slab. Count only the
  // share of the light coming through cloud, as seen from below.
  float cover = smoothstep(0.4, 1.0, uBigOn.x > 1.5 ? localCover(xe).r : uCloud);
  float share = tDown * cover / mix(1.0, tDown, cover);
  return 0.5 * day * day * slab * (1.0 - tDown) * share;
}

// What of the sky's light comes through cloud of optical depth tau to a
// point in it, as two streams let light through a slab.
float skyThrough(float tau) {
  return 1.0 / (1.0 + SKYV.y * tau);
}

float hg(float mu, float g) {
  return (1.0 - g * g) / (4.0 * PI * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
}

// Where the f-th share of a run of the air's march from t0 to t1 ends, as a share of the run: f^2, denser at its
// start, as tuned for an eye in the air, where the air is densest near the eye. From orbit the eye is above the
// air, and the densest air of a run is where it comes nearest the ground, at its end (a ray to the sea) or about
// its lowest point (along the limb): there each run (before, in and beyond the planet's shadow) is denser, a share
// of its samples on each side as long as it is. (With the first run alone, a ray that crossed the shadow and
// reached the sunlit sea read the aerosol as before: a step in the veil where the shadow's span began.) (With f^2 from the top of the air, the last of 20 steps of a ray straight down to the sea was 10 km long and
// read the air 5 km up: the aerosol, within 2 km of the sea, gave half its light, and the Earth by day was too
// blue under too thin a veil: 0.016 of green against the reference's 0.034, straight down from 100 or 400 km alike: the eye above the air.)
// orbit: the share of the second way (orbitShare in the scene; the air's table has its own, see AIR_LUT).
float airRunOf(float f, vec3 o, vec3 d, float t0, float t1, float orbit) {
  float c = clamp((-dot(o, d) - t0) / max(t1 - t0, 1e-6), 0.0, 1.0);
  float g = f < c ? c * (1.0 - (1.0 - f / c) * (1.0 - f / c)) : c + (1.0 - c) * ((f - c) / max(1.0 - c, 1e-6)) * ((f - c) / max(1.0 - c, 1e-6));
  return mix(f * f, g, orbit);
}
float airRun(float f, vec3 o, vec3 d, float t0, float t1) { return airRunOf(f, o, d, t0, t1, orbitShare()); }

const float FOLD_REACH = 0.21;   // km to either side of the sample
// A low sun lights the side of a fold that faces it. Read the height
// change along the light from the first pass's entry distances.
// A fixed number of pixels lost the folds on a large canvas. Aim 210 m
// each way on the deck, at least a pixel and a half from end to end.
float deckSlope(vec3 d, float t, vec3 up, float mu) {
  vec3 side = uLight - mu * up, along = normalize(side);
  // The change in the projected point per km along the deck, in map pixels.
  vec3 v = d * uCam, h = along * uCam;
  float scale = 4.0 * uTan * Q_PASS / uRes.y;
  vec2 rate = (h.xy - v.xy * (h.z / v.z)) / (scale * max(t, 0.001) * v.z);
  vec2 off = rate * max(FOLD_REACH, 0.78 / max(length(rate), 0.001));
  off *= 32.0 / max(32.0, max(abs(off.x), abs(off.y)));
  vec2 at = (gl_FragCoord.xy + uJitter - uMapJitter - 0.5 - uMapNewShift) * 0.5;
  ivec2 last = ivec2(ceil(uRes / (2.0 * Q_PASS))) - 1;
  vec3 span = vec3(0.0);
  for (int i = 0; i < 2; i++) {
    float s = i == 0 ? 1.0 : -1.0;
    vec2 loc = clamp(at + s * off, vec2(0.0), vec2(last));
    ivec2 ij = ivec2(floor(loc));
    vec2 w = fract(loc);
    float hit = 0.0;
    // The distances are packed in an integer map. Taking just the
    // nearest made the shade flicker in flight as the map shifted.
    for (int j = 0; j < 4; j++) {
      ivec2 shift = ivec2(j % 2, j / 2);
      vec2 weight = mix(1.0 - w, w, vec2(shift));
      float entry = unpackHalf2x16(texelFetch(uLightMap, ivec3(min(ij + shift, last), uMapNew), 0).x).x;
      if (entry <= 0.0) return 0.0;
      hit += entry * weight.x * weight.y;
    }
    vec2 pixel = (loc * 2.0 + 0.5 + uMapNewShift + uMapJitter) * Q_PASS;
    vec3 ray = normalize(uCam * vec3((2.0 * pixel - uRes) * (uTan / uRes.y), 1.0));
    span += s * hit * ray;
  }
  // Count less of a short pair at the frame's edge. Dropping it altogether
  // left a straight line across the cloud. Fade out where the two rays
  // reach different banks, or their spacing no longer resolves the folds.
  float rise = dot(span, up), width = length(span - rise * up);
  float weight = smoothstep(0.05, 0.13, width) * (1.0 - smoothstep(0.45, 0.8, width))
               * (1.0 - smoothstep(0.55, 1.0, abs(rise) / max(width, 0.001)));
  float facing = clamp(dot(span, along) / max(width, 2.0 * FOLD_REACH), 0.0, 1.0);
  float slope = -rise * length(side) / max(length(span), 2.0 * FOLD_REACH);
  return weight * facing * clamp(slope / max(0.20, mu), -1.0, 1.0);
}

// How far from the eye a march through a layer of cloud whose top is at
// height top (km) goes: near km, as tuned up to ORBIT_KM.x; from orbit, as
// far as a ray can meet that top, past the limb (2540 km from 400 km). Up
// to 40 km, the farthest rays reach farther than near (a ray just over the
// horizon leaves the low clouds' tops 626 km off at 11 km, 967 at 40), but
// what lies beyond near there is lost in the haze along the horizon. From
// 400 km near (600 for the low clouds) ended them in a disc of 436 km under
// the eye, where the horizon is 2290 km off. The far clouds need no more
// steps: the march's steps grow with the distance to fit its budget over
// the whole plan, and the noise's level of detail grows with them.
// (The low clouds' march takes the literal 600 below ORBIT_KM.x, not this:
// the same value, but compiled so, their march came out up to 3 levels
// apart in places at 0.3 and 6.4 km, from main's.)
float marchReach(float near, float top) {
  float graze = sqrt(uAlt * (2.0 * RG + uAlt)) + sqrt(top * (2.0 * RG + top));
  return mix(near, max(near, graze), orbitShare());
}

// Depth tolerance in km for the lighting maps (uLightMap).
float mapNear(float t) {
  return 0.04 * t + 0.03;
}

// A complete miss in the first stage. A ray that ends at the sea can
// vouch for another such ray, but only a ray that went on past the
// horizon can tell us that the sky is clear beyond a nearby cloud.
// In order: -2 ran out of steps, -1.5 reached the sea, -1 went on.
float cloudMiss(bool ground) {
  return Q_GAP == 1 && ground ? -1.5 : -1.0;
}

// The clouds along the ray from ta to tb: what gets through them (Tc), the
// light they send to the eye per unit of sunlight (sOne: scattered once;
// sMany: many times) and of skylight (sAmb), and the distance it comes from
// (tBar; negative without clouds).
void clouds(vec3 o, vec3 d, float ta, float tb, float jitter,
            out float Tc, out float sOne, out float sMany, out float sAmb, out float sLean, out float tBar, out vec4 mapA, out vec4 mapB) {
  const float DS_MIN = 0.02 * Q_MARCH, DS_NEAR = 0.008 * Q_MARCH, DS_REL = 0.0045 * Q_MARCH, COARSE = 3.0, FINE = 0.35;
  Tc = 1.0; sOne = 0.0; sMany = 0.0; sAmb = 0.0; sLean = 0.0; tBar = -1.0;
  float pix = 2.0 * uTan / uRes.y * PASS_PIX * CLOUD_FRAME;
  // The steps grow with the distance. On a long path they grow faster, to
  // end within the budget; the nearest stay fine.
  const float BUDGET = COARSE * 80.0;
  // The steps also set how a cloud looks, so the plan must not jump where
  // the end of the ray does. A ray that meets the sea ends early: plan it
  // as if the sea were a mirror and the ray went on up to the tops. A ray
  // that just meets the sea is then planned like one that just misses it,
  // and a cloud in front of the horizon looks the same above and below it.
  float plan = tb;
  vec2 sea = raySphere(o, d, RG);
  bool ground = sea.x > 0.0 && sea.x < 1e8;
  if (ground) {
    vec3 pg = o + d * sea.x;
    plan = min(sea.x + raySphere(pg, reflect(d, normalize(pg)), RG + CT).y, uAlt > ORBIT_KM.x ? marchReach(600.0, CT) : 600.0);
  }
  // Up to knee the steps are DS_MIN; beyond it, rel * t. On a long path,
  // rel used to grow for the whole ray, and clouds 2 to 5 km off were
  // marched in steps of 100 to 200 m: their edges came out as thin dark
  // squiggles and a hatch. Now the steps grow from DS_REL * t by 1 + t / L,
  // where L is set so that this too ends within the budget (the sum of
  // dt / (DS_REL t (1 + t / L)) from s0 to plan), and never past rel * t:
  // fine near the eye, as before far off. The whole budget is for the part
  // beyond the knee, wherever the ray enters the shell. It used to pay for
  // the part before the knee as well: once the eye came within about 6 km
  // of the tops, that part ate the budget, the steps beyond it grew three
  // times longer, and the noise read with them was smoothed as much, so the
  // clouds below went soft between 6.5 and 5.2 km. The march's own limit
  // (CLOUD_STEPS) pays for the near part.
  float knee = DS_MIN / DS_REL;
  float s0 = max(ta, knee), E = exp(DS_REL * BUDGET);
  float L = plan > E * s0 ? s0 * plan * (E - 1.0) / (plan - E * s0) : 1e9;
  float rel = DS_REL * max(1.0, log(max(plan, knee) / max(ta, knee)) / DS_REL / BUDGET);
  // Seen from far above, the steps are no longer than some DS_UP km of height (upStep): a deck is some hundreds of
  // metres deep, and steps of a share of the distance (2.5 km from 400 km, 45 degrees down) crossed it in one or
  // two, landing in it or not by the jitter: it came out a grey, see-through, grainy sheet, where photographs show
  // smooth white decks. It goes over with the eye's height from 40 to 100 km (orbitShare): up to 40 km the steps
  // are as before on every level of quality (DS_REL grows with Q_MARCH, and on low a cap alone bit from some 27 km
  // of distance on). From orbit, at max, it bites where the clouds are more than some 90 km below the eye
  // (DS_UP / DS_REL); continuous in the distance. (As a cap on the share of the distance, upStep over the
  // distance where the ray enters the clouds: through a shell of 5 km the distance grows by a few km of hundreds.
  // As a cap on each step, the frame over the overcast view took 1.15x as long on Direct3D 11.)
  // On the levels of quality whose steps are longer (Q_MARCH), the cap grows as its square root: on low (0.8 km)
  // a deck from 400 km is still a smooth sheet and the frame there takes 0.81 ms on GL against 1.14 with 0.4 km;
  // as Q_MARCH itself (1.6 km) the deck was grainy and see-through again.
  const float DS_UP = 0.4 * sqrt(Q_MARCH);
  float upCos = max(abs(dot(d, normalize(d * max(ta, 0.0) + eye()))), 0.05), upStep = DS_UP / upCos;
  // (The cap over orbitShare: none below 40 km, the cap itself from 100 km, exactly as without the going over.)
  rel = min(rel, upStep / (max(ta, knee) * max(orbitShare(), 1e-6)));
  float ds = max(DS_NEAR, ta * min(DS_REL * (1.0 + ta / L), rel)), dsAir = max(DS_MIN, ds);
  // (By the pixel's footprint over the height it looks down, and by the march's finest step in a cloud, both where the
  // ray enters the layer, km: see HEAP_LOD.)
  heapHold = smoothstep(HEAP_HOLD.x, HEAP_HOLD.y, 0.8 * pix * max(ta, 0.0) * upCos) * (1.0 - smoothstep(HEAP_HOLD.z, HEAP_HOLD.w, FINE * ds));
  // Looking down on a deck, Low's long steps blurred the folds in the
  // light map and left dark pits between the heads. Halve the step's
  // share of the filter width and of the spacing towards the light.
  // On shallow rays keep the stride along the view. With shorter
  // strides the map ran out of steps and showed the sea through.
  // Fade out as the first spacing towards the light at the top of
  // the layer reaches 90 to 135 m. Finer reads far above made spots.
  float nearby = 1.0 - smoothstep(HEAP_HOLD.z, HEAP_HOLD.w, 0.6 * ds);
  // Steeper rays can afford a closer look at the first cloud they
  // hit. Leave the long steps at orbital heights alone.
  float overhead = Q_LITE == 1 && uStage == 0.0 && uBigOn.x > 1.5 ? localCover(d.xz * ta).r : uCloud;
  float fineTop = Q_LITE == 1 && uStage == 0.0
    ? smoothstep(0.1, 0.3, -d.y) * smoothstep(0.5, 0.85, overhead + uLow.z)
      * (1.0 - smoothstep(0.45, 0.8, ds))
    : 0.0;
  float lightWidth = Q_LITE == 1 && uStage == 0.0
    ? 1.0 - 0.5 * nearby * smoothstep(0.0, 0.1, -d.y) * smoothstep(0.5, 0.85, overhead + uLow.z)
    : 1.0;
  // The march shakes the noise of the tile too, near the eye (see
  // cloudShape): read through the GPU's filter its surfaces are facets 62 m
  // across, and from inside a cloud's fringe the fog showed them as flat
  // grey polygons with straight edges. The mean over the frames is smooth.
  // Each pixel's shake starts where a hash of the pixel says, and steps
  // each frame by the golden ratio's, the silver ratio's and root 3's
  // fractions (uPass runs through 64 frames), so that any run of a pixel's
  // frames spreads evenly along each axis and over the cube. Within a frame
  // it is noise from pixel to pixel; over the frames of a still each pixel
  // meets every part of its texel. A new hash for each pixel and frame
  // (until #206) left the mean of the 39 frames at rest as a spray of light
  // and dark dots over a thin cloud a few tens of metres under the eye (the
  // near-veil entries of tools/look.json: 3.4 and 4.2, now 2.2 and 2.7).
  // One shake for the whole frame settled finer still (1.7 and 2.2), but in
  // flight, where the mean holds some ten frames, each frame moved the whole
  // near cloud at once, and it brightened and darkened patch by patch: the
  // change from frame to frame over 8 pixels and more was up to 50 times
  // main's. (Starts with little coarse content, IGN or the R2 dither, settled
  // no finer than the hash: 2.3 and 2.9. Roberts's R3 steps, whose 0.67 is
  // near 2/3, left gaps along one axis in 39 frames: 2.8.)
  shake = fract(vec3(hash(gl_FragCoord.xy + 13.1), hash(gl_FragCoord.yx + 15.3), hash(gl_FragCoord.xy + 19.7))
                + uPass * vec3(0.618034, 0.4142136, 0.7320508)) - 0.5;
  // An eye inside the layer reads the field right before it first, and
  // strides from there (lead: the first stride in clear air, a share of a
  // stride new for each pixel and frame, so that the places after it are
  // spread as they are for an eye outside). The march used to start at that
  // share, up to 60 m out: in thin cloud round the eye, a ray that landed
  // past it never saw it, and its neighbour that landed in it went back and
  // drew it, so the mist broke into dots of clear sky and grey.
  // A ray leaving a thin patch can meet the same deck again far
  // off towards the horizon. A tenth of the light from there can
  // put the patch behind ten km of mist. In the second pass weight the
  // light and distance by the transmission through mist as thick
  // as at the eye.
  // The map still uses ordinary distances to find the light.
  float loss = 0.0, firstMist = -1.0, arrived = 0.0, arriving = 0.0;
  bool within = ta <= 0.0;
  float lead = within ? jitter * COARSE * dsAir : 1e9;
  float t = ta + jitter * (within ? FINE * ds : COARSE * dsAir), wsum = 0.0, tsum = 0.0, formSum = 0.0, dipSum = 0.0, beyond = 1e9;
  // The first stage's rays round this pixel (3 by 3 of them, 6 pixels
  // across) met no cloud before the nearest that one of them met: the
  // clear air before it is not marched again, and the ray starts a little
  // before it, a share of a stride further for each pixel and frame (as at
  // ta). Where none of them met any, nor does this ray: a cloud that all
  // of them miss is under 2 pixels wide.
  if (uStage > 0.5) {
    // (The light map drawn: its texture may be larger, see `full` in the JS.)
    ivec2 c = ivec2(floor((gl_FragCoord.xy + 0.5 - uMapNewShift) * 0.5)), last = ivec2(ceil(uRes / (2.0 * Q_PASS))) - 1;
    float near = 1e9, hit = -1.0, missed = 1e9;
    for (int k = 0; k < 9; k++) {
      float a = unpackHalf2x16(texelFetch(uLightMap, ivec3(clamp(c + ivec2(k % 3, k / 3) - 1, ivec2(0), last), uMapNew), 0).x).x;
      if (a >= 0.0) near = min(near, a);
      else if (a >= cloudMiss(ground)) missed = 0.0;
      hit = max(hit, a);
    }
    if (hit < 0.0) t = tb;
#if Q_GAP
    // Where one of them met none all the way to the end of its ray, this
    // ray ends once it is clear of the farthest cloud that the others met,
    // by a fifth of that distance and 2 km more: beyond it, the ray that
    // met none has found the air clear a pixel or two away. (Rays that
    // slipped past the edge of a near cloud marched on to the horizon, up
    // to CLOUD_STEPS steps, and the pixels that the GPU runs with them
    // waited for them.)
    beyond = missed + 1.2 * hit + 2.0;
#endif
    float s = 0.95 * near - 0.03;
    // (No further than that nearest cloud: near the eye a share of a whole
    // stride went past a thin one.)
    if (s > t) {
      t = s + jitter * min(COARSE * max(DS_MIN, s * min(DS_REL * (1.0 + s / L), rel)), near - s);
      lead = 1e9;
      within = false;
    }
  }
  // The field tells how far the next surface is, roughly: stride through
  // clear air, and slow down to a pixel's worth near a cloud, so that its
  // edge comes out crisp. came: the step that led here.
  bool inFog = false;   // the eye is in a cloud
  float wetHere = 0.0;
  float fPrev = 1.0, came = within ? ds : COARSE * dsAir;
  int walk = 0;
  float skipped = 0.0;
  // The light is worked out at a point inside each cloud, not on its
  // surface: at a view's optical depth into the cloud between 0 and
  // LIGHT_TAU, drawn as the light seen through the cloud there falls off
  // (e^-tau), new for each pixel and frame. The samples before the point wait
  // for its light (pend: their weight); the later ones take it. So the light
  // is that of the cloud's first few metres, as the eye sees them, and the
  // mean over the frames is its integral. (Two strata, 0 to 1.5 and 1.5 to
  // 4.5, each with its point, cost 0.6 to 0.8 ms more of the frame among
  // the heaps.)
  float one = 0.0, many = 0.0, amb = 0.0, lean = 0.0, pend = 0.0;
  bool lit = false, fog = true, waiting = false;
  float under = 0.0, TcLit = 1.0, TcIn = 1.0, tIn = 0.0, tauStar = 0.0, TcStar = 0.0, tE = 0.0, cavE = 0.0, tauAt = 0.0, wIn = 0.0, tsIn = 0.0;
  float above = 0.0, tOut = 0.0;
  // The march stops at each point that needs the light worked out, and
  // works it out after its loop: the pixels that the GPU runs together
  // then work out their light together. Inside the loop, each pixel that
  // met a cloud at another step made the others wait through its light
  // in turn.
  int i = 0;
  for (int pass = 0; pass < LONG_N(CLOUD_STEPS); pass++) {
    bool need = false;
    float y, bump, body, edge, lump, fb, lod, f, next, a, fbIn = -1.0;
    vec3 p;
    vec4 q;
    for (; i < LONG_N(CLOUD_STEPS); i++) {
      if (t >= tb || Tc < CLOUD_MIN_T || (Q_GAP == 1 && t > beyond && fPrev < 0.0 && !waiting)) {
        // (A cloud still waiting for its point takes the light of the last
        // sample.)
        need = waiting;
        tE = fPrev > 0.0 || pend <= wIn ? t - came : (tsum - tsIn) / (pend - wIn);
        tauAt = log(TcIn / max(Tc, 1e-30));
        break;
      }
      ds = max(DS_NEAR, t * min(DS_REL * (1.0 + t / L), rel));
      dsAir = max(DS_MIN, ds);
      lod = log2(max(0.8 * pix * t, 0.2 * ds * lightWidth) / TEXEL_KM);
      p = d * t;
      f = cloudField(p, lod, true, y, bump, body, edge, lump, q, fb);
      if (f > 0.0) cavE = heapCav;
      if (f > 0.0 && within) {
        inFog = true;
        wetHere = uWet * (1.0 - formAt);
      }
      if (within && uStage > 0.5 && uWet > 0.0 && uCloud > 0.4) {
        loss = mistBase(deckCover(vec2(0.0)), formAt) * mistLevel(overBase);
      }
      within = false;
      // Walk back closer to the surface and take smaller steps in
      // cloud. Restore the full stride by halfway through the budget.
      if (fineTop > 0.0 && f > 0.0) {
        ds *= 1.0 - 0.7 * fineTop * (1.0 - smoothstep(0.15, 0.5, float(i) / float(CLOUD_STEPS)));
        dsAir = max(DS_MIN, ds);
      }
      if (f > 0.0 && came > 1.5 * ds) {
        // Strode into a cloud: go back and walk, though not to before the
        // start (with the eye in a cloud, that would put the cloud behind
        // it, and the sky would show through).
        skipped = t;
        t = max(t - (came - ds), ta + jitter * ds);
        came = ds;
        walk = 3;
        continue;
      }
      // The smallest steps linger in a loose fringe. Allow a longer step
      // there. Leave the distant march and a plain sheet alone.
      float slowRim = smoothstep(0.65, 1.0, formAt) * (1.0 - smoothstep(0.014, 0.044, ds));
      // Under a base, which has no fine noise, the fine steps are no finer
      // than dsAir: rays that graze it crept along it.
      float dsIn = mix(ds, dsAir, smoothstep(0.0, 0.1, fb));
      if (f > 0.0) {
        // Fine steps find the surface and what shows through its fringe;
        // where little gets through, the old steps do.
        float den = cloudExtinction(f, lod, y, body, edge);
        // In a faint fringe (a shred) a step may be as long as takes a
        // seventh of the light, up to dsAir.
        next = clamp(2.0 * f, FINE * dsIn, max(mix(dsAir, dsIn, smoothstep(0.1, 0.6, Tc)), min(dsAir, 0.15 / max(den, 1e-3))));
        // Limit the extra distance in the cloud by its optical depth.
        next = max(next, min(ds, 0.12 / max(den, 1e-3)) * slowRim);
        a = 1.0 - exp(-den * next);
        float t0 = t;
        if (!lit) {
          // A new cloud. It is lit unless the clouds in front already hide
          // more than 85 % of what lies behind: then it takes their light
          // (it would show little of its own, and the light is most of the
          // cost).
          lit = true;
          t0 = fPrev < 0.0 ? t - came * f / (f - fPrev) : t;
          if (Tc > 0.15 || TcLit > 0.99) {
            waiting = true;
            TcIn = Tc;
            tIn = t0;
            wIn = pend;
            tsIn = tsum;
            fbIn = fb;
#if Q_GOLD
            // (By the plastic number's step, so that it runs apart from the
            // start's jitter.)
            tauStar = -log(1.0 - fract(ign(gl_FragCoord.xy + 31.0) + 0.7548777 * mod(uPass, 4096.0)) * (1.0 - exp(-LIGHT_TAU)));
#else
            tauStar = -log(1.0 - ign(gl_FragCoord.xy + 5.588238 * uPass + 31.0) * (1.0 - exp(-LIGHT_TAU)));
#endif
            // Stage 0 samples sheets at optical depth one. At the entry
            // the light of the faint fringe drew dark lines around lobes.
            // In heaps, always sampling at depth one left contours on
            // shaded flanks. Spread those samples uniformly from 0.4 to
            // 1.6 using the same draw as stage 1. The full range of
            // stage 1 gave the shade more grain.
            if (uStage == 0.0) tauStar = 1.0 + (1.2 * (1.0 - exp(-tauStar)) / (1.0 - exp(-LIGHT_TAU)) - 0.6) * smoothstep(0.5, 0.7, formAt);
            TcStar = TcIn * exp(-tauStar);
          }
        }
        tOut = t + next;
        float w = Tc * a;
        wsum += w;
        tsum += w * t;
        float seen = w;
        if (loss > 0.0) {
          // The first sample sets the origin, so that the weights
          // stay large enough to divide by, even in very thick mist.
          if (firstMist < 0.0 && w > 0.0) firstMist = t;
          seen *= exp(-min(40.0, loss * max(t - firstMist, 0.0)));
          arrived += seen;
        }
        // In the cloud round the eye the ray can end at the base with
        // a whole deck still overhead. Keep its two-stream light intact
        // by giving those samples the same weight as a heap.
        formSum += w * (fog ? 1.0 : formAt);
        dipSum += w * (fog ? 0.0 : sheetDip);
        Tc *= 1.0 - a;
        // (The depths are compared as what gets through: a log at every
        // step cost 0.3 ms of the frame.)
        if (waiting) {
          pend += w;
          arriving += seen;
          if (Tc <= TcStar) {
            // The point: where in this step the depth reaches it.
            float tau0 = log(TcIn / (Tc + w)), tau1 = log(TcIn / max(Tc, 1e-30));
            tE = mix(t0, t + next, clamp((tauStar - tau0) / max(tau1 - tau0, 1e-4), 0.0, 1.0));
            tauAt = tauStar;
            need = true;
            break;
          }
        } else {
          sOne += seen * one;
          sMany += seen * many;
          sAmb += seen * amb;
          sLean += seen * lean;
        }
      } else {
        // A sunlit shred can light a pale vein across the cloud behind
        // it. Keep short gaps in a heap within the same cloud. Looking
        // down on a sheet, do this only for the light map and only up
        // to the scale of the local shading. Leave mixed forms apart
        // or a sunlit flank near the eye can go flat.
        float tol = mapNear(tIn);
        float gap = tol * smoothstep(0.7, 0.92, formAt);
        if (uStage == 0.0) {
          float sheet = 1.0 - smoothstep(0.0, 0.5, formAt);
          gap = max(gap, sheet * smoothstep(0.0, 0.1, -d.y) * min(tol, DARK_KM));
        }
        bool gone = fog || t - tOut >= gap;
        if (waiting && gone) {
          need = true;
          // (The ray left the cloud before the depth chosen: the light is
          // worked out at the middle of what it met there, by weight. At the
          // place it left, a ray that grazed a lobe took the light of the
          // lobe's far side for the whole of its way through it: with the
          // sun behind the eye every lobe before another had a dark outline.)
          // A very thin shred can round to zero weight. If the gap
          // lasted several steps, both samples can now be in air. The
          // last step in cloud gives a finite fallback even on a plateau.
          if (pend > wIn) tE = (tsum - tsIn) / (pend - wIn);
          else tE = fPrev > 0.0 ? t - came * f / (f - fPrev) : tOut;
          tauAt = log(TcIn / max(Tc, 1e-30));
        }
        if (gone) lit = false;
        fog = false;
        // (Over an even sheet, the record's smooth, the steps far off are no shorter than ds: a ray that skims its
        // level top for tens of km crept along it, ran out of steps, and showed the sea in a dark band under the
        // horizon. Only beyond 12 to 30 km: nearer, such steps left a thin ring on the sheet seen from 11 km.)
        next = clamp(-0.6 * f, mix(FINE, 1.0, uLow.w * (1.0 - formAt) * smoothstep(12.0, 30.0, t)) * dsIn, COARSE * dsAir);
        // A ray that skims the tops of a deck can spend all its steps there
        // (400 on Max, 100 on Low), and what lies beyond is lost to it. Where
        // all nine rays of the first stage round a pixel ran out, the second
        // skips the cloud altogether: from just over a closed deck the sea
        // showed through in a band before the horizon, with square corners.
        // Keep the fine search nearby. From 40 to 60% of the budget, raise
        // the shortest step in clear air to the usual full stride. A stride
        // into a cloud still steps back and walks (above). (Both stages: with
        // the first alone, a ray that met a crest and went on over the tops
        // behind it ran out in the second, and left dark specks and dashes.)
        float stride = smoothstep(0.4, 0.6, float(i) / float(CLOUD_STEPS));
        next = max(next, mix(FINE * dsIn, COARSE * dsAir, stride));
        // Under a sheet's top as it stands without its domes but over the top sunk between them (sheetGap, km over it),
        // a ray going down steps as far as takes it 0.8 of the way down to the sunk top: the field there is the
        // sheet's density, near 0, and the march crept through that band at its finest steps, with the domes read at
        // each. (The same picture within the noise of the mean. Steps no finer than 1.5 ds there besides went into
        // the deck without stepping back where ds is long: from 40 km, a field of dark specks.) Only for rays going down
        // by over 0.05 to 0.1 (faded in): a ray that grazes the sheet goes far sideways in such a stride and may cut a
        // crown standing there. Less a share new for each pixel and frame, as over the tops below. (Not among heaps:
        // a stride there cut the heads off a heap standing over the band, sheetGap.)
        if (sheetGap >= 0.0) {
          float dn = dot(d, normalize(p + eye()));
          next = max(next, smoothstep(0.05, 0.1, -dn) * min((0.8 - 0.3 * jitter) * sheetGap / max(-dn, 0.05), COARSE * dsAir));
        }
        // Over the tops round here (uTops), the ray meets no cloud before it
        // has come down to them or gone as far sideways as they hold: it
        // strides there, less a share of a stride new for each pixel and
        // frame (landing in the same places, the steps after drew ripples).
        // Only where the map is read at its own level (the tops hold for
        // that), and not again over a stride that met cloud (skipped).
        if (lod < 2.0 && t > skipped) {
          vec3 up = normalize(p + eye());
          float dy = dot(d, up);
          ivec2 n = textureSize(uTops, 0);
          vec4 top = CB + (CT - CB) * texelFetch(uTops, ivec2(fract((p.xz + uDrift) / WEATHER_KM) * vec2(n)) % n, 0);
#ifdef CELLS
          // (Not where the map is read turned: the tiles' noise is not, so that the tops of the heaps are not those
          // of the map (see mapCells); this stride is only for clouds within some 100 km, where the map is read at
          // its own level.)
          if (uBigOn.y > 0.0) top = vec4(CT);
#endif
          // (Nor where the weather at large moves the slider's cloud, beyond BIG_NEAR.x of the place 0,0: the map holds
          // the tops of the slider's cloud; with less a deck goes over to heaps, whose towers stand higher than its
          // sheet did, and with more a sheet is thicker: the stride could cut a tower's head or a sheet's top. Tested
          // by the place, not by the cloud there: by cloudAt (!= uCloud), the cloud pass had 29 instructions more on
          // Direct3D 11 than with the test of before (< uCloud), and the frame at the start took up to 1.09 times as
          // long; by the place, 4 more.)
          if (uBigOn.x > 1.5 || (uBigOn.x > 0.0 && length(bigPlace(p.xz)) > BIG_NEAR.x)) top = vec4(CT);
          vec4 room = min((heightAt(p) - top) / max(-dy, 1e-4), vec4(0.25, 0.5, 1.0, 2.0) / sqrt(max(1.0 - dy * dy, 1e-6)));
          next = max(next, max(max(room.x, room.y), max(room.z, room.w)) - jitter * COARSE * dsAir);
        }
        // Just below the base a grazing ray can spend all its steps in
        // clear air on Low and Mid. Allow for its rise over the sphere,
        // a fall of the base by 20 m per km and the fine noise under a
        // heap (10 m). The turned maps from orbit can be steeper.
        if (Q_MARCH >= 3.0 && uAlt <= ORBIT_KM.x) {
          float rise = max(0.0, d.y + (t + COARSE * dsAir) / RG);
          next = max(next, min((-overBase - baseDrop(formAt) - 0.01 * formAt) / (rise + 0.02), COARSE * dsAir));
        }
        // In air, still stop at the next lead.
        next = max(next, 1.42 * ds * slowRim);
        next = min(next, lead);
        lead = 1e9;
        if (walk > 0) {
          next = min(next, ds);
          walk--;
        }
        if (need) break;
      }
      fPrev = f;
      came = next;
      t += next;
    }
    if (!need) break;
    {
      TcLit = Tc;
      vec3 ps = d * tE;
      vec3 upL = normalize(ps + eye());
      float sunUp = dot(upL, uLight);
      // The steps towards the light shrink with the distance below 8 km (to
      // 15 m): a near cloud shows its small billows lit and shaded as a far
      // one shows its big ones.
      // (Not over an even sheet, the record's smooth: its billows are those of the fine noise at every distance, and
      // with short steps near the eye they no longer shaded one another there: under a low sun the sheet was flat
      // within a few km, textured beyond, and the two met in an arc.)
      // Even if the view took a long step out of the cloud, start
      // the walk towards the light close to the fold it came from.
      float step = max(clamp(0.00625 * tE, mix(LIGHT_MIN, 0.05, uLow.w), 0.05),
                       0.6 * min(ds, mix(ds, 0.05, fineTop)) * lightWidth);
      // even: a sheet that is smooth or thin by its record (low.smooth, low.depth under 1). On its level top the depth
      // over the light's first two steps (tauF) is all or nothing as the first step's middle falls inside the cloud or
      // over it, and that follows the angle of the view: from 11 km a ring round the eye, darker inside, with blocks.
      // So those steps start anywhere in the first step (jit, new for each pixel and frame: the mean over the frames
      // is the integral), and tauF comes from the first stage at every distance (worked out here within some 10 km,
      // it was lighter there: a pale blob with a crisp edge).
      float even = clamp(max(uLow.w, 2.0 * (1.0 - uLow.y)), 0.0, 1.0);
      // The offsets of the light's later steps turn from frame to frame by
      // interleaved gradient noise, which covers the circle evenly over the
      // frames (white noise left a grain in the settled picture).
      vec3 side = normalize(cross(uLight, abs(uLight.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
      float ang = 2.0 * PI * ign2(gl_FragCoord.xy + 5.588238 * uPass + 11.0);
      vec3 off = PENUMBRA * sqrt(hash(gl_FragCoord.xy + 3.71 * uPass + 19.1)) * (cos(ang) * side + sin(ang) * cross(uLight, side));
      vec3 eastL = normalize(cross(upL, abs(upL.x) < 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0)));
      vec3 northL = cross(upL, eastL);
      // The lower part of a cloud, where its base bounds it: what faces
      // down there sees the sea, and under a deck the light that came down
      // through it. (The heaps' 3D body has no base of its own there.)
      // Where the ray came into the cloud through its base, the whole of
      // its first few metres is (fbIn, the field at the entry): the point
      // lies at a depth drawn anew each frame, and some tens of metres in,
      // where the base's field no longer bounds the cloud, it took the
      // light of the cloud's inside, far darker under a deck (a base at
      // civil twilight 20 levels as shown, against 97 at a depth of 1).
      // Drawn there in one frame in twenty-five, those dark frames left
      // the bases seen from below a grain of dark dots in flight. (fbIn is
      // declared in the pass, as the cloud's entry and its point fall in
      // one: declared with the march's state, it was held through the whole
      // march, and the overcast deck took 1.4 ms more on Direct3D 11.)
      // (Not among heaps, by the form where the light is worked out, which
      // changes over kilometres: there a piece of sheet whose base is whole
      // took the deck's light, bright and bluish beside the heaps' bases,
      // and from 0.3 km under heaps and sheet it hung under them as flat
      // pale patches with clean outlines, like holes cut out of paper:
      // issue #197.) (Out by a form of 0.7: faded out by 0.9, at cloud 0.65,
      // whose form is 0.7 to 0.8 there, such pieces kept a third to a half
      // of the deck's light, and at the same depth over them that light is
      // 2 to 8 times the heaps' from the sun and 1 to 4 times from the sky:
      // the patches stayed, pale on the heaps' dark bases.)
      float basal = smoothstep(0.0, 0.1, max(fb, fbIn)) * (1.0 - smoothstep(0.5, 0.7, formAt));
      // A deep sheet takes its light through a slab. In a broken
      // layer with a low sun, light enters the sides of the heaps and
      // the sheet alike. As the light climbs from 10 to 48 degrees,
      // it crosses fewer gaps on the way down through the layer.
      float upright = smoothstep(0.17, 0.74, sunUp);
      float broken = smoothstep(0.1, 0.45, formAt);
      float closed = 1.0 - (1.0 - upright) * broken;
      // Seen from below in high sun, a broken cloud takes the
      // light of a slab only in its lowest 45 m. Across the whole
      // bottom this light left pale ovals over the darker folds.
      float floorShare = 1.0 - smoothstep(0.0, 0.045, overBase);
      // How far up a heap this light falls. Take the form and height here,
      // before the steps towards the light read the field at other places.
      float wall = smoothstep(0.5, 0.7, formAt) * smoothstep(0.12, 0.55, overBase);
      // A low light behind the eye, on a heap tall enough for its heads to rise clear of the base.
      // The same angles at which tauF drops out of the crease, below.
      float face = wall * smoothstep(CF_OUT, 2.0 * CF_OUT, overBase)
                 * smoothstep(0.6, 0.95, -dot(d, uLight)) * (1.0 - smoothstep(0.25, 0.45, sunUp));
      // The slow parts of the light change little across the picture: the
      // depth towards the light
      // past its first two steps (tauCM, with the long shadows), the depth
      // straight up (above), and how much of the sky the place sees (sky,
      // skyLean). They come from the first stage, where a ray of a near
      // pixel entered the same cloud at the same distance (bilateral, after
      // Kopf et al. 2007: the near pixels that did, by their weights, however
      // small); else they are worked out here. (Also for a cloud behind a
      // thin fringe: only for the first, the outlines of billows seen
      // against those behind them were worked out in full, 4 ms of the
      // frame among the tops.)
      float tauCM = 0.0, sky = 0.0, skyLean = 0.0, tauB = 0.0, tauF = -1.0, tauN = 0.0, tauNn = 0.0, tauBn = 0.0;
      // (For the sky's directions, below.)
      bool under0 = true;
      vec3 sunSide = vec3(0.0);
      float u1 = 0.0;
      vec2 h = vec2(0.0);
      // (Q_LITE: the first stage too reads the sky one way and the column
      // once; the mean over the frames still covers both.)
      bool mapped = false, behind = uStage == 1.0 || Q_LITE == 1;
      if (uStage > 0.5) {
        // The four maps (see uLightMap): where each saw the place at which
        // this ray enters the cloud (the eye's way since taken in, as in the
        // shader "mean"). Take the nearest texel of each layer by a
        // tent a pixel wide either way, where the ray met the cloud at
        // the same distance from its own eye. At rest the four maps
        // give one texel per pixel. As a half-size frame settles the
        // shifts also take in where each ray crossed its pixel, so the
        // weights may no longer add up to one. In flight read the map
        // bilinearly where the clouds have gone.
        // Where less than MAP_HELD of it met this cloud (after
        // the view changed, at outlines that the eye's way has uncovered),
        // the last map read round this pixel makes up the rest. (One map
        // read so each frame, its grid moved from frame to frame: the mean
        // over the frames was as soft as a map of a quarter of the pixels,
        // and the light of the small billows was lost; the map at the
        // frame's full size cost 1.3 to 1.5 times the frame on Direct3D 11.)
        // The values in the maps are of places on the cloud, not of the
        // eye: the depths towards the light and up, and the sky the place
        // sees. Only the distance (a.x) is the eye's: it is checked against
        // the place's distance from that map's eye.
        // Some of the values are taken from all four texels alike, wherever
        // they met this cloud at the same distance (Box: tauCM, sky,
        // skyLean, tauF; wBox their weight): a box of 2 by 2 pixels, whose
        // four samples are each new every fourth frame. In one texel alone
        // they were a sample a pixel every fourth frame, a quarter of what
        // the map at full size draws: the shade of a tower from 3 km had a
        // grain of single pixels (0.75 against 0.55 of noise between two
        // stills, 2 to 3.5 pixels, in the shade 0.87 against 0.79), and
        // these change little from one pixel to the next. Only tauF's crisp
        // shadows of the small billows hold the light of the detail (taken
        // so, the deck from 6.4 km had 0.39 of the full-size map's fine
        // energy, against 1.0): see below.
        vec3 xIn = d * tIn;
        vec4 A = vec4(0.0), B = vec4(0.0), Box = vec4(0.0);
        float ws = 0.0, wBox = 0.0, valid = 0.0, tol = mapNear(tIn);
        for (int l = 0; l < 4; l++) {
          vec4 way = uMapWay[l];
          vec3 view = uMapView[l], q = xIn + vec3(way.x, way.y - dot(2.0 * xIn.xz + way.xz, way.xz) / (2.0 * (RG + uAlt + xIn.y)), way.z);
          float far = length(q);
          q = q * uMapCam[l];
          vec2 s = uMapShift[l], at = 0.5 * (q.xy / (max(q.z, 1e-6) * view.z) * view.y + view.xy) / Q_PASS - uJitter;
          // (Held to a few pixels beyond the layer's frame, so that the
          // integer below stays in range where the place is far out of it or
          // behind its eye: those are not read, ij == inside fails.)
          at = clamp(at, vec2(-4.0), view.xy + 4.0);
          ivec2 ij = ivec2(floor((at - s + 0.5) * 0.5));
          vec2 tent = max(1.0 - abs(at - 2.0 * vec2(ij) - s - 0.5), 0.0);
          // (Each layer read, also where it may not be, at a weight of 0:
          // read only where it may be, the frame of the overcast view took
          // 1.5 ms more on Direct3D 11, the reads waiting one after the
          // other.)
          ivec2 inside = clamp(ij, ivec2(0), ivec2(ceil(view.xy / (2.0 * Q_PASS))) - 1);
          vec4 a, b;
          lightMapAt(inside, l, a, b);
          float met = way.w > 0.5 && q.z > 0.0 && ij == inside && a.x >= 0.0 ? max(1.0 - abs(a.x - far) / tol, 0.0) : 0.0;
          float wk = tent.x * tent.y * met;
          A += wk * a;
          B += wk * b;
          ws += wk;
          Box += met * vec4(a.y, a.w, b.xy);
          wBox += met;
          valid += way.w;
        }
        // The last map round this pixel, by bilinear weights, where its
        // texels met this cloud at the same distance: the rest below
        // MAP_HELD, and a soft read in motion and at the start (see below).
        // (Read only where it is wanted: read for every pixel, the frame of
        // the overcast view in flight took 14 % more on Direct3D 11. With
        // the four layers left unread where the read is wholly soft, the
        // loop over them a branch of its own, 10 % more.)
        // (After the view jumped or the light changed: 1, 2/3, 1/3 and 0
        // as the first, second, third and fourth layers are drawn. It was
        // 1, 1, 2/3 and 0: a snap as the picture sharpened, some four frames
        // after a slider was let go. A longer fade, 1 until the fourth
        // layer and then 1/8 a frame, cost the still of the deck from 6.4
        // km a fifth of its fine light (0.72 of the full-size map's at 2
        // to 3.5 pixels, against 0.89): the soft frames count in its mean.)
        float soft = max(uMapSoft, clamp((4.0 - valid) / 3.0, 0.0, 1.0));
        // (Where this pixel's ray crossed it, in the last map's texels: its
        // rays went through 2 i + uMapNewShift + 0.5 + uMapJitter (see the
        // first stage's viewRay), this one through gl_FragCoord + uJitter.
        // Without the two jitters the weights were off by up to half a texel,
        // at random from frame to frame.)
        vec2 hp = (gl_FragCoord.xy + uJitter - uMapJitter - 0.5 - uMapNewShift) * 0.5, fr = fract(hp);
        ivec2 i0 = ivec2(floor(hp)), top = ivec2(ceil(uRes / (2.0 * Q_PASS))) - 1;
        vec4 An = vec4(0.0), Bn = vec4(0.0);
        float wn = 0.0;
        if (ws < MAP_HELD || soft > 0.0) {
          for (int k = 0; k < 4; k++) {
            ivec2 o = ivec2(k & 1, k >> 1), ij = clamp(i0 + o, ivec2(0), top);
            vec4 a, b;
            lightMapAt(ij, uMapNew, a, b);
            float wk = (o.x == 1 ? fr.x : 1.0 - fr.x) * (o.y == 1 ? fr.y : 1.0 - fr.y)
                     * max(1.0 - abs(a.x - tIn) / tol, 0.0) * (a.x >= 0.0 ? 1.0 : 0.0);
            An += wk * a;
            Bn += wk * b;
            wn += wk;
          }
        }
        if (ws < MAP_HELD) {
          vec4 Ah = An, Bh = Bn;
          float wh = wn;
          if (wh <= 0.02) {
            // None of those met this cloud (along an outline, where this ray
            // passes the near cloud and meets one behind it): the one of the
            // twelve texels round them that matches best. (Worked out in full,
            // these few pixels made whole groups of the GPU wait.)
            float best = 0.02;
            ivec2 bij = ivec2(-1);
            for (int k = 0; k < 16; k++) {
              ivec2 o = ivec2(k & 3, k >> 2) - 1, ij = clamp(i0 + o, ivec2(0), top);
              float a = unpackHalf2x16(texelFetch(uLightMap, ivec3(ij, uMapNew), 0).x).x;
              vec2 dd = vec2(o) - fr;
              float wk = max(1.0 - abs(a - tIn) / tol, 0.0) * (a >= 0.0 ? 1.0 : 0.0) / (1.0 + dot(dd, dd));
              if (wk > best) { best = wk; bij = ij; }
            }
            if (bij.x >= 0) {
              wh = 1.0;
              lightMapAt(bij, uMapNew, Ah, Bh);
            }
          }
          if (wh > 0.02) {
            A += (MAP_HELD - ws) / wh * Ah;
            B += (MAP_HELD - ws) / wh * Bh;
            ws = MAP_HELD;
          }
        }
        if (ws > 0.02) {
          mapped = true;
          A /= ws;
          B /= ws;
          // tauF: the texels of this pixel by the tent, where the small
          // billows are many pixels wide; from the box, by degrees, where a
          // pixel is 15 to 30 m wide at the cloud (0.8 pix tE) and more:
          // there the billows are under a pixel, and their shadows, a pixel
          // apiece, were a sand of single pixels over the overcast seen from
          // 40 km (32 dark specks in 10 000 pixels, as many as the map at
          // full size gave, against 4 on main; no fewer after 128 frames:
          // detail finer than a pixel, not too few frames), and a grain on
          // the heaps seen from cruise. The box takes their mean over 2 by 2
          // pixels: 6 specks. (From 30 m on, the heaps' grain stayed, and
          // the flight from cruise differed from the still there by 0.82
          // levels, against 0.71 on main: over the limit of 0.81.)
          // (The box's weight on the tent's scale, a quarter a texel: below
          // MAP_HELD the values read above make up the rest, as the last map
          // does for the tent. Taken from the box wherever any of it met,
          // however little, one texel that barely matched decided them, and
          // they switched where none did.)
          float wb = 0.25 * wBox;
          Box = (0.25 * Box + max(MAP_HELD - wb, 0.0) * vec4(A.y, A.w, B.x, B.y)) / max(wb, MAP_HELD);
          A.yw = Box.xy;
          B.x = Box.z;
          B.y = mix(B.y, Box.w, smoothstep(0.015, 0.03, 0.8 * pix * tE));
          // In motion (uMapSoft) and while fewer than four layers may be
          // read (after the view jumped), all come by degrees from the last
          // map round this pixel, read bilinearly. The frames then
          // held are few, and a sample a pixel from every fourth of them
          // left the flight over the deck at 1.4 times main's noise (0.37 of
          // the full-size map's still at 2 to 3.5 pixels, against 0.26); so
          // read it is at main's (0.26), its detail 0.18 of that still's
          // (main 0.16, the tent's 0.37; 0.22 with the read's weights
          // fixed to the pixel, as if each texel's ray went through the
          // middle of its pixel, but the first frames after the view was
          // set were 1.18 times as noisy as main's).
          if (wn > 0.02) {
            A = mix(A, An / wn, soft);
            B = mix(B, Bn / wn, soft);
          }
          tauCM = A.y;
          above = A.z;
          sky = A.w;
          skyLean = B.x;
          if (0.8 * pix * tE > 0.01 * (1.0 - even)) tauF = B.y;
          tauN = B.z;
          tauNn = B.w;
        }
      }
      if (!mapped) {
        // The depth straight up (the map of the columns): under cloud, the
        // mean of two columns up to SPREAD off to either side, at angles new
        // each frame: light spreads sideways on its way down through a deck,
        // and its base is lit as the depth over a few hundred metres round it
        // says. (Read at one place, the creases between the noise's Worley
        // cells showed on the base as tiles with straight edges; one column a
        // frame farther off left a grain in flight.) (One column where the
        // cloud has no base, and where the first stage did not serve.)
        float ar = 2.0 * PI * ign(gl_FragCoord.xy + 5.588238 * uPass + 23.0);
        vec3 aside = SPREAD * sqrt(hash(gl_FragCoord.xy + 3.71 * uPass + 29.3)) * basal * (cos(ar) * eastL + sin(ar) * northL);
        above = columnDepth(ps + eye() + aside);
        if (basal > 0.5 && !behind) above = 0.5 * (above + columnDepth(ps + eye() - aside));
        // How much of the sky the place sees: the light that comes through
        // the cloud from directions drawn over the sky's hemisphere (by the
        // cosine to the up, new for each pixel and frame), each through
        // the depth that way as two streams let it through. The mean over
        // the frames is the whole sky: a top sees all of it, a wall half,
        // a base under a deep cloud the little that comes through it. Two
        // directions mirrored about the vertical: on a wall one goes into
        // it and one away. skyLean: the same times how far each direction
        // lies towards the sun's side (the lean of the sky's light with the
        // sun low), only as far as the sky shows through unscattered that
        // way: the light that came through cloud has forgotten where it
        // came from. (Through the two streams, a face turned from the glow
        // got nearly as much of it as one turned to it, and a deck at dusk
        // had no relief.)
        // (Not where the light that came down through a deck takes over,
        // seen from under it or from inside a cloud: there neither is used.
        // Only in the second stage: the first stage's maps give the sky to
        // pixels nearby whose own share of that light is less, where a base
        // goes over into a cloud's inside. Left at 0 there, it drew a thin
        // dark line along such an edge under a deck: issue #197.)
        under0 = fog || uStage > 0.5 && closed * basal * (1.0 - upright * broken) * smoothstep(2.0, 6.0, above) > 0.999;
        sunSide = uSun - dot(uSun, upL) * upL;
        sunSide /= max(length(sunSide), 1e-4);
        u1 = ign(gl_FragCoord.xy + 5.588238 * uPass + 61.0);
        float u2 = ign2(gl_FragCoord.xy + 5.588238 * uPass + 73.0);
        h = sqrt(u1) * vec2(cos(2.0 * PI * u2), sin(2.0 * PI * u2));
        sky = 0.0;
        skyLean = 0.0;
        // The depth away from the light (tauB, out to 1.5 km): how much of
        // the mass lies behind the place, as the light sees it. Light that
        // went into a big mass comes back out of its lit face; a small one
        // lets it through.
        tauB = 0.0;
      }
      // The depth towards the light. Under a deck with the light above it
      // (more than 14 of depth overhead), that of a flat sheet: the steps
      // towards the light would only find the deck. (By degrees from 8 to 14
      // of depth: a sudden change drew lines.) Only where the cloud has a
      // base: on the side of a heap, under a bulge of it, the sheet made the
      // light's path run through all of the bulge, and with the sun low such
      // places were black pits on lit cloud.
      // A low sun can light a base across the join of a heap and a
      // piece of sheet. The sheet's own weight (basal) ends there.
      // Spread that light over the foot of the column on both sides.
      // A heap seen side on keeps the light of a wall. As the sun rises,
      // narrow the region in a broken layer to the very bottom.
      float formSheet = fog ? 1.0 : 1.0 - smoothstep(0.5, 0.7, formAt);
      float seenUnder = fog ? 0.0 : formSheet * smoothstep(0.0, 0.25, dot(d, upL)), colUnder = 0.0;
      if (fog || seenUnder * smoothstep(2.0, 6.0, above) > UNSEEN(0.0)) {
        vec3 pa = ps + eye();
        colUnder = max(columnDepth(pa * (RG + CB) / length(pa)) - columnDepth(pa), 0.0);
      }
      float atBottom = smoothstep(0.4, 0.7, above / max(colUnder + above, 1e-3));
      float foot = seenUnder * atBottom;
      float based = mix(max(basal, foot), mix(basal, foot * floorShare, broken), upright);
      float slabbed = sunUp > 0.0 ? smoothstep(8.0, 14.0, above) * based * closed : 0.0;
      bool slab = slabbed == 1.0;
      // One loop, with six reads for the slope on a lit wall where needed,
      // then up to LIGHT_STEPS for the light. The sky's two directions
      // (steps 0 to 9, five each), the depth away from the light (tauB,
      // 10 to 15) and towards it (16 to 25) all read the same field. Each
      // call of cloudDensity is a copy of the field for Direct3D's compiler
      // (ANGLE on Windows), which took far longer over four loops, each with
      // its call. (The way on to the map of the shadow is a loop of its own,
      // below: as steps 26 to 33 of this one, it took no read where the sun
      // was high, yet the frame over a deck took a seventh longer on
      // Direct3D 11.)
      // The sky's: the first two steps, 30 and 90 m, see the fine turrets (a
      // seam between heads sees less of the sky than a crown).
      // tauB's: the first three steps, out to 175 m, see the fine turrets:
      // the side of a head away from the light has little behind it, and is
      // grey, as the Monte Carlo has it for small spheres. Always in the
      // second stage, at the point (backOn): taken from the first, where the
      // ray entered the cloud, at half the size, the shaded sides of near
      // towers were flat plates of one grey with angular outlines (the light
      // that went into the mass grows fivefold as tauB goes from 0 to 20).
      // The rest, out to
      // 1.575 km, with the light high (overMap), is the map of the clouds'
      // shadow: the depth between two places on the line of light (moved
      // aside by off: light strays in a cloud). With the light low, its
      // heights lie kilometres apart along the light, and the depth read
      // between them drew bands across the sides of heaps every height of
      // the map: there three more steps, by degrees.
      // The light's: the optical depth of the clouds towards the light, step
      // by step (the first: step) until the steps have passed 27.8 first
      // steps' worth of distance (reach); the steps grow by 1.6, so the last
      // ends at 43 (2.15 km for steps of 50 m), and the way on starts there
      // (see below). All read the field at the level of the first; the
      // first three see the fine noise, smoothed over some tens of metres
      // (light spreads that far in a cloud), and the depth of the first two
      // comes apart (crisp, for tauF, where it is wanted: see below): bumps
      // shade the creases beside them softly. The others make tauCM, where
      // the first stage did not serve. (Read half a level coarser at each
      // step, a small heap had too little depth towards the light: the
      // smoothed field falls under the edge of the cloud where the field
      // itself does not, and a heap of 6 seen towards the sun was lit as
      // one of 3, through and through. With the fine noise in every step
      // too, the depth came out right, 6 to 7, but the shaded sides of
      // towers were mottled.) The levels of the reads shrink with the step
      // below 50 m (kl < 0), so that a nearer cloud is shaded as a far one
      // is, at a smaller size. The later steps are moved
      // aside by off, each a third of a turn from the one before: light
      // strays inside a cloud, and over the frames the shadows of other
      // clouds soften. The stray grows with the depth the light has come
      // through (STRAY_TAU): light that went far through a cloud comes from
      // a wide part of it.
      bool skyOn = !mapped && !under0, backOn = uStage > 0.5 && !fog && closed * based * smoothstep(2.0, 6.0, above) <= 0.999, wantF = tauF < 0.0 && !slab, wantCM = !mapped && !slab;
      float overMap = smoothstep(0.25, 0.45, uLight.y);
      // (By a hash of its own: by interleaved gradient noise the mean kept a diagonal hatch, as for offB above. And as
      // a vector chosen with offL below: added to the steps' place in a term of its own, with a factor of 0, the
      // compiler still summed the place otherwise, and the default picture moved by a few levels in a few pixels.)
      vec3 jit = uLight * (even * (hash(gl_FragCoord.yx + 9.37 * uPass + 3.3) - 0.5) * step);
      float tw = 0.0, sw = 0.0, dw = 0.03, sb = 0.0, db = 0.025, tauL = 0.0, crisp = 0.0;
      // (The depth away from the light strays by off turned at random: by
      // the same interleaved gradient noise as the point and the steps
      // towards the light, the mean over the frames kept a diagonal hatch.)
      float ab = 2.0 * PI * hash(gl_FragCoord.xy + 7.13 * uPass + 41.7);
      vec3 w = vec3(0.0), offL = off, offB = cos(ab) * off + sin(ab) * cross(uLight, off);
      float sl = 0.0, dl = step, kl = min(log2(step / 0.05), 0.0), reach = 27.8 * max(step, 0.015), moveAt = 5.1 * max(step, 0.015);
      int i0 = wantF ? 0 : 2, i1 = wantCM ? 10 : 2;
      // (To bounds the compiler cannot know, as the long marches: unrolled, the field's code stood 26 times here,
      // and every line added to it made the scene's programs that much longer to compile.)
      // At the entry, on each axis, a first step either way. Use the same fine heads as for the light
      // over that step. The broad face alone, over 70 m either way, left the small heads flat near the eye.
      vec3 slope = vec3(0.0);
      float span = min(step, DARK_KM);
      // First, so that the same read leaves formAt for formSheet below. With backOn the first three
      // steps away from the light always read the field.
      int first = backOn && face > 0.0 ? -6 : 0;
      for (int n = first; n < LONG_N(LIGHT_STEPS); n++) {
        int j = n < 0 ? n + 6 : n < 10 ? n % 5 : n < 16 ? n - 10 : n - 16;
        vec3 x;
        float l, wt;
        bool fine, moved = false;
        vec3 axis = vec3(0.0);
        if (n < 0) {
          axis = (j < 2 ? vec3(1, 0, 0) : j < 4 ? vec3(0, 1, 0) : vec3(0, 0, 1)) * (j % 2 == 0 ? 1.0 : -1.0);
          x = d * tIn + span * axis;
          l = max(lod, kl - 1.0);
          fine = true;
          wt = 1.0;
        } else if (n < 10) {
          if (!skyOn || (n >= 5 && behind)) continue;
          if (j == 0) {
            w = (n == 0 ? 1.0 : -1.0) * (h.x * eastL + h.y * northL) + sqrt(1.0 - u1) * upL;
            tw = 0.0;
            sw = 0.0;
            dw = 0.03;
          }
          if (j == 4) dw = 2.4 - sw;
          x = ps + w * (sw + 0.5 * dw);
          l = max(log2(0.5 * dw / TEXEL_KM), lod);
          fine = j < 2;
          wt = dw;
        } else if (n < 16) {
          if (!backOn || (j >= 3 && overMap == 1.0)) continue;
          x = ps - uLight * (sb + 0.5 * db) + offB * min(sb / 0.3, 1.0);
          l = max(log2(0.5 * db / TEXEL_KM), lod);
          fine = j < 3;
          wt = db * (j < 3 ? 1.0 : 1.0 - overMap);
        } else {
          if (sl >= reach || j >= i1) continue;
          moved = sl > moveAt;
          l = max(lod, kl - 1.0);
          x = ps + uLight * (sl + 0.5 * dl) + (moved ? offL * min(1.0 + tauL / STRAY_TAU, STRAY_MAX) : jit);
          fine = !moved;
          wt = dl;
        }
        float dt = n < 16 || j >= i0 ? cloudDensity(x, l, fine) * wt : 0.0;
        if (n < 0) {
          // The outward slope of the signed field. A read outside the heap can return the distance
          // for no heap at all. Count no farther than the width of the pair.
          slope -= axis * clamp(heapKm + heapHeads, -2.0 * span, 2.0 * span);
        } else if (n < 10) {
          tw += dt;
          sw += dw;
          dw *= 3.0;
          if (j == 4) {
            float tk = skyThrough(tw);
            sky += tk;
            skyLean += exp(-tw) * dot(w, sunSide);
          }
        } else if (n < 16) {
          tauB += dt;
          if (j < 3) tauBn += dt;
          sb += db;
          db *= 2.0;
        } else {
          if (j < 2) crisp += dt; else tauL += dt;
          if (j >= 2 && sl + dl <= CREASE_KM) tauNn += dt;
          if (moved) offL = -0.5 * offL + 0.866 * cross(uLight, offL);
          sl += dl;
          dl *= 1.6;
        }
      }
      if (skyOn) {
        if (!behind) {
          sky *= 0.5;
          skyLean *= 0.5;
        }
      }
      if (backOn && overMap > 0.0) tauB += overMap * max(cloudShadow(ps + eye() + off - 1.575 * uLight) - cloudShadow(ps + eye() + off - 0.175 * uLight), 0.0);
      if (!mapped) {
        if (slab) {
          tauCM = above / max(sunUp, 0.05);
        } else {
          // Beyond the light's own steps (some 0.65 to 2.15 km), the map of
          // the clouds' shadow: the other heaps towards the light, out to
          // tens of km, so that with the sun low they shade one another.
          // It holds the depth along the line of light through this place
          // from a height upwards, so read where the steps ended. With the
          // light low it is read one step of the map's heights (275 m)
          // farther up the line of light, up to 14 km on with the sun on the
          // horizon: there it lies between the map's next two heights above
          // the place, both of which cross the line ahead of the place, so
          // neither takes in the cloud itself behind it. The way to there is
          // marched here, in 8 steps at about the map's own level. (Read at
          // the place between its two heights, the one below took in the
          // cloud behind the place, and drew a band across the lit walls of
          // towers for each height of the map. Read at the next height above
          // the place alone, with the way to it marched, the way went from a
          // few metres to 14 km as the place rose through a height of the
          // map: a heap lit by a light on the horizon was cut at that height,
          // lit red over it and grey under it along a straight edge.)
          // (From the reach, 27.8 first steps on, where the steps ended at 43:
          // the stretch between was counted twice, by the steps and by the
          // way on, or with the sun over 27 degrees by the map, and the
          // shaded sides of towers and heaps under a low sun were 2 to 6 %
          // darker.)
          vec3 xe = ps + uLight * sl, xr = xe;
          float tauGap = 0.0;
          if (overMap < 1.0) {
            // (Between 15 and 27 degrees, by degrees towards the map read at
            // the place, as by day.)
            // (The level of the field from the whole step: from the way
            // shortened by degrees, near 27 degrees the field was read at its
            // finest, and the frame of the overcast view with the sun at 49
            // degrees took 13 % more on Direct3D 11, whose compiler seems to
            // run this branch for every place.)
            float step = (CT - CB) / float(SHADOW_N) / max(dot(uLight, normalize(xe + eye())), 0.02), L = (1.0 - overMap) * step;
            float lg = max(log2(0.04 * step / TEXEL_KM), lod);
            for (int n = 0; n < LONG_N(8); n++) tauGap += cloudDensity(xe + uLight * (L * (float(n) + 0.5) / 8.0), lg, false) * 0.125 * L;
            xr = xe + uLight * L;
          }
          tauCM = tauL + tauGap + cloudShadow(xr + eye());
          tauCM = mix(tauCM, above / max(sunUp, 0.05), slabbed);
        }
      }
      // At the point: the depth towards the light over its first two
      // steps, with the fine noise (tauF: the crisp shadows of the small
      // billows). Where a pixel is wider than 10 m (beyond some 12 km at
      // 1440p), from the first stage too: its billows are many pixels wide
      // there. (Worked out in the second stage everywhere, it cost 0.5 ms of
      // the frame in cruise.)
      if (tauF < 0.0) tauF = (slab ? 0.0 : crisp) * (1.0 - slabbed);
      // The depth towards the light over the light's own steps past the
      // first two, without the map of the clouds' shadow (tauN: the crease
      // below).
      if (!mapped) {
        tauN = tauL * (1.0 - slabbed);
        tauNn *= 1.0 - slabbed;
      }
      if (uStage == 0.0) {
        // The first stage keeps these, and its ray ends here.
        mapA = vec4(tIn, tauCM, above, sky);
        mapB = vec4(skyLean, tauF, tauN, tauNn);
        return;
      }
      // How deep the point lies under the cloud's surface (P: 0 there, 1 at
      // DARK_KM of dense cloud, as the view's optical depth to it says): the
      // light scattered many times builds up over the first tens of metres,
      // as the Monte Carlo shows. So a thin billow, a shred or a rim, which
      // the eye sees through before it gets deep, is darker than a deep one.
      // (From the field smoothed over 70 m, it came out in blotches: 0 or 1
      // over whole billows.)
      float P = clamp(tauAt / (SIGMA * DARK_KM), 0.0, 1.0);
      P = P * P * (3.0 - 2.0 * P);
      float mu = dot(d, uLight);
      // Light scattered once keeps the forward peak of the droplets. With
      // the sun on the horizon, the thin fringes towards it glowed like
      // red-hot wire against clouds near black; in photographs at sunset
      // the rims are pink or gold and faint. Their forward peak is halved
      // then. (Here, not before the march: held through it, they slowed it.)
      float p0 = mix(0.8, 0.4, 1.0 - smoothstep(-0.02, 0.12, uLight.y)) * hg(mu, 0.8) + 0.2 * hg(mu, -0.25);
      float tauS = tauF + tauCM;
      one = p0 * exp(-tauS);
      // Light scattered many times, from the depths towards the light
      // (tauS, tauCM) and away from it (tauB): a lobe of
      // the first few orders (Wrenninge et al. 2013), which fades slowly
      // with the depth towards the light and builds up with the cloud
      // behind the place; and light that went into the whole mass and comes
      // back out (the larger the mass behind the place, the more), less the
      // deeper the place lies from the light. So a big mass is brilliant on
      // its lit face and grey on its shaded one, and a small head is lit
      // through. It is less where less cloud surrounds the point (dark: a
      // rim, a billow that stands out). The constants come from a Monte
      // Carlo of spheres (see design.md).
      // In a mixed base, the depth behind the point (tauB) can jump
      // when the march leaves the sheet for a heap. Seen from below,
      // take it from the light's angle through a common depth of 0.7.
      // A grazing beam counts at most ten times the upright depth.
      // The forward path still carries the folds and their light.
      float bottom = fog ? 0.0 : based * (1.0 - closed) * smoothstep(2.0, 6.0, above);
      float dark = mix(DARK, 1.0, P), kb = MSD.y * mix(tauB, 0.7 / max(0.1, sunUp), bottom);
      float ms = MS1.x * hg(mu, MS1.y) * exp(-MS1.z * tauS) * (MS_UP + kb) / (1.0 + kb);
      float diffuse = MSD.x / (4.0 * PI) * dark * (MSD.z + kb) / (1.0 + MSD.y * tauCM + kb);
      // In a crease on the lit side, between heads that shade it, less of
      // that light. The spheres of the Monte Carlo have no creases: there,
      // a place with much cloud behind it and some depth towards the light
      // lies near the edge of the lit face, where light goes in beside it.
      // In a crease the heads beside it take that light, and photographs
      // show creases 0.6 to 0.8 as bright as the heads round them (0.85 to
      // 0.9 only with the sun behind the eye, where the creases are lit). So
      // the light scattered many times is less by up to CREASE.x as the
      // depth towards the light over the light's own steps (tauLoc, without
      // the map of the clouds' shadow: its heights lie hundreds of metres
      // apart, and with the sun low it drew bands across towers) grows past
      // CREASE.y; only where the place lies on the side of its mass that the
      // light falls on (much more cloud behind it than towards the light,
      // tauB against tauLoc): the shaded side keeps its light.
      // Both depths are read near the place (CREASE_KM): a crease is shaded
      // by the heads beside it. (Over the light's own steps and tauB out to
      // 1.5 km, with the sun high every wall had the deck and the tower
      // under it behind and the tower's top towards the light, and was
      // darkened as a crease: grey walls under white ledges, like snow on
      // rocks.)
      // (With the sun behind the eye the eye sees what the sun sees, and the
      // depth over the first steps, tauF, finds only the shadows of small
      // heads just beside the place: on the lit walls of towers they were
      // grey blotches. Photographs show creases nearly as bright as the
      // heads then.)
      float tauLoc = tauF * smoothstep(-0.95, -0.6, mu) + tauNn;
      float crease = 1.0 - CREASE.x * smoothstep(CREASE.z, CREASE.w, tauBn / (tauBn + tauLoc + 1e-3)) * (1.0 - exp(-tauLoc / CREASE.y));
      ms *= crease;
      diffuse *= crease;
      // On the sides of a tall heap, less light comes back out of the
      // mass where it has a long way to come from the sun. The wall
      // turns grey by degrees below the lit crown. Keep the light under
      // the heap and at a low sun, where the foot is already dark.
      diffuse *= 1.0 - 0.85 * wall * smoothstep(0.25, 0.6, sunUp) * (tauCM / (42.0 + tauCM));
      // On a heap, less in the seams between its heads and more on their crowns (CAV), by the heads' heights at the
      // march's last read in the cloud (cavE; 0 where no heap is), some metres from the place. (The depth towards the
      // light cannot tell a crown from a seam on a mass 2 km thick: a tall heap was lit evenly, a waxen mass. Read
      // again at the place itself, the same picture, a field's read more per pixel.)
      if (cavE != 0.0) {
        float cavK = mix(CAV.x, 1.0, smoothstep(-1.0, 1.0, cavE)) / CAV_MEAN;
        ms *= cavK;
        diffuse *= cavK;
      }
      // With a low light behind the eye, a deep heap has much the same depth over a whole head, from
      // crown to edge. Let its returning light follow the slopes it lights and the eye sees. Their mean
      // cosine on the projected disc of a sphere, light behind eye, is 2/3. Only on the exposed part
      // (tauCM), and in proportion to how much of the face the eye sees. At a grazing edge or with no
      // clear slope, keep the light of the mass. Otherwise a wisp ahead of a lit wall turned dark grey.
      if (face > 0.0) {
        float size = length(slope);
        vec3 normal = slope / max(size, span);
        float seen = max(dot(normal, -d), 0.0);
        float projection = 0.5 * (max(dot(normal, uLight), 0.0) + seen);
        float litFace = face * exp(-MS1.z * tauCM) * seen;
        diffuse *= 1.0 + litFace * (1.5 * projection - 1.0);
      }
      // How far the light of a slab spreads over the bottoms of the
      // heaps, by height, form and angle. Keep the light of the march
      // on a wall seen from the side and a rim seen from above (#197).
      float slabLevel = fog ? 0.0 : baseSlab(formSheet, above, dot(d, upL));
      // Seen from below, a cloud under more of itself shows the light that
      // came down through it, the sun's and the sky's, spread out
      // (throughDeck): a slab of optical depth above lets through 1 / (1 +
      // COLUMN above) of what falls on it. So a base follows the depth over
      // each place: dark under thick cells and rolls, light under thin
      // gaps. Inside a cloud (the eye in it), the light there is that of
      // two streams in a slab, one down and one back up: from about all of
      // it near the top to 1 / (1 + COLUMN above) at the base, as the depth
      // under the place (under) is to the whole. (It was lit as a surface,
      // and the fog was a dark, flat grey.)
      // colUnder was read once at the base for the two weights.
      if (fog) under = colUnder;
      slabLevel *= atBottom;
      float mu0 = clamp(sunUp, 0.0, 1.0), tDown = (1.0 + COLUMN * under) / (1.0 + COLUMN * (above + under));
      vec2 deck = fog ? throughDeck(mu0, tDown, dot(d, upL), (COLUMN * under + 0.3 * uWet * (1.0 - formAt)) / (1.0 + COLUMN * under))
                      : throughDeck(mu0, tDown, max(dot(d, upL), 0.0), 0.0);
      float below = fog ? 1.0 : based * smoothstep(2.0, 6.0, above);
      // From below a deck shows dark cells with bright rims. Make each
      // read at a fixed height in the noise. Crossing from one layer to
      // the next drew long straight lines at the bends of the GPU's filter.
      // Fade beyond a few km, where the cells seen aslant made streaks.
      float cells = 1.0;
      if ((below > 0.0 || slabLevel > 0.0) && !fog) {
        // Take the pattern at the entry. The light point moves tens of
        // metres along the ray from frame to frame and smeared the small
        // cells into streaks. Undo the lean in q over that short step.
        vec3 entry = d * tIn - p;
        vec2 baseAt = q.xz + (entry.xz - entry.y * CF_LEAN) / BASE_KM;
        vec4 wide = textureLod(uNoise, vec3(baseAt.x * 3.5, 0.37, baseAt.y * 3.5), max(lod + 1.8, 0.0));
        vec4 fine = textureLod(uNoise, vec3(baseAt.x * 10.0, 0.61, baseAt.y * 10.0), max(lod + 3.3, 0.0));
        // In a thick deck, shade the small folds too. The wide cells bend
        // the finest ones. Centre the shade near the mean of the mixed
        // noise and let it approach its limits smoothly. Clipping the
        // rims across a closed deck left flat patches between round blobs.
        vec2 fold = baseAt + 0.012 * (wide.ba - 0.46) + 0.005 * (fine.ba - 0.46);
        vec4 tips = textureLod(uNoise, vec3(fold.x * 33.0, 0.13, fold.y * 33.0), max(lod + 5.0, 0.0));
        float cell = dot(0.50 * wide + 0.32 * fine + 0.18 * tips, vec4(0.42, 0.28, 0.18, 0.12));
        float thick = 6.0 * (cell - 0.51);
        // Keep the bright rims in proportion to the light that gets
        // through. Without them a thin sheet beside a sunlit heap came
        // out too dark and left a bright oval on the heap's side.
        float rim = 0.65 * wide.g * (2.0 - wide.g) + 0.35 * fine.g;
        float shade = mix(1.0 - 0.65 * thick * inversesqrt(1.0 + thick * thick),
                          clamp(exp(-5.5 * (rim - 0.66)), 0.5, 1.6), tDown);
        // (An even sheet, the record's smooth, shows 0.3 of them: a ceiling faintly mottled.)
        cells = mix(1.0, shade, 1.0 - smoothstep(2.0, 6.0, tE));
        cells += 0.7 * uLow.w * (1.0 - cells);
      }
      // For a deck, scale the diffuse light to what comes out of a
      // flat slab, keeping the relief. dSlab is the diffuse term with
      // a flat slab's depth above / sunUp towards the light.
      float dSlab = MSD.x / (4.0 * PI) * dark * (MSD.z + kb) / (1.0 + MSD.y * above / max(sunUp, 0.05) + kb) * crease;
      float level = deck.x / dSlab, slabSky = fog ? 1.0 : below * closed;
      // Under a broken layer keep the light from the sides in both
      // bodies. Give back some of the sun's light scattered into the
      // underside, by the height of the sun and the share of the beam
      // held back. The numbers are a fit to views from below. The
      // thinner shadows of the cells fall on both sources of light.
      float baseShade = mix(1.0, cells, 0.65);
      float openBase = baseShade * (1.0 + 2.0 * mu0 * (1.0 - tDown));
      // At low sun use one level on both sides of the join (#314).
      // With the sun overhead the broken layer takes the level of a
      // slab, keeping its relief above the very bottom.
      float fromSide = diffuse * mix(1.0, mix(openBase, cells * level, closed), max(below, slabLevel));
      float fromTop = mix(diffuse * mix(1.0, cells * level, slabLevel), mix(diffuse, cells * deck.x, formSheet), below);
      many = ms + (fog ? cells * deck.x : mix(fromSide, fromTop, upright));
      // The sky's light, by how much of the sky the place sees. Less where
      // less cloud surrounds the point, as the sun's light scattered many
      // times.
      float skyDark = mix(SKYV.z, 1.0, P);
      // The sky's light through a deck, seen from under it or from inside
      // it (fog: below is 1 there), is in the unit of the rest, the white
      // surface's light under the sky as drawn (main scales all of this by
      // it, unit): there it agrees with
      // the sky's light marched in the heaps beside it within a quarter, at
      // every depth and height of the sun. (It kept the unit it was set in,
      // 2 cloudSky, some twice as bright: where a deck's base met the
      // heaps', the two lights drew pale ovals and arcs, most with the sun
      // low.) The moon's, the night sky's and the middle clouds' light on a
      // deck go through this share too (main: sAmb), and changed with it.
      amb = mix(SKYV.x * sky * skyDark * mix(1.0, baseShade, below), cells * deck.y, slabSky);
      // Under a thick deck by day the beam still dominated the light,
      // even with its forward lobe taken out. The base came out bright
      // and warm. Give the sky more weight as less light gets through.
      // Apply it to both kinds of base together, or the outline of one
      // shows against the other. The half and the square are a fit by
      // eye to photographs. The square leaves low sunlight nearly alone.
      float spread = baseSpread(dot(upL, uSun), tDown, slabLevel, ps.xz);
      many *= 1.0 - spread;
      amb *= 1.0 + spread;
      // With the sun low, the sky's light comes more from the sun's side
      // (the glow) than from the other: what sees the sky on that side gets
      // more of it, warm, and what sees it on the other side less, the blue
      // of the sky above (main, with the lean of the mean light: msLean).
      // Not through a deck (that light has forgotten where it came from),
      // and not by day, where the sky's light was set against photographs
      // with the mean light alone. (3 pi / 4: a wall towards the sun's side
      // gets as much as it did by its normal.)
      float low = 1.0 - smoothstep(0.05, 0.35, uLight.y);
      lean = (1.0 - slabSky) * low * SKYV.x * skyDark * 2.356 * skyLean;
      // The samples that waited for this point take its light.
      sOne += arriving * one;
      sMany += arriving * many;
      sAmb += arriving * amb;
      sLean += arriving * lean;
      pend = 0.0;
      arriving = 0.0;
      waiting = false;
    }
    fPrev = f;
    came = next;
    t += next;
    i++;
  }
  if (Tc < CLOUD_MIN_T) Tc = 0.0;
  if (uStage > 0.5 && wsum > 0.0) {
    tBar = tsum / wsum;
    // Put the cloud where the same share gets through. At very low
    // extinction the log loses precision, so keep the ordinary mean.
    // The sky pass applies the mist once, over that distance. Divide
    // the light here by the same share to keep its colour.
    if (loss > 0.0 && arrived > 0.0) {
      float share = min(arrived / wsum, 1.0);
      float depth = firstMist - log(share) / max(loss, 1e-5);
      tBar = mix(tBar, min(tBar, depth), smoothstep(0.0, 0.01, loss));
      sOne /= share;
      sMany /= share;
      sAmb /= share;
      sLean /= share;
    }
    // In cloud round the eye, all pixels show it some 20 m off, and in
    // flight the mean moved every pixel's past by the same way: the strip
    // that each frame uncovers kept its edge across the picture, in faint
    // upright bands. The distance strays there by a fifth from pixel to
    // pixel, within what the mean takes for the same thing.
    // Dense mist already separates the light of near and far patches.
    // Large changes of the distance here broke the mist into moving dots.
    if (inFog) tBar *= exp2(mix(0.5, 0.075, wetHere) * (hash(gl_FragCoord.xy + 2.37 * uPass + 41.7) - 0.5));
    // A thin sheet lets light escape before it scatters again. Looking
    // down with the light high, keep (1 - t) / (1 + 12 t) of the multiple
    // term (fit to traced paths, see design.md). Use the whole ray, with
    // t continuous at the march's cutoff. For heaps and at grazing
    // angles the view and the light can cross quite different masses.
    vec3 up = normalize(o + tBar * d);
    float sheet = 1.0 - smoothstep(0.5, 0.7, formSum / wsum);
    float topLight = smoothstep(0.25, 0.75, dot(up, uLight)) * smoothstep(0.0, 0.8, -dot(up, d));
    float through = max(Tc - CLOUD_MIN_T, 0.0) / (1.0 - CLOUD_MIN_T);
    sMany *= 1.0 - sheet * topLight * (13.0 * through) / (1.0 + 12.0 * through);
    // From above, on the thick part of a sheet. The longer steps used
    // from far away lose more of the shade between the folds.
    float mu = dot(up, uLight), view = -dot(up, d);
    // Looking across a sheet, the deeper folds see less of the light
    // and the sky. Average their dip along the ray so that one step in
    // a crease cannot darken the whole cloud. Fade into the slope below.
    if (sheet > 0.0 && view > 0.05 && view < 0.90 && mu > 0.0) {
      float across = smoothstep(0.05, 0.35, view) * (1.0 - smoothstep(0.55, 0.90, view));
      // Stop shading the creases before they shrink to dark specks.
      float resolved = 1.0 - smoothstep(1.0 / 64.0, 1.0 / 32.0, pix * tBar);
      float shade = resolved * sheet * across * smoothstep(0.0, 0.06, mu) * smoothstep(0.0, 0.36, dipSum / wsum);
      sOne *= 1.0 - 0.36 * shade;
      sMany *= 1.0 - 0.38 * shade;
      sAmb *= 1.0 - 0.13 * shade;
      sLean *= 1.0 - 0.13 * shade;
    }
    if (sheet > 0.0 && view > 0.55 && mu > 0.06 && mu < 0.82 && through < 0.10) {
      float sun = smoothstep(0.06, 0.20, mu) * (1.0 - smoothstep(0.45, 0.82, mu));
      float face = sheet * smoothstep(0.55, 0.90, view) * (1.0 - smoothstep(0.005, 0.10, through));
      // Divide out the quality factor. Otherwise Low gets the gain
      // of a distant deck at cruise height, making the troughs too dark.
      float gain = mix(0.25, 0.59, smoothstep(0.06, 0.16, ds / Q_MARCH));
      // If the step exceeds the reach, the uncertainty in the hit
      // distances can dominate the rise. At Low the shade shimmered.
      gain *= min(1.0, FOLD_REACH / ds);
      sMany *= 1.0 + gain * sun * face * deckSlope(d, tBar, up, mu);
    }
  }
  // (Only the first stage, which returns above, keeps a light. -2: its
  // march ran out of steps before the end of the ray, so it did not see
  // that the rest is clear: see Q_GAP.)
  mapA = vec4(Q_GAP == 1 && t < tb ? -2.0 : cloudMiss(ground));
  mapB = vec4(0.0);
}
