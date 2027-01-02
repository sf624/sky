// The normal distribution's integral, through erf after Winitzki (2008;
// within 1.2e-4), as in the ice shader.
float ciPhi(float z) {
  float x = 0.70710678 * z, x2 = x * x;
  return 0.5 + 0.5 * sign(x) * sqrt(1.0 - exp(-x2 * (1.2732395 + 0.147 * x2) / (1.0 + 0.147 * x2)));
}

// The mean age of the ice of deck k at x on the map, seen over some foot
// km (see iceWay in the ice shader): 0 at its head, 1 at the end of a
// life. Where there is little ice, it tends to 0.3. It is read over
// CI_AGEF at least: the age changes sharply at the edge of each strand of
// a tail over a sheet, and read finer, the place read (the height of that
// ice) jumped with it, drawing hard lines with strings of beads across a
// deck seen from just under it.
const float CI_AGEF = 0.15;
float ciAge(vec2 x, int k, float foot) {
  mat2 J;
  vec2 tc = ciPlace(x, k, J);
  vec2 v = textureLod(uIceWay, tc, log2(max(foot * length(J[0]) * float(textureSize(uIceWay, 0).x), 1.0))).ba;
  // A blend, not a threshold: cut where the weight passed 0.02, the age
  // jumped, and with it the ice's height, which drew hard stepped edges
  // across the decks from just under the shell (round 13's k5).
  return (v.x + 0.3 * 0.03) / (v.y + 0.03);
}

// The depth as the light of the sun feels it, the ice seen over the
// footprint f1, f2 (km on the map): the mean over the shell. (One loop over
// the decks: each call of ciDensity is a copy for the compiler.)
float cirrusDepth(vec2 x, vec2 f1, vec2 f2) {
  float s = 0.0;
  for (int k = 0; k < CI_N(CI_LAYERS); k++) s += ciDensity(x, k, f1, f2, false, true, vec4(-1.0), vec4(0.0));
  return 0.5 * s;
}
float cirrusDepth(vec2 x, float foot) {
  return cirrusDepth(x, vec2(foot, 0.0), vec2(0.0, foot));
}

// Light scattered once by a sheet of depth te along the view, lit through a
// depth ts: the sheet sends te times the mean of exp(-t - ts(t)) along the
// view, lit on the side the eye is on (sameSide), or through it.
// (sameSide: 0 to 1, a mix of the two: see highCloud.)
float ciOnce(float te, float ts, float sameSide) {
  float same = te * (1.0 - exp(-te - ts)) / max(te + ts, 1e-6), through = abs(te - ts) < 1e-3 ? te * exp(-te) : te * (exp(-ts) - exp(-te)) / (te - ts);
  return sameSide >= 1.0 ? same : sameSide <= 0.0 ? through : mix(through, same, sameSide);
}

// The phase of ice crystals without their diffraction peak: rough compact
// aggregates of columns, which retrievals find in most cirrus (Cole et al.
// 2014), scatter smoothly, with no halo and little light back: a lobe
// forward and a broad part to the side, together of mean cosine 0.59, so
// that with the peak (CI_FWD) the mean cosine is 0.75, as retrieved. (Up to
// round 19, a lobe of 0.7 and one back of -0.3 had 0.55 with the peak: the
// sheet sent three times as much light back as such ice does, and less to
// within 40 degrees of the sun.)
float ciGeo(float mu) {
  return 0.733 * hg(mu, 0.75) + 0.267 * hg(mu, 0.15);
}
// The same for two lights at once (x the sun, y the moon: see highCloud).
// (One body for both: two copies, or a loop over them, made Microsoft's
// compiler take some 1.5 s longer over the cirrus's pass.)
vec2 hg2(vec2 mu, float g) {
  return (1.0 - g * g) / (4.0 * PI * pow(1.0 + g * g - 2.0 * g * mu, vec2(1.5)));
}
vec2 ciGeo2(vec2 mu) {
  return 0.733 * hg2(mu, 0.75) + 0.267 * hg2(mu, 0.15);
}
vec2 ciOnce2(float te, vec2 ts, vec2 sameSide) {
  vec2 same = te * (1.0 - exp(-te - ts)) / max(te + ts, 1e-6), dt = te - ts, near = step(abs(dt), vec2(1e-3));
  vec2 through = mix(te * (exp(-ts) - exp(-te)) / mix(dt, vec2(1.0), near), vec2(te * exp(-te)), near);
  return mix(through, same, sameSide);
}

// How much a low sun runs along the decks at pc (x, from some 30 degrees
// down: a smoothstep of 1 / sin of its height, while the sun lights the
// cirrus: uCiLights), and the depth
// its light meets on its way in there (y, tauP: both decks, read over
// CI_PATH km a unit of that towards the sun, CI_PATHW across; see
// highCloud).
vec2 ciLowSun(vec3 pc) {
  vec3 up = normalize(pc);
  float mus = dot(up, uSun), li = 1.0 / max(abs(mus), 0.15);
  float duskK = uCiLights.x > 0.0 ? smoothstep(2.0, 6.0, li) : 0.0, tauP = 0.0;
  // (Also with the sun under the sheet's horizon, for the glow there: see
  // ciGlow.)
  if (duskK > 0.0 || (uSunI > 0.0 && mus < 0.0)) {
    vec2 sh = uSun.xz - up.xz * mus;
    sh = length(sh) > 1e-6 ? normalize(sh) : vec2(1.0, 0.0);
    float L = CI_PATH * li;
    vec2 f1 = sh * (0.5 * L), f2 = vec2(-sh.y, sh.x) * CI_PATHW, xs = pc.xz + uDrift + sh * (0.5 * L);
    tauP = 2.0 * cirrusDepth(xs, f1, f2);
  }
  return vec2(duskK, tauP);
}

