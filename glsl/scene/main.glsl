// Star catalogue: a grid over the sphere (octahedral map), SLOTS stars per
// cell. Texel: direction (J2000 equatorial), colour index + brightness.
uniform sampler2D uStars;
uniform float uStarRows;  // grid that sets the star's width (the picture on High, the frame elsewhere)
uniform float uStarMoon;  // how far the moon sets what the eye sees of the stars: 0 without it (starMoonFor)
uniform vec2 uStarGap;    // stops from the exposure up to the ones the eye's stars are seen at: under a moon, at dusk (starGapFor)

// Only share light between close, opaque parts of a cloud. A clear ray
// has a negative distance. Keep the sky and thin edges out of the mean.
float nearCloudWeight(float distanceKm, float transmittance) {
  if (distanceKm <= 0.0) return 0.0;
  return (1.0 - smoothstep(0.12, 0.30, distanceKm)) * (1.0 - smoothstep(0.01, 0.20, transmittance));
}

void main() {
  shadowAxes();
  vec3 o, d;
  float tmax;
  bool ground;
  viewRay(1.0, 1.0, uJitter, o, d, tmax, ground);
  if (uLandOn > 1.0) {
    float t = surfaceEnd(1.0);
    if (t > 0.0) { tmax = t; ground = true; }
  }
  tAir = airIn(o, d, tmax);
#if Q_AIR_LUT
  if (lutHeightShare() > 0.0) {
    lutD = d;
    lutRay = lutRayOf(o, d, tAir);
  }
#endif

  float betaM = BETA_M * uHaze;
  float extM = betaM * MIE_EXT;

  // The clouds first. They enter the march through the air below as one
  // layer at distance tBar: it sends the light C and lets Tc through. The
  // high, thin cloud is a second layer: tHigh, H, Th. Both come from their
  // passes (uPasses).
  float Tc = 1.0, tBar = -1.0, Th = 1.0, tHigh = -1.0;
  // The sunlight on the clouds (lit, its depth through the air above, and
  // sOne + sMany): added once the thin cloud's shadow on them is known.
  bool cloudLit = false;
  vec3 cloudOl = vec3(0.0);
  float cloudSun = 0.0;
//[ middle clouds
  float cloudAmb = 0.0, midDown = 0.0;
//]
  vec4 C[3] = vec4[3](vec4(0.0), vec4(0.0), vec4(0.0));
  vec4 H[3] = vec4[3](vec4(0.0), vec4(0.0), vec4(0.0)), HM[3] = H;
  if (uCloud > 0.0) {
    ivec3 here = ivec3(gl_FragCoord.xy / Q_PASS, 1);
    uvec4 cl = texelFetch(uPasses, here, 0);
    Tc = texelFetch(uPassDepth, here, 0).r;
    tBar = uintBitsToFloat(cl.x);
    vec3 lowLight = uintBitsToFloat(cl.yzw);
    float nearWeight = nearCloudWeight(tBar, Tc);
    if (nearWeight > 0.0) {
      // At flight speed, the mean over frames loses the light of nearby
      // drops almost at once. Step two pixels to reach other light samples.
      // Keep this ray's own distance and transmission for the view beyond.
      ivec2 last = ivec2(ceil(uRes / Q_PASS)) - 1;
      vec3 sum = lowLight;
      // Each light already includes the opacity of its ray. Average per
      // unit of opacity, then apply this ray's opacity once.
      float opacity = 1.0 - Tc;
      float weight = opacity;
      for (int j = 0; j < 9; j++) {
        if (j == 4) continue;
        ivec2 offset = 2 * ivec2(j % 3 - 1, j / 3 - 1);
        ivec3 at = ivec3(clamp(here.xy + offset, ivec2(0), last), 1);
        vec4 sampleLight = uintBitsToFloat(texelFetch(uPasses, at, 0));
        float Tj = texelFetch(uPassDepth, at, 0).r;
        float w = nearCloudWeight(sampleLight.x, Tj);
        sum += w * sampleLight.yzw;
        weight += w * (1.0 - Tj);
      }
      lowLight = mix(lowLight, sum * (opacity / weight), nearWeight);
    }
    float sAmb = lowLight.y, sLean = lowLight.z;
//[ middle clouds
    cloudAmb = sAmb;
//]
    if (tBar > 0.0) {
      // The colours of the light there: sunlight through the air above,
      // and skylight (the multiple-scattering table is the mean sky).
      vec3 pc = o + d * tBar;
      float rc = length(pc);
      bool lit = uLightI > 0.0 && raySphere(pc, uLight, RG).y < 0.0;
      cloudOl = lit ? depthToTop(pc, uLight) : vec3(0.0);
      cloudLit = lit;
      cloudSun = lowLight.x;
      vec4 msS[3], msM[3], lhS[3], lvS[3];
      cloudSky(rc - RG, dot(pc, uSun) / rc, msS);
      cloudSky(rc - RG, dot(pc, uMoon) / rc, msM);
      msLean(rc - RG, dot(pc, uSun) / rc, lhS, lvS);
      float sh = clamp((rc - RG - CB) / (CT - CB), 0.0, 1.0) * 15.0 / 16.0 + 0.5 / 16.0;
      for (int k = 0; k < 3; k++) {
        vec4 unit = uSkyEnc * textureLod(uSkyLight, vec2(sh, (float(k) + 0.5) / 3.0), 0.0);
        // The sky's light on a face is the mean light plus twice its lean
        // along the face's normal (a first moment: msLean); the light from
        // above is in the table already, so only the lean towards the sun's
        // side is added here (sLean). A face turned away keeps at least a
        // quarter: there the sky above still lights it, where a first moment
        // would leave nothing of the red.
        vec4 sky = unit * max(2.0 * sAmb * msS[k] + 4.0 * sLean * lhS[k], 0.5 * sAmb * msS[k]);
        C[k] = uSunI * sky + SKY_UNIT * sAmb * (2.0 * uMoonI * msM[k] + 0.5 * uNight * pow(uWL[k], vec4(-3.0)));
        if (uAurora > 0.0) C[k] += SKY_UNIT * sAmb * 0.5 * aurFrom(k, d);
      }
    }
  }
  if (uCirrus > 0.0) {
    // (The pass's pixel whose ray fell nearest this one's: see CI_JIT.)
    ivec2 last = ivec2(ceil(uRes / Q_CI_PASS)) - 1;
    ivec3 here = ivec3(clamp(ivec2(floor((gl_FragCoord.xy + uJitter) / Q_CI_PASS - CI_JIT)), ivec2(0), last), 0);
    uvec4 ci = texelFetch(uPasses, here, 0);
    Th = texelFetch(uPassDepth, here, 0).r;
    tHigh = uintBitsToFloat(ci.x);
    if (tHigh >= 0.0) cirrusLight(o, d, extM, tHigh, ci.yzw, H, HM);
  }
//[ middle clouds
  // The middle clouds: a third layer, tMid, M, Tm (see MID_PASS).
  float Tm = 1.0, tMid = -1.0, midSun = 0.0, midWide = 0.0;
  bool midLit = false;
  vec3 midOl = vec3(0.0);
  vec4 M[3] = vec4[3](vec4(0.0), vec4(0.0), vec4(0.0));
  if (uMid.x > 0.0) {
    ivec3 here = ivec3(gl_FragCoord.xy / Q_PASS, 2);
    uvec4 mi = texelFetch(uPasses, here, 0);
    Tm = texelFetch(uPassDepth, here, 0).r;
    tMid = uintBitsToFloat(mi.x);
    vec2 midSA = vec2(uintBitsToFloat(mi.y), uintBitsToFloat(mi.z));
    midWide = uintBitsToFloat(mi.w);
    // Cloud within 2 km of the eye, by degrees from 0.8 km: the mean of the
    // pass over the pixel and the eight around it. In flight such cloud
    // passes what is behind it by pixels a frame, a soft rim over the sea or
    // the sky is two things that move apart, and the mean over the frames
    // can hold one of them at most (see the distance, below): there the
    // pass's grain, new each frame, showed as a stipple. The grain is spread
    // evenly over any three by three pixels (ign), so their mean takes most
    // of it; and cloud so near is soft by itself.
    if (max(uMid.z - uAlt, uAlt - uMid.z - uMid.w) < 2.0) {
      ivec2 last = ivec2(ceil(uRes / Q_PASS)) - 1;
      float wc = tMid > 0.0 ? 1.0 - Tm : 0.0, k = tMid > 0.0 ? 1.0 - smoothstep(0.8, 2.0, tMid) : 0.0;
      vec4 sum = vec4(Tm, midSA, wc);
      float ts = wc * tMid;
      for (int j = 0; j < 9; j++) {
        if (j == 4) continue;
        ivec3 at = ivec3(clamp(here.xy + ivec2(j % 3 - 1, j / 3 - 1), ivec2(0), last), 2);
        uvec4 mj = texelFetch(uPasses, at, 0);
        float Tj = texelFetch(uPassDepth, at, 0).r, tj = uintBitsToFloat(mj.x), wj = tj > 0.0 ? 1.0 - Tj : 0.0;
        sum += vec4(Tj, uintBitsToFloat(mj.y), uintBitsToFloat(mj.z), wj);
        ts += wj * tj;
        if (tj > 0.0) k = max(k, 1.0 - smoothstep(0.8, 2.0, tj));
      }
      if (k > 0.0) {
        sum /= 9.0;
        ts /= 9.0;
        float wt = mix(wc, sum.w, k);
        tMid = wt > 1e-5 ? mix(wc * tMid, ts, k) / wt : tMid;
        Tm = mix(Tm, sum.x, k);
        midSA = mix(midSA, sum.yz, k);
      }
    }
    if (tMid > 0.0) {
      vec3 pc = o + d * tMid;
      float rc = length(pc), sAmb = midSA.y;
      midLit = uLightI > 0.0 && raySphere(pc, uLight, RG).y < 0.0;
      midOl = midLit ? depthToTop(pc, uLight) : vec3(0.0);
      midSun = midSA.x;
      vec4 msS[3], msM[3];
      cloudSky(rc - RG, dot(pc, uSun) / rc, msS);
      cloudSky(rc - RG, dot(pc, uMoon) / rc, msM);
      for (int k = 0; k < 3; k++) {
        // (The sky's unit from its table's highest height, CT.)
        vec4 unit = uSkyEnc * textureLod(uSkyLight, vec2(15.5 / 16.0, (float(k) + 0.5) / 3.0), 0.0);
        M[k] = uSunI * unit * 2.0 * sAmb * msS[k] + SKY_UNIT * sAmb * (2.0 * uMoonI * msM[k] + 0.5 * uNight * pow(uWL[k], vec4(-3.0)));
        if (uAurora > 0.0) M[k] += SKY_UNIT * sAmb * 0.5 * aurFrom(k, d);
      }
    }
  }
//]
  float mu = dot(d, uSun);
  vec2 discs = vec2(1.0);
  if (uLandOn > 1.0 && textureSize(uSurface, 0).y > int(uRes.y)) {
    discs.x = uintBitsToFloat(texelFetch(uSurface, ivec2(0, int(uRes.y)), 0).r);
    discs.y = uintBitsToFloat(texelFetch(uSurface, ivec2(1, int(uRes.y)), 0).r);
  }
  // In a ridge's shadow the short path between the eye and the rock
  // scatters little of the forward peak. Leave the open sky above it lit.
  vec2 forward = ground && uLandOn > 1.0 && length(o + d*tmax) > RG + 0.001 ? discs : vec2(1.0);
  vec3 phaseSun = phases(mu, true);
  vec3 phaseMoon = phases(dot(d, uMoon), true);
  phaseSun.y += forward.x * sharpLobe(mu);
  phaseMoon.y += forward.y * sharpLobe(dot(d, uMoon));

  // What the clouds leave of the light of the sky in the low air.
  // The clouds shade the air below their tops (see cloudShadow). Light
  // scattered once by the air there is sampled more finely than the march
  // below: SHAFTS samples of the shadow over that part of the ray, ca to
  // cb, denser near the eye, at new places each frame. Each step of the
  // march takes the mean light of those that fall in it (weighed by the
  // air's scattering there), or reads the map once if none does.
  const int SHAFTS = Q_SHAFTS;
  float ca = 0.0, cb = -1.0;
//[ middle clouds
  if ((uCloud > 0.0 || uMid.x > 0.0) && uLightI > 0.0) {
    // (With middle clouds, the air below them.)
    float shTop = uMid.x > 0.0 ? uMid.z : CT;
    vec2 ct = eyeSphere(o, d, shTop);
    if (uAlt < shTop) cb = ct.y;
//| without
  if (uCloud > 0.0 && uLightI > 0.0) {
    vec2 ct = eyeSphere(o, d, CT);
    if (uAlt < CT) cb = ct.y;
//]
    else if (ct.x >= 0.0 && ct.x < 1e8) { ca = ct.x; cb = ct.y; }
    cb = min(cb, tmax);
  }
#if Q_GOLD
  float shaftJitter = fract(ign(gl_FragCoord.xy + 11.0) + 0.618034 * mod(uPass, 4096.0));
#else
  float shaftJitter = ign(gl_FragCoord.xy + 3.137 * uPass + 11.0);
#endif
  int shaft = 0;
  // The thin cloud is not in the map: its shadow on the clouds (dim), and
  // where the ray meets the sea, which dims the air near the sea and shades
  // the sea below; and its depth towards the sun, which dims the glare (see
  // there). The shadow is the depth between the point and the light, as
  // direct light feels it: ice scatters mostly forward, and that light
  // still arrives, so half of the depth counts; the width of the sun and
  // the light scattered forward blur the fibres' shadows into their mean.
  // One loop reads them all: each call of cirrusDepth is a copy of the
  // cirrus's code for the compiler, and Microsoft's (ANGLE on Direct3D 11)
  // took 13.7 s over the scene's program with three copies, 8 s with one.
  float ciCloud = 0.0, ciSea = 0.0;
//[ middle clouds
  float ciMid = 0.0;
//]
  // The lights that glare (see the glare, below): the sun and the moon,
  // each while the planet does not hide it from the eye. Their light
  // outside the air (of sunlight), and the depth of the thin cloud towards
  // each (ciGlare: x the sun's, y the moon's), read in the loop below.
  float gTop = uSunI * SUN_L * PI * SUN_R * SUN_R;
  // (The frame's first three pixels work out the sun's wherever they look:
  // they hand its light at the eye to the shader "dazzle", see the level.)
  bool post = gl_FragCoord.y < 1.0 && gl_FragCoord.x < 3.0;
  vec3 sunHere = vec3(0.0);
  bvec2 glares = bvec2(gTop > 0.0 && (post || dot(d, uSun) > 0.9) && raySphere(o, uSun, RG).y < 0.0,
                       uMoonTop > 0.0 && dot(d, uMoon) > 0.9 && raySphere(o, uMoon, RG).y < 0.0);
  bool glareCi = uCirrus > 0.0 && uAlt < CI_HI;
  vec2 ciGlare = vec2(0.0);
#if Q_CI_SHADE
//[ middle clouds
  for (int i = 0; i < CI_N(5); i++) {
    int gj = i == 2 ? 0 : i == 4 ? 1 : -1;   // towards the sun, the moon (the glare)
    bool want = i == 0 ? cloudLit && uCirrus > 0.0 : i == 1 ? uCirrus > 0.0 && uLightI > 0.0 && ground && Tc > 0.0 : i == 3 ? midLit && uCirrus > 0.0 : glareCi && (gj == 0 ? glares.x : glares.y);
//| without
  for (int i = 0; i < CI_N(4); i++) {
    int gj = i == 2 ? 0 : i == 3 ? 1 : -1;   // towards the sun, the moon (the glare)
    bool want = i == 0 ? cloudLit && uCirrus > 0.0 : i == 1 ? uCirrus > 0.0 && uLightI > 0.0 && ground && Tc > 0.0 : glareCi && (gj == 0 ? glares.x : glares.y);
//]
    if (!want) continue;
//[ middle clouds
    vec3 p = i == 0 ? o + d * tBar : i == 3 ? o + d * tMid : o + d * tmax;
//| without
    vec3 p = i == 0 ? o + d * tBar : o + d * tmax;
//]
    // (On the low clouds, from near where the ray crosses 1.1 km, not from
    // the mean place it met them: with the sun at 3 degrees a place 50 m
    // higher takes the shadow of cirrus 1 km farther off, and on a soft
    // deck, whose mean place jumps from pixel to pixel, the shadow's edge
    // stood in steps. The way along the ray is the height to go over the
    // ray's slope there, s, less where the ray is nearly level (s^2 +
    // 0.03^2 for s^2), and at most 10 km. Where the ray crossed 1.1 km, if
    // within 30 km, with the eye near the clouds' height the place jumped
    // from that crossing to the cloud across one row, and raced along the
    // ray over the rows where the ray grazes that height: a thin dark line
    // and flat bright slabs across the clouds a degree below the eye's
    // level.)
    if (i == 0) {
      // (From 1 to 1.4 km over that height, on a tower, the place moves less and less, and the ray counts as level
      // over a wider range of slopes, 0.03 and 0.15 for each km more: a tower's side 2 km over it took the cirrus's
      // shadow from 10 km behind it just over the eye's level and from 10 km before it just under, and a
      // razor-straight dark line crossed the tower there at dusk, with a pale cap above it. A tower's edge is hard:
      // its mean place does not jump.)
      // (Not on rays within some 3 to 9 degrees of level (s under 0.05 to 0.15): there the place a ray takes moves
      // little in height as it jumps along the ray, so it needs no move, and the move ran from 8 km behind the cloud
      // to 8 km before it over the few rows round the eye's level. A heap seen level from 1.66 km took the cirrus's
      // shadow from a streak of a different place on each row: a level band at the eye's height across it, and flat
      // dark slabs among the far heaps.)
      float s = dot(normalize(p), d), dh = length(p) - RG - CB - 0.5, lev = 0.03 + 0.15 * max(abs(dh) - 1.0, 0.0);
      p += d * smoothstep(0.05, 0.15, abs(s)) * (1.0 - smoothstep(1.0, 1.4, abs(dh))) * clamp(-s * dh / (s * s + lev * lev), -min(tBar, 10.0), 10.0);
    }
    float far = raySphere(p, uLight, RG + 0.5 * (CI_LO + CI_HI)).y;
    // (Towards a light that glares, where the ray from the eye crosses the
    // thin cloud's middle, or the eye's height inside it.)
    vec3 gd = gj == 0 ? uSun : uMoon;
    vec3 pc = gj >= 0 ? o + gd * raySphere(o, gd, RG + max(0.5 * (CI_LO + CI_HI), uAlt)).y : p + uLight * far;
    // (On the low clouds the cirrus's shadow is as soft as the sun's disc makes it, 0.0093 of the way to the cirrus:
    // 1.5 km with the sun 3 degrees high. There 50 m of a tower's height are 1 km of cirrus, and read over 0.5 km
    // each streak of the cirrus drew a dark level band across the tower.)
//[ middle clouds
    // (On the middle clouds, read over half as far as the pixel's light comes from about its mean place (midWide, at most
    // 8 km): where a near cell's rim lies over far cloud, the mean place runs from the one to the other over a few pixels,
    // and across the shadows of every streak between them: thin dark lines along the rims.)
    float depth = cirrusDepth(pc.xz + uDrift, gj >= 0 ? 0.3 : i == 0 ? max(0.5, 0.0093 * far) : i == 3 ? clamp(0.5 * midWide, 0.5, 8.0) : 0.5);
//| without
    float depth = cirrusDepth(pc.xz + uDrift, gj >= 0 ? 0.3 : i == 0 ? max(0.5, 0.0093 * far) : 0.5);
//]
    float shade = 0.5 * depth / max(dot(normalize(pc), uLight), 0.05);
    // (The glare's: the depth along the slant way through the layer, from
    // the eye's height inside it.)
    float slant = (CI_HI - max(uAlt, CI_LO)) / (CI_HI - CI_LO) / max(dot(normalize(pc), gd), 0.05);
    if (i == 0) ciCloud = shade;
    else if (i == 1) ciSea = shade;
    else if (gj == 0) ciGlare.x = depth * slant;
    else if (gj == 1) ciGlare.y = depth * slant;
//[ middle clouds
    else ciMid = shade;
//]
  }
#endif
//[ middle clouds
  if (midLit) {
    float dim = exp(-ciMid);
    for (int k = 0; k < 3; k++) M[k] += uLightI * midSun * dim * exp(-(uBR[k] * midOl.x + extM * uMA[k] * midOl.y + uBO[k] * midOl.z));
  }
  if (uMid.x > 0.0 && tBar > 0.0) {
    // The middle clouds shade the low ones: the sun's light by their depth
    // towards it, the sky's as a slab lets it through.
    vec3 pc = o + d * tBar;
    // The sun's light through places scattered within 150 m round it, anew each frame, as the sea's shadow is read:
    // the low cloud itself spreads the light as far; each the mean along the light's slanting way through the layer,
    // at four places drawn anew each frame by the golden ratio, which covers the way evenly within a few frames (midSlant;
    // the step of 4.71 pixels a frame repeats every five frames: the way's four places drew four thin bands).
    float jit = ign(gl_FragCoord.xy + 4.71 * uPass + 23.0), along = fract(ign2(gl_FragCoord.xy) + 0.618034 * mod(uPass, 4096.0)), midLitS = 0.0;
    for (int i = 0; i < 2 + int(min(uRes.x, 0.0)); i++) {
      float a = 6.2832 * jit + 2.39996 * float(i), ri = 0.15 * sqrt((float(i) + jit) / 2.0);
      midLitS += exp(-midLight(pc + ri * vec3(cos(a), 0.0, sin(a)), 0.5, 4, fract(along + 0.5 * float(i))));
    }
    // The sky and the layer's own light come from the whole sky above the cloud. A single column overhead,
    // even smoothed over a kilometre, drew the gaps between cells as blue patches with sharp edges on the deck.
    // Sample the sky by its cosine on the horizontal (u is the squared sine of the angle from the vertical),
    // out to three times the height over the cloud. Turn by the golden angle, the same way in every frame:
    // drawing the directions anew each time put a grain on the bases in flight.
    const int SKY_DIRS = 12;
    float over = max(uMid.z + 0.5 * uMid.w - heightAt(d * tBar), 0.3);
    float sky = 0.0, down = 0.0, slant = max(dot(normalize(pc), uLight), 0.06);
    for (int i = 0; i < SKY_DIRS + int(min(uRes.x, 0.0)); i++) {
      float u = 0.9 * (float(i) + 0.5) / float(SKY_DIRS), a = 2.39996 * float(i);
      float r = over * sqrt(u / (1.0 - u));
      float col = midColumns(pc + r * vec3(cos(a), 0.0, sin(a))).z;
      sky += 1.0 / (1.0 + COLUMN * col);
      down += max(midThrough(col, slant) - exp(-col / slant), 0.0);
    }
    sky /= float(SKY_DIRS);
    down /= float(SKY_DIRS);
    for (int k = 0; k < 3; k++) C[k] *= sky;
    ciCloud -= log(max(0.5 * midLitS, 1e-6));
    // (And what of the sun's light they scatter on downwards lights the low clouds as a sky does.)
    // (Half of it: the other half lights them from the sun's side, with the light that came straight through; see midLight.)
    midDown = 0.5 * cloudAmb * slant / PI * down;
  }
//]
  if (cloudLit) {
    float dim = exp(-ciCloud);   // the thin cloud above shades them
    for (int k = 0; k < 3; k++) C[k] += uLightI * cloudSun * dim * exp(-(uBR[k] * cloudOl.x + extM * uMA[k] * cloudOl.y + uBO[k] * cloudOl.z));
  }
//[ middle clouds
  if (cloudLit && midDown > 0.0) {
    for (int k = 0; k < 3; k++) C[k] += uLightI * midDown * exp(-(uBR[k] * cloudOl.x + extM * uMA[k] * cloudOl.y + uBO[k] * cloudOl.z));
  }
//]
  float ciShade = exp(-ciSea);
  // The map is the light's: in twilight the sun still lights the air
  // while the moon lights the clouds and the sea.
  bool sunLight = dot(uLight, uSun) > 0.999;

  // March along the view ray; samples are denser near the eye. An extra
  // sample ends at each layer, the nearer one first.
  vec3 od = vec3(0.0);
  vec4 L[3], G[3];
  L[0] = vec4(0.0); L[1] = vec4(0.0); L[2] = vec4(0.0);
  G[0] = vec4(0.0); G[1] = vec4(0.0); G[2] = vec4(0.0);
  vec4 Tv[3];
  // vis: what gets through the layers so far; visX, the same for what is
  // wide (the air, the sea, the clouds), which the thin cloud's diffraction
  // lets through by CI_FWD of what it takes.
  float prev = 0.0, vis = 1.0, visX = 1.0;
  // The mist under a low deck (see mistFor), from tMist on: grey, so what
  // lies beyond a piece of it is dimmed through vis and visX.
  float tMist = mistFor(o, d, tmax);
  bool cloudsFirst = tHigh < 0.0 || (tBar > 0.0 && tBar <= tHigh);
  float tSecond = cloudsFirst ? tHigh : tBar;
  float tLayer = cloudsFirst ? tBar : tHigh;         // the next layer; negative: none
  if (tLayer < 0.0) tLayer = 1e9;
  int layer = 0;
//[ middle clouds
  // The layers in order, nearest first: which (0: the low clouds, 1: the
  // thin cloud, 2: the middle clouds) and how far (1e9: none).
    vec3 tOrd = vec3(tLayer, tSecond > 0.0 ? tSecond : 1e9, 1e9);
  ivec3 iOrd = ivec3(cloudsFirst ? 0 : 1, cloudsFirst ? 1 : 0, 2);
  if (tMid > 0.0) {
    if (tMid < tOrd.x) {
      tOrd = vec3(tMid, tOrd.xy);
      iOrd = ivec3(2, iOrd.xy);
    } else if (tMid < tOrd.y) {
      tOrd = vec3(tOrd.x, tMid, tOrd.y);
      iOrd = ivec3(iOrd.x, 2, iOrd.y);
    } else tOrd.z = tMid;
    tLayer = tOrd.x;
  }
//]
#if Q_AIR_LUT
  // The air from the table (see airSlice and lutZ). The segments between
  // the eye, the layers and the end: the light of each is the table's at
  // its end less at its start, seen through the layers before it, as the
  // march adds it.
  {
    vec2 uv = lutUV(d, vec3(0.0, 1.0, 0.0), uAlt), sh = forward * vec2(sharpLobe(mu), sharpLobe(dot(d, uMoon)));
    vec4 La[3], Lb[3];
    vec4 Sc[3], Sd[3];
    vec3 odb, odx;
    La[0] = vec4(0.0); La[1] = vec4(0.0); La[2] = vec4(0.0);
    // (Each piece reads the light's map at a place of its own across the
    // light, over lightSpread: see acrossLight.)
    float acrossJit = fract(ign2(gl_FragCoord.xy + 23.0) + 0.618034 * mod(uPass, 4096.0));
    // The table has the clouds' shadows only by their mean: the air between
    // the eye and a cloud towards the sun, which lies in that cloud's shadow,
    // shone there with the sun's glow, and the cloud looked thin enough to see
    // the sun through; and the shafts of shadow on the air over the sea were
    // gone. So the part of each segment below the tops, [ca, cb], is cut
    // into Q_LUT_SHADE pieces (shorter near the eye, as the march's steps),
    // and each takes the shadow at a place in it (new each frame, as the
    // march's SHAFTS) over the mean the table took there. (One shadow, the
    // mean of its places, over the whole part: at sunset the shafts of light
    // and shadow under the clouds towards the sun faded to a haze. With one
    // place, the mean at rest kept the jitter's pattern over the far air.) The shadows take only
    // the light scattered once there, from the light the map is of (the
    // moon's, where it lights the clouds while the sun still lights the air),
    // not the sky's, scattered many times: the table keeps that light apart,
    // for each wavelength. (With a share fixed at 0.65, the low air at sunset, lit
    // almost only by the sky, went dark under the clouds' long shadows; with
    // one share for all wavelengths, the shadows took too little of the red
    // light scattered once and too much of the sky's blue, and the horizon
    // under an overcast towards a low sun turned yellow.)
    // (Without low clouds, the part below 2 km, for the thin cloud's shade.)
    float sa0 = ca, sb0 = cb;
    if (sb0 <= sa0 && ciShade < 1.0) {
      vec2 lo2 = eyeSphere(o, d, 2.0);
      if (uAlt < 2.0) { sa0 = 0.0; sb0 = lo2.y; }
      else if (lo2.x >= 0.0 && lo2.x < 1e8) { sa0 = lo2.x; sb0 = lo2.y; }
      sb0 = min(sb0, tmax);
    }
    bool shade = sb0 > sa0;
    float tA = 0.0;
    // A single interval from the deck to the horizon gives the mist
    // the colour of the far end, in particular the bright ring of the
    // low sun. Split the first stretch in the mist more finely, even
    // where no layer cuts the ray. The table gives the light to each cut.
    const int MIST_CUTS = 5;
    int cuts = 0;
    float cut = mistOf.x > 0.0 ? tMist + 1.5 : 1e9;
//[ middle clouds
    for (int s = 0; s < LONG_N(4 + MIST_CUTS); s++) {
      bool atLayer = layer < 3 && tLayer < tmax;
//| without
    for (int s = 0; s < LONG_N(3 + MIST_CUTS); s++) {
      bool atLayer = layer < 2 && tLayer < tmax;
//]
      float tEnd = atLayer ? tLayer : tmax;
      bool atCut = cuts < MIST_CUTS && cut < tEnd;
      if (atCut) tEnd = cut;
      // (The ray's end from its own slice: mixed from the slices of distance
      // on either side, a ray that met the sea between them lost the light
      // of the dense air near its end.)
      bool raised = uLandOn > 1.0 && ground && length(o + d * tEnd) > RG + 0.001;
      vec2 zf = atLayer || atCut || raised ? lutZ(tEnd) : vec2(LUT_END, 1.0);
      airSlice(uv, zf.x, zf.y, false, sh, Lb, odb);
      // The mist of this piece: its own light, through the air before it
      // (that up to where it starts), and what it leaves of the air's (the
      // mean over the part of the way that lies in it).
      vec4 mist = mistStep(d, max(tA, tMist), tEnd);
      float left = exp(-mist.z), before = clamp((tMist - tA) / max(tEnd - tA, 1e-4), 0.0, 1.0);
      vec4 airX[3];
      for (int k = 0; k < 3; k++) {
        airX[k] = vec4(visX);
        if (mist.z > 0.0) {
          vec4 oa = uBR[k] * od.x + extM * uMA[k] * od.y + uBO[k] * od.z, ob = uBR[k] * odb.x + extM * uMA[k] * odb.y + uBO[k] * odb.z;
          vec4 thick = max((1.0 - before) * (ob - oa), vec4(0.0));
          airX[k] *= mix(mistShare(thick, vec4(mist.w)), vec4(1.0), before);
          vec4 escape = mistShare(vec4(mist.z), thick);
          L[k] += visX * exp(-mix(oa, ob, before)) * escape * (mist.x * mistJ[k] + mist.y * mistK[k]);
        }
      }
      for (int k = 0; k < 3; k++) L[k] += airX[k] * max(Lb[k] - La[k], 0.0);
      float a = max(tA, sa0), b = min(tEnd, sb0);
      if (shade && b > a) {
        // (The light scattered once in each piece: the table's at its end
        // less at its start; at the ray's end, from its own slice.)
        zf = lutZ(a);
        airSlice(uv, zf.x, zf.y, true, sh, Sc, odx);
        // Where mist already splits the way to the horizon, share
        // the reads of the shadow between the shorter intervals.
        // A ray that reaches its cloud before the first cut, and
        // every dry ray, keep all the reads.
        int pieces = atCut || cuts > 0 ? max(2, Q_LUT_SHADE / 4) : Q_LUT_SHADE;
        for (int m = 0; m < pieces; m++) {
          float f = (float(m) + shaftJitter) / float(pieces), ts = a + (b - a) * f * f;
          float h = length(o + d * ts) - RG;
          // (The thin cloud's shade on the low air too, as the march takes it.)
//[ middle clouds
          float lit = mix(1.0, exp(-cloudShadow(o + d * ts, acrossLight(o + d * ts, (float(m) + acrossJit) / float(pieces), 6.2832 * acrossJit + 2.39996 * float(m))) - midLight(o + d * ts, MID_AIR, 1, 0.5)) * mix(1.0, ciShade, 1.0 - smoothstep(0.6, 2.0, h)), uLightShare);
//| without
          float lit = mix(1.0, exp(-cloudShadow(o + d * ts, acrossLight(o + d * ts, (float(m) + acrossJit) / float(pieces), 6.2832 * acrossJit + 2.39996 * float(m)))) * mix(1.0, ciShade, 1.0 - smoothstep(0.6, 2.0, h)), uLightShare);
//]
          float mean = shadeMean(o + d * ts, h);
          // (Through the mist before it: weighed as the whole piece, the sunlit air far beyond a deck's edge shone at the horizon.
          // What the table's light had of the piece, airX, goes in full: else the sun's glow came through a closed deck.)
          float seen = visX * exp(-mist.w * clamp((ts - max(tA, tMist)) / max(tEnd - max(tA, tMist), 1e-4), 0.0, 1.0));
          f = float(m + 1) / float(pieces);
          zf = m + 1 == pieces && b >= tEnd && !atLayer && !atCut && !raised ? vec2(LUT_END, 1.0) : lutZ(a + (b - a) * f * f);
          airSlice(uv, zf.x, zf.y, true, sh, Sd, odx);
          for (int k = 0; k < 3; k++) L[k] += (mist.z > 0.0 ? seen * lit / mean - airX[k] : vec4(visX * (lit / mean - 1.0))) * max(Sd[k] - Sc[k], 0.0);
          Sc = Sd;
        }
      }
      tA = tEnd;
      od = odb;
      vis *= left;
      visX *= left;
      if (atCut) {
        if (visX < 1e-6) break;
        La = Lb;
        cuts++;
        cut = tMist + (cut - tMist) * 3.0;
        continue;
      }
      if (!atLayer) break;
//[ middle clouds
      int which = layer == 0 ? iOrd.x : layer == 1 ? iOrd.y : iOrd.z;
      for (int k = 0; k < 3; k++) {
        vec4 to = visX * exp(-(uBR[k] * od.x + extM * uMA[k] * od.y + uBO[k] * od.z));
        L[k] += to * (which == 0 ? C[k] : which == 1 ? H[k] : M[k]);
        if (which == 1) G[k] += to * HM[k];
      }
      vis *= which == 0 ? Tc : which == 1 ? Th : Tm;
      visX *= which == 0 ? Tc : which == 1 ? Th + CI_FWD * (1.0 - Th) : Tm;
      layer++;
      tLayer = layer == 1 ? tOrd.y : layer == 2 ? tOrd.z : 1e9;
      if (vis <= 0.0) break;
//| without
      bool isClouds = (layer == 0) == cloudsFirst;
      for (int k = 0; k < 3; k++) {
        vec4 to = visX * exp(-(uBR[k] * od.x + extM * uMA[k] * od.y + uBO[k] * od.z));
        L[k] += to * (isClouds ? C[k] : H[k]);
        if (!isClouds) G[k] += to * HM[k];
      }
      vis *= isClouds ? Tc : Th;
      visX *= isClouds ? Tc : Th + CI_FWD * (1.0 - Th);
      layer++;
      tLayer = layer == 1 && tSecond > 0.0 ? tSecond : 1e9;
      if (vis <= 0.0) break;
//]
      La = Lb;
    }
  }
#else
  // Without the planet's shadow on the ray, NV samples from the eye to the
  // end. With it, NV up to the shadow, NSHADE in it and NFAR beyond, each
  // run denser at its start; a run of no length is skipped.
  // From above the air, from where the ray enters it (tAir).
  float sa = tmax, sb = tmax;
  int n = NV, j = 0;
  prev = tAir;
  if (uSunI > 0.0 && shadowSpan(o, d, tmax, uSun, sa, sb)) {
    if (sb <= tAir) { sa = tmax; sb = tmax; }
    else {
      sa = max(sa, tAir);
      n = sb < tmax ? NV + NSHADE + NFAR : NV + NSHADE;
      if (sa <= tAir) j = NV;
    }
  }
  for (int i = 0; i < LONG_N(NV + NSHADE + NFAR + 2); i++) {
    if (j >= n) break;
    float t1;
    if (j < NV) {
      float f = (float(j) + 1.0) / float(NV);
      t1 = tAir + (sa - tAir) * f * f;
      if (uAlt > ORBIT_KM.x) t1 = tAir + (sa - tAir) * airRun(f, o, d, tAir, sa);
    } else if (j < NV + NSHADE) {
      float f = (float(j - NV) + 1.0) / float(NSHADE);
      t1 = sa + (sb - sa) * f * f;
      if (uAlt > ORBIT_KM.x) t1 = sa + (sb - sa) * airRun(f, o, d, sa, sb);
    } else {
      float f = (float(j - NV - NSHADE) + 1.0) / float(NFAR);
      t1 = sb + (tmax - sb) * f * f;
      if (uAlt > ORBIT_KM.x) t1 = sb + (tmax - sb) * airRun(f, o, d, sb, tmax);
    }
    bool atLayer = tLayer < t1;
    if (atLayer) t1 = tLayer; else j++;
    float dt = t1 - prev;
    vec3 p = o + d * (prev + 0.5 * dt);
    prev = t1;
    float r = length(p);
    float h = max(r - RG, 0.0);
    vec4 dens = densities(h) * vec4(dt, dt, dt, 1.0);
    od += 0.5 * dens.xyz;
    float scM = betaM * dens.y;
    // The mist of this step (see the table's way): the air's light in it counts by the mean of what gets through.
    vec4 mist = mistStep(d, max(prev - dt, tMist), prev);
    float seen = visX * (mist.z > 1e-4 ? (1.0 - exp(-mist.z)) / mist.z : 1.0);
    for (int k = 0; k < 3; k++) {
      Tv[k] = exp(-(uBR[k] * od.x + extM * uMA[k] * od.y + uBO[k] * od.z));
    }
    float direct = 1.0;
    if (prev - dt < cb && prev > ca) {
      float lit = 0.0, sum = 0.0;
      for (int m = shaft; m < SHAFTS; m++) {
        float f = (float(m) + shaftJitter) / float(SHAFTS);
        float ts = ca + (cb - ca) * f * f;
        if (ts >= prev) break;
        shaft++;
        if (ts < prev - dt) continue;
        vec3 ps = o + d * ts;
        vec3 w = density(length(ps) - RG);
        float wt = uBR[1].z * w.x + betaM * w.y;
//[ middle clouds
        lit += wt * exp(-cloudShadow(ps) - midLight(ps, MID_AIR, 1, 0.5));
//| without
        lit += wt * exp(-cloudShadow(ps));
//]
        sum += wt;
      }
//[ middle clouds
      direct = sum > 0.0 ? lit / sum : exp(-cloudShadow(p) - midLight(p, MID_AIR, 1, 0.5));
//| without
      direct = sum > 0.0 ? lit / sum : exp(-cloudShadow(p));
//]
    }
    // Under a deck the light of the sky reaches the low air only through
    // the deck: else the air under it, a hundred km of it towards the
    // horizon, glowed as a thin pale blue band.
    float low = 1.0 - smoothstep(0.6, 2.0, h);
    vec2 sky = airSky(p.xz, low);
//[ middle clouds
    sky.x *= midUnder(h);
//]
    direct *= mix(1.0, ciShade, low);
    direct = mix(1.0, direct, uLightShare);          // the clouds' shadows come and go with their light
//[ middle clouds
    airDeck = sunLight ? midDeck(h, dot(p, uSun) / r, p.xz) : 0.0;
//]
    if (uSunI > 0.0) addLight(p, r, h, od, dens, scM, extM, uSun, uSunI * seen, sunLight ? direct : 1.0, sky, phaseSun, d, Tv, L);
//[ middle clouds
    airDeck = sunLight ? 0.0 : midDeck(h, dot(p, uMoon) / r, p.xz);
//]
    if (uMoonI > 0.0) addLight(p, r, h, od, dens, scM, extM, uMoon, uMoonI * seen, sunLight ? 1.0 : direct, sky, phaseMoon, d, Tv, L);
//[ middle clouds
    airDeck = 0.0;
//]
    od += 0.5 * dens.xyz;
    if (mist.z > 0.0) {
      float left = exp(-mist.z);
      // (Through the air to where the step starts, as on the table's way: a step to the sky is 8 km long, and through
      // half of it the mist came out brown over the horizon.)
      for (int k = 0; k < 3; k++) L[k] += visX * (mist.x * mistJ[k] + mist.y * mistK[k]) * Tv[k] * exp(0.5 * (uBR[k] * dens.x + extM * uMA[k] * dens.y + uBO[k] * dens.z));
      vis *= left;
      visX *= left;
    }
    if (atLayer) {
//[ middle clouds
      int which = layer == 0 ? iOrd.x : layer == 1 ? iOrd.y : iOrd.z;
      for (int k = 0; k < 3; k++) {
        vec4 to = visX * exp(-(uBR[k] * od.x + extM * uMA[k] * od.y + uBO[k] * od.z));
        L[k] += to * (which == 0 ? C[k] : which == 1 ? H[k] : M[k]);
        if (which == 1) G[k] += to * HM[k];
      }
      vis *= which == 0 ? Tc : which == 1 ? Th : Tm;
      visX *= which == 0 ? Tc : which == 1 ? Th + CI_FWD * (1.0 - Th) : Tm;
      layer++;
      tLayer = layer == 1 ? tOrd.y : layer == 2 ? tOrd.z : 1e9;
      if (vis <= 0.0) break;
//| without
      bool isClouds = (layer == 0) == cloudsFirst;
      for (int k = 0; k < 3; k++) {
        vec4 to = visX * exp(-(uBR[k] * od.x + extM * uMA[k] * od.y + uBO[k] * od.z));
        L[k] += to * (isClouds ? C[k] : H[k]);
        if (!isClouds) G[k] += to * HM[k];
      }
      vis *= isClouds ? Tc : Th;
      visX *= isClouds ? Tc : Th + CI_FWD * (1.0 - Th);
      layer++;
      tLayer = layer == 1 && tSecond > 0.0 ? tSecond : 1e9;
      if (vis <= 0.0) break;
//]
    }
  }
#endif

  float starL = 0.0;                                 // the stars' light in L[1] (below)
  vec4 starRGBS = vec4(0.0);                         // the stars' light as linear sRGB and as the rods see it (below)
  // The airglow's layer seen aslant: up to ORBIT_KM.x as tuned from below
  // (the van Rhijn factor of a layer whose 3.2 at the horizon takes in the
  // air's loss there), then its depth along the ray (airglowDepth): from
  // above the layer it lies along the limb, and the sky over it is black.
  // There the part of the layer before the ray's lowest point (glowNear)
  // lies in front of the air and of the clouds, and keeps all its light:
  // taken out with the rest, the rays that graze the limb low, through air
  // of great depth, lost it, a dark line between the line and the planet.
  // (Added after the rest, whatever lies behind: added with the light from
  // space, it was lost where a deck along the limb hid that, a darker line
  // under the airglow's and a step at each cloud's edge.)
  float orbit = orbitShare(), glowNear = ground || orbit <= 0.0 ? 0.0 : orbit * airglowDepth(o, d, max(-dot(o, d), 0.0));
  if (vis <= 0.0) {
    // Behind a thick cloud.
  } else if (ground) {
    // The shadow on the sea: the clouds' (the map, softened) and the thin cloud's.
    vec3 pg = o + d * tmax;
    float seaJit = ign(gl_FragCoord.xy + 7.31 * uPass + 3.0);
    float low = uLightI > 0.0 ? uLightShare * seaShadow(pg, seaJit) : 0.0;
//[ middle clouds
    float over = uLightI > 0.0 ? uLightShare * (midShadow(pg, 4, fract(ign2(gl_FragCoord.xy + 41.0) + 0.618034 * mod(uPass, 4096.0))) + ciSea) : 0.0;
//| without
    float over = uLightI > 0.0 ? uLightShare * ciSea : 0.0;
//]
    // The light that comes down onto the water there, of what open water
    // gets: the light's own (straight through the low clouds, and what they
    // let down diffusely) and the sky's, dimmed under the clouds as in the
    // air below them (under); both through the sheets above, the middle
    // clouds and the thin cloud, as slabs where the ray meets the sea.
    vec2 down = vec2(uLightI > 0.0 ? exp(-low) + seaThrough(pg, seaJit) : 1.0, underAt(pg.xz)) / (1.0 + 0.1 * over);
    // Land where the map has it: the sea's light by what is not land.
    // (Water of the map's own colour: its body, seaBody, for addSea.)
    vec4 A[3];
    seaBody = SEA;
    float direct = 0.0;
    float land = uLandOn > 0.0 ? materialRead(A, seaBody, direct) : 0.0;
    // The sea's light is made apart (Ls, Gs) and added by its share. (Made
    // in L and mixed back with a copy of L from before, it was not: on
    // ANGLE over Mesa's Direct3D 12 the copy read as L after addSea, so a
    // coast had all of the sea's light and the land's over it: a pale line.)
    if (land < 1.0) {
      vec4 Ls[3], Gs[3];
      for (int k = 0; k < 3; k++) { Ls[k] = vec4(0.0); Gs[k] = vec4(0.0); }
      addSea(pg, d, tmax, od, betaM, extM, visX, low + over, down, Ls, Gs);
      for (int k = 0; k < 3; k++) {
        L[k] += (1.0 - land) * Ls[k];
        G[k] += (1.0 - land) * Gs[k];
      }
    }
    if (land > 0.0) addLand(pg, d, od, extM, visX, down, land, A, direct, L);
  } else {
    // Beyond the atmosphere: the sun, the moon, airglow, the Milky Way,
    // the zodiacal light and stars, all dimmed and reddened by the air.
    float pix = 2.0 * uTan / uRes.y;
    // Sun disc (angular radius 0.267 degrees).
    float sun = mu > 0.0 ? SUN_L * smoothstep(-(SUN_R + 0.00035), -(SUN_R - 0.00035), -length(cross(d, uSun))) : 0.0;
    vec3 c = d * uSky;                               // equatorial direction (J2000)
    // Every light here is drawn with its own brightness at every hour, and
    // only the air hides it: it is dimmed on its way to the eye (tk, tg),
    // and the light the air scatters towards the eye (L, so far) lies over
    // it. The exposure and the tone curve then decide what shows. A star by
    // day is lost under the bright sky, not switched off, and the stars and
    // the Milky Way come out by themselves as the twilight fades.
    // (The airglow's layer: see glowNear above.)
    float vanRhijn = mix(1.0 / sqrt(1.0 - 0.90 * (1.0 - d.y * d.y)), airglowDepth(o, d, 1e9), orbit) - glowNear;
    // Airglow and the Milky Way, relative to the airglow. The zodiacal light
    // (zodiacal), of the sun's colour: its floor and the gegenschein, and its
    // cone as drawn, of the fit's brightness along the ecliptic and the
    // band's shape across it. The Milky Way and the cone are drawn as the
    // dark-adapted eye sees them (glowSeen), at every hour: by their own
    // brightness together, EYE_GAIN times their light where they are faint,
    // less where they are bright. One factor for both keeps their ratio.
    float mw = milkyWay(c);
    vec4 z = zodiacal(dot(d, uSun), dot(c, uEcliptic));
    vec2 seen = glowSeen(uNight / S10 * mw + z.z * z.w);
    vec4 tk[3];
    vec4 tg[3];                                      // ...for the airglow and the zodiacal light's floor...
    vec4 tz[3];                                      // ...and for the Milky Way and the cone (below)
    for (int k = 0; k < 3; k++) {
      vec4 depth = uBR[k] * od.x + extM * uMA[k] * od.y + uBO[k] * od.z;
      tk[k] = vis * exp(-depth);
      // The air dims the airglow, the Milky Way and the zodiacal light, but
      // scatters much of that light back towards the eye: the airglow and
      // the zodiacal light's floor, all over the sky, bear half the loss, a
      // brighter glow more of it (glowSeen).
      tg[k] = vis * exp(-0.5 * depth);
      tz[k] = vis * exp(-seen.y * depth);
    }
    // The eye that looks at a bright body's disc adapts to it: its disc is
    // shown at most about DISC_SEEN, a few times the screen's white, in the
    // mean over the disc (discSeen). The body's mean light at the eye, B, is
    // its light outside the air over its disc's solid angle, times the air's
    // transmission. Within a disc the ratios stay as they are: a crescent
    // runs into white and the earthshine beside it, some thousand times
    // fainter, comes out a grey disc, where at the night's exposure it was
    // near white. The sun's disc is so far over white by day that it stays
    // white; a body far under DISC_SEEN (the dim red sun on the horizon, the
    // day moon) is as it was. The glare over the disc and round it follows
    // in part (see the glare, below).
    float tY = lightY(tk);
    sun *= discSeen(uExposure * tY * SUN_L);
    vec2 moon = moonPixel(d, pix, tY, L);
    float free = 1.0 - moon.y;                       // the moon hides what lies behind it
    // The glow of the night sky (and the zodiacal light) is wide: thin
    // cloud scatters it on forward and lets it through by CI_FWD of what
    // it takes, as it does the air behind it (visX), and adds the rest as
    // its own light (H); taken out whole, dense ice stood as dark streaks
    // across the moonlit sky.
    float vg = visX / max(vis, 1e-6);
    // The glows at the eye: the airglow and the zodiacal light's floor
    // (wide), and the Milky Way and the cone as drawn (own).
    vec4 wide[3], own[3];
    for (int k = 0; k < 3; k++) {
      vec4 blue = pow(uWL[k], vec4(-3.0));
      wide[k] = vg * free * tg[k] * (uNight * vanRhijn * blue + S10 * z.y);
      own[k] = vg * free * seen.x * tz[k] * (uNight * mw * blue + S10 * z.z * z.w);
    }
    // What the eye sees of the stars is set by the light round each: the
    // sky behind it (the air's light so far and the glows, as drawn) and
    // the moon's glare in the eye, and under a moon by the eye's adaptation
    // to the moonlit world. The faintest star seen, mLim, is Crumey's (2014)
    // for that background, less STAR_LOSS under a moon. Where the eye's
    // limit sets a star, it is shown as a star of the moonless night's scale
    // that much fainter (shift), at a night's exposure (uStarGap stops up),
    // and fades out over its last STAR_FADE magnitudes. How far it applies:
    // - under a moon, by uStarMoon (see starMoonFor), at the moonless
    //   night's exposure from cruise (uStarGap.x); the Milky Way and the
    //   zodiacal cone go with it;
    // - at dusk, by the air's light round the star (dusk: the rods' range,
    //   all of it under MESOPIC.x, none from MESOPIC.y, a smoothstep in its
    //   log, as for the rods' share below), at the night eye's exposure
    //   (NIGHT_OPEN, uStarGap.y), where that shows the star brighter than
    //   the exposure does. Both lifts in uStarGap follow the adaptation
    //   of the whole view (starGapFor). In nautical twilight the exposure
    //   shows a dark sky. Stars by their light alone came out 1.5
    //   to 2.5 magnitudes short of Crumey's limit for the sky drawn; the
    //   eye, adapted to the dusk, sees them. As the night falls the exposure
    //   rises past it and takes over, so a star only brightens; at night
    //   and by day the stars are as the exposure shows them. (The dusk's
    //   share faded out by the night's light instead dimmed the stars by a
    //   third for a while in that hand-over.)
    float mLim, dusk, shift, ext;
    {
      vec4 bg[3];
      for (int k = 0; k < 3; k++) bg[k] = L[k] + wide[k] + uNight * glowNear * pow(uWL[k], vec4(-3.0));
      float air = CD * max(lightY(bg), 0.0);
      for (int k = 0; k < 3; k++) bg[k] += own[k];
      float tm = max(degrees(acos(clamp(dot(d, uMoon), -1.0, 1.0))), 1.0);
      float cd = CD * max(lightY(bg), 0.0) + uMoonLux * glareShape(tm * tm) * smoothstep(-MOON_VEIL.x, -MOON_VEIL.y, -tm);
      float sb = -2.5 * log(max(cd, 1e-9) / 1.08e5) / log(10.0);      // mag per square arcsecond
      mLim = max(max(0.27 * sb + 0.8, 0.383 * sb - 1.44), 0.426 * sb - 2.365) - 0.753 - STAR_LOSS * uStarMoon;
      dusk = 1.0 - smoothstep(log(MESOPIC.x), log(MESOPIC.y), log(max(air, 1e-12)));
      shift = max(6.5 - mLim, 0.0);
      ext = exp2(uStarMoon * uStarGap.x) * exp(-0.921 * uStarMoon * shift);
    }
    vec4 st[3];
    for (int k = 0; k < 3; k++) st[k] = vec4(0.0);
    // On High the picture can hold a narrower spot than one frame
    // can show. Use its grid for the width and gain. The projection
    // and the distance to the sample below still use frame pixels.
    // A reference pixel spans one row in 900. On a coarser grid
    // the core first falls with spot, then
    // (720 to 450 rows) we blend into a narrower, brighter spot so
    // that faint stars still stand out through the night's tone curve.
    // Only those near the limit need the extra gain at very low
    // resolution. The brightest stars already show too much light.
    float pitch = 2.0 * uTan / uStarRows;
    float ref = 2.0 * uTan / STAR_ROWS, unit = max(ref, pitch), spot = ref / unit;
    float coarse = 1.0 - smoothstep(0.5, 0.8, spot);
    // The correction for where a star falls between the rays (below)
    // evens out its light and so takes down its highest peaks. A frame
    // of 153 rows or fewer (a window some 300 high at `low`) needs those
    // for its faint stars to show at all: none there, all of it from
    // about 203 rows.
    float roundness = coarse * smoothstep(0.17, 0.225, spot);
    float correction = 0.8 * roundness;
    float gain = mix(spot, 1.0, coarse);
    float faint = 1.0 + 0.1 * (1.0 - smoothstep(0.2, 0.4, spot));
    float strong = mix(0.6, 1.0, spot);
    float narrow = mix(1.0, pow(spot, 0.4), coarse);
    // A circular spot on the sky stretches near the edges of the view.
    // From 720 to 1035 rows blend into a round core in screen pixels.
    float fine = smoothstep(0.8, 1.15, ref / pitch);
    ivec2 cell = starCell(c);
    for (int s = 0; s < SLOTS; s++) {
      vec4 t = texelFetch(uStars, ivec2(cell.x * SLOTS + s, cell.y), 0);
      if (t.w < 0.0) break;
      float lf = fract(t.w) * LN_FLUX_MAX;           // log of the brightness
      // Of its light: the moon's law (1 where uStarMoon is 0), or the dusk's
      // where that is more (as far as the moon does not set the eye); the
      // spot's size goes with the one shown.
      float seen = smoothstep(0.0, STAR_FADE, mLim - (6.5 - lf / STAR_LN_MAG));
      float byMoon = exp2(uStarMoon * uStarGap.x) * exp(-STAR_LN_MAG * uStarMoon * shift) * mix(1.0, seen, uStarMoon);
      float byDusk = (1.0 - uStarMoon) * exp2(dusk * uStarGap.y) * exp(-STAR_LN_MAG * dusk * shift) * mix(1.0, seen, dusk);
      float which = smoothstep(-0.1, 0.1, log(max(byDusk, 1e-30) / max(byMoon, 1e-30)));
      float lfR = lf - STAR_LN_MAG * mix(uStarMoon, dusk, which) * shift;
      float amp = max(byMoon, byDusk) * exp(lf - lfR);
      lf = lfR;
      float bright = smoothstep(1.5 * STAR_LN_MAG, 3.5 * STAR_LN_MAG, lf);
      float core = gain * mix(1.0, mix(faint, strong, bright), coarse);
      float rad = narrow * unit * (0.7 + 0.04 * lf);           // a point; the brightest a touch wider
      vec3 e = c - t.xyz;
      float w = core * exp(lf - dot(e, e) / (rad * rad));
      vec3 sl = uSky * t.xyz;                        // the star in local axes
      float ahead = dot(sl, uCam[2]);
      // Both corrections use the distance from this sample to the star
      // on the screen. Their ranges do not overlap. On a coarse grid the
      // gain is at most 4^0.4 / 0.2, so a weight below .00009 cannot pass
      // the .001 cut. The fine grid has a smaller gain.
      if ((fine > 0.0 || correction > 0.0) && w > 0.00009 && ahead > 0.0) {
        vec2 slope = vec2(dot(sl, uCam[0]), dot(sl, uCam[1])) / ahead;
        vec2 delta = gl_FragCoord.xy + uJitter - 0.5 * uRes - slope / pix;
        if (fine > 0.0) {
          // The old spot covered about 2.5 times the area on average in
          // a 16:9 frame. Keep the gain even across the view as we pan.
          // Faint stars need less gain through the night's steep curve.
          float radius = 0.82 * rad / pix;
          float focus = gain * mix(1.7, 2.5, bright);
          w = mix(w, focus * exp(lf - dot(delta, delta) / (radius * radius)), fine);
        } else {
          // The projection stretches the spot along the slope. Shorten
          // just that axis, to match the transverse radius. Restore the
          // lost light with some allowance for the night's steep curve.
          float radius = rad / (pix * ahead);
          float axis2 = 1.0 + roundness * dot(slope, slope);
          float stretch = dot(delta, slope) * ahead / radius;
          w *= pow(min(axis2, 4.0), 0.4) * exp(-roundness * stretch * stretch);
          // The remaining stretch affects the first harmonic of the
          // sampled light. Estimate it after a mild power curve, then
          // undo the power on the amplitude to correct the linear light.
          vec2 spread = (1.0 - roundness) * slope * slope / axis2;
          const float power = 1.2;
          float r = PI * radius;
          vec2 ripple = (2.0 / power) * exp(-r * r * (1.0 + spread) / power);
          vec2 weight = 1.0 + min(ripple, vec2(0.9)) * cos(2.0 * PI * delta);
          w /= mix(1.0, weight.x * weight.y, correction);
        }
      }
      if (w > 1e-3) {
        float tilt = floor(t.w) / 63.0 * 8.0 - 4.0;  // blue to red
        for (int k = 0; k < 3; k++) st[k] += amp * w * pow(uWL[k], vec4(tilt));
      }
    }
    // At the reference gain the core of a star of magnitude 6.5 is
    // STAR_GAIN times the airglow's radiance.
    float stars = uNight * STAR_GAIN * free;
    for (int k = 0; k < 3; k++) {
      G[k] += tk[k] * sun;
      L[k] += tk[k] * (sun + moon.x + stars * st[k]) + wide[k] + ext * own[k];
      vec4 sk = tk[k] * stars * st[k];
      starRGBS += vec4(dot(uWR[k], sk), dot(uWG[k], sk), dot(uWB[k], sk), dot(uWS[k], sk));
    }
    starL = stars * dot(tk[1] * st[1], vec4(1.0));
  }
  // From above the airglow's layer, it lies in front of the planet too
  // (none from below it: a ray down never meets it there).
  if (ground && uAlt > AIRGLOW.x) {
    float glow = uNight * airglowDepth(o, d, tmax);
    for (int k = 0; k < 3; k++) L[k] += glow * pow(uWL[k], vec4(-3.0));
  }
  if (glowNear > 0.0) {
    for (int k = 0; k < 3; k++) L[k] += uNight * glowNear * pow(uWL[k], vec4(-3.0));
  }
  // The aurora, behind the clouds and the air (far: a ray to space alone)
  // or before all of it (near: only from a height within or over it).
  // Dimmed by the air as the other glows of the night, and lifted as they
  // are where it is faint (glowSeen), but down to its own light at some
  // AUR_SEEN kR only: at the other glows' level a bright moonless arc of
  // 10 kR was drawn no brighter than the Milky Way.
  float aurL = 0.0, aurKr = 0.0;
  vec3 aurora = vec3(0.0);                           // as linear sRGB
  if (uAurora > 0.0) {
    vec3 an, af;
    auroraAt(an, af);
    if (ground || vis <= 0.0) af = vec3(0.0);
    aurKr = dot(an + af, vec3(1.0, 0.3, 0.3));
    vec2 aurSeen = vec2(AUR_GAIN.y + (AUR_GAIN.x - AUR_GAIN.y) / (1.0 + aurKr / AUR_SEEN), 1.0 - 0.5 / (1.0 + AUR_S10 * aurKr / GLOW_AIR));
    // The Moon is behind both parts of a curtain, even on the unlit side of its disc.
    for (int k = 0; k < 3; k++) {
      vec4 depth = uBR[k] * od.x + extM * uMA[k] * od.y + uBO[k] * od.z;
      vec4 al = (uAurLines[k] * an.x + uAurLines[k + 3] * an.y + uAurLines[k + 6] * an.z
               + visX * exp(-aurSeen.y * depth) * (uAurLines[k] * af.x + uAurLines[k + 3] * af.y + uAurLines[k + 6] * af.z)) * aurSeen.x;
      L[k] += al;
      aurora += ISUN * vec3(dot(uWR[k], al), dot(uWG[k], al), dot(uWB[k], al));
      aurL += dot(al, vec4(1.0));
    }
  }
  // Glare: light of the sun strayed inside the eye or the lens. Its shape is
  // the eye's, the CIE general disability glare function (CIE 146:2002;
  // Vos, 2003): a veiling luminance of 10 / t^3 + 5 / t^2 times the
  // illuminance at the eye (t in degrees from the light; a young eye, the
  // pigment's terms left out), steep near the sun, with a wider tail. t is
  // softened by the disc's radius, over which the light comes. Its strength
  // is GLARE of the eye's: at the eye's own, the veil runs into white some
  // 4 degrees round the sun on a screen exposed for the sky, where the eye
  // sees a small hard disc. Nor does it grow on the screen as the exposure
  // opens up past a clear day's at cruise (GLARE_EXPO): the eye looking at
  // the sun adapts to the sun's surroundings, not to the dark sky of the
  // stratosphere, where the exposure is 3.5 stops higher and the glow ran
  // into white for a degree round the sun. The air's own forward scattering
  // (the aureole) is in L already, and widens the glow in haze. Clouds
  // between the eye and the sun dim the glare.
  //
  // The moon glares by the same law, from its own light (uMoonTop) and its
  // disc's radius, and the two glares add: each light glares while the
  // planet does not hide it from the eye (glares, above), whatever the
  // other does. The cap on the exposure is by the light's own brightness
  // outside the air: the glare is shown at most as the sun's is at
  // GLARE_EXPO, so the sun's is as before, and a full moon's at night is
  // under it. A cloud's shadow dims a glare where the cloud's map is its
  // light's (the sun, then the moon), and comes in with that light's share
  // (uLightShare), as the shadows on the scene do.
  //
  // Near a body the eye is adapted in part to its disc: the glare is held
  // softly under its level at the disc's centre times the root of what is
  // shown of the disc (discSeen), and is as it was where it falls far under
  // that, a few radii out. A crescent's glare then leaves its earthshine a
  // crisp grey disc, with a faint glow round it; a full moon keeps its glow
  // from a degree out, flat inside it; the sun's moves by a few levels on
  // its disc alone.
  // A body shown in full (discSeen 1) keeps its glare. (Held at the disc's
  // own adaptation, a crescent's and a full moon's glow were gone; not held,
  // a crescent's earthshine was a soft grey blob past the limb, a half
  // moon's dark half filled by the glow. Held over the disc alone, a white
  // ring stood at the limb.)
  // (A bound the compiler cannot see: one copy of the loop's body.)
  for (int j = 0; j < 2 + int(min(uMoonTop, 0.0)); j++) {
    if (!(j == 0 ? glares.x : glares.y)) continue;
    vec3 gd = j == 0 ? uSun : uMoon;
    float top = j == 0 ? gTop : uMoonTop, r = j == 0 ? SUN_R : MOON_R, gMu = dot(d, gd);
    float deg = degrees(acos(min(gMu, 1.0))), r2 = pow(degrees(r), 2.0);
    float glare = GLARE * min(1.0, exp2(GLARE_EXPO) * SUN_L * PI * SUN_R * SUN_R / top / uExposure)
                * top * glareShape(deg * deg + r2);
    float dim = 1.0;
//[ middle clouds
    if (dot(uLight, gd) > 0.999) {   // the map is this light's
      float above;
      int row = int(ceil(uRes.y / Q_PASS));
      if (post && j == 0 && uMid.x > 0.0 && row < textureSize(uPassDepth, 0).y) {
        // Only these three pixels carry the sun's light to dazzle.
        // Read the transmission of the disc before the middle pass
        // brightens the sun it paints on the screen.
        int n = sunSamples();
        above = 0.0;
        for (int i = 0; i < n; i++) above += texelFetch(uPassDepth, ivec3(i, row, 2), 0).r;
        above /= float(n);
      } else {
        above = exp(-midShadow(o, 4, 0.5));
      }
      dim = mix(1.0, exp(-eyeShadow()) * above, uLightShare);
    }
//| without
    if (dot(uLight, gd) > 0.999) dim = mix(1.0, exp(-eyeShadow()), uLightShare);   // the map is this light's
//]
    // The thin cloud towards the light (ciGlare: read above; 0 without it).
    dim *= exp(-(j == 0 ? ciGlare.x : ciGlare.y));
    dim *= j == 0 ? discs.x : discs.y;
    // (From above the air, from where the light's ray enters it, none if it
    // misses it; from inside, from the eye.)
    vec2 gAir = eyeSphere(o, gd, RT - RG);
    vec3 ol = gAir.y > 0.0 ? depthToTop(o + gd * max(gAir.x, 0.0), gd) : vec3(0.0);
    vec4 tl[3];
    for (int k = 0; k < 3; k++) tl[k] = dim * exp(-(uBR[k] * ol.x + extM * uMA[k] * ol.y + uBO[k] * ol.z));
    if (j == 0) sunHere = uSunI * uBalance * max(vec3(
      dot(uWR[0], tl[0]) + dot(uWR[1], tl[1]) + dot(uWR[2], tl[2]),
      dot(uWG[0], tl[0]) + dot(uWG[1], tl[1]) + dot(uWG[2], tl[2]),
      dot(uWB[0], tl[0]) + dot(uWB[1], tl[1]) + dot(uWB[2], tl[2])), 0.0);
    // (The disc's mean light at the eye as the disc's own, above, but
    // through what dims the glare.)
    float seen = discSeen(uExposure * lightY(tl) * (top / (PI * r * r) + (j == 0 ? 0.0 : EARTHSHINE)));
    float held = glareShape(deg * deg + r2) / glareShape(r2) * (inversesqrt(seen) - 1.0);
    glare *= inversesqrt(1.0 + held * held);
    for (int k = 0; k < 3; k++) {
      // Only the glare is new here: G already holds the sun's disc or its
      // glitter, and L has it.
      vec4 g = glare * smoothstep(0.9, 0.93, gMu) * tl[k];
      G[k] += g;
      L[k] += g;
    }
  }

  vec3 col = ISUN * vec3(
    dot(uWR[0], L[0]) + dot(uWR[1], L[1]) + dot(uWR[2], L[2]),
    dot(uWG[0], L[0]) + dot(uWG[1], L[1]) + dot(uWG[2], L[2]),
    dot(uWB[0], L[0]) + dot(uWB[1], L[1]) + dot(uWB[2], L[2]));
  if (uAurora > 0.0) {
    float y = max(dot(aurora, vec3(0.2126, 0.7152, 0.0722)), 0.0);
    float lo = min(min(aurora.r, aurora.g), aurora.b);
    float a = y / max(y - min(0.0, lo), 1.0e-18);
    vec3 rgb = mix(vec3(y), aurora, a * 0.75);
    col += rgb - aurora;
    aurora = rgb;
  }
  col = max(col, 0.0);                               // colours outside sRGB
  // The eye at night (after Krawczyk, Myszkowski and Seidel, 2005). Below
  // a few cd/m2 the rods take over from the cones, and colours fade into
  // the grey of what the rods see, which favours blue-green over red (the
  // Purkinje shift): moonlit clouds and the moon's glitter are grey to the
  // eye, and the moonlit sky a dark grey-blue, where a long exposure shows
  // them in the colours of sunlight. The rods' share falls from 1 to 0 as
  // the pixel's luminance goes from MESOPIC.x to MESOPIC.y cd/m2 (a
  // smoothstep in its log: the eye's mesopic range), as the night eye
  // comes in. So the full moon's clouds (about 0.07 cd/m2) are mostly
  // grey, not tan. Their grey is a little blue, as the night looks (the
  // "blue shift" of Jensen et al., 2001), but less: neutral grey read as a
  // black and white photograph.
  // (Not the aurora, nor what it lights: they are drawn as photographs
  // show them, in the lines' own colours and with the camera's gentler
  // curve, by the share of the pixel's light that is theirs. What the
  // aurora lights: as far as the pixel is no brighter than a white cloud
  // under it.)
  float aurShare = 0.0;
  if (uAurora > 0.0) {
    float on = (ground ? 1.0 : 1.0 - visX) * SKY_UNIT * 0.5 * dot(aurFrom(0, d) + aurFrom(1, d) + aurFrom(2, d), vec4(1.0));
    // (The stars' light apart: with it, a faint star lowered the share and
    // came out as a dark dot on the aurora.)
    float stars = clamp(ISUN * dot(max(starRGBS.rgb, 0.0), vec3(1.0)) / max(dot(col, vec3(1.0)), 1e-30), 0.0, 0.999);
    aurShare = clamp((aurL + on) / max(dot(L[0] + L[1] + L[2], vec4(1.0)) * (1.0 - stars), 1e-30), 0.0, 1.0);
  }
  float rodShare = 0.0;
  if (uNightEye > 0.0) {
    float rods = ISUN * (dot(uWS[0], L[0]) + dot(uWS[1], L[1]) + dot(uWS[2], L[2]));
    float cd = CD * dot(col, vec3(0.2126, 0.7152, 0.0722));
    float wide = 1.0 - smoothstep(log(MESOPIC.x), log(MESOPIC.y), log(max(cd, 1e-12)));
    rodShare = uNightEye * mix(ROD_HALF / (ROD_HALF + cd), wide, uNightGrey);
    if (uAurora > 0.0) rodShare *= 1.0 - aurShare;
    // A full moon's sky is dark but blue to the eye, where a quarter moon's
    // is grey: at the top of the rods' range the grey of blue light turns
    // blue (ROD_BLUE), as its luminance goes from SKY_BLUE.x to SKY_BLUE.y.
    // Only light bluer than the rods' grey: the sky, and the sea that
    // mirrors it; the moonlit clouds and the glitter stay grey.
    // The night's cast (ROD_TINT, and ROD_BLUE by the level of blue light)
    // is the field's: it is set by the field's own level and colour, the
    // light of the pixel less the stars'. A star is a point over that field,
    // and its light seen by the rods is plain grey: faint stars are white
    // to the eye. (Taken with the field, a star raised the pixel into the
    // moonlit sky's level, and a blue-white star, or one on a blue
    // twilight sky, came out blue; the rest kept the field's blue cast.)
    // What the cones see of a star, its own colour, comes in by the same
    // share as for everything else, by the pixel's luminance.
    vec3 field = max(col - ISUN * starRGBS.rgb, 0.0);
    float rodsStar = max(ISUN * starRGBS.a, 0.0);
    float cdField = CD * dot(field, vec3(0.2126, 0.7152, 0.0722));
    float bluer = field.r > 0.0 ? smoothstep(0.0, 0.3, field.b / field.r * (ROD_TINT.r / ROD_TINT.b) - 1.0) : 0.0;
    float blue = uNightGrey * bluer * smoothstep(log(SKY_BLUE.x), log(SKY_BLUE.y), log(max(cdField, 1e-12)));
    vec3 tint = mix(ROD_TINT, ROD_BLUE, blue);
    col = mix(col, max(rods - rodsStar, 0.0) * tint + rodsStar, rodShare);
  }
  // The meter counts the sun's disc and glare and its glitter on the sea
  // (G) at METER_GLINT of their light: a camera lets the sun and its mirror
  // image run into white and exposes for the rest. Photographs from the air
  // keep the sky as light facing the sun as away from it, with the glitter
  // white; and as a low sun dims in the haze, the picture does not grow
  // brighter for it.
  float glintY = ISUN * dot(vec3(0.2126, 0.7152, 0.0722), vec3(
    dot(uWR[0], G[0]) + dot(uWR[1], G[1]) + dot(uWR[2], G[2]),
    dot(uWG[0], G[0]) + dot(uWG[1], G[1]) + dot(uWG[2], G[2]),
    dot(uWB[0], G[0]) + dot(uWB[1], G[1]) + dot(uWB[2], G[2])));
  float metered = dot(col, vec3(0.2126, 0.7152, 0.0722)) - (1.0 - METER_GLINT) * glintY;
  // (The aurora too: metered in full, a storm's came out darker on the
  // screen than a quiet night's.)
  if (uAurora > 0.0) metered -= (1.0 - AUR_METER) * dot(aurora, vec3(0.2126, 0.7152, 0.0722));
  float level = (log2(max(metered, 1e-30)) - uLogRange.x) / (uLogRange.y - uLogRange.x);
  col *= uExposure;
  // No shoulder that keeps the hue: each channel meets the curve below on
  // its own, as on a camera's sensor. A bright orange band of twilight
  // then runs into white at its strongest channel first, and comes out
  // yellow at its core, orange at its edges and pale above, as in
  // photographs; pressed together as a whole, it stayed a thin saturated
  // red-orange line.
  // A camera's white balance: for daylight, sunlit cloud, a little yellow on
  // a screen whose white is D65, comes out white, and the sea a deeper blue;
  // in twilight it adapts in part to the light of the sky (balanceFor).
  col *= uBalance;
  // A camera's colour by day: deeper than the light's. The sky from the air
  // is a strong azure in photographs (in linear light, red a tenth of the
  // blue or less), where the light of the sky gives a quarter. Channels
  // pushed below zero are cut.
  float y0 = dot(col, vec3(0.2126, 0.7152, 0.0722));
#ifdef WEAK_LOOK
  vec3 plain = col;
#endif
  col = max(y0 + uSaturation * (col - y0), 0.0);
  // Light far too strong for the screen turns white, as on film, instead
  // of a flat saturated colour (the glitter of a low sun would be yellow).
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(col, vec3(lum), 0.85 * smoothstep(1.0, 6.0, lum));

  // A "look", not physics: a per-channel power deepens the colour, as film does.
  // What the rods see takes the power on its luminance alone: the look
  // deepens the tones but adds no colour that the eye does not see. And it
  // is steeper (NIGHT_LOOK, the same at LOOK_PIVOT, about the moonlit
  // clouds): the night eye's view has black in it, the dark sea and the
  // sky away from the moon, where the gentler curve left a grey veil.
  vec3 looked = pow(col, vec3(uLook));
  // Low cloud seen through any cirrus in front. Also used for tSeen below.
  float wCloud = tBar > 0.0 ? (1.0 - Tc) * (cloudsFirst ? 1.0 : Th) : 0.0;
#ifdef WEAK_LOOK
  // The weak-colour law (on by default; ?greys=0 turns it off): by day the camera's push of colour (the saturation
  // and the per-channel power) deepens strong colours only. A colour near
  // grey (a low deck under a low sun, cream in the sun and blue in its
  // shade by a few per cent) keeps the light's own colour; between, by
  // degrees of its spread in log after the saturation (over WEAK_LOOK.xy).
  // The saturation goes from none to all by that weight; the power is per
  // channel by the share of the day's push (DAY_SATURATION - 1, WEAK_LOOK.z)
  // the pixel keeps, and else on its luminance alone. Twilight and night,
  // with no saturation, keep the whole power for every colour: their weak
  // lavenders and pinks were set with it, against photographs.
  vec3 spread = log(max(col, 1e-9));
  spread -= (spread.r + spread.g + spread.b) / 3.0;
  // Under a low sun even a cream cloud top can cross the whole range
  // above. Widen it for warm, bright low cloud seen from above, in
  // proportion to how much shows through the layers in front. Leave
  // the blue shadows and the warm edges seen against the sky alone.
  float below = smoothstep(0.0, 0.65, -d.y * tBar);
  float litLow = wCloud * smoothstep(0.25, 0.8, y0) * below;
//[ middle clouds
  if (tMid > 0.0 && tMid < tBar) litLow *= Tm;
//]
  float warm = smoothstep(0.0, 0.4, spread.r - spread.b);
  float strong = smoothstep(WEAK_LOOK.x, WEAK_LOOK.y, length(spread) / (1.0 + 1.5 * warm * litLow));
  col = max(y0 + mix(1.0, uSaturation, strong) * (plain - y0), 0.0);
  lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(col, vec3(lum), 0.85 * smoothstep(1.0, 6.0, lum));
  looked = mix(col * pow(max(lum, 1e-30), uLook - 1.0), pow(col, vec3(uLook)), clamp(1.0 - (1.0 - strong) * (uSaturation - 1.0) / WEAK_LOOK.z, 0.0, 1.0));
#endif
  if (rodShare > 0.0) {
    float yl = max(dot(col, vec3(0.2126, 0.7152, 0.0722)), 1e-30);
    // As the eye adapts to a darker night it is steeper still, about a
    // lower level (DARK_LOOK, DARK_PIVOT): on a moonless night the Milky
    // Way, the zodiacal light and the stars stand out as the dark-adapted
    // eye sees them; under a moon, with the gentler curve, the moonlit sky
    // lies over them. One curve for everything, set by the adaptation.
    float dark = uNightDark;
    float n = mix(uLook, mix(NIGHT_LOOK, DARK_LOOK, dark), rodShare);
    float pivot = LOOK_PIVOT * pow(DARK_PIVOT / LOOK_PIVOT, dark);
    looked = mix(looked, col * pow(yl, n - 1.0) * pow(pivot, uLook - n), rodShare);
  }
  col = toned(looked);
  // How far is what this pixel shows? As far as the clouds, if they hide
  // enough of what is behind or give enough of its light, or else as far
  // as the sea; the sky is infinitely far. A thin sheet counts when nothing
  // else is there, or when it hides the rest.
  float wHigh = tHigh > 0.0 ? (1.0 - Th) * (cloudsFirst ? Tc : 1.0) : 0.0;
  // A wisp that hides little of the dark sea still gives much of the
  // light. Counted as sea, that light would stay on the sea while the
  // cloud flies past, and trail behind a near cloud in streaks.
  bool cloudLight = dot(C[1], vec4(1.0)) > 0.05 * dot(L[1], vec4(1.0));
  float tSeen = tBar > 0.0 && (wCloud > 0.1 || cloudLight) ? tBar : ground ? tmax : -1.0;
//[ middle clouds
  // The middle clouds, where they are the nearer: the pixel moves with them
  // by degrees, as far as they hide the rest (from 0.05 to 0.15) or give
  // twice that share of the light, one over its distance between theirs and
  // that of what is behind. Cloud near the eye passes the things behind it
  // by 5 to 20 pixels a frame, and the picture so far can follow one of the
  // two; such cloud is soft, and has less to lose:
  //  - before the sea or the low clouds, nearer than 4 km by what it hides
  //    alone, and within 1 km only from 0.4 to 0.9. Followed from 0.1 on
  //    (round 5), the haze of a cell about the eye drew the sea and the
  //    heaps under it out along the flight in ripples, and lay over all the
  //    view below;
  //  - against the sky, within 300 m, from 0.15 to 0.5 as before,
  //    but let the faint part move a little too. It left a sharp arc
  //    on the soft edge in flight. Ease back to the usual rule by 1 km.
  //    Where cirrus behind gives more light, follow the wisp less.
  //    Its rim otherwise dragged the cirrus along in a comb.
  // What shows through counts as astray, as the light behind the cirrus
  // (see below): there the past is held to this frame around the pixel.
  float midAstray = 0.0;
  if (tMid > 0.0 && (tSeen < 0.0 || tMid < tSeen)) {
    float lm = dot(M[1], vec4(1.0)), hid = 1.0 - Tm, lit = lm / max(dot(L[1], vec4(1.0)), 1e-30);
    float share = smoothstep(0.05, 0.15, max(hid, 2.0 * lit));
    if (tSeen < 0.0) {
      // Hold the faint part to an apparent distance of at least 12.5 km.
      float faint = 0.08 * tMid * smoothstep(0.0, 0.15, hid);
      float nearShare = max(faint, smoothstep(0.15, 0.5, hid));
      share = mix(share, nearShare, 1.0 - smoothstep(0.3, 1.0, tMid));
      if (tHigh > 0.0) share *= smoothstep(0.3, 0.7, lm / max(lm + Tm * dot(H[1], vec4(1.0)), 1e-30));
      if (share > 0.0) midAstray = clamp(1.0 - lit, 0.0, 1.0);
    } else {
      share = mix(share, smoothstep(0.4, 0.9, hid), 1.0 - smoothstep(1.0, 4.0, tMid));
      if (share > 0.0) midAstray = Tm;
    }
    // The bright core of light scattered through nearby cloud follows the
    // light's direction. Carrying it along with the wisp left a pale trail.
    // Keep a little parallax so the mean can still reject older, darker
    // samples. Confine that rejection to the core to limit grain around it.
    if (midLit && tMid < 3.5) {
      float core = (1.0 - smoothstep(0.8, 3.5, tMid)) * smoothstep(0.96, 0.998, dot(d, uLight)) * smoothstep(0.15, 0.55, hid);
      share *= 1.0 - 0.99 * core;
      midAstray = max(midAstray, core * core * core);
    }
    float inv = mix(tSeen > 0.0 ? 1.0 / tSeen : 0.0, 1.0 / tMid, share);
    tSeen = inv > 0.0 ? 1.0 / inv : -1.0;
  }
//]
  // Against the sky, a sheet too thin to hide much still gives much of the
  // light, and its streaks would smear if they stayed put: it counts by
  // its share of the light (the sun, the moon and stars behind it, by far
  // the brighter, stay put). By degrees: the pixel moves with the sheet by
  // that share, from 0.05 to 0.3 of the light, as if the sheet were that
  // much farther. (Moved with the sheet from a share of 0.1 on, next to
  // the sun, where the glare is most of the light and falls off steeply,
  // the pixels past that share took their past from where the sheet was,
  // with the glare of another angle from the sun: in flight, a dark or
  // bright band hugged the glow there, with an edge, issue #54.)
  // The rest of such a pixel's light, the sky, the glare and the sun
  // behind the sheet, stays put, yet moves with the pixel: `astray`, its
  // share, goes with the distance (in the fraction of the depth below the
  // code's step), and the mean holds the past of that light to this frame
  // around the pixel as far as it slips (see `mean`).
  float astray = 0.0;
  if (tSeen < 0.0 && tHigh > 0.0) {
    float lit = dot(H[1], vec4(1.0)) / max(dot(L[1], vec4(1.0)), 1e-30);
    float share = smoothstep(0.05, 0.3, max(wHigh, lit));
    if (share > 0.0) {
      tSeen = tHigh / share;
      astray = clamp(1.0 - lit, 0.0, 1.0);
    }
  } else if (wHigh > 0.5) tSeen = tHigh;
//[ middle clouds
  astray = max(astray, midAstray);
//]
  // The aurora moves by itself: a pixel of the sky counts its light as
  // astray (see `uMoving` in "mean").
  if (uAurora > 0.0 && tSeen < 0.0) astray = clamp(2.0 * aurL / max(dot(L[0] + L[1] + L[2], vec4(1.0)), 1e-30), 0.0, 1.0);
  // A star stays put, and a pixel that its light fills stays with it, by
  // its share of the light from 0.05 to 0.25: the cloud in front, which
  // gives the rest, is soft. Moved with a sheet by what the sheet hides,
  // a star behind thin moonlit cloud lost half its light in flight, read
  // each frame from where the sheet had been, and was drawn out along the
  // sheet's way.
  float stay = smoothstep(0.05, 0.25, starL / max(dot(L[1], vec4(1.0)), 1e-30));
  if (tSeen > 0.0 && stay > 0.0) tSeen = stay < 1.0 ? tSeen / (1.0 - stay) : -1.0;
  gl_FragDepth = distanceCode(tSeen) + 0.75 / 65536.0 * astray;
  // The frame is kept in steps (of half floats, or of 8 bits). Rounded to
  // the nearest, a smooth sky would come out in bands; rounded down, it
  // would be too dark. So round up or down at random, anew each frame:
  // then the mean over the frames is right. The same for the level.
  outColor = floor(clamp(vec4(col, level), 0.0, 1.0) * uSteps + hash(gl_FragCoord.xy + 31.7 * uPass)) / uSteps;
  // The dazzle reads this frame alone. Dithering these three values makes all its rays flicker together.
  if (post) outColor.a = sunHere[int(gl_FragCoord.x)] / SUN_CODE;
}
