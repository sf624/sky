#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

// Shows the picture of the aircraft's view where the canvas has more pixels
// than the picture (a screen finer than the drawing limit, or a picture
// drawn smaller while the view moves), in two passes at the canvas's size:
// an edge-adaptive enlargement into a texture, then (SHARPEN) a sharpening
// with the dither, to the canvas. Both after AMD's FidelityFX Super
// Resolution 1 (EASU and RCAS, MIT): see THIRD_PARTY_NOTICES.md. The
// picture is as shown (after the exposure and the tone curve), as both
// expect.
uniform sampler2D uPicture;   // the picture; with SHARPEN, the enlarged one
uniform vec2 uSize;           // of the canvas
#ifdef SHARPEN
uniform float uSharp;   // how much: 1 the most, each halving a stop less
uniform float uDither;  // 0 when the picture is rounded to 8 bits already
#endif
out vec4 outColor;

vec3 at(ivec2 p) {
  return texelFetch(uPicture, clamp(p, ivec2(0), textureSize(uPicture, 0) - 1), 0).rgb;
}
// (Twice a luma, cheaply: all the enlargement needs.)
float luma(vec3 c) {
  return 0.5 * (c.r + c.b) + c.g;
}

#ifdef SHARPEN
// hash12 of "Hash without Sine" by David Hoskins (MIT): see THIRD_PARTY_NOTICES.md.
float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// Contrast-adaptive sharpening: each pixel moves away from the mean of its
// four neighbours, by as much as keeps it within 0 and 1 where they are
// near either (so it never clips and rings little), and by less where it
// stands alone against them (noise, a star: those are not edges).
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec3 b = at(p + ivec2(0, 1)), d = at(p - ivec2(1, 0)), e = at(p), f = at(p + ivec2(1, 0)), h = at(p - ivec2(0, 1));
  vec3 lo = min(min(b, d), min(f, h)), hi = max(max(b, d), max(f, h));
  vec3 hitLo = min(lo, e) / max(4.0 * hi, 1e-6);
  vec3 hitHi = (1.0 - max(hi, e)) / min(4.0 * lo - 4.0, -1e-6);
  vec3 l3 = max(-hitLo, hitHi);
  float lobe = max(-0.1875, min(max(l3.r, max(l3.g, l3.b)), 0.0)) * uSharp;
  float bL = luma(b), dL = luma(d), eL = luma(e), fL = luma(f), hL = luma(h);
  float range = max(max(max(bL, dL), max(eL, fL)), hL) - min(min(min(bL, dL), min(eL, fL)), hL);
  float alone = clamp(abs(0.25 * (bL + dL + fL + hL) - eL) / max(range, 1e-6), 0.0, 1.0);
  lobe *= 1.0 - 0.5 * alone;
  vec3 col = (lobe * (b + d + f + h) + e) / (4.0 * lobe + 1.0);
  // Triangular dither of one 8-bit step removes the banding.
  float n = hash(gl_FragCoord.xy) + hash(gl_FragCoord.xy + 17.31) - 1.0;
  outColor = vec4(col + uDither * n / 255.0, 1.0);
}
#else
// The lengths along x and y of the edge at a texel (its luma lC, and its
// neighbours' above lA, left lB, right lD, below lE: 1 where the luma runs
// through it as a ramp or a step, 0 where it stands alone), and its
// gradient, added to dir and len with the weight w.
void edge(inout vec2 dir, inout float len, float w, float lA, float lB, float lC, float lD, float lE) {
  float dx = lD - lB, dy = lE - lA;
  float mx = max(abs(lD - lC), abs(lC - lB)), my = max(abs(lE - lC), abs(lC - lA));
  float lx = mx > 0.0 ? clamp(abs(dx) / mx, 0.0, 1.0) : 0.0, ly = my > 0.0 ? clamp(abs(dy) / my, 0.0, 1.0) : 0.0;
  dir += vec2(dx, dy) * w;
  len += (lx * lx + ly * ly) * w;
}

// A tap of the kernel: a window of Lanczos 2 (approximated by polynomials),
// in the frame of the edge (along the gradient, x, and along the edge, y,
// scaled by len2), narrowed by lob, and cut at its first zero (clip).
void tap(inout vec3 sum, inout float weight, vec2 off, vec2 dir, vec2 len2, float lob, float clip, vec3 c) {
  vec2 v = vec2(dot(off, dir), dot(off, vec2(-dir.y, dir.x))) * len2;
  float d2 = min(dot(v, v), clip);
  float wB = 0.4 * d2 - 1.0, wA = lob * d2 - 1.0;
  float w = (25.0 / 16.0 * wB * wB - 9.0 / 16.0) * wA * wA;
  sum += c * w;
  weight += w;
}

