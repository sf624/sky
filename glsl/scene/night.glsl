// hash13 of "Hash without Sine" by David Hoskins (MIT): see THIRD_PARTY_NOTICES.md.
float hash3(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

// noise3's value at a corner of its lattice. Each of the 8 cells around a
// corner reaches it as i + offset, and the compiler may round hash3's
// arithmetic differently in each. Where the hash lands on fract's wrap, one
// cell then got almost 1 and the next 0: a straight cut through the Milky
// Way. floor() hands hash3 the same computed number from every cell.
float lattice(vec3 q) { return hash3(floor(q + 0.5)); }

float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(lattice(i), lattice(i + vec3(1, 0, 0)), f.x),
                 mix(lattice(i + vec3(0, 1, 0)), lattice(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(lattice(i + vec3(0, 0, 1)), lattice(i + vec3(1, 0, 1)), f.x),
                 mix(lattice(i + vec3(0, 1, 1)), lattice(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}

// A sphere lit by the sun. Return its light and the fraction of the
// background it hides. Keep the fade inside the limb narrower than
// the radius even on Low (0.37 is about 1.5 pixels at 1080 rows).
vec2 moonRay(vec3 e, float earth, float seen, float rim, bool detail) {
  float r = length(e);
  if (r >= 1.0) return vec2(0.0);
  vec3 n = e - uMoon * sqrt(1.0 - r * r);
  float seas = detail ? 0.65 + 0.6 * noise3(n * 2.2 + 7.0) : 0.95;
  float light = 0.05 * seas * pow(max(dot(n, uSun), 0.0), 0.6) + earth;
  return vec2(light * seen, 1.0) * (1.0 - smoothstep(1.0 - rim, 1.0, r));
}

// A small moon may fall between pixels. Average over the pixel as
// shown. Averaging the light first would spread the white of a thin
// crescent over the dark side as well. Use a short approximation to
// the screen curve here, then undo it to return the moon's light in
// the same units as before. The page still colours the whole sky once.
float moonResponse(float y) { return sqrt(y / (1.0 + y)); }

vec2 moonPixel(vec3 d, float pix, float tY, vec4 sky[3]) {
  vec3 e = (d - uMoon * dot(d, uMoon)) / MOON_R;
  if (dot(d, uMoon) <= 0.0 || length(e) >= 1.0 + pix / MOON_R) return vec2(0.0);

  // Earthshine follows Lambert's phase law. The Earth's phase angle
  // seen from the moon is the moon's elongation.
  float elong = acos(clamp(dot(uSun, uMoon), -1.0, 1.0));
  float earth = EARTHSHINE * (sin(elong) + (PI - elong) * cos(elong)) / PI;
  float seen = discSeen(uExposure * tY * (uMoonTop / (PI * MOON_R * MOON_R) + EARTHSHINE));
  // One pixel in the camera plane, scaled to a ray of unit length.
  float stepRay = pix * dot(d, uCam[2]);
  float small = smoothstep(0.4, 0.95, stepRay / MOON_R);
  const float RIM = 0.37;
  vec2 centre = vec2(0.0);
  if (small < 1.0) centre = moonRay(e, earth, seen, min(1.5 * pix / MOON_R, RIM), true);
  if (small == 0.0) return centre;

  const int N = 3;
  float light = max(1e-5, 0.6 * uExposure * tY);
  float bg = max(1e-6, 0.6 * uExposure * lightY(sky));
  vec2 total = vec2(0.0);
  for (int j = 0; j < N * N; j++) {
    vec2 q = (vec2(j % N, j / N) + 0.5) / float(N) - 0.5;
    vec3 ray = normalize(d + stepRay * (uCam[0] * q.x + uCam[1] * q.y));
    vec2 sampleMoon = moonRay((ray - uMoon * dot(ray, uMoon)) / MOON_R, earth, seen, RIM, false);
    total += vec2(moonResponse(bg + light * sampleMoon.x), sampleMoon.y);
  }
  vec2 mean = mix(vec2(moonResponse(bg + light * centre.x), centre.y), total / float(N * N), small);
  float v = mean.x * mean.x;
  float disc = max(v / max(1.0 - v, 1e-6) - bg, 0.0) / light;
  return vec2(mean.y > 0.0 ? disc : 0.0, mean.y);
}

// The catalogue cell that holds direction c.
ivec2 starCell(vec3 c) {
  vec3 p = c / (abs(c.x) + abs(c.y) + abs(c.z));
  vec2 uv = p.z >= 0.0 ? p.xy
    : (1.0 - abs(p.yx)) * vec2(p.x >= 0.0 ? 1.0 : -1.0, p.y >= 0.0 ? 1.0 : -1.0);
  return ivec2(clamp(floor((uv * 0.5 + 0.5) * float(GRID)), 0.0, float(GRID - 1)));
}

// The band of the Milky Way, relative to the airglow: a noise pattern, not
// the real clouds, but on the real galactic plane and brighter at its centre.
float milkyWay(vec3 c) {
  const vec3 POLE = vec3(-0.8676, -0.1981, 0.4560);      // north galactic pole
  const vec3 CENTRE = vec3(-0.0550, -0.8734, -0.4839);   // galactic centre
  float b = dot(c, POLE);
  float near = 0.5 + 0.5 * dot(c, CENTRE);
  float clouds = 0.5 * noise3(c * 5.0) + 0.3 * noise3(c * 11.0) + 0.2 * noise3(c * 23.0);
  return (0.8 + 3.0 * near * near) * exp(-b * b / (0.02 + 0.03 * near)) * (0.25 + 1.5 * clouds * clouds);
}

// The aurora of this pixel, kR of its green, red and violet: before the
// ray's lowest point (near) and past it (far). From its pass
// (glsl/aurora.glsl), smoothly between the four rays round this one.
void auroraAt(out vec3 near, out vec3 far) {
  vec2 p = (gl_FragCoord.xy + uJitter) / uAurora - uJitter - 0.5, f = fract(p);
  ivec2 i = ivec2(floor(p)), last = ivec2(ceil(uRes / uAurora)) - 1;
  near = vec3(0.0);
  far = vec3(0.0);
  for (int k = 0; k < 4; k++) {
    ivec2 c = ivec2(k & 1, k >> 1);
    uvec4 u = texelFetch(uPasses, ivec3(clamp(i + c, ivec2(0), last), 3), 0);
    vec2 g = unpackHalf2x16(u.x), r = unpackHalf2x16(u.y), v = unpackHalf2x16(u.z), w = mix(1.0 - f, f, vec2(c));
    near += w.x * w.y * vec3(g.x, r.x, v.x);
    far += w.x * w.y * vec3(g.y, r.y, v.y);
  }
}

// The zodiacal light: sunlight scattered by the dust between the planets,
// in S10 (stars of the 10th magnitude per square degree), from x, the cosine
// of the angle from the sun, and y, the sine of the ecliptic latitude. A fit
// to the table of Leinert et al. (1998, "The 1997 reference of diffuse night
// sky brightness", A&AS 127, 1, Table 16: from the Earth, at 500 nm), within
// 4.5 % rms and 13 % at most of its 182 values and the pole's 60: a cone that
// falls off as the power -2.46 of the angle from the sun, flattened towards
// the ecliptic as seen around the sun (x of the result), over a floor and
// the gegenschein (some 13 degrees across) on a wider glow at the point
// opposite the sun (y). And for the cone as it is drawn (see main), a
// look: z, its brightness along the ecliptic at this
// angle from the sun, and w, its shape across: a band of half width
// ZODI_BAND (to 1/e), 20 degrees at 15 degrees from the sun, narrowing
// fastest near the sun towards 2 (15 at 24 degrees, 9 at 50, 4 at 80),
// with a skirt twice as wide. The fit widens with the
// angle from the sun (it is flattened by the same ratio at every angle):
// drawn as it is, the cone spread into a fan and read as a soft glow on
// the horizon, where the eye sees a cone, widest and brightest at its
// base, whose sides close in all the way to its tip (Trouvelot's drawing
// of 1876; reports from dark sites).
vec4 zodiacal(float x, float y) {
  float e = max(acos(clamp(x, -1.0, 1.0)), 0.035);  // from the sun, radians (at least 2 degrees)
  float s = min(abs(y) * inversesqrt(max(1.0 - x * x * step(0.0, x), 1e-6)), 1.0);   // 0 on the ecliptic, 1 square to it
  float across = 0.252 + 0.748 * exp(-pow(s / 0.419, 1.34));
  float cone = 345.0 * pow(e, -2.46);
  float b = degrees(asin(min(abs(y), 1.0))) / (ZODI_BAND.y + (ZODI_BAND.x - ZODI_BAND.y) * exp(-max(degrees(e) - 15.0, 0.0) / 30.0));
  return vec4(cone * across,
              78.6 * across + 19.3 * exp(-(1.0 + x) / 0.01) + 62.3 * exp(-(1.0 + x) / 0.511),
              cone, 0.85 * exp(-b * b) + 0.15 * exp(-0.25 * b * b));
}

// A glow of the night sky (the Milky Way and the zodiacal cone together, b
// in S10) as it is drawn. x: how many times its own light. A screen's dark
// end hides a faint glow that the dark-adapted eye sees plainly, so a faint
// glow is drawn EYE_GAIN times its light; a bright one shows by itself, and
// the more of it, the less it is raised. By its own brightness alone, at
// every hour: the brightness drawn rises with the real one throughout (by
// 0.375 of it at the least, at 1.7 GLOW_SEEN). From the Milky Way's bright
// clouds (300 to 650 S10) to the cone 22 degrees from the sun (3600) the
// brightness drawn then goes as the number of the eye's threshold steps
// that a glow stands above a sky of 300 S10 (Crumey, 2014: for a large
// area the threshold contrast falls as the fourth root of the background),
// within a quarter; with one factor the cone's base was drawn 5.6 times the
// Milky Way's brightest, where the steps say 2.8.
// y: the share of the air's loss that it bears (main). The air scatters
// light out of every line of sight and the light of the whole sky into it:
// a glow as faint as the sky around it gets back about what it loses, less
// what goes down to the ground (half the loss, as the airglow); a glow far
// brighter than the sky gets back next to nothing and is dimmed nearly as
// a star (Noll et al., 2012, for the zodiacal light from the ground: 0.56
// and 0.71 of a star's loss at 200 and 400 S10).
vec2 glowSeen(float b) {
  float x = b / GLOW_SEEN;
  return vec2(1.0 + (EYE_GAIN - 1.0) / (1.0 + x * x), 1.0 - 0.5 / (1.0 + b / GLOW_AIR));
}
