// The planet's shadow along the view ray o + t d (t from 0 to tmax), for
// light from s: the shadow of a sphere in parallel light is a cylinder of
// radius RG behind it. True, with the span [sa, sb], when the ray passes
// through it; else sa and sb are left as they were. In twilight the march spends samples of their own on the span
// and on the lit air beyond: the light scattered once there rises steeply
// from the shadow's edge, and 20 samples spread over the whole ray left
// layers of colour that came and went with the angle.
bool shadowSpan(vec3 o, vec3 d, float tmax, vec3 s, inout float sa, inout float sb) {
  float ds = dot(d, s), os = dot(o, s);
  vec3 a = d - ds * s, b = o - os * s;
  float A = dot(a, a), B = dot(a, b), C = dot(b, b) - RG * RG;
  float D = B * B - A * C;
  if (A < 1e-12 || D <= 0.0) return false;
  D = sqrt(D);
  float t0 = (-B - D) / A, t1 = (-B + D) / A;
  // Only the half away from the light is in the shadow (os + ds t < 0).
  // (Cut by the chord's middle, the whole chord counted where its middle
  // lay behind the planet: by day the eye is inside the cylinder, and every
  // ray above a curve through the sun was marched as if it crossed the
  // shadow, in 8 samples instead of 20, a step of 1 % across the sky.)
  if (ds > 0.0) t1 = min(t1, -os / ds);
  else if (ds < 0.0) t0 = max(t0, -os / ds);
  else if (os >= 0.0) return false;
  t0 = max(t0, 0.0);
  t1 = min(t1, tmax);
  if (t1 <= t0) return false;
  sa = t0;
  sb = t1;
  return true;
}

// hash12 of "Hash without Sine" by David Hoskins (MIT): see THIRD_PARTY_NOTICES.md.
float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// After Jimenez (2014), "Next Generation Post Processing in Call of Duty: Advanced Warfare".
// Interleaved gradient noise, from a phase of its own for each pixel (a
// hash of the pixel): each pixel steps through IGN's values over the frames
// as before (p shifted by 5.588238 a frame), and the draws of one pixel
// stay tied to each other (offsets of p). Without the phase, all of a
// pixel's draws over the frames were a function of one linear phase across
// the picture, dot(p, k), and so was what their mean missed: the mean over
// frames kept a regular lattice of dots 2 to 3 pixels apart, on the bases
// of low clouds seen from below, faint at rest and plain in flight.
float ignAt(vec2 p, float phase) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)) + phase));
}
float ign(vec2 p) {
  return ignAt(p, hash(gl_FragCoord.xy * 0.731 + 3.1));
}
// The same, from a phase of its own, for a draw that must not be tied to
// ign's at the pixel: the second number of a direction (its angle against
// the first's radius). (Drawn as ign of the pixel's coordinates swapped,
// gl_FragCoord.yx, the two phases differed by 0.0613 (x - y), which IGN's
// 52.98 turned into a quarter of a turn a pixel: the mean kept diagonal
// stripes 4 pixels apart on the low clouds lit through a middle layer.)
float ign2(vec2 p) {
  return ignAt(p, hash(gl_FragCoord.xy * 0.519 + 7.7));
}

// The view from the aircraft: clouds below and a sea under them.

// raySphere for a ray from the eye (o, at height uAlt) and the sphere at
// height h, without its rounding. raySphere takes dot(o, o) - r * r, and at
// 6372 km a float steps by 4 km²; from an eye at the sphere's own height
// (the slider stops on the thin cloud's 12.2, 12.5 and 12.8 km) the
// crossing next to the eye then came out a hair ahead or behind it, as
// each ray's angle rounded. From the base of the thin cloud, rings of rays
// (and a disc under the eye, where dot(o, d) passes a power of two) saw
// through the whole sheet down to the sea, as lit bands. Here c comes from
// the heights, and the near crossing from the far one (their product is c).
vec2 eyeSphere(vec3 o, vec3 d, float h) {
  float b = dot(o, d);
  float c = (uAlt - h) * (2.0 * RG + uAlt + h);
  float D = b * b - c;
  if (D < 0.0) return vec2(1e9, -1e9);
  float q = b < 0.0 ? sqrt(D) - b : -b - sqrt(D);   // the crossing farther from the eye
  if (q == 0.0) return vec2(0.0);
  return b < 0.0 ? vec2(c / q, q) : vec2(q, c / q);
}
// How far a view ray from the eye runs before it enters the air, up to
// tmax: 0 from an eye inside the air, so that the same formula holds below
// and above its top (at the top the entry comes to the eye); tmax for a
// ray from above that misses the air.
float airIn(vec3 o, vec3 d, float tmax) {
  vec2 a = eyeSphere(o, d, RT - RG);
  return a.y < 0.0 ? tmax : min(max(a.x, 0.0), tmax);
}

// How far the eye's height has gone over from the rules tuned up to
// ORBIT_KM.x km to the geometry of a view from orbit, by ORBIT_KM.y (see
// ORBIT_KM in the JS): 0 below, 1 above.
float orbitShare() {
  return smoothstep(ORBIT_KM.x, ORBIT_KM.y, uAlt);
}

// The airglow's layer: the night's own light (uNight straight up) comes
// from a shell of the air near 85 to 100 km up, the oxygen's green line
// and the hydroxyl's bands. Its light along a view ray, from the eye up to
// tmax, is its depth along the ray over its depth straight up: here as the
// mean of a wide shell (AIRGLOW.x to .w km) and a narrow one (.y to .z), a
// layer brightest in its middle. Seen from below, straight up, 1; towards
// the horizon some 6 (a thin layer seen aslant, van Rhijn's factor). Seen
// from above, 1 at the nadir and up to 5.9 just inside the limb, and edge-on along the limb at most 68:
// a thin line, under a black sky (above the layer no ray to space meets it).
const vec4 AIRGLOW = vec4(85.0, 89.0, 96.0, 100.0);
float airglowDepth(vec3 o, vec3 d, float tmax) {
  vec4 inside;
  for (int k = 0; k < 4; k++) {
    vec2 s = eyeSphere(o, d, AIRGLOW[k]);
    inside[k] = max(min(s.y, tmax) - max(s.x, 0.0), 0.0);
  }
  return 0.5 * (inside.w - inside.x) / (AIRGLOW.w - AIRGLOW.x) + 0.5 * (inside.z - inside.y) / (AIRGLOW.z - AIRGLOW.y);
}

// An integer hash: Wellons' lowbias32, as in the noise shader.
uint ihash(uint x) {
  x ^= x >> 16u;
  x *= 0x7feb352du;
  x ^= x >> 15u;
  x *= 0x846ca68bu;
  x ^= x >> 16u;
  return x;
}
