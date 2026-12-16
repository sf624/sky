// The map of the tops (see uTops), uRes texels square, in two draws: first
// the highest place over each texel where the march may meet cloud (R),
// then the highest within 1, 2, 4 and 8 texels of it (RGBA, from uTopsIn).
uniform sampler2D uTopsIn;
uniform float uTopsPass;
// Amounts of cloud the first draw takes the highest over: 1, the slider's; more, from none to lowCeiling(uCloud).
uniform int uTopsAmounts;
// Over x, at the height h: at or above nought where cloudShape takes
// neither of its early ways out (where it takes one, it gives the march no
// cloud: no fine noise either). The second, after the slope, is the
// tighter: the first allows walls six times as steep everywhere, and its
// tops stood so high that the march skipped next to nothing.
float topsBound(vec2 x, float h) {
  topsX = x;
  topsH = h;
  float y, body, lump, base;
  vec4 q;
  return cloudShape(vec3(0.0), -4.0, false, y, q, body, lump, base);
}
// The highest such place over x (km over the sea); CB where there is none.
// The bound falls with the height over the lowest 180 m of the field (rim),
// so a search between there and CT finds it: at CT, at CB + 0.3 km (for the
// level of the base), at the rim, at the base if not at the rim, else
// halving 11 times. (One loop with one read of the field: each call of it is
// a copy of the field for the compiler.)
float topAt(vec2 x) {
  float level = 0.0, lo = 0.0, hi = CT;
  for (int k = 0; k < LONG_N(15); k++) {
    float h = k == 0 ? CT - 0.001 : k == 1 ? CB + 0.3 : k == 2 ? lo : k == 3 ? level + 0.001 : 0.5 * (lo + hi);
    float b = topsBound(x, h);
    if (k == 0) {
      if (b >= 0.0) return CT;
    } else if (k == 1) {
      level = CB + 0.3 - overBase;
      lo = level + 0.04 * (CT - CB);
    } else if (k == 2) {
      // (On to the halving, past the base's read.)
      if (b >= 0.0) k = 3;
    } else if (k == 3) {
      return b < 0.0 ? CB : lo;
    } else if (b >= 0.0) {
      lo = h;
    } else {
      hi = h;
    }
  }
  return hi;
}
void main() {
  ivec2 n = ivec2(uRes), ij = ivec2(gl_FragCoord.xy);
  if (uTopsPass == 0.0) {
    // Four places in the texel, a quarter of it from its middle. (In a loop,
    // for one copy of topAt.)
    // Each at every amount of cloud (in the same loop, for one copy of topAt).
    vec2 c = gl_FragCoord.xy / uRes * WEATHER_KM, e = 0.25 * WEATHER_KM / uRes;
    float m = -1e9;
    for (int k = 0; k < LONG_N(4 * uTopsAmounts); k++) {
      int j = k & 3, n = uTopsAmounts - 1;
      topsCloud = n > 0 ? lowCeiling(uCloud) * float(k >> 2) / float(n) : uCloud;
      m = max(m, topAt(c + vec2((j & 1) == 1 ? e.x : -e.x, j > 1 ? e.y : -e.y)));
    }
    // 50 m more, and rounded up to the 8 bits kept.
    outColor = vec4(ceil(clamp((m + 0.05 - CB) / (CT - CB), 0.0, 1.0) * 255.0) / 255.0);
    return;
  }
  vec4 m = vec4(0.0);
  // (To bounds the compiler cannot know, as the long marches.)
  for (int j = -8; j <= LONG_N(8); j++) {
    for (int i = -8; i <= LONG_N(8); i++) {
      float v = texelFetch(uTopsIn, (ij + ivec2(i, j) + n) % n, 0).r;
      int r = max(abs(i), abs(j));
      m = max(m, v * vec4(r <= 1, r <= 2, r <= 4, true));
    }
  }
  outColor = m;
}
