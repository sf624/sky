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

// The low clouds' field (lowField in fs): how much more or less low cloud a place holds than the place 0,0, over 10
// to 300 km: dense fields of heaps, lanes and clear regions. Over the torus of BIG_KM (u 0 to 1 across it), drawn once into tiles of
// the waves' maps (layers LOW_LAYER on, see lowField in fs), in units of its spread over the torus.
// Gradient noise of whole cells to the torus, LOW_OCT octaves from LOW_N0 cells across it (315 km) down by halves,
// each LOW_GAIN times the one before. Drawn out LOW_E times along a direction: on the torus' lattice turned to one of
// eight whole directions (the cells' counts whole, so that the field still wraps), the direction turning slowly over
// hundreds of km (lowWay): each place mixes the two or three directions next to its own, weighed so that the field's
// spread stays the same. Where a third slow noise says so (lowRound), the field is round instead (each octave of
// cells as long as wide). The place is moved first by a noise of 315 and 630 km (LOW_WARP), so that no line of the
// lattices shows.
const float LOW_N0 = 26.0, LOW_GAIN = 0.62, LOW_E = 2.5, LOW_WARP = 0.006;
// The sum's spread and its median over the torus (measured on 300 000 places), taken out.
const float LOW_SPREAD = 0.3054, LOW_MEDIAN = 0.022;
const int LOW_OCT = 6, LOW_FINE = 2;
const float LOW_FINE_SPREAD = 0.3038;
// Where the place 0,0 lies on the field: a place of the field's median (the slider is the cloud at the start, and
// the median elsewhere: see bigCloud in fs).
const vec2 LOW_AT = vec2(0.625434, 0.547555);
const ivec2 LOW_WAYS[8] = ivec2[8](ivec2(1, 0), ivec2(2, 1), ivec2(1, 1), ivec2(1, 2), ivec2(0, 1), ivec2(-1, 2), ivec2(-1, 1), ivec2(-2, 1));
// Its range in the tiles' 16 bits (R the high byte, G the low: the GPU's filter mixes both alike), and the tiles: a
// side of LOW_TILE texels, a border of one of the neighbours' all round, LOW_TILES x LOW_TILES of them over the torus.
const float LOW_RANGE = 4.0, LOW_TILE = 510.0, LOW_TILES = 4.0;
uniform int uTile;
float lowNoise(vec2 t, vec2 n, uint seed) {
  vec2 x = t * n, i = floor(x), f = x - i, s = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec4 v;
  for (int k = 0; k < 4; k++) {
    vec2 o = vec2(k & 1, k >> 1), m = mod(i + o, n);
    float an = float(ihash(uint(m.x) * 0x9e3779b9u + ihash(uint(m.y) + seed))) * (6.2831853 / 4294967296.0);
    v[k] = dot(vec2(cos(an), sin(an)), f - o);
  }
  return 1.4 * mix(mix(v.x, v.y, s.x), mix(v.z, v.w, s.x), s.y);
}
// The octaves on the lattice turned to the whole direction w (w = 0,0: unturned and round), seeds from seed: x all
// of them, y those from LOW_FINE on (80 km and less), each in units of its spread.
vec2 lowOctaves(vec2 u, ivec2 w, float e, uint seed) {
  vec2 d = vec2(w), t = w == ivec2(0) ? u : vec2(d.x * u.x + d.y * u.y, d.x * u.y - d.y * u.x);
  float len = max(length(d), 1.0), a = 1.0;
  vec2 s = vec2(0.0), all = vec2(0.0);
  for (int k = 0; k < LOW_OCT; k++) {
    vec2 n = max(floor(LOW_N0 * exp2(float(k)) / len * vec2(inversesqrt(e), sqrt(e)) + 0.5), 1.0);
    float v = a * lowNoise(t + vec2(0.123, 0.271) * float(k), n, seed + uint(k)), fine = k >= LOW_FINE ? 1.0 : 0.0;
    s += v * vec2(1.0, fine);
    all += a * a * vec2(1.0, fine);
    a *= LOW_GAIN;
  }
  return s * inversesqrt(all);
}
vec2 lowField(vec2 u) {
  u += LOW_AT;
  u += LOW_WARP * vec2(lowNoise(u, vec2(13.0), 101u) + 0.5 * lowNoise(u, vec2(26.0), 102u), lowNoise(u, vec2(13.0), 103u) + 0.5 * lowNoise(u, vec2(26.0), 104u));
  // (way: the direction, radians from x towards z; iso: the share of the round field.)
  float way = 0.5 + 3.0 * (lowNoise(u, vec2(10.0), 201u) + 0.5 * lowNoise(u, vec2(20.0), 202u));
  float iso = smoothstep(0.1, 0.5, lowNoise(u, vec2(7.0), 211u)), all = 0.0;
  vec2 s = vec2(0.0);
  for (int i = 0; i < 8; i++) {
    vec2 d = vec2(LOW_WAYS[i]);
    float off = way - atan(d.y, d.x);
    off -= 3.14159265 * floor(off / 3.14159265 + 0.5);
    float w = 1.0 - smoothstep(0.0, 0.55, abs(off));
    if (w > 0.0) s += w * lowOctaves(u, LOW_WAYS[i], LOW_E, 120u + 16u * uint(i));
    all += w * w;
  }
  s = sqrt(1.0 - iso * iso) * s * inversesqrt(all) + iso * lowOctaves(u, ivec2(0), 1.0, 250u);
  return vec2(s.x / LOW_SPREAD - LOW_MEDIAN, s.y / LOW_FINE_SPREAD);
}

void main() {
  if (uTile >= 0) {
    // (Texel j of the tile holds the field at the torus' texel LOW_TILE t + j - 1, of LOW_TILE LOW_TILES.)
    vec2 t = vec2(uTile % int(LOW_TILES), uTile / int(LOW_TILES));
    vec2 u = (LOW_TILE * t + floor(gl_FragCoord.xy) - 0.5) / (LOW_TILE * LOW_TILES);
    vec2 f = lowField(u);
    float q = round(clamp(0.5 + 0.5 * f.x / LOW_RANGE, 0.0, 1.0) * 65535.0);
    outColor = vec4(floor(q / 256.0), mod(q, 256.0), round(clamp(0.5 + 0.5 * f.y / LOW_RANGE, 0.0, 1.0) * 255.0), 0.0) / 255.0;
    return;
  }
  vec2 uv = floor(gl_FragCoord.xy) / uSize;
  outColor = vec4((0.5 * (weatherAt(uv, 5) + weatherAt(uv, 6))).rgb, weatherLarge(uv));
}
