#version 300 es
precision highp float;
precision highp int;
// The aurora's light along each ray, in kilorayleighs: a march through the
// air from 88 to 500 km, before the scene, which reads it (uPasses, layer
// 3). The split by footprint and height follows Lawlor and Genetti.
// See "Aurora" in docs/design.md for the paper and the data sources.
//
// The light is a map of footprints times a curve of the height. A place's
// footprint is where the line of the magnetic field through it (a dipole's)
// comes down to 110 km: x, km east, and y, km towards the pole from the
// oval's border towards the equator. So the rays follow the field, and meet
// at the magnetic zenith as they do; and one map serves the view from
// below, from aside, from inside and from orbit.
uniform vec2 uRes;       // the frame's size, pixels
uniform vec2 uJitter;    // where the rays cross the frame's pixels
uniform mat3 uCam;       // columns: right, up, forward
uniform float uTan;
uniform float uAlt;      // altitude of the eye, km
uniform float uPass;
uniform mat3 uField;     // columns: magnetic pole, reference meridian, east (local axes)
uniform float uPhase;    // angular distance of that meridian from the peak of the night
uniform vec4 uPoleCos, uEqCos;   // the two borders at 110 km, measured in km from the pole
uniform vec3 uPoleSin, uEqSin;
uniform vec4 uDimCos;
uniform vec3 uDimSin;
uniform vec4 uStorm;     // the body's light, kR; the cores' over the body's; how far the sheets fold; how far they stand in rays
uniform float uRed;      // the red light's share: 1 on a quiet night, more in a storm
uniform float uTime;     // s
layout(location = 0) out uvec4 outAurora;   // green, red and violet, as halves: before the ray's lowest point and past it

const float RG = 6360.0, PI = 3.14159265;
const float LO = 88.0, HI = 500.0, FOOT = RG + 110.0;
// The shares of the light without form, against a sheet's green: green, the red veil, purple; and a sheet's own red and violet.
const float GLOW_G = 0.10, GLOW_R = 0.017, GLOW_V = 0.024, SHEET_R = 0.018, SHEET_V = 0.21;
const float LAP = 15960.0;     // km of x in a full circle about the pole
const int SHEETS = 5, MAIN = 2;   // the sheets, and the brightest of them

