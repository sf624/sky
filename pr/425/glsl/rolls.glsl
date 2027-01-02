#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

// Bakes the map of the middle clouds' rolls (uRolls in fs, see midCells), once, when middle clouds are first shown:
// a pattern of convection rolls, grown from noise by the Swift-Hohenberg equation, the standard model of them,
//   du/dt = eps u - (q^2 + lap)^2 u + ROLL_WIND div(w w^T grad u) - u^3,
// in units where the rolls' wavenumber is 1 on the mean and a texel is 2 pi / 8: eight texels to a roll. Its rolls
// are packed side by side at an even distance, bend, fork and end, and are no lattice: there is no period in it but
// the map's own. The term with w, a direction, lays them along it (without it: a labyrinth). eps says where rolls
// grow (over 0) and how strong they are; q is the wavenumber there.
// In real space on the map's texels, which wrap (reads at whole texels, wrapped by hand): the nine-point Laplacian,
// and the steps of RKL1, Legendre super-time-stepping (Meyer, Balsara and Aslam 2012): ROLL_STAGES stages a step,
// each the right-hand side once, reach as far as (s^2 + s) / 2 explicit steps. A stage is two draws: the Laplacian of
// the last stage (ROLL_LAP), then the right-hand side, which takes the Laplacian of that again, and the stage's sum
// (ROLL_STAGE). The page's rollParts makes the draws; the numbers that both need are named alike there.
// One of the defines says which draw this is:
//  - ROLL_FIELDS: eps, w and q^2 at each texel;
//  - ROLL_SEED: the noise the pattern grows from (a stripe as a seed stays a perfect grating);
//  - ROLL_LAP, ROLL_STAGE: a stage;
//  - ROLL_MAP: the map that fs reads, from the last stage and the fields.
uniform int uMask;            // the map's size less 1 (a power of two)
uniform sampler2D uY, uY2;    // the last stage and the one before
uniform sampler2D uL;         // the Laplacian of the last stage
uniform sampler2D uP;         // the fields
uniform vec3 uStage;          // the stage's weights: of the last stage, of the one before, of the right-hand side
out vec4 outColor;

const float TAU = 6.28318530718;
// (A texel, 2 pi / 8: 1 / h^2 and 1 / (6 h^2).)
const float IH2 = 1.62113894, IH6 = 0.27018982;
// The pattern's numbers (ROLL in the page, which needs them for the steps' length): how much the direction counts,
// eps on the mean, and how far it and the wavenumber swing about their means (as shares).
uniform vec4 uRoll;
#define ROLL_WIND uRoll.x
// (The amplitude of the rolls of a field: 2 sqrt(eps / 3).)
#define ROLL_AMP (2.0 * sqrt(uRoll.y / 3.0))

float at(sampler2D t, ivec2 p) { return texelFetch(t, p & ivec2(uMask), 0).r; }

