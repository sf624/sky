// High and Max take six or more shadow samples per pixel of sea. They
// also resolve fine detail in the light map.
#define SHADOW_FINE (Q_SHADOW_TAPS >= 6)
// The way up through the clouds: 0 up to their base, 1 from their tops.
float shadowClimb() {
  return smoothstep(CB, CT, uAlt);
}
// At SHADOW_K the lines of the light's map are 313 m apart at the eye on
// Low and 78 m on High and Max. On Low a cloud between them can hide the
// sun and still let its glare through. On High and Max gaps and thin dense
// parts blur, and light leaks into the shadows on the sea. Bring the lines
// to 78 m and 20 m under the clouds, giving the distant sea its share of
// the map again as we climb through them. Mid keeps SHADOW_K.
float shadowScale() {
#if Q_LITE || SHADOW_FINE
  return mix(10.0, SHADOW_K, shadowClimb());
#else
  return SHADOW_K;
#endif
}
// The optical depth towards the light at p's height, along the line
// off (km) across the light from p's.
float cloudShadow(vec3 p, vec2 off) {
  return mapDepth(uShadow, shX, shY, uShadowShift, p, off, shadowScale());
}
float cloudShadow(vec3 p) {
  return cloudShadow(p, vec2(0.0));
}

// The optical depth from the eye itself towards the light, for the glare:
// the corner texel of the light's map, drawn each frame (see shadowTexel).
// The map holds the depth from 16 heights 275 m apart, and a read between
// two of them mixes in the cloud under the eye: flying just over a deck or
// a heap, the sun stood in the clear and its glare was missing.
float eyeShadow() {
  if (uCloud <= 0.0) return 0.0;
  float e = texelFetch(uShadow, ivec3(0), 0).x;
  return SHADOW_ENC * e / max(1.0 - e, 1e-4);
}

// How far a read of the light's map at p is spread across the light (km),
// over a disc: by how much the map's texel there is longer one way than the
// other. Far from the eye a texel is drawn out along one axis of the plane:
// from 400 km, on the sea 1300 km off towards a low sun, some 0.1 km across
// the light and 24 km along the plane (about 100 km on the sea, along the
// light). Read at one line, the map showed the clouds' sharp outlines
// across it drawn out along the light: straight streaks a pixel or two
// wide, along the view, in the sun's glitter and in the air over the sea.
// Spread as wide as the texel is long, a read is as coarse both ways. Near
// the eye a texel is square, and the spread nil.
float lightSpread(vec3 p) {
  vec3 x = p - vec3(0.0, RG + uAlt, 0.0);
  vec2 t = mapTexel(vec2(dot(x, shX), dot(x, shY)), vec2(textureSize(uShadow, 0).xy), shadowScale());
  return abs(t.x - t.y);
}
// A line across the light from p's, for a read of the light's map: at the
// share u of the disc of lightSpread (evenly: the root), at the angle a.
vec2 acrossLight(vec3 p, float u, float a) {
  return lightSpread(p) * sqrt(u) * vec2(cos(a), sin(a));
}

// The optical depth of the clouds straight up from p, times the sheet's
// relief where it lies (see shadowTexel).
float columnDepth(vec3 p) {
  vec3 ax, ay;
  mapAxes(vec3(0.0, 1.0, 0.0), ax, ay);
  return mapDepth(uColumn, ax, ay, uColumnShift, p, vec2(0.0), SHADOW_K);
}

// The same on the sea, with soft edges. The sun is a disc, and the light
// that comes through the thin edge of a cloud is spread around it by the
// droplets' forward scattering; so a cloud's shadow fades over a width that
// grows with the way from the cloud down to the sea: SHADOW_PEN radians,
// from clouds about SHADOW_OCC km high (a radius of some 60 m under a high
// sun, 400 m under a low one; along the light it is longer on the sea, by
// 1 / sin of the light's height). On High and Max below the base, that
// spread let too much direct light into shadow. Use the disc alone there
// (SUN_R), without the allowance for forward scattering. Return to the
// wider filter as the map gets coarser on the climb to the tops.
// Read once, the map's contour was the
// edge of the glitter: so bright that it shows white down to a hundredth
// of the light, the glitter was cut along that contour, hard, and with a
// low sun into blocks (a texel is drawn out along the light on the sea).
// The light is averaged across the light instead, SHADOW_TAPS reads at new
// places each frame (jitter), spaced evenly out from the middle (denser
// there: a uniform disc left round blots), and only then made a depth.
// Where the map's texel is drawn out (lightSpread, from orbit), the taps
// also cover a disc as wide as that, evenly (the root of the share: denser
// in the middle, the map's sharp outlines across the light stood in the
// glitter as streaks along it). Each tap reads the line it lies on at the
// sea, so that a tap far up the plane does not leave the clouds' shell
// (as points moved across the light, those that rose over the tops were
// lit: half of the shadow from orbit).
// (The taps run to a bound the compiler cannot know: unrolled, they made
// the scene some 570 instructions longer in Microsoft's compiler and the
// first picture on Direct3D 11 some 1 s later, and the frame no faster.)
const float SHADOW_PEN = 0.035, SHADOW_OCC = 1.5;
const int SHADOW_TAPS = Q_SHADOW_TAPS;
float seaShadow(vec3 p, float jitter) {
  if (uCloud <= 0.0) return 0.0;
  float pen = SHADOW_FINE ? mix(SUN_R, SHADOW_PEN, shadowClimb()) : SHADOW_PEN;
  float r = min(pen * SHADOW_OCC / max(uLight.y, 0.05), 0.75), spread = lightSpread(p);
  float lit = 0.0;
  for (int i = 0; i < LONG_N(SHADOW_TAPS); i++) {
    float a = 6.2832 * jitter + 2.39996 * float(i);   // the golden angle
    float u = (float(i) + jitter) / float(SHADOW_TAPS), ri = max(r * u, spread * sqrt(u));
    lit += exp(-cloudShadow(p, ri * vec2(cos(a), sin(a))));
  }
  return -log(max(lit / float(SHADOW_TAPS), 1e-6));
}