// hash12 and hash22 of "Hash without Sine" by David Hoskins (MIT): see THIRD_PARTY_NOTICES.md.
float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec2 hash2(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
// A whole number of cells of about span km each way round the pole.
// Wrap their numbers, not the positions. A neighbouring pair, even
// the two halves of a fold across the join, needs the same two seeds.
float around(float span) { return floor(LAP / span + 0.5); }
float cellAt(float j, float count) { return j - count * floor((j + floor(count * 0.5) + 0.5) / count); }
float line(float x, float span, float drift, float k) {
  float count = around(span);
  float u = x * (count / LAP) + drift, i = floor(u), f = u - i;
  return mix(hash(vec2(cellAt(i, count), k)), hash(vec2(cellAt(i + 1.0, count), k)), f * f * (3.0 - 2.0 * f));
}
// The map turned about c, km: by `a` radians in the middle, less outwards
// and not at all from the radius `size` on. A turn only moves places about,
// so a sheet that crosses it is folded and wound up, and never torn, nor
// made anew as an island.
vec2 turn(vec2 q, vec2 c, vec2 size, float a) {
  vec2 d = (q - c) / size;
  float r = 1.0 - dot(d, d);
  if (r <= 0.0) return q;
  a *= r * r;
  float co = cos(a), si = sin(a);
  return q + (vec2(co * d.x - si * d.y, si * d.x + co * d.y) - d) * size;
}
// Folds: a turn in each cell of `size` km, each growing and easing in its own time.
vec2 folded(vec2 q, vec2 size, float amount, float drift, float k) {
  float count = around(size.x);
  size.x = LAP / count;
  vec2 g = q / size + vec2(k * 7.31 - drift, k * 3.77), cell = floor(g);
  vec2 seed = vec2(cellAt(cell.x, count), cell.y), h = hash2(seed + 57.0 * k);
  float a = amount * (0.35 + 0.65 * sin(6.2832 * (hash(seed + 31.0 * k + 9.0) + uTime / (0.9 * size.y + 25.0)))) * (h.x > 0.35 ? 1.0 : -1.0);
  return turn(q, q + (cell + 0.5 + 0.24 * (h - 0.5) - g) * size, 0.38 * size, a);
}
// The place of the sheet s across the oval, 0 at its border to the equator, 1 at the pole's.
float placeOf(int s) {
  float k = float(s) + 11.0;
  return (float(s) + 0.5 + 0.7 * (hash(vec2(k, 3.0)) - 0.5) + 0.25 * sin(uTime / 700.0 + 2.4 * k)) / float(SHEETS);
}
// A place's footprint, straightened: x along the sheets, y across them.
// coarse: the step along the ray, km, which hides finer turns; wide: the oval's width.
vec2 straight(vec2 q, float coarse, float wide) {
  q.y += 90.0 * (line(q.x, 610.0, uTime * 0.0006, 1.0) - 0.5) + 34.0 * (line(q.x, 190.0, -uTime * 0.003, 2.0) - 0.5);
  float fold = uStorm.z;
  // The large curls: a row of them along the main sheet, far apart, each of
  // its own size and turn, up to a spiral as the storm grows.
  float count = around(460.0), width = LAP / count;
  float g = q.x / width - 0.0006 * uTime, cell = floor(g), seed = cellAt(cell, count);
  vec2 h = hash2(vec2(seed, 77.0)), h2 = hash2(vec2(seed, 78.0));
  float big = mix(85.0, 140.0, h2.x);   // (inside its cell, or its rim would be cut)
  q = turn(q, vec2((cell + 0.5 + 0.28 * (h.x - 0.5) - g) * width + q.x, wide * placeOf(MAIN)), vec2(big * 1.15, big),
    (h.y > 0.3 ? 1.0 : -1.0) * mix(3.0, 6.6, h2.y) * fold * (0.8 + 0.2 * sin(uTime / 90.0 + 6.0 * h.x)));
  float a = 1.0 - smoothstep(7.0, 22.0, coarse);
  if (a > 0.0) {
    q = folded(q, vec2(105.0, 62.0), 2.6 * a * (0.2 + fold), 0.010 * uTime, 2.0);
    q = folded(q, vec2(61.0, 40.0), 2.2 * a * (0.15 + fold), 0.006 * uTime, 3.5);
  }
  a = 1.0 - smoothstep(2.0, 7.0, coarse);
  if (a > 0.0) q = folded(q, vec2(29.0, 19.0), 1.5 * a * (0.1 + fold), 0.03 * uTime, 4.0);
  return q;
}
// (1 + x^2)^-1.5 summed from 0 to x: a sheet's profile, a core with skirts.
float upTo(float x) { return x * inversesqrt(1.0 + x * x); }
// Integral of a unit-area sheet of profile (1+x^2)^(-3/2).
float ribbon(float a, float b, float w) {
  float span = b - a;
  float t = 0.5 * (a + b) / w;
  if (abs(span) < 0.001 * w) return 0.5 / w * pow(1.0 + t * t, -1.5);
  return 0.5 * (upTo(b / w) - upTo(a / w)) / span;
}


void main() {
  vec2 uv = ((gl_FragCoord.xy + uJitter) * 2.0 * AURORA_PASS - uRes) / uRes.y;
  vec3 d = normalize(uCam * vec3(uv * uTan, 1.0)), o = vec3(0.0, RG + uAlt, 0.0);
  float b = -dot(o, d), p2 = dot(o, o) - b * b;     // the ray's lowest point, km from the eye, and its height
  float outer = (RG + HI) * (RG + HI) - p2;
  outAurora = uvec4(0u);
  if (outer <= 0.0) return;
  outer = sqrt(outer);
  float inner = sqrt(max((RG + LO) * (RG + LO) - p2, 0.0));
  // Down to the shell's foot (or the lowest point), and up from it.
  float a0 = max(b - outer, 0.0), a1 = b - inner, b0 = max(b + inner, 0.0), b1 = b + outer;
  bool down = a1 > a0, up = b1 > b0 && !(b > 0.0 && p2 < RG * RG);
  int half_ = down && up ? STEPS / 2 : STEPS, n = (down ? half_ : 0) + (up ? half_ : 0);
  // The steps' offset: without order between pixels (an ordered one draws
  // rings where a sheet folds within a step), evenly spread over the passes.
  float jit = fract(hash(gl_FragCoord.xy + vec2(0.5, 7.3)) + 0.6180340 * uPass);
  vec3 sum[2] = vec3[2](vec3(0.0), vec3(0.0));
  float tWas = 0.0, hWas = 0.0;
  vec3 was = vec3(0.0);
  float alongWas = 0.0;
  float pixel = 2.0 * uTan / uRes.y * AURORA_PASS;
  for (int i = 0; i < STEPS + 2; i++) {
    if (i >= n + (down && up ? 2 : 1)) break;
    // (The points between the steps; each part has one more than its steps.)
    bool first = down && i <= half_;
    int j = first ? i : down ? i - half_ - 1 : i;
    float f = float(j) / float(half_);
    if (j > 0 && j < half_) f += (jit - 0.5) / float(half_);
    f = pow(f, 1.8);
    float t = first ? a1 + (a0 - a1) * f : b0 + (b1 - b0) * f;
    vec3 p = o + d * t;
    float r = length(p), h = r - RG;
    vec3 m = p * uField / r;                         // the place in the field's axes, on the unit sphere
    vec2 cs = length(m.yz) > 1e-6 ? normalize(m.yz) : vec2(1.0, 0.0);
    float phi = atan(cs.y, cs.x);
    float sinF = min(sqrt(max(1.0 - m.x * m.x, 0.0) * FOOT / r), 1.0);   // the line's sine of colatitude at its foot
    float colat = (m.x > 0.0 ? asin(sinF) : PI - asin(sinF)) * FOOT;
    // The oval at this magnetic longitude, including the opposite
    // meridian in a view from the pole. Evaluate its harmonics on the
    // circle so that neither border has a seam.
    vec2 twice = vec2(cs.x * cs.x - cs.y * cs.y, 2.0 * cs.x * cs.y);
    vec4 cosines = vec4(1.0, cs.x, twice.x, twice.x * cs.x - twice.y * cs.y);
    vec3 sines = vec3(cs.y, twice.y, twice.x * cs.y + twice.y * cs.x);
    float eq = dot(uEqCos, cosines) + dot(uEqSin, sines);
    float pole = dot(uPoleCos, cosines) + dot(uPoleSin, sines);
    float ds = abs(t - tWas);
    vec2 q = vec2(phi * (LAP / (2.0 * PI)), eq - colat);
    // Interpolate over the short arc even if the step crosses the join.
    if (j > 0) q.x -= LAP * floor((q.x - was.x) / LAP + 0.5);
    float wide = max(eq - pole, 60.0);
    bool near = q.y > -170.0 && q.y < wide + 170.0;
    vec3 now = vec3(near ? straight(q, ds, wide) : q, colat);
    if (j > 0) {
      vec3 light = vec3(0.0);
      float hm = 0.5 * (h + hWas), cm = 0.5 * (colat + was.z);
      // The light without form that fills the oval between the sheets: green
      // at the sheets' height, in wide patches; the red as one high veil
      // over the oval's side towards the pole, and the purple of the
      // nitrogen under it. All rise from the border to the equator inwards.
      float in_ = (1.0 - smoothstep(eq - 0.6 * wide, eq + 40.0, cm)) * smoothstep(pole - 320.0, pole + 40.0, cm);
      if (in_ > 0.0) {
        float xm = 0.5 * (was.x + now.x), patches = 0.12 + line(xm, 230.0, 0.0009 * uTime, 5.0) * line(cm, 110.0, 0.0, 6.0) * 3.0;
        float veil = (0.5 + 1.8 * line(xm, 340.0, -0.0008 * uTime, 7.0)) / (1.0 + patches);
        float hg = (hm - 116.0) / (hm < 116.0 ? 9.0 : 38.0);
        float g = exp(-hg * hg) / 42.0;
        float red = smoothstep(170.0, 265.0, hm) * exp(-max(hm - 230.0, 0.0) / 85.0) / 130.0;
        float purple = smoothstep(110.0, 165.0, hm) * exp(-max(hm - 150.0, 0.0) / 60.0) / 90.0;
        light += ds * in_ * uStorm.x * vec3(GLOW_G * patches * g, GLOW_R * uRed * veil * red, GLOW_V * veil * purple);
      }
      if (near) {
        for (int s = 0; s < SHEETS; s++) {
          float k = float(s) + 11.0, at = wide * placeOf(s);
          float da = was.y - at, db = now.y - at, dy = db - da;
          if (min(abs(da), abs(db)) > 100.0 && da * db > 0.0) continue;
          float flat_ = abs(dy) < 0.02 ? 1.0 : 0.0;
          float fr = flat_ > 0.0 ? 0.5 : clamp(-da / dy, 0.0, 1.0), x = mix(was.x, now.x, fr), hc = mix(hWas, h, fr);
          // Where along it the sheet shines: the main one nearly
          // everywhere, the others here and there, and weaker.
          float along = line(x, 540.0, 0.0007 * uTime, k), some = line(x, 120.0, -0.006 * uTime, k + 20.0);
          float on = (s == MAIN ? 0.35 + 0.95 * along : 0.75 * hash(vec2(k, 5.0)) * smoothstep(0.35, 0.8, along)) * (0.4 + 1.1 * some);
          if (on <= 0.0) continue;
          // Rays stand in groups, with long stretches of even light between
          // them. Uneven: three widths, over a stretched measure of x. The
          // finest only as far as the pixel shows them.
          float v = 0.35 + 1.3 * hash(vec2(k, 8.0)), dist = 0.5 * (t + tWas) * pixel;
          float group = smoothstep(0.60 - 0.25 * uStorm.w, 0.95 - 0.25 * uStorm.w, line(x, 135.0, -0.004 * uTime, k + 30.0)) * uStorm.w;
          float xw = x + 26.0 * line(x, 37.0, 0.0, k + 35.0) + v * uTime;
          float r1 = line(xw, 31.0, 0.0, k + 40.0), r2 = line(xw - 1.4 * v * uTime, 11.0, 0.0, k + 50.0);
          float r3 = line(xw + 0.7 * v * uTime, 4.1, 0.0, k + 60.0) * (1.0 - smoothstep(1.0, 3.2, dist));
          float rays = 0.08 + 3.4 * r1 * r1 * (0.25 + r2 * r2) * (0.7 + 0.6 * r3);
          float ray = mix(0.45 + 0.7 * r1, rays, group);
          float tall = mix(17.0 + 16.0 * r1, 14.0 + 85.0 * r1 * r2, group);
          // The curve of the height: a bright band over the foot, whole along
          // the sheet, and what rises from it. The foot is sharp in places
          // and soft in others.
          float soft = mix(1.6, 9.0, line(x, 88.0, 0.0, k + 90.0)), foot = 103.0 + 14.0 * line(x, 70.0, 0.0, k + 80.0) - 5.0 * uStorm.w + 0.8 * soft, up_ = max(hc - foot, 0.0);
          float g = ((0.35 + 0.65 * ray) * exp(-up_ / 13.0) + 0.75 * ray * exp(-up_ / tall)) / (1.0 + exp(-(hc - foot) / soft)) / 9.0;
          float hv = (hc - foot + 3.0) / (4.0 + soft);
          float violet = exp(-hv * hv) / 14.0 + 0.05 * (0.4 + r1) * smoothstep(110.0, 160.0, hc) * exp(-up_ / 70.0) / 60.0;
          float red = smoothstep(170.0, 250.0, hc) * exp(-max(hc - 230.0, 0.0) / 70.0) / 120.0;
          // Across it: a body, wide in places, a core here and there, and the
          // red, which spreads far; summed over the step by formula. Wider
          // and as much weaker where the steps are long.
          float blur = 0.25 * ds, thick = 4.0 + 13.0 * line(x, 210.0, 0.0, k + 100.0);
          vec3 w = vec3(length(vec2(thick, blur)), length(vec2(0.9, blur)), 45.0), a = da / w, c = db / w;
          vec3 across = flat_ > 0.0 ? pow(1.0 + a * a, vec3(-1.5))
            : w * vec3(upTo(c.x) - upTo(a.x), upTo(c.y) - upTo(a.y), upTo(c.z) - upTo(a.z)) / dy;
          float body = across.x * 8.0 / w.x, core = across.y * 0.9 / w.y * uStorm.y * some * some;
          light += ds * on * uStorm.x * vec3((body + core) * g, SHEET_R * uRed * across.z * red * (0.7 + 0.6 * r1), SHEET_V * (body + 0.4 * core) * violet);
        }
      }
      // A wider, faint component equatorward of the discrete arcs.
      // The diffuse boundary also limits the reach test in auroraFor.
      // Its oxygen emission fills an area. No extra arc or ray cores.
      if (uRed > 1.0) {
        float dim = dot(uDimCos, cosines) + dot(uDimSin, sines);
        float width = dim - eq;
        if (width > 0.0 && cm < dim + 300.0 && cm > eq - 300.0) {
          float on = smoothstep(0.0, 200.0, width) * smoothstep(eq - 300.0, eq + 25.0, cm);
          float gain = smoothstep(1.0, 7.0, uRed) * on;
          float xm = 0.5 * (alongWas + q.x);
          float p = line(xm, 360.0, uTime * 0.0005, 37.0);
          // More diffuse light at long wavelengths. Taper each component
          // through its edge, allowing for the broad vertical profile of red.
          float g0 = (hm - 114.0) / (hm < 114.0 ? 8.0 : 25.0);
          float g = exp(-g0 * g0) / 29.25;
          float r0 = (hm - 230.0) / (hm < 230.0 ? 58.0 : 86.0);
          float r = exp(-r0 * r0) / 127.62;
          // In the field's own coordinates. Keep these large features
          // independent of the internal folds of the discrete arc.
          float axis = 0.5 * (q.x + alongWas);
          float x_ = axis - 0.08 * uTime;
          float group = 2.0 * line(x_, 145.0, 0.0, 61.0) - 1.0;
          float column = 2.0 * line(x_, 52.0, 0.0, 62.0) - 1.0;
          float grain = 2.0 * line(x_ + 0.12 * uTime, 22.0, 0.0, 63.0) - 1.0;
          // The march averages out details smaller than a step.
          grain *= 1.0 - smoothstep(20.0, 48.0, ds);
          float strength = 0.35 * group + 0.45 * column + 0.20 * grain;
          float envelopePatch = 2.0 * line(x_, 245.0, 0.0, 64.0) - 1.0;
          float edge = 58.0 * group + 44.0 * envelopePatch;
          float green = mix(1.0 - smoothstep(dim - 305.0, dim + 25.0, cm - 0.7 * edge), 1.0 - smoothstep(dim - 75.0, dim + 205.0, cm - 0.6 * edge), 0.49) * (1.0 + 0.48 * envelopePatch + 0.47 * strength) * (0.65 + 0.7 * p);
          float broad = 1.0 - smoothstep(dim - 110.0, dim + 220.0, cm - 0.6 * edge);
          float north = dim + 0.2 * edge;
          float xa = north - was.z, xb = north - colat;
          float span = min(550.0, width);
          float thin = 0.0;
          thin += ribbon(xa - 90.0, xb - 90.0, 32.0);
          thin += ribbon(xa - 290.0, xb - 290.0, 32.0);
          thin *= span / 2.0;
          float rWest = 0.288675 * (q.x - alongWas);
          float xRay = x_ + 0.06 * uTime;
          float fine = line(xRay - rWest, 9.0, 0.0, 73.0) + line(xRay + rWest, 9.0, 0.0, 73.0) - 1.0;
          fine *= 1.0 - smoothstep(1.5 * 9.0, 4.0 * 9.0, abs(q.x - alongWas));
          float amp = 0.29 * column + 0.71 * fine;
          float rays = (1.0 + amp) * (1.0 + amp) / 1.145;
          float red = (0.46 * broad * (1.0 + 0.32 * amp) + 0.54 * thin * rays) * (1.12 - 0.24 * p);
          light += ds * gain * uStorm.x * vec3(0.040 * green * g, 0.058 * red * r, 0.0);
        }
      }
      float off = 4.0 * (fract((phi + uPhase) / (2.0 * PI) + 0.5) - 0.5);
      sum[first ? 0 : 1] += light * (0.25 + 0.75 * exp(-off * off));
    }
    alongWas = q.x;
    was = now;
    tWas = t;
    hWas = h;
  }
  outAurora = uvec4(packHalf2x16(vec2(sum[0].x, sum[1].x)), packHalf2x16(vec2(sum[0].y, sum[1].y)), packHalf2x16(vec2(sum[0].z, sum[1].z)), 0u);
}