void main() {
  vec2 inSize = vec2(textureSize(uPicture, 0));
  vec2 pp = gl_FragCoord.xy * inSize / uSize - 0.5, fp = floor(pp);
  ivec2 o = ivec2(fp);
  pp -= fp;
  // Twelve texels round the point (f, g, j, k the four nearest; rows of
  // the texture, going up):
  //     b c
  //   e f g h
  //   i j k l
  //     n q
  vec3 b = at(o + ivec2(0, -1)), c = at(o + ivec2(1, -1));
  vec3 e = at(o + ivec2(-1, 0)), f = at(o), g = at(o + ivec2(1, 0)), h = at(o + ivec2(2, 0));
  vec3 i = at(o + ivec2(-1, 1)), j = at(o + ivec2(0, 1)), k = at(o + ivec2(1, 1)), l = at(o + ivec2(2, 1));
  vec3 n = at(o + ivec2(0, 2)), q = at(o + ivec2(1, 2));
  float bL = luma(b), cL = luma(c), eL = luma(e), fL = luma(f), gL = luma(g), hL = luma(h);
  float iL = luma(i), jL = luma(j), kL = luma(k), lL = luma(l), nL = luma(n), qL = luma(q);
  // The edge's direction and how much it is one, from the four nearest
  // texels, weighted as a bilinear read would weigh them.
  vec2 dir = vec2(0.0);
  float len = 0.0;
  edge(dir, len, (1.0 - pp.x) * (1.0 - pp.y), bL, eL, fL, gL, jL);
  edge(dir, len, pp.x * (1.0 - pp.y), cL, fL, gL, hL, kL);
  edge(dir, len, (1.0 - pp.x) * pp.y, fL, iL, jL, kL, nL);
  edge(dir, len, pp.x * pp.y, gL, jL, kL, lL, qL);
  float d2 = dot(dir, dir);
  dir = d2 < 1.0 / 32768.0 ? vec2(1.0, 0.0) : dir * inversesqrt(d2);
  len = 0.25 * len * len;
  // Along a diagonal the texels lie sqrt(2) apart: the kernel stretches
  // so, across the edge, and grows along it; at an edge its negative lobe
  // is weaker (lob), so that it rings less.
  float stretch = 1.0 / max(abs(dir.x), abs(dir.y));
  vec2 len2 = vec2(1.0 + (stretch - 1.0) * len, 1.0 - 0.5 * len);
  float lob = 0.5 - 0.29 * len, clip = 1.0 / lob;
  vec3 sum = vec3(0.0);
  float weight = 0.0;
  tap(sum, weight, vec2(0.0, -1.0) - pp, dir, len2, lob, clip, b);
  tap(sum, weight, vec2(1.0, -1.0) - pp, dir, len2, lob, clip, c);
  tap(sum, weight, vec2(-1.0, 0.0) - pp, dir, len2, lob, clip, e);
  tap(sum, weight, vec2(0.0, 0.0) - pp, dir, len2, lob, clip, f);
  tap(sum, weight, vec2(1.0, 0.0) - pp, dir, len2, lob, clip, g);
  tap(sum, weight, vec2(2.0, 0.0) - pp, dir, len2, lob, clip, h);
  tap(sum, weight, vec2(-1.0, 1.0) - pp, dir, len2, lob, clip, i);
  tap(sum, weight, vec2(0.0, 1.0) - pp, dir, len2, lob, clip, j);
  tap(sum, weight, vec2(1.0, 1.0) - pp, dir, len2, lob, clip, k);
  tap(sum, weight, vec2(2.0, 1.0) - pp, dir, len2, lob, clip, l);
  tap(sum, weight, vec2(0.0, 2.0) - pp, dir, len2, lob, clip, n);
  tap(sum, weight, vec2(1.0, 2.0) - pp, dir, len2, lob, clip, q);
  // No overshoot beyond the four nearest: no ringing.
  outColor = vec4(clamp(sum / weight, min(min(f, g), min(j, k)), max(max(f, g), max(j, k))), 1.0);
}
#endif