// The light's own that the low clouds let down onto the sea at p diffusely,
// of what open water gets. It leaves their bases over a wide patch: a place
// on the sea takes half of it from within the bases' height around (a matt
// base lights a level sea as h^2 / (h^2 + r^2)^2). So under a deck the water
// gets what a slab lets through (two streams, as throughDeck), and under
// one heap among open sky only that heap's small share of it: the heap's
// shadow is dark, where a slab's light at every shaded place left it half
// lit. LIGHT_TAPS places on the bases' level, drawn by that weight, new each
// frame; each reads the light's map there, the depth of the cloud above it
// towards the light (the scene's program has no texture to spare for the
// column's).
const int LIGHT_TAPS = (SHADOW_TAPS + 1) / 2;
const float LIGHT_MU = 0.03;
float seaThrough(vec3 p, float jitter) {
  if (uCloud <= 0.0) return 0.0;
  vec3 n = normalize(p), ex = normalize(vec3(1.0, 0.0, 0.0) - n * n.x), ez = cross(ex, n);
  float mu0 = max(dot(n, uLight), 0.0), h = CB + 0.2 + uLow.x, sum = 0.0;
  for (int i = 0; i < LONG_N(LIGHT_TAPS); i++) {
    float u = (float(i) + jitter) / float(LIGHT_TAPS), r = h * sqrt(u / (1.0 - min(u, 0.95)));
    float a = 6.2832 * fract(jitter + 0.5) + 2.39996 * float(i);
    float t = uLightShare * cloudShadow(p + CB * n + r * (cos(a) * ex + sin(a) * ez));
    // (About the depth straight up: mu0 t. A light on the horizon has lines
    // some 37 times as long through the shell as it is deep: no less than
    // LIGHT_MU of t. It is rough under a low light, whose lines pass many
    // clouds; the water then takes little of the light's own, by its cosine.)
    float slab = 1.0 / (1.0 + COLUMN * max(mu0, LIGHT_MU) * t);
    sum += max(min((0.5 + 0.75 * mu0) * slab, 1.0) - exp(-t), 0.0);
  }
  return sum / float(LIGHT_TAPS);
}