// The cirrus along the ray (drawn by its own pass, CIRRUS_PASS): what it
// lets through (Th), the distance its light comes from (tHigh; negative:
// none), and the numbers of that light (lkA, lkL; see cirrusLight).
void highCloud(vec3 o, vec3 d, float tmax, out float Th, out float tHigh, out float lkA, out vec4 lkL) {
  Th = 1.0;
  tHigh = -1.0;
  lkA = 0.0;
  lkL = vec4(0.0);
  // Where the ray is inside the shell: t0 to t1. From its base, a ray down
  // leaves it at once (lo.x is 0).
  vec2 lo = eyeSphere(o, d, CI_LO), hi = eyeSphere(o, d, CI_HI);
  float t0, t1;
  if (uAlt < CI_LO) {
    t0 = lo.y; t1 = hi.y;
  } else if (uAlt < CI_HI) {
    t0 = 0.0; t1 = lo.y > lo.x && lo.x >= 0.0 ? lo.x : hi.y;
  } else {
    t0 = hi.x; t1 = lo.y > lo.x && lo.x >= 0.0 ? lo.x : hi.y;
  }
  t1 = min(t1, tmax);
  if (t0 < 0.0 || t1 <= t0) return;
  float pix = 2.0 * uTan / uRes.y * PASS_PIX * Q_FRAME;
  // Each deck is a volume (CI_DECK) that the ice fills by its age (ciAge,
  // ciHeight): heads near its top, older ice lower down, as it has fallen;
  // its vertical depth (ciDensity) is spread over the height round there
  // (ciSpread), so that a column holds the depth a flat read gives.
  // Far off, each deck is read once, where the ray crosses the height of
  // its ice there (from the age where the ray crosses the deck's middle:
  // one step of parallax mapping), its depth times the way through the
  // deck over the deck's thickness.
  float tau = 0.0, tauV = 0.0, bodyT = 0.0, veilT = 0.0, wideT = 0.0, wtt = 0.0, tSum = 0.0, nSum = 0.0;
  // Near the eye (where the ray enters the shell within CI_NEAR.y km) the
  // shell is marched over CI_NEAR.z km instead; the flat reads then cover
  // only the part of each deck beyond the march. The two are blended (wn)
  // as the shell's distance goes from CI_NEAR.x to CI_NEAR.y.
  // Rays that run low through the shell (under some 10 degrees where they
  // enter it) are read flat too: through the march such a ray crossed
  // several km of ice, which averaged its bands into one smooth sheet (at
  // dusk, from just under the shell, a soft glow where photographs show
  // thin lit bands). The blend goes by the ray's slope, which flight does
  // not change, so it draws no edge that moves.
  vec3 pe = o + d * t0;
#if Q_CI_STEPS > 0
  float wn = (1.0 - smoothstep(CI_NEAR.x, CI_NEAR.y, t0)) * smoothstep(0.12, 0.3, abs(dot(d, normalize(pe))));
#else
  float wn = 0.0;                                    // (no march: every ray is read flat)
#endif
  float tE = wn > 0.0 ? min(t1, t0 + CI_NEAR.z) : t0;
  float tauR = 0.0, wttR = 0.0;
  // Per deck (x: the lower, y: the upper; the fields, one vector a deck).
  vec2 colK = vec2(0.0), bodyK = vec2(0.0);
  vec4 fieldsK0 = vec4(-1.0), fieldsK1 = vec4(-1.0);
  // Each deck's tile at the place read (xy), that place (zw) and the tile
  // over the map there, for the sheets of the march.
  vec4 tcK0 = vec4(0.0), tcK1 = vec4(0.0);
  mat2 JK0 = mat2(0.0), JK1 = mat2(0.0);
  vec2 stK = vec2(1.0);          // how fibrous each deck is there (ciFibrous)
  // (A loop the compiler cannot unroll: unrolled, its two copies took
  // Microsoft's compiler, ANGLE on Direct3D 11, half as long again over the
  // cirrus's pass.)
  for (int k = 0; k < CI_N(CI_LAYERS); k++) {
    float lo = CI_DECK[k].x, hi = CI_DECK[k].y, th = hi - lo;
    vec2 el = eyeSphere(o, d, lo), eh = eyeSphere(o, d, hi);
    float s0, s1;
    if (uAlt < lo) {
      s0 = el.y; s1 = eh.y;
    } else if (uAlt < hi) {
      s0 = 0.0; s1 = el.y > el.x && el.x >= 0.0 ? el.x : eh.y;
    } else {
      s0 = eh.x; s1 = el.y > el.x && el.x >= 0.0 ? el.x : eh.y;
    }
    s0 = max(s0, t0);
    s1 = min(s1, t1);
    if (s0 < 0.0 || s1 <= s0) continue;
    float hm = 0.5 * (lo + hi);
    vec2 em = eyeSphere(o, d, hm);
    float tm = uAlt < hm ? em.y : em.x;
    if (tm < s0 || tm > s1) tm = 0.5 * (s0 + s1);
    // (The age, and so the height read, over the way the ray crosses a
    // head's spread at least (below): read finer, the place read jumped at
    // the edge of a small dense form, a few km along a grazing ray, and cut
    // it into hard pieces, issue #234.)
    float ag = ciAge((o + d * tm).xz + uDrift, k, max(max(pix * tm, CI_AGEF), 2.35 * ciSpread(k, 0.0) * (s1 - s0) * length(d.xz) / th));
    float hc = ciHeight(k, ag);
    vec2 ec = eyeSphere(o, d, hc);
    float t = ec.x > 1e8 ? tm : clamp(uAlt < hc ? ec.y : ec.x, s0, s1);
    vec3 p = o + d * t, up = normalize(p);
    float cv = abs(dot(d, up));
    // The footprint on the deck: a pixel, drawn out along the ray's way over
    // the map; and aslant, the way through the deck blurs the ice along it:
    // the ray crosses the deck over that much of the map. Never under
    // CI_MINF. A form's ice spans more height than the march's spread
    // (fall streaks hang over km), and a ray that grazes a form narrower
    // than its crossing leaves it through its side: over the whole
    // crossing, such a form has the depth of that share of it. (Over the
    // height of the ice's spread alone, ciSpread's full width at half the
    // peak, a tail some 8 to 30 km off and 3 to 10 degrees up from 11 km
    // was a flat sheet seen edge on: an opaque white plate with pointed
    // ends, issue #234. At 0.08 of the crossing, before, a small dense form
    // by the sun was two white flecks a few pixels high.)
    vec2 dh = d.xz - up.xz * dot(d, up);
    float lh = length(dh);
    vec2 dn = lh > 1e-6 ? dh / lh : vec2(1.0, 0.0);
    vec2 f1 = dn * max(pix * t / max(cv, 1e-3) + (s1 - s0) * lh, CI_MINF);
    vec2 f2 = vec2(-dn.y, dn.x) * max(pix * t, CI_MINF);
    mat2 Jp;
    vec2 tcp = ciPlace(p.xz + uDrift, k, Jp);
    // (Where the march near the eye covers the whole deck, the sheets read
    // the fibres, and this read's are not seen.)
    // (How fibrous the deck is here is read once, and serves its sheets.)
    float fst = ciFibrous(tcp, k, length(Jp[0]) * pix * t / max(cv, 1e-3));
    vec4 hr = wn >= 1.0 && s1 <= tE ? vec4(0.0) : ciFibre(tcp, Jp, k, dn * (pix * t / max(cv, 1e-3)), vec2(-dn.y, dn.x) * (pix * t), fst);
    float rho = ciDensity(p.xz + uDrift, k, f1, f2, true, false, vec4(-1.0), hr), way = (s1 - s0) / th;
    float cBody = ciBody, cVeil = ciVeil, cWide = ciWide, plain = ciPlain / max(rho, 1e-6);
    if (k == 0) { fieldsK0 = ciFieldsOut; tcK0 = vec4(tcp, p.xz); JK0 = Jp; stK.x = fst; }
    else { fieldsK1 = ciFieldsOut; tcK1 = vec4(tcp, p.xz); JK1 = Jp; stK.y = fst; }
    // A ray that grazes the deck crosses it over km: one read stood for all
    // of that, while the march near the eye reads it all along, and where
    // the two met, a patch of ice near the eye stood apart from the same
    // ice read farther on. Over a long crossing a second read (of the
    // depth alone) is averaged in, from the part the march leaves, a
    // quarter of the way on from the first.
    // (Faded in over the last 0.3 km that the march leaves: cut where the
    // march came to leave none, it drew a hard line with a string of beads
    // across the deck seen from just under it, round 15's 11 km views.)
    // Where the march fades out (wn from 1 to 0), the part read from moves
    // with wn from the part the march leaves to the whole deck, where a
    // ray read with no march at all (wn = 0, tE = t0) reads it. (Taken from
    // the part left up to wn = 0, the second read jumped to the whole deck
    // there: a line across the sky where the march ends, some 20 degrees up
    // from 11 km, through the sun of a November afternoon, issue #54.)
    // It is read over the stretch from the first read on, at least: it
    // stands for that stretch, and read over a pixel alone, it was a second
    // copy of a small form under the first, issue #234.
    float ra = s0 + wn * max(tE - s0, 0.0), many = smoothstep(2.0, 4.0, way) * smoothstep(0.01, 0.3, s1 - ra);
#ifdef Q_BENCH_CI_ONCE
    many = 0.0;                                      // (?stats=bench3: one read of each deck)
#endif
    if (many > 0.0) {
      float tj = clamp(t + 0.25 * (s1 - s0), ra, s1);
      tj = tj - t < 0.1 * (s1 - s0) ? mix(ra, s1, 0.25) : tj;
      rho = mix(rho, 0.5 * (rho + ciDensity((o + d * tj).xz + uDrift, k, dn * max(length(f1) * (tj / t), abs(tj - t) * lh), f2 * (tj / t), true, true, ciFieldsOut, vec4(0.0))), many);
    }
    tau += rho * way;
    tauV += rho;
    bodyT += cBody;
    veilT += cVeil * way;
    wideT += cWide * way;
    wtt += rho * way * t;
    tSum += t;
    nSum += 1.0;
    colK[k] = rho * plain;
    bodyK[k] = cBody;
    float wr = max(s1 - max(s0, tE), 0.0) / th;
    tauR += rho * wr;
    wttR += rho * wr * max(t, tE);
  }
  // The march near the eye: CI_STEPS steps over the shell from t0 to tE.
  // In each, a deck's ice is read once over the step (its footprint drawn
  // out along it), and the part of its column the step crosses is taken
  // from the spread in closed form, so that no step shows. The light
  // scattered once is summed step by step: what reaches a step from the
  // light has crossed the column above it (or below it, for a low light
  // from under the shell), so that the heads shade the ice under them and
  // the tops of a deck are brighter than its base.
  // The steps' bounds move from frame to frame by a fraction of a step
  // (the first and the last step are parts of one): on a fixed grid, the
  // edge of a band seen along a grazing ray stood in stairs, a step each.
  // (Two lights, x the sun and y the moon: see uCiLights.)
  float tauN = 0.0, wttN = 0.0;
  vec2 onceN = vec2(0.0), onceDN = vec2(0.0);
  // A low sun's light reaches the ice near the eye through the depth on its
  // way in as well (tauP, read once, at the middle of the march; farther
  // on, where the flat reads put the ice): through the columns above the
  // steps alone, the cirrus overhead at dusk stood dim and brown against
  // the same cirrus lit gold farther off.
  float tPre = tau > 0.0 ? wtt / tau : tSum / max(nSum, 1.0);
  vec2 lowSun = ciLowSun(o + d * mix(tPre, 0.5 * (t0 + tE), wn));
  ciGlow = exp(-0.6 * lowSun.y / 0.15);
#if Q_CI_STEPS > 0
  if (tE > t0) {
    float dt = (tE - t0) / float(CI_STEPS), jit = ign(gl_FragCoord.xy + 2.718 * uPass + 5.0);
    // The fibres of each sheet, read once where the ray crosses it, with
    // the pixel's footprint (before the steps, the same for every pixel:
    // read inside the steps, as each pixel came to a new sheet, the hairs
    // drawn before them cost ten times as much; and over a step's footprint
    // along the ray, nothing fine is left).
    // (One vector a deck, a sheet a component, the noise and its variance:
    // CI_SHEETS is at most 4.)
    vec4 fibS0 = vec4(0.0), fibS1 = vec4(0.0), varS0 = vec4(0.0), varS1 = vec4(0.0);
    vec4 offX0 = vec4(0.0), offX1 = vec4(0.0), offY0 = vec4(0.0), offY1 = vec4(0.0);
#if Q_FIBRES
    for (int n = 0; n < CI_N(CI_LAYERS * CI_SHEETS); n++) {
      int k = n / CI_SHEETS;
      float hs = CI_DECK[k].x + (float(n - k * CI_SHEETS) + 0.5) * (CI_DECK[k].y - CI_DECK[k].x) / float(CI_SHEETS);
      vec2 es = eyeSphere(o, d, hs);
      float tsh = uAlt < hs ? es.y : es.x;
      if (es.x > 1e8 || tsh < t0 - 0.5 || tsh > tE + 0.5) continue;
      vec3 ps = o + d * tsh, us = normalize(ps);
      float cs = dot(d, us);
      vec2 dhs = d.xz - us.xz * cs;
      float lhs = length(dhs);
      vec2 dns = lhs > 1e-6 ? dhs / lhs : vec2(1.0, 0.0);
      // (The tile there, from the deck's place read: the wind's turn over
      // the map, ciWarp, changes over tens of km.)
      mat2 Js = k == 0 ? JK0 : JK1;
      vec4 tk = k == 0 ? tcK0 : tcK1;
      if (Js[0] == vec2(0.0)) continue;
      vec2 tcs = tk.xy + Js * (ps.xz - tk.zw);
      vec4 hn = ciFibre(tcs, Js, k, dns * (pix * tsh / max(abs(cs), 1e-3)), vec2(-dns.y, dns.x) * (pix * tsh), stK[k]);
      if (k == 0) { fibS0[n] = hn.x; varS0[n] = hn.y; offX0[n] = hn.z; offY0[n] = hn.w; }
      else { fibS1[n - CI_SHEETS] = hn.x; varS1[n - CI_SHEETS] = hn.y; offX1[n - CI_SHEETS] = hn.z; offY1[n - CI_SHEETS] = hn.w; }
    }
#endif
    for (int i = 0; i <= CI_N(CI_STEPS); i++) {
      float ta = i == 0 ? t0 : t0 + dt * (float(i - 1) + jit), tb = i == CI_STEPS ? tE : t0 + dt * (float(i) + jit);
      if (tb <= ta) continue;
      float tmid = 0.5 * (ta + tb), dts = tb - ta;
      vec3 pm = o + d * tmid, up = normalize(pm);
      float ha = length(o + d * ta) - RG, hb = length(o + d * tb) - RG, hmid = length(pm) - RG;
      float cv = dot(d, up);
      vec2 mus = vec2(dot(up, uSun), dot(up, uMoon));
      vec2 dh = d.xz - up.xz * cv;
      float lh = length(dh);
      vec2 dn = lh > 1e-6 ? dh / lh : vec2(1.0, 0.0);
      vec2 f1 = dn * max(max(dts * lh, pix * tmid), CI_MINF), f2 = vec2(-dn.y, dn.x) * max(pix * tmid, CI_MINF);
      // The light comes from above (1) or below (0). A low sun runs along
      // the decks and crosses as much ice as their whole columns (as the
      // flat reads take it): there each step feels the whole column. With
      // half of it, low sunlit ice near the eye was brighter than the same
      // ice farther off, a patch with the outline of the ice; and a sharp
      // switch at the sun's height 0 drew a seam.
      vec2 fromAbove = smoothstep(-0.1, 0.1, mus), steep = smoothstep(0.1, 0.35, abs(mus));
      float tauS = 0.0;
      vec2 tsS = vec2(0.0);
      for (int k = 0; k < CI_N(CI_LAYERS); k++) {
        float lo = CI_DECK[k].x, hi = CI_DECK[k].y;
        if (min(ha, hb) >= hi || max(ha, hb) <= lo) {
          // The deck lies wholly above or below the step: its column shades
          // the step if the light comes from that side.
          tsS += mix(bodyK[k], max(colK[k], bodyK[k]), CI_SHADE) * mix(vec2(1.0), hmid < lo ? fromAbove : 1.0 - fromAbove, steep);
          continue;
        }
        vec2 x = pm.xz + uDrift;
        // The fibres of the sheet nearest the step's middle (CI_SHEETS to a
        // deck, at fixed heights), read where the ray crosses it: the
        // steps move from frame to frame, the sheets do not, so that the
        // fibres stay crisp.
        int ns = clamp(int(floor((hmid - lo) / (hi - lo) * float(CI_SHEETS))), 0, CI_SHEETS - 1);
        vec4 hr = vec4((k == 0 ? fibS0 : fibS1)[ns], (k == 0 ? varS0 : varS1)[ns], (k == 0 ? offX0 : offX1)[ns], (k == 0 ? offY0 : offY1)[ns]);
        float col = ciDensity(x, k, f1, f2, true, true, k == 0 ? fieldsK0 : fieldsK1, hr);
        if (col <= 0.0) continue;
        float age = ciAge(x, k, max(pix * tmid, CI_AGEF));
        float hc = ciHeight(k, age), sg = ciSpread(k, age);
        float pl = ciPhi((lo - hc) / sg), ph = ciPhi((hi - hc) / sg), nrm = max(ph - pl, 1e-3);
        float qa = ciPhi((clamp(ha, lo, hi) - hc) / sg), qb = ciPhi((clamp(hb, lo, hi) - hc) / sg);
        float dz = abs(hb - ha), z = (clamp(hmid, lo, hi) - hc) / sg;
        // The column's share per km of height here, times the way.
        float per = dz > 1e-4 * sg ? abs(qb - qa) / dz : 0.39894 * exp(-0.5 * z * z) / sg;
        tauS += col * per / nrm * dts;
        float qm = ciPhi(z);
        tsS += mix(bodyK[k], max(col, bodyK[k]), CI_SHADE) * mix(vec2(1.0), mix(vec2(qm - pl), vec2(ph - qm), fromAbove) / nrm, steep);
      }
      if (tauS <= 0.0) continue;
      vec2 li = 1.0 / max(abs(mus), 0.15);
      float tr = exp(-tauN - 0.5 * tauS) * tauS;
      tsS.x = mix(tsS.x, lowSun.y, lowSun.x);
      onceN += tr * exp(-0.6 * tsS * li);
      onceDN += tr * exp(-0.15 * tsS * li);
      wttN += tauS * tmid;
      tauN += tauS;
    }
  }
#endif
  float tauF = tau;
  tau = mix(tauF, tauN + tauR, wn);
  wtt = mix(wtt, wttN + wttR, wn);
  // Where there is no ice in the pixel but some around, the glow round
  // the sun or the moon is still drawn (below).
  if (tau <= 0.0 && wideT <= 0.0) return;
  tHigh = tau > 0.0 ? wtt / tau : tSum / nSum;
  ciBody = bodyT;
  Th = exp(-tau);
  vec3 pc = o + d * tHigh, up = normalize(pc);
  float a = 1.0 - Th;

  // Light. Ice crystals scatter forward: a narrow peak (diffraction by
  // crystals of some 100 um, within a degree or two of the sun, so that the
  // glow round the sun stays small), CI_FWD of the light, and the rest by
  // refraction and reflection (ciGeo); and the halo at 22 degrees from the
  // sun, red inside, which a min-deviation prism of ice draws.
  // The light, by each of the two lights (uCiLights): the sun, by day
  // and wherever it still reaches the sheet in the twilight, and the moon;
  // the moon's ring and aureole as by night (nightK), the sun's as by day.
  // The light scattered forward, by wavelength, is that light where it
  // reaches the sheet times lkL.x + lkL.y times the halo's shape there for
  // the sun, lkL.z + lkL.w for the moon (cirrusLight); lkA is the share of
  // the light from round about (a).
  // Sunlight dims on its way into the sheet (less the forward peak, which
  // goes on as if not scattered): its depth ts there, against te along
  // the view. Scattered once, the sheet sends to the eye te times the mean
  // of exp(-t - ts(t)) along the view: lit on the side the eye is on, or
  // through it. A low sun lights it from below.
  // A fibre in a thick body of ice is lit through the body. A low sun
  // does not cross the whole sheet edgewise: it finds its way in between
  // the clouds within some seven times the sheet's thickness.
  // (By degrees, over 3 degrees each way of the light's level: switched there, the sheet lit from above met the sheet
  // lit from below in a straight seam, fixed in the world, while the sun stood at 0 degrees.)
  // Near the eye, the march's own sum, and the flat reads behind it.
  // A low sun (from some 30 degrees down) runs along the decks: its light
  // reaches the ice through the ice on its way in, CI_PATH km a unit of
  // li towards the sun, not through the column above it alone. So the
  // light it meets, and the share of it scattered more than once, which
  // spreads through the sheet, follow the depth over that way (tauP, read
  // over it, CI_PATHW across), smooth over km: at dusk a whole band glows,
  // its thin parts with its dense ones. Read through the local column, only
  // the dense cores were lit by the light scattered many times (it grew as
  // the cube of the depth), and dusk stood as a field of bright dashes and
  // hooked heads. The light so scattered goes about evenly (CI_DIFF, the
  // isotropic phase).
  // (Read before the march, ciLowSun.)
  // The narrow peak, a few degrees round the sun or the moon, is a round
  // glow (an aureole): it follows the sheet's depth over some 10 km, and
  // the ice just in front of the light only by 0.4 (0.1 at night: by
  // more, a band through the moon stood as a bright streak). Drawn from the
  // ice in front (round 8), a plume round the moon lit up as a bright
  // patch of its own shape; from the depth over 2.5 km (round 7), as a
  // smooth bright lens.
  // Along a long path most light is scattered more than once, which
  // spreads the peak and the halo out; a thicker sheet sends more back.
  // Scattered twice or more, the light still goes mostly forward, as by a
  // lobe of mean cosine 0.5 that widens as the sheet thickens round about
  // (phM, by the body: by the depth at the pixel, each dense strand next to
  // the sun stood as a dark stroke on the bright veil): next
  // to the moon or the sun dense ice glows, and does not stand dark against
  // thinner ice. CI_MANY sets its amount so that the sheet sends out the
  // sunlight it takes. (Up to round 19 most of it went evenly, as much back
  // as forward: a thick sheet was as bright away from the sun as near it,
  // a milky veil without depth.) At dusk, where the low sun's light has
  // spread along the sheet, it goes about evenly (CI_DIFF, below).
  // (At night the halo and the aureole follow the sheet over some 10 km:
  // nightK, below.)
  // The light scattered many times has mostly gone forward at each step: on
  // its way in it fades with a quarter of the depth that the light
  // scattered once feels (1 - g of ice). With the depth of the single
  // scattering, thick ice towards a low sun went darker than the sky behind
  // it.
  // The halo needs smooth hexagonal crystals, which thin cirrus has: it
  // shows faintly in thin fibrous cirrus (as in photographs of halos in
  // cirrus fibratus), more in the thin, even veil (ciThin: veilT is its
  // depth along the ray), the more as that veil grows at the top of the
  // slider (ciHaloGrow: the strands there are thick and the space between
  // them clear, and without it the ring at 1 lost 6 % of its contrast),
  // and fades where the ice is thick enough to scatter the light again. By
  // day it is faint (0.03) and only in a veil: photographs of much cirrus towards
  // the sun mostly show none, and 0.05 to 0.17 drew a clear coloured ring
  // in any veil. At night (the moon's light) it is as before.
  // (The light scattered more than once loses it: F takes the halo by
  // 1 - many, as the rest of the light scattered once. Taken by it twice,
  // as before, the ring did not show through a veil at night, where the
  // photographs show it.)
  // At night (nightK) the ring is 0.17 in thin cirrus, up to 0.25 in a
  // veil, and fades by the depth over some 10 km as much as by the depth
  // here, and a broader aureole (some 7 degrees) is added: photographs of a
  // lunar halo show a bright aureole and a clear ring. The sheet's own light
  // keeps the depth here, by night as by day: photographs of moonlit cirrus
  // show its streaks and veils, as by day. (Before PR #136 that light, too,
  // followed the depth over some 10 km by 0.9, so that the lanes between
  // bands would not stand dark across a grey veil: the moonlit cirrus, and
  // from 4 degrees under the horizon on the cirrus of the twilight's sky,
  // stood as one smooth veil with no streaks.)
  // Where the halo shows, a share haloW of the crystals is smooth, and
  // smooth prisms send no light between their diffraction peak and the
  // ring: the light scattered once is less there. (With the rough ice's
  // lobe there in full, the inside of the moon's ring filled up, and from
  // 11 km the ring lost half its contrast; with twice haloW, it stood out
  // three times as much as in a photograph of a lunar halo.)
  lkA = a;
  vec2 mu = vec2(dot(d, uSun), dot(d, uMoon)), mus = vec2(dot(up, uSun), dot(up, uMoon));
  vec2 dayK = vec2(1.0, 0.0), nightK = 0.9 * (1.0 - dayK);
  vec2 ph = (1.0 - CI_FWD) * ciGeo2(mu), peak = CI_FWD * hg2(mu, 0.99);
  vec2 sameSide = smoothstep(-0.05, 0.05, dot(d, up) < 0.0 ? mus : -mus);
  vec2 li = 1.0 / max(abs(mus), 0.15);
  vec2 duskK = vec2(lowSun.x, 0.0), tauP = vec2(lowSun.y, 0.0);
  vec2 tsV = mix(vec2(mix(bodyT, max(tauV, bodyT), CI_SHADE)), tauP, duskK);
  vec2 once = mix(ciOnce2(tauF, 0.6 * tsV * li, sameSide), onceN + exp(-tauN) * ciOnce2(tauR, 0.6 * tsV * li, sameSide), wn);
  vec2 onceW = ciOnce2(wideT, 0.6 * wideT / max(abs(mus), 0.15), sameSide);
  vec2 many = mix(vec2(1.0 - exp(-0.3 * tau)), 1.0 - exp(-0.3 * tauP * li), duskK);
  vec2 phM = mix(CI_MANY * hg2(mu, 0.5 / (1.0 + 0.25 * bodyT)), CI_DIFF + 0.3 * hg2(mu, 0.5), duskK);
  vec2 onceD = mix(ciOnce2(tauF, 0.15 * tsV * li, sameSide), onceDN + exp(-tauN) * ciOnce2(tauR, 0.15 * tsV * li, sameSide), wn);
  vec2 haloW = mix(vec2(0.17 + 0.08 * smoothstep(CI_HALOT.x, CI_HALOT.y, veilT) + 0.08 * ciHaloGrow(uCirrus)), vec2(0.03 * smoothstep(CI_HALOT.z, CI_HALOT.w, veilT)), dayK)
             * smoothstep(0.02, 0.15, mix(vec2(tau), vec2(wideT), nightK));
  vec2 u = (1.0 - many) * once;
  ph *= 1.0 - haloW * smoothstep(0.92, 0.94, mu) * (1.0 - smoothstep(0.985, 0.995, mu));
  vec2 fw = ph * u + phM * many * onceD + (peak + nightK * 0.45 * hg2(mu, 0.9)) * exp(-0.3 * wideT) * mix(onceW, once, 0.4 - 0.3 * nightK);
  lkL = vec4(fw.x, haloW.x * u.x, fw.y, haloW.y * u.y);
}