#if defined(ROLL_FIELDS)
// A smooth field that repeats with the map: six waves, each a whole number of times across it (k), -1 to 1.
float waves(vec2 x, vec4 k0, vec4 k1, vec4 k2, vec3 ph0, vec3 ph1) {
  float n = cos(TAU * dot(x, k0.xy) + ph0.x) + cos(TAU * dot(x, k0.zw) + ph0.y) + cos(TAU * dot(x, k1.xy) + ph0.z)
          + cos(TAU * dot(x, k1.zw) + ph1.x) + cos(TAU * dot(x, k2.xy) + ph1.y) + cos(TAU * dot(x, k2.zw) + ph1.z);
  return clamp(n / 2.2, -1.0, 1.0);
}
void main() {
  vec2 x = floor(gl_FragCoord.xy) / float(uMask + 1);
  // The rolls' direction: it swings by some 45 degrees each way across the map, by 20 more over some 30 km and by
  // 11 over some 15 km: the rolls bend, and where they cannot follow, they fork and end. (With the slow swing
  // alone: a fingerprint. With twice the faster ones: whorls.)
  float th = 0.3 + 0.5 * sin(TAU * x.x) + 0.25 * sin(TAU * x.y + 1.0)
           + 0.2 * (sin(TAU * (3.0 * x.x - 2.0 * x.y) + 2.0) + 0.7 * sin(TAU * (2.0 * x.x + 5.0 * x.y) + 0.5))
           + 0.1 * (sin(TAU * (7.0 * x.x + 4.0 * x.y) + 4.0) + sin(TAU * (5.0 * x.x - 8.0 * x.y) + 1.3));
  // Stronger and fainter rolls, over some 15 km, and rolls everywhere: where there are none in the layer, fs says
  // (midCells). (Fields of rolls in the pattern itself, with eps under 0 between them, were ringed by their rolls:
  // rolls lie along an edge of eps, and from 40 km each field was a whorl.)
  float eps = uRoll.y * (1.0 + uRoll.z * waves(x, vec4(3.0, 1.0, -2.0, 3.0), vec4(1.0, -4.0, 4.0, 2.0), vec4(-3.0, -3.0, 5.0, -1.0), vec3(0.3, 1.7, 4.1), vec3(2.9, 5.3, 0.9)));
  // The wavenumber, wider and narrower rolls over some 4 km. (All of one width, the map was as even as a
  // fingerprint; a swing of 0.2 over some 10 km spreads the distances between them three times as far, and they
  // stay packed.)
  float q = 1.0 + uRoll.w * waves(x, vec4(8.0, 12.0, -16.0, 4.0), vec4(12.0, -12.0, 4.0, 20.0), vec4(-20.0, -8.0, 16.0, 16.0), vec3(1.1, 2.3, 3.7), vec3(0.2, 4.4, 5.9));
  outColor = vec4(eps, cos(th), sin(th), q * q);
}
#elif defined(ROLL_SEED)
// (lowbias32, as in the other shaders.)
uint ihash(uint x) {
  x ^= x >> 16u;
  x *= 0x7feb352du;
  x ^= x >> 15u;
  x *= 0x846ca68bu;
  x ^= x >> 16u;
  return x;
}
float unit(uint h) { return (float(h >> 8u) + 0.5) / 16777216.0; }
// White noise, a normal deviate of 0.01 a texel (Box and Muller's, from two words of the hash).
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  uint i = uint(p.x) + uint(p.y) * uint(uMask + 1);
  float u1 = unit(ihash(i * 2u + 0x9e3779b9u)), u2 = unit(ihash(i * 2u + 1u + 0x9e3779b9u));
  outColor = vec4(0.01 * sqrt(-2.0 * log(u1)) * cos(TAU * u2), 0.0, 0.0, 1.0);
}
#elif defined(ROLL_LAP) || defined(ROLL_STAGE)
float lap9(sampler2D t, ivec2 p, float c) {
  float e = at(t, p + ivec2(1, 0)) + at(t, p + ivec2(-1, 0)) + at(t, p + ivec2(0, 1)) + at(t, p + ivec2(0, -1));
  float d = at(t, p + ivec2(1, 1)) + at(t, p + ivec2(-1, 1)) + at(t, p + ivec2(1, -1)) + at(t, p + ivec2(-1, -1));
  return (4.0 * e + d - 20.0 * c) * IH6;
}
#if defined(ROLL_LAP)
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  outColor = vec4(lap9(uY, p, at(uY, p)), 0.0, 0.0, 1.0);
}
#else
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float y = at(uY, p);
  float uxx = (at(uY, p + ivec2(1, 0)) + at(uY, p + ivec2(-1, 0)) - 2.0 * y) * IH2, uyy = (at(uY, p + ivec2(0, 1)) + at(uY, p + ivec2(0, -1)) - 2.0 * y) * IH2;
  float uxy = (at(uY, p + ivec2(1, 1)) - at(uY, p + ivec2(-1, 1)) - at(uY, p + ivec2(1, -1)) + at(uY, p + ivec2(-1, -1))) * (0.25 * IH2);
  float l1 = at(uL, p), l2 = lap9(uL, p, l1);
  vec4 f = texelFetch(uP, p, 0);
  float rhs = f.x * y - (f.w * f.w * y + 2.0 * f.w * l1 + l2) - y * y * y + ROLL_WIND * (f.y * f.y * uxx + f.z * f.z * uyy + 2.0 * f.y * f.z * uxy);
  outColor = vec4(uStage.x * y + uStage.y * at(uY2, p) + uStage.z * rhs, 0.0, 0.0, 1.0);
}
#endif
#elif defined(ROLL_MAP)
// The map: r, the pattern over the amplitude of a full field, about -1 in a trough to 1 on a crest; g, how strong
// the rolls are at the place, 0 to about 1: the pattern's envelope, sqrt(u^2 + (grad u / q)^2) over that amplitude
// (a wave's own amplitude wherever on it the place lies; nought where rolls end, between two fields and at a fork's
// middle). fs lays the height's profile over r, so that the map's own filter and its mipmaps smooth the pattern, not
// the profile's narrow seams.
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float y = at(uY, p), q2 = texelFetch(uP, p, 0).w;
  // (The central difference of a wave of eight texels is 0.9 of its slope.)
  vec2 g = vec2(at(uY, p + ivec2(1, 0)) - at(uY, p + ivec2(-1, 0)), at(uY, p + ivec2(0, 1)) - at(uY, p + ivec2(0, -1))) * (0.5 * sqrt(IH2) / 0.9);
  outColor = vec4(y / ROLL_AMP, sqrt(y * y + dot(g, g) / q2) / ROLL_AMP, 0.0, 1.0);
}
#endif
