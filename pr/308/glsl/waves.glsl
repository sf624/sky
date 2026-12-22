#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

// Draws the map of the waves on the sea once, at start: many plane waves,
// each a whole number of times across the map, so that it repeats.
// Layer 0: R, G: the slope along x and z, in units of its rms (0.125 per
// unit, flat at 0.5). B: the slope squared, over 8: averaged over a
// footprint, it tells how much slope the averaged R and G have lost.
// A: streaks along the wind.
// Layer 1 (uLayer 1): fields that make the sea rougher or smoother here
// and there, each a noise of mean 0.5 and rms 0.125 (see addSea). R:
// patches (gusts, cat's paws), 3 to 24 across the map. G: a smoother noise
// whose lines of 0.5 are the slicks, 2 to 10 across. B: rows along the
// wind (windrows), 20 to 80 across it. A: for the breakers (see the foam
// in addSea), the slope down the wind of the longer of layer 0's waves
// (the first LONG of them: 10 to 28 crests across the map), in units of
// its rms like the noises. Read at the size of a band of the waves, it
// lies on that band's crests.
uniform float uSize;
uniform int uLayer;
out vec4 outColor;

const float TAU = 6.28318530718;
const float WIND = 0.4636;          // the wind blows towards (2, 1)

// The integer hash of the noise shader (lowbias32).
uint ihash(uint x) {
  x ^= x >> 16u;
  x *= 0x7feb352du;
  x ^= x >> 15u;
  x *= 0x846ca68bu;
  x ^= x >> 16u;
  return x;
}

// Three random numbers (0 to 1) for wave i, from one hash, as for a cell
// of the noise.
vec3 rnd(int i) {
  uint h = ihash(uint(i) + 0x632be5abu);
  return vec3(h, h << 11u, h << 22u) * (1.0 / 4294967296.0);
}

// A noise of M plane waves, each a whole number of times across the map:
// wavenumbers from k0 to k0 * kr (spread evenly in log), directions about
// a (spread sd: uniform within a +- sd; a full turn at sd = PI),
// amplitudes k^-p; scaled to mean 0.5 and rms 0.125.
float field(vec2 uv, int seed, int M, float k0, float kr, float a, float sd, float p) {
  float s = 0.0, v = 0.0;
  for (int i = 0; i < M; i++) {
    vec3 r = rnd(seed + i);
    float k = k0 * pow(kr, (float(i) + r.x) / float(M));
    float t = a + sd * (2.0 * r.y - 1.0);
    vec2 m = round(k * vec2(cos(t), sin(t)));
    float amp = pow(max(length(m), 1.0), -p);
    s += amp * cos(TAU * (dot(m, uv) + r.z));
    v += 0.5 * amp * amp;
  }
  return 0.5 + 0.125 * s / sqrt(v);
}

// Wind waves: N of them, 10 to 64 crests across the map, with the same
// slope in every octave (a sea in equilibrium). They run within some 70
// degrees of the wind, short-crested; the long ones keep closer to it.
// Wave i: the way it runs (way), times the cosine of its phase at uv.
const int N = 96, LONG = 53;
vec2 wave(int i, vec2 uv, out vec2 way) {
  vec3 r = rnd(i), q = rnd(i + 5000);
  float f = (float(i) + r.x) / float(N);
  float a = WIND + mix(1.1, 1.6, f) * (r.y + r.z - 1.0);
  vec2 m = round(10.0 * pow(6.4, f) * vec2(cos(a), sin(a)));
  way = normalize(m);
  return way * cos(TAU * (dot(m, uv) + q.x));
}

void main() {
  vec2 uv = gl_FragCoord.xy / uSize, way;
  if (uLayer == 1) {
    // (The breakers' slope: less the waves' slope along the wind, so that it is high on the front of a crest.)
    vec2 down = vec2(cos(WIND), sin(WIND)), b = vec2(0.0);
    for (int i = 0; i < LONG; i++) {
      float c = dot(wave(i, uv, way), down), w = dot(way, down);
      b += vec2(-c, 0.5 * w * w);
    }
    outColor = vec4(field(uv, 20000, 48, 3.0, 8.0, 0.0, 3.14159, 0.5),
                    field(uv, 21000, 40, 2.0, 5.0, WIND + 0.25 * TAU, 1.2, 0.7),
                    field(uv, 22000, 40, 20.0, 4.0, WIND + 0.25 * TAU, 0.35, 0.3),
                    0.5 + 0.125 * b.x / sqrt(b.y));
    return;
  }
  vec2 s = vec2(0.0);
  for (int i = 0; i < N; i++) s += wave(i, uv, way);
  s *= sqrt(2.0 / float(N));
  // Streaks: 6 to 40 across the wind, and about twice as long along it.
  const int M = 40;
  float w = 0.0;
  for (int i = 0; i < M; i++) {
    vec3 r = rnd(i + 9000);
    float k = 6.0 * pow(7.0, r.x);
    float a = WIND + 0.25 * TAU + 0.7 * (r.y + r.z - 1.0);
    w += cos(TAU * (dot(round(k * vec2(cos(a), sin(a))), uv) + fract(61.0 * r.x + r.y))) / sqrt(k);
  }
  outColor = vec4(0.5 + 0.125 * s, dot(s, s) / 8.0, 0.5 + 0.165 * w);
}
