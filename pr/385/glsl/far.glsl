#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

// Draws the map of far (uFar in fs, see cloudLayer) once, when the weather map is made: the weather map smoothed
// over tens of km, its levels 5 and 6 in equal parts (what a read at level 5.5 gives), at the place of texel
// (i, j) i / uSize and j / uSize. Those places hold the kinks of both levels (at the middles of their texels), so
// that between them the field is bilinear, and the GPU's filter between this map's texels gives it again.
uniform sampler2D uWeather;
uniform float uSize;
out vec4 outColor;

// The weather map at uv on its level l, between its four texels by weights in full precision.
vec4 weatherAt(vec2 uv, int l) {
  ivec2 n = textureSize(uWeather, l);
  vec2 st = uv * vec2(n) - 0.5, i = floor(st), f = st - i;
  ivec2 a = ivec2(mod(i, vec2(n))), b = ivec2(mod(i + 1.0, vec2(n)));
  return mix(mix(texelFetch(uWeather, a, l), texelFetch(uWeather, ivec2(b.x, a.y), l), f.x),
             mix(texelFetch(uWeather, ivec2(a.x, b.y), l), texelFetch(uWeather, b, l), f.x), f.y);
}

// The weather at large, in A (see bigCloud in fs): over a torus of BIG_KM, the share of the slider's low
// cloud that stands at a place, 0 to 1. Gradient noise of whole cells to the torus, as an integer hash of the cell
// (Wellons' lowbias32, hash-prospector, public domain) gives the gradient's angle.
uint ihash(uint x) {
  x ^= x >> 16u;
  x *= 0x7feb352du;
  x ^= x >> 15u;
  x *= 0x846ca68bu;
  x ^= x >> 16u;
  return x;
}
float bigNoise(vec2 uv, float n, uint seed) {
  vec2 x = uv * n, i = floor(x), f = x - i, s = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec4 v;
  for (int k = 0; k < 4; k++) {
    vec2 o = vec2(k & 1, k >> 1), m = mod(i + o, n);
    float a = float(ihash(uint(m.x) + 1024u * uint(m.y) + seed * 0x9e3779b9u)) * (6.2831853 / 4294967296.0);
    v[k] = dot(vec2(cos(a), sin(a)), f - o);
  }
  return 1.4 * mix(mix(v.x, v.y, s.x), mix(v.z, v.w, s.x), s.y);
}
float bigFbm(vec2 uv, float n, int octaves, uint seed, float gain) {
  float sum = 0.0, w = 1.0, all = 0.0;
  for (int k = 0; k < octaves; k++) {
    sum += w * bigNoise(uv, n * exp2(float(k)), seed + uint(k));
    all += w;
    w *= gain;
  }
  return sum / all;
}
// Regions of a few thousand km, cloudy or clear (blob), what lies between them over some hundreds of km (mid), and
// fronts: long bands along the lines where a third noise crosses nought. All of it read at a place moved by a slow
// noise (bent bands) and turned about two lows (spirals of a thousand km). And a fifth of it less over 250 to 500 km
// (fine), also where the rest is whole: so that no two tiles of the weather map side by side are alike. Over the
// torus a third of it is whole and a tenth under 0.1; its mean is some 0.7.
float weatherLarge(vec2 uv) {
  vec2 q = uv + 0.12 * vec2(bigFbm(uv, 2.0, 3, 11u, 0.5), bigFbm(uv, 2.0, 3, 18u, 0.5));
  const vec4 LOWS[2] = vec4[2](vec4(0.3, 0.6, 0.10, 2.5), vec4(0.75, 0.2, 0.08, -2.0));
  for (int k = 0; k < 2; k++) {
    vec2 d = fract(q - LOWS[k].xy + 0.5) - 0.5;
    float a = LOWS[k].w * exp(-dot(d, d) / (LOWS[k].z * LOWS[k].z));
    q = LOWS[k].xy + mat2(cos(a), sin(a), -sin(a), cos(a)) * d;
  }
  float blob = bigFbm(q, 3.0, 2, 37u, 0.5), mid = bigFbm(q, 8.0, 3, 51u, 0.55);
  float front = 1.0 - min(abs(bigNoise(q, 3.0, 71u)) / 0.3, 1.0);
  float fine = smoothstep(0.0, 1.0, 0.5 + 1.5 * bigFbm(uv, 16.0, 2, 91u, 0.5));
  return min(smoothstep(0.0, 1.0, 2.2 * blob + 1.3 * mid + 0.7 * front * front + 0.7) * (0.8 + 0.4 * fine), 1.0);
}

void main() {
  vec2 uv = floor(gl_FragCoord.xy) / uSize;
  outColor = vec4((0.5 * (weatherAt(uv, 5) + weatherAt(uv, 6))).rgb, weatherLarge(uv));
}