// The light of the cirrus (H) at tHigh along the ray, from the numbers lk
// of its pass (see highCloud).
void cirrusLight(vec3 o, vec3 d, float extM, float tHigh, uvec3 bits, out vec4 H[3], out vec4 HM[3]) {
  vec3 pc = o + d * tHigh, up = normalize(pc);
  vec2 aG = unpackUnorm2x16(bits.x);
  float a = aG.x;
  vec4 lkL = uCiLights.x > 0.0 && uCiLights.y > 0.0 ? vec4(unpackHalf2x16(bits.y), unpackHalf2x16(bits.z))
           : uCiLights.x > 0.0 ? vec4(uintBitsToFloat(bits.yz), 0.0, 0.0) : vec4(0.0, 0.0, uintBitsToFloat(bits.yz));
  float wBelow = 0.5 + 0.35 * dot(d, up);
  vec4 msS[3] = vec4[3](vec4(0.0), vec4(0.0), vec4(0.0)), msM[3] = msS, F[3] = msS, B[3] = msS;
  float rc = length(pc);
  // The sky's light through the sheet's faces (ciSky), and the share
  // ciGlow (aG.y) of the rest of the mean light, the glow on the sheet's
  // horizon, that finds its way to the ice between the strands.
  if (uSunI > 0.0) {
    vec4 mS[3];
    ciSky(rc - RG, dot(pc, uSun) / rc, msS);
    multiScatter(rc - RG, dot(pc, uSun) / rc, mS);
    for (int k = 0; k < 3; k++) msS[k] += aG.y * (mS[k] - msS[k]);
  }
  if (uMoonI > 0.0) {
    vec4 mM[3];
    ciSky(rc - RG, dot(pc, uMoon) / rc, msM);
    multiScatter(rc - RG, dot(pc, uMoon) / rc, mM);
    for (int k = 0; k < 3; k++) msM[k] += aG.y * (mM[k] - msM[k]);
  }
  // Each light (uCiLights): the sun's, where it reaches the sheet past the
  // planet, through the air above (reddened low), and the moon's.
  // The halo's angle of least deviation, by wavelength (ice's index n, in
  // 0.55 um units), is the same for both: found once, before the loop.
  // (Found in the loop, it took Microsoft's compiler some 0.3 to 0.5 s
  // longer over the scene: as long as the moon's whole light there.)
  vec4 dev[3];
  for (int k = 0; k < 3; k++) dev[k] = 2.0 * asin(0.5 * (1.2998 + 0.00316 / (0.3025 * uWL[k] * uWL[k]))) - PI / 3.0;
  for (int l = 0; l < CI_N(2); l++) {
    float I = l == 0 ? 1.0 : uCiLights.y;
    if ((l == 0 ? uCiLights.x : uCiLights.y) <= 0.0) continue;
    vec3 L = l == 0 ? uSun : uMoon;
    vec2 lk = l == 0 ? lkL.xy : lkL.zw;
    // Refraction: a ray that passes low over the planet is bent round it,
    // by CI_REFR where it grazes the ground (twice the 34' of the horizon
    // seen from the ground) and less as the air it grazes thins (HR), so
    // that seen from the sheet in the twilight the light stands higher and
    // its rays reach the sheet past the planet for up to a degree longer.
    // The bend hangs on how low the bent ray grazes: three steps, each
    // halfway to the bend at the lowest point of the last (taken from the
    // straight ray alone, it lifted the light by a degree everywhere, and
    // the cirrus overhead stood bright red with the sun 4.5 degrees down,
    // where its shadow's edge is). From 1.5 degrees under the sheet's
    // horizon (as ciSky), by degrees.
    // The bent rays also spread: the sun's disc seen past the planet is
    // flattened by 1 + the change of the bend with the height (dim, the
    // flattened setting sun), and a ray that the air bends round the planet
    // stays low for longer: its depth grows as 1 / sqrt(1 - kappa), kappa
    // the bend of the ray over the planet's (`air`, some 0.22 where it
    // grazes the ground). (Without them, with the sun 4.5 degrees down,
    // the whole deck below an eye at 40 km stood lit brick red by rays
    // that had grazed the planet within a few km.)
    float mus = dot(up, L), dim = 1.0, air = 1.0;
    if (mus < -0.026) {
      float lift = 0.5 * CI_REFR, s = 0.0, graze = 0.0;
      for (int i = 0; i < CI_N(3); i++) {
        s = -mus * cos(lift) - sqrt(1.0 - mus * mus) * sin(lift);   // the sine of the bent ray's depression
        graze = s > 0.0 ? rc * sqrt(1.0 - s * s) - RG : rc - RG;
        lift = 0.5 * (lift + CI_REFR * exp(-max(graze, 0.0) / HR));
      }
      float w = smoothstep(-0.026, -0.05, mus), e = exp(-max(graze, 0.0) / HR);
      L = normalize(L + tan(lift * w) * normalize(up - mus * L));
      mus = dot(up, L);
      dim = 1.0 / (1.0 + w * CI_REFR / HR * e * rc * max(s, 0.0));
      air = 1.0 + w * (inversesqrt(1.0 - CI_REFR * sqrt(RG / (2.0 * PI * HR)) * e) - 1.0);
    }
    float mu = dot(d, L), th = acos(clamp(mu, -1.0, 1.0));
    if (raySphere(pc, L, RG).y >= 0.0) continue;
    vec3 ol = air * depthToTop(pc, L);
    // Light from below: the low clouds, lit by the same light, add to the
    // sea that the mean sky already holds. Forward scattering sends more of
    // it to an eye below the sheet.
    float below = 0.35 * clamp(1.4 * cloudAt(pc.xz) - 0.1, 0.0, 1.0) * max(mus, 0.0) / PI;
    for (int k = 0; k < 3; k++) {
      vec4 x = th - dev[k];
      vec4 halo = mix(exp(-x * x / 1.2e-3), exp(-max(x, 0.0) / 0.05), step(0.0, x));
      vec4 sun = exp(-(uBR[k] * ol.x + extM * uMA[k] * ol.y + uBO[k] * ol.z));
      B[k] += I * sun * wBelow * below;
      F[k] += I * dim * sun * (lk.x + lk.y * halo);
    }
  }
  // The sky's light (ciSky), the night's glow, and the light from below.
  for (int k = 0; k < 3; k++)
    H[k] = a * ((1.0 - CI_FWD) * (uSunI * msS[k] + uMoonI * msM[k] + uNight * pow(uWL[k], vec4(-3.0)) + (uAurora > 0.0 ? aurFrom(k, d) : vec4(0.0))) + B[k]);
  // Towards the sun the sheet sends far more light than the sky round it
  // (thirty to fifty times, ten degrees off), more than the screen can
  // show: on the screen its thick and thin parts would be one white glow.
  // A photograph through such a veil keeps them apart. The light scattered
  // forward rolls off smoothly towards some 2.2 times the screen's white
  // (after the exposure), so that the texture of the ice stays.
  float lum = ISUN * uExposure * (dot(uWG[0], F[0]) + dot(uWG[1], F[1]) + dot(uWG[2], F[2]));
  float roll = lum > 1e-4 ? CI_ROLL * (1.0 - exp(-lum / CI_ROLL)) / lum : 1.0;
  // The meter does not see that roll, which hangs on the exposure (a
  // brighter exposure would meter a darker sheet, and the first picture
  // would have to be drawn again until the two agree): it sees the light
  // rolled off towards CI_METER times the light of the sky at the sheet,
  // about where the screen rolls it off by day. HM is what main takes out
  // of the light it meters, with the sun's disc (G), for the difference.
  float sky = dot(uWG[0], uSunI * msS[0] + uMoonI * msM[0]) + dot(uWG[1], uSunI * msS[1] + uMoonI * msM[1])
            + dot(uWG[2], uSunI * msS[2] + uMoonI * msM[2]);
  float rel = (dot(uWG[0], F[0]) + dot(uWG[1], F[1]) + dot(uWG[2], F[2])) / max(CI_METER * sky, 1e-30);
  float rollM = rel > 1e-4 ? (1.0 - exp(-rel)) / rel : 1.0;
  for (int k = 0; k < 3; k++) {
    H[k] += roll * F[k];
    HM[k] = (roll - rollM) / (1.0 - METER_GLINT) * F[k];
  }
}