#ifdef SHADOW_MAP
// One texel of a map's layer: the line through it along dir (plane axes
// ax, ay), from where it rises through the base (or its lowest point, if
// that is higher) to the tops; the depth from each of the layer's four
// heights up. The steps are about SHADOW_DS km long, as many as the line's
// slope asks for, between 24 and 96: a low sun's lines climb the shell
// over tens of km, and with fewer steps they missed most clouds. On High
// and Max the light's map takes all 96 under the clouds, and its least
// count eases to 24 at their tops. Its fine noise stays on at every
// altitude to avoid a sudden change in shadow during a climb.
// Half a step, or the texel, sets how much the field is smoothed. A line that
// climbs the shell under a sun on the horizon is some 240 km long: its
// shadows are as long, and as smooth along the light. A layer marches the
// line from its lowest height on, in the same steps as the lowest layer.
// (One layer a draw: ANGLE on Direct3D 11 compiles a program again for a
// draw into several targets.)
// In the column (uColumnMap 1), a deck's water is not spread evenly: there
// is more of it where its cells and rolls stand higher (in a cloud that
// rises as one, the water grows with the height over the base, so the
// depth with the square of the thickness), and each step counts (1 +
// relief)^2 of its depth: the relief of the sheet there. (As one mean for
// the whole column, at one height, the creases of its cells, straight lines
// between Worley cells, showed from below as tiles with sharp edges.)
uniform vec3 uDir;
uniform float uColumnMap, uLayer;
const float SHADOW_DS = 0.2;
// fromEye: the line through the eye, from the eye on (see eyeShadow).
vec4 shadowTexel(vec2 w, vec3 dir, vec3 ax, vec3 ay, int layer, bool fromEye) {
  float scale = uColumnMap == 0.0 ? shadowScale() : SHADOW_K;
  vec2 v = fromEye ? vec2(0.0) : scale * w / (1.0 - abs(w));
  vec3 q = vec3(0.0, RG + uAlt, 0.0) + v.x * ax + v.y * ay;
  float top = raySphere(q, dir, RG + CT).y;
  // Where the line rises through the base, and through the layer's heights.
  vec2 c = raySphere(q, dir, RG + CB);
  float start = c.y > c.x ? c.y : -dot(q, dir);
  vec4 s;
  for (int k = 0; k < 4; k++) {
    c = raySphere(q, dir, RG + CB + (CT - CB) * float(4 * layer + k) / float(SHADOW_N));
    s[k] = c.y > c.x ? c.y : -dot(q, dir);
  }
  if (fromEye) {
    start = max(start, 0.0);
    s = vec4(start);
  }
  if (top <= s.x) return vec4(0.0);
  vec2 texel = mapTexel(v, uRes, scale);
  bool fine = fromEye || (SHADOW_FINE && uColumnMap == 0.0);
  float least = fine ? mix(96.0, 24.0, shadowClimb()) : 24.0;
  int steps = fromEye ? 96 : int(clamp((CT - CB) / max(dir.y, 0.01) / SHADOW_DS, least, 96.0));
  float ds = (top - start) / float(steps);
  float lod = max(log2(0.5 * max(0.5 * ds, max(texel.x, texel.y)) / TEXEL_KM), 0.0);
  // The depth from the layer's lowest height to each of its heights
  // (below), and to the tops (sum).
  float sum = 0.0;
  vec4 below = vec4(0.0);
  for (int i = fromEye ? 0 : max(int(floor((s.x - start) / ds)), 0); i < steps; i++) {
    float a = start + float(i) * ds;
    if (fromEye) {
      // (Finer near the eye: the steps grow evenly along the line, and the
      // field is smoothed over each step's own half.)
      a = start + (top - start) * float(i * i) / float(steps * steps);
      ds = (top - start) * float(2 * i + 1) / float(steps * steps);
      lod = max(log2(0.25 * ds / TEXEL_KM), 0.0);
    }
    float den = cloudDensity(q - eye() + dir * (a + 0.5 * ds), lod, fine);
    below += den * clamp(s - a, 0.0, ds);
    sum += den * ds;
  }
  vec4 tau = sum - below;
  return tau / (tau + SHADOW_ENC);
}
#ifdef SHADOW_FOUR
// The light's four layers from one march, in shadowTexel's steps. Each
// layer keeps its own sum: a shared one would round differently. The corner
// texel is drawn after it, by shadowTexel.
// (base: 0, from uLayer, so that the heights are not folded.)
void shadowFour(vec2 w, vec3 dir, vec3 ax, vec3 ay, int base, out vec4 o[4]) {
  float scale = uColumnMap == 0.0 ? shadowScale() : SHADOW_K;
  vec2 v = scale * w / (1.0 - abs(w));
  vec3 q = vec3(0.0, RG + uAlt, 0.0) + v.x * ax + v.y * ay;
  float top = raySphere(q, dir, RG + CT).y;
  vec2 c = raySphere(q, dir, RG + CB);
  float start = c.y > c.x ? c.y : -dot(q, dir);
  vec2 texel = mapTexel(v, uRes, scale);
  bool fine = SHADOW_FINE && uColumnMap == 0.0;
  float least = fine ? mix(96.0, 24.0, shadowClimb()) : 24.0;
  int steps = int(clamp((CT - CB) / max(dir.y, 0.01) / SHADOW_DS, least, 96.0));
  float ds = (top - start) / float(steps);
  float lod = max(log2(0.5 * max(0.5 * ds, max(texel.x, texel.y)) / TEXEL_KM), 0.0);
  vec4 s[4], below[4];
  float sum[4];
  int first[4], i0 = steps;
  for (int l = 0; l < 4; l++) {
    for (int k = 0; k < 4; k++) {
      c = raySphere(q, dir, RG + CB + (CT - CB) * float(4 * (base + l) + k) / float(SHADOW_N));
      s[l][k] = c.y > c.x ? c.y : -dot(q, dir);
    }
    below[l] = vec4(0.0);
    sum[l] = 0.0;
    first[l] = top <= s[l].x ? steps : max(int(floor((s[l].x - start) / ds)), 0);
    i0 = min(i0, first[l]);
  }
  for (int i = i0; i < steps; i++) {
    float a = start + float(i) * ds;
    float den = cloudDensity(q - eye() + dir * (a + 0.5 * ds), lod, fine);
    for (int l = 0; l < 4; l++) {
      if (i >= first[l]) {
        below[l] += den * clamp(s[l] - a, 0.0, ds);
        sum[l] += den * ds;
      }
    }
  }
  for (int l = 0; l < 4; l++) {
    vec4 tau = sum[l] - below[l];
    o[l] = tau / (tau + SHADOW_ENC);
  }
}
#endif
#endif
