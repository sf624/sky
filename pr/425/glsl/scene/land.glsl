// ---------- Land (a probe, ?land=1) ----------
// The ground's colour and the land mask from NASA's Blue Marble: Next
// Generation (see THIRD_PARTY_NOTICES.md and tools/make-land-tiles.py), in
// tiles of three levels (land/ beside the page): level 0 the whole Earth at
// 12 texels a degree (9.3 km), tiles of 90 degrees; level 1 at 60 a degree
// (1.9 km), tiles of 18; level 2 at 240 a degree (0.46 km), tiles of 4.5.
// Each tile is LAND_C texels of its own and a border of LAND_B of its
// neighbours'. LAND_PASS reads the array on unit 31. The scene reads
// its result on the same unit, leaving the sampler count unchanged.
// Layers 0 to 7 hold level 0, 8 to 23 a window of 4 x 4
// tiles of level 1 round the eye, 24 to 39 one
// of level 2; a tile (ix, iy) of a window is in its slot (ix mod 4, iy mod
// 4). RGB: the colour, as sRGB (decoded by the texture's format): the mean
// of the land's and the water's in the texel (see LAND_SEA); A: how much of
// the texel is land.
uniform highp sampler2DArray uLand;
// The page's axes at the eye (x west, y up, z south) on the Earth's (x to
// 0 N 0 E, z to the north pole): where a point of the sphere lies.
uniform mat3 uLandFrame;
// The three reflectance spectra whose sum, weighed by a linear sRGB colour,
// has that colour in the sun (from the JS: landBasis).
uniform vec4 uLandRGB[9];
// What each layer holds: the tile's ix and iy, how far it has faded in (0
// to 1), and its kind (1: an image; 0: a tile with neither land nor water
// of its own colour, not loaded: the open sea; -1: nothing yet).
uniform vec4 uLandSlot[60];
// The eye in level 1's and level 2's tiles (x east from 180 W, y south from
// the north pole): each level fades out from 1 to 1.5 tiles away from it,
// inside the window it has round the eye.
uniform vec4 uLandEye;
const float LAND_C = 1080.0, LAND_B = 16.0, LAND_EDGE = 16.0, LAND_REACH = 8.0;
const vec3 LAND_DEG = vec3(90.0, 18.0, 4.5);   // degrees a tile
const vec3 LAND_COLS = vec3(4.0, 20.0, 80.0);
// The map's colours are a picture's, not reflectances: its darks are too
// dark and its lights too light (a forest 0.018 of luminance, the Sahara
// 0.42, where they reflect some 0.045 and 0.3). The luminance is mapped as
// LAND_ALBEDO.x times its LAND_ALBEDO.y power, which takes those two there,
// the hue kept (a guess for the probe).
const vec2 LAND_ALBEDO = vec2(0.5, 0.6);
// Under water the tiles hold the water's colour: the image's own open sea,
// a flat colour painted where the image has no measure, as LAND_SEA (its
// sRGB 2, 5, 20, in linear light), and measured water of a colour of its
// own (rivers, lakes, turbid coasts, reefs) as that colour, mixed into
// LAND_SEA where it hands over to the open sea (tools/make-land-tiles.py).
// The water's body is the map's colour from LAND_OWN.x levels of sRGB away
// from LAND_SEA (the tiles' lossy coding moves the flat colour by up to 3
// near a coast) to all of it from LAND_OWN.y, and the sea's own (SEA) under
// that; and only where a read near is mostly water: its share of water from
// LAND_PURE.x (none of the map's colour) to LAND_PURE.y (all of it).
const vec3 LAND_SEA = vec3(0.00060705, 0.00151763, 0.0069954);
const vec2 LAND_OWN = vec2(4.0, 12.0);
const vec2 LAND_PURE = vec2(0.6, 0.9);

// A reflectance (linear sRGB) as a spectrum (A, uLandRGB).
void landSpectrum(vec3 c, out vec4 A[3]) {
  for (int k = 0; k < 3; k++) A[k] = max(c.r * uLandRGB[k] + c.g * uLandRGB[3 + k] + c.b * uLandRGB[6 + k], 0.0);
}

// A colour of the land on the map (linear sRGB) as a reflectance (A): its
// luminance mapped as LAND_ALBEDO says, the hue kept.
void landRefl(vec3 c, out vec4 A[3]) {
  float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
  landSpectrum(c * LAND_ALBEDO.x * pow(max(y, 1e-4), LAND_ALBEDO.y - 1.0), A);
}

// A colour of the water on the map (linear sRGB) as a reflectance: the
// makers' stretch undone (Stockli et al., 2005, table 1: MODIS's
// reflectance r to the level 709.33 r^3 - 1501.33 r^2 + 1047 r, the cubic
// through 0, 25 % at 179, 75 % at 240 that gives the open sea's 0.2, 0.55
// and 2 % its 2, 5, 20), per channel by Newton's method from below. The
// land's mapping (LAND_ALBEDO, a guess fitted to a forest and a desert)
// lifts dark colours some fivefold: the open sea's own flat colour came out
// 0.4, 1 and 4.5 %, and water a level or two off it drew a pale rim along
// every coast. (Water is under 241, where the cubic turns back.)
const vec3 LAND_CUBIC = vec3(709.3333, -1501.3333, 1047.0) / 255.0;
vec3 waterRefl(vec3 c) {
  vec3 v = min(mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)), 240.0 / 255.0);
  vec3 t = v / LAND_CUBIC.z;
  for (int i = 0; i < 3; i++) {
    vec3 f = ((LAND_CUBIC.x * t + LAND_CUBIC.y) * t + LAND_CUBIC.z) * t - v;
    vec3 df = (3.0 * LAND_CUBIC.x * t + 2.0 * LAND_CUBIC.y) * t + LAND_CUBIC.z;
    t -= f / df;
  }
  return t;
}

// One level at p (degrees east of 180 W, south of the north pole), the
// pixel's footprint ga (along) and gc (across) in degrees: its weight a
// (0 where its tile is not there, fading in, too coarse or too fine for the
// footprint, or too far from the eye), its texel (the land's colour and the
// share of land), the water's colour there (wat), and the footprint along
// in its texels (tx); img: 1 where it read an image, 0 where its tile has
// neither land nor water of its own colour; pw: how purely water the read
// that gave wat is (1 - its share of land).
// The layer of tile i of level k (wrapped in x), and how far that tile is
// there: its fade in time where its layer holds it (an image, or the open
// sea), 0 where it does not (not fetched yet, failed, outside the tiles
// published, or another tile in its slot); 1 past a pole, where no tile is.
float landHas(int k, vec2 i, out int layer) {
  // (Wrapped by hand: see "No mod() for a lattice that wraps" in docs/development.md.)
  float cols = LAND_COLS[k];
  i.x -= cols * floor((i.x + 0.5) / cols);
  vec2 q = i - 4.0 * floor((i + 0.5) / 4.0);
  layer = k == 0 ? int(i.x + 4.0 * i.y) : 8 + 16 * (k - 1) + int(q.x + 4.0 * q.y);
  if (i.y < 0.0 || i.y > cols * 0.5 - 1.0) return 1.0;
  vec4 e = uLandSlot[layer];
  return e.w < 0.0 || any(notEqual(e.xy, i)) ? 0.0 : e.z;
}

// Two copies of the same pixels can differ by a few levels after WebP
// compression. Near a join, read both at the same place in their shared
// border. At a corner the two weights multiply. Use the same mix for the
// coast samples as for the centre, and keep the lossless mask from here.
vec4 landRead(int k, vec2 tile, vec2 f, vec2 blend, vec2 uv, float layer, vec2 ga, vec2 gc) {
  vec4 m = textureGrad(uLand, vec3(uv, layer), ga, gc);
  if (blend.x + blend.y > UNSEEN(0.0)) {
    vec2 side = sign(f - 0.5);
    float total = 1.0;
    for (int n = 0; n < LONG_N(3); n++) {
      vec2 o = n == 0 ? vec2(side.x, 0.0) : n == 1 ? vec2(0.0, side.y) : side;
      float w = n == 0 ? blend.x : n == 1 ? blend.y : blend.x * blend.y;
      vec2 next = tile + o;
      if (w > 0.0 && next.y >= 0.0 && next.y < 0.5 * LAND_COLS[k]) {
        int at;
        if (landHas(k, next, at) > 0.0 && uLandSlot[at].w > 0.5) {
          vec2 shift = o * (LAND_C / (LAND_C + 2.0 * LAND_B));
          m.rgb += w * textureGrad(uLand, vec3(uv - shift, float(at)), ga, gc).rgb;
          total += w;
        }
      }
    }
    m.rgb /= total;
  }
  return m;
}

vec4 landLevel(int k, vec2 p, vec2 ga, vec2 gc, out float a, out float tx, out float img, out vec3 wat, out float pw) {
  float deg = LAND_DEG[k], cols = LAND_COLS[k];
  // (f from the row as held at the poles: at a pole t.y is the rows' end,
  // the last row's far edge, not the next row's near one.)
  vec2 t = p / deg, tile = floor(t);
  tile.y = clamp(tile.y, 0.0, cols * 0.5 - 1.0);
  vec2 f = t - tile;
  tile.x -= cols * floor((tile.x + 0.5) / cols);
  int layer;
  a = landHas(k, tile, layer);
  vec4 e = uLandSlot[layer];
  img = 0.0;
  wat = LAND_SEA;
  pw = 1.0;
  tx = length(ga) / deg * LAND_C;
  if (a <= 0.0) return vec4(0.0);
  float minor = length(gc) / deg * LAND_C;
  // Towards a neighbour that is not there (or still fading in), the level
  // fades out over its last LAND_EDGE texels, to that neighbour's own
  // weight at the edge: both sides of an edge weigh the level by the
  // product of the tiles that meet there, so that it hands over to the
  // coarser level without a line (along the edge of the tiles published,
  // beside a tile that failed, while one loads). A corner's tile counts by
  // the nearer of its two edges' distances.
  vec2 lo = smoothstep(0.0, LAND_EDGE, f * LAND_C), hi = smoothstep(0.0, LAND_EDGE, (1.0 - f) * LAND_C);
  if (min(min(lo.x, lo.y), min(hi.x, hi.y)) < 1.0) {
    for (int n = 0; n < LONG_N(9); n++) {
      vec2 o = vec2(n % 3 - 1, n / 3 - 1);
      float sx = o.x < 0.0 ? lo.x : o.x > 0.0 ? hi.x : 0.0, sy = o.y < 0.0 ? lo.y : o.y > 0.0 ? hi.y : 0.0;
      float w = o.x == 0.0 ? sy : o.y == 0.0 ? sx : max(sx, sy);
      int l;
      if (n != 4 && w < 1.0) a *= mix(landHas(k, tile + o, l), 1.0, w);
    }
  }
  if (k > 0) {
    // Hands over to the coarser level from a footprint of 2 to 4 texels
    // (16 to 32 along): a level reads its mips 0 to 2, whose reach the
    // border holds (along, 16 texels and the filter's own at the end of
    // the hand-over, where the level weighs nearly nothing).
    a *= 1.0 - smoothstep(1.0, 2.0, log2(max(max(tx * 0.125, minor), 1e-6)));
    vec2 eye = k == 1 ? uLandEye.xy : uLandEye.zw, dt = abs(t - eye);
    dt.x = min(dt.x, cols - dt.x);
    a *= 1.0 - smoothstep(1.0, 1.5, max(dt.x, dt.y));
  }
  if (a <= 0.0 || e.w < 0.5) return vec4(0.0);
  img = 1.0;
  float s = 1.0 / (LAND_C + 2.0 * LAND_B), per = LAND_C * s / deg;
  vec2 uv = (LAND_B + f * LAND_C) * s;
  // Only the finest tiles at close range. A neighbour's weight relative
  // to this tile is one on the join and zero two texels into the tile.
  vec2 blend = vec2(0.0);
  if (k == 2 && tx < UNSEEN(2.0)) {
    vec2 edge = min(f, 1.0 - f) * LAND_C;
    vec2 w = (1.0 - smoothstep(-2.0, 2.0, edge)) * (1.0 - smoothstep(0.5, 2.0, tx));
    blend = w / (1.0 - w);
  }
  vec4 m = landRead(k, tile, f, blend, uv, float(layer), ga * per, gc * per);
  // Where the footprint is smaller than a texel, the mask is read through a
  // cubic B-spline (four bilinear reads, after Sigg and Hadwiger, 2005):
  // read bilinearly, the line where it crosses a half bends at every
  // texel's edge, and from 11 km a coast was a chain of straight pieces.
  if (tx < UNSEEN(1.0)) {
    vec2 c = LAND_B + f * LAND_C - 0.5, j = floor(c), g = c - j;
    vec2 w0 = (1.0 - g) * (1.0 - g) * (1.0 - g) / 6.0, w3 = g * g * g / 6.0;
    vec2 w1 = (4.0 - 6.0 * g * g + 3.0 * g * g * g) / 6.0;
    vec2 g0 = w0 + w1, x0 = (j - 0.5 + w1 / g0) * s, x1 = (j + 1.5 + w3 / (1.0 - g0)) * s;
    float l = float(layer);
    float b = g0.y * (g0.x * textureLod(uLand, vec3(x0.x, x0.y, l), 0.0).a + (1.0 - g0.x) * textureLod(uLand, vec3(x1.x, x0.y, l), 0.0).a)
            + (1.0 - g0.y) * (g0.x * textureLod(uLand, vec3(x0.x, x1.y, l), 0.0).a + (1.0 - g0.x) * textureLod(uLand, vec3(x1.x, x1.y, l), 0.0).a);
    m.a = mix(b, m.a, smoothstep(0.25, 1.0, tx));
  }
  wat = m.rgb;
  pw = 1.0 - m.a;
  // A coast. A texel's colour is the mean of its land's and its water's
  // (by the share of land, A). Read as it is, the water along a coast took
  // the land's colour over a texel or more (a pale rim on the sea: the
  // land's colour as the water's body, under the sky's mirror) and the land
  // the water's. So four reads round the pixel, a texel or more off along
  // the footprint's axes, and the read at the pixel give the land's colour
  // from those that are most land (each weighed by its share to the 8th
  // power) and the water's from those that are most water; taken in as the
  // read nears a coast. (Least squares on the reads as means of two colours
  // smeared a pale halo a texel wide over the sea: the tiles' lossy coding
  // gives a coast's texels the other side's tint.)
  // The four reads stay inside the tile's border (LAND_B): their footprint
  // along is cut to LAND_REACH texels, and their offsets with it, so that
  // with the filter's own reach (the footprint across is at most 4 texels
  // where the level weighs: mip 2) they reach some 14 texels past the
  // pixel. (Uncut, they reached 20 texels at a footprint of 16 along, and
  // 36 in the hand-over to the coarser level: past the border the edge's
  // texels repeat, and the two sides of a tile's edge read different
  // colours there.)
  float near = smoothstep(0.0005, 0.02, m.a) * (1.0 - smoothstep(0.98, 0.9995, m.a));
  if (near > UNSEEN(0.0)) {
    vec2 ra = ga * per * min(1.0, LAND_REACH / max(tx, 1e-6)), rc = gc * per;
    vec2 ea = ra * max(1.0, s / max(length(ra), 1e-9)), ec = rc * max(1.0, s / max(length(rc), 1e-9));
    vec2 o1 = 0.5 * (ea + ec), o2 = 0.5 * (ea - ec);
    float l = float(layer), ka = pow(m.a, 8.0) + 1e-6, kw = pow(1.0 - m.a, 8.0) + 1e-6, pr = pw;
    vec3 cl = ka * m.rgb, cw = kw * wat;
    for (int i = 0; i < LONG_N(4); i++) {
      vec2 o = (i < 2 ? o1 : o2) * ((i & 1) == 0 ? 1.0 : -1.0);
      vec4 r = landRead(k, tile, f, blend, uv + o, l, ra, rc);
      float a8 = pow(r.a, 8.0), w8 = pow(1.0 - r.a, 8.0);
      cl += a8 * r.rgb; ka += a8;
      cw += w8 * r.rgb; kw += w8;
      pr = max(pr, 1.0 - r.a);
    }
    m.rgb = mix(m.rgb, cl / ka, near);
    wat = mix(wat, cw / kw, near);
    // (Taken in with the rest: as max(pw, ...) alone it stepped where near begins.)
    pw = mix(pw, pr, near);
  }
  return m;
}

// The share of land at pg on the sphere, seen along d from t away, its
// reflectance (A), and the water's body there (W: SEA, or the map's colour
// of the water, see LAND_SEA).
#ifdef LAND_PASS
vec3 groundStep(vec3 n);
float coverAt(vec2 p, vec3 earth, vec3 delta, float pixel, float old, inout vec4 body, out vec4 use);
void groundDetail(inout vec3 colour, vec3 up, vec3 delta, vec3 da, vec3 db, vec4 use);
#ifdef AERIAL
void aerialColour(inout vec3 colour, vec3 base, vec3 up, vec3 delta, vec2 da, vec2 db);
#endif
float materialAt(vec3 pg, vec3 d, float t, out vec3 albedo, out vec4 water) {
  albedo = vec3(0.0);
  water = vec4(0.0);
  vec3 n = normalize(pg);
  vec3 g = uLandFrame * n;
  // (The latitude from the distance to the axis: asin(g.z) near a pole
  // took g.z's steps of 6e-8 for steps of 2 km round it, rings, and where
  // it came to the pole itself, the tile's other edge: wedges of 72 S's
  // coast round the south pole. At the pole itself every longitude is
  // the same: atan(0, 0) is not defined.)
  float rxy = length(g.xy), lat = atan(g.z, rxy), lon = rxy > 0.0 ? atan(g.y, g.x) : 0.0;
  float cl = max(cos(lat), 1e-3);
  vec2 p = vec2(lon / PI * 180.0 + 180.0, 90.0 - lat / PI * 180.0);
  // The pixel's footprint on the ground (as on the sea, addSea), turned
  // into degrees east and south at that place.
  float cv = max(dot(n, -d), 0.0);
  float across = 2.0 * uTan / uRes.y * Q_FRAME * t, along = across / max(cv, 0.02);
  vec3 dh = d - n * dot(d, n);
  vec3 ua = dot(dh, dh) > 1e-8 ? normalize(dh) : normalize(cross(n, vec3(0.0, 0.0, 1.0)));
  vec3 ea = uLandFrame * (along * ua), ec = uLandFrame * (across * cross(n, ua));
  vec3 east = normalize(vec3(-g.y, g.x, 0.0) + vec3(1e-6, 0.0, 0.0)), north = cross(g, east);
  vec2 per = vec2(1.0 / cl, -1.0) * (180.0 / (PI * RG));
  vec2 ga = per * vec2(dot(ea, east), dot(ea, north)), gc = per * vec2(dot(ec, east), dot(ec, north));
  // The levels from the finest, each over what is left of the coarser
  // (rest): a tile not there yet leaves its place to the level under it,
  // and level 0 to the sea. The water's colour (wat) likewise, a tile
  // without an image and what is left being the open sea.
  float rest = 1.0, alpha = 0.0, cw = 0.0, tw = 0.0, tx = 0.0, pure = 0.0;
  vec3 col = vec3(0.0), wat = vec3(0.0);
  for (int k = 2; k >= 0; k--) {
    float a, x, img;
    vec3 wk;
    float pk;
    vec4 m = landLevel(k, p, ga, gc, a, x, img, wk, pk);
    pure += rest * a * pk;
    if (a <= 0.0) continue;
    float w = rest * a;
    alpha += w * m.a;
    col += w * img * m.rgb;
    cw += w * img;
    wat += w * wk;
    tx += w * x; tw += w;
    rest *= 1.0 - a;
    if (rest <= 0.0) break;
  }
  wat += rest * LAND_SEA;
  pure += rest;
  // How far the water's colour is from the open sea's, in levels of sRGB:
  // the body is the map's by that, the sea's own over the open sea. Where
  // no read near is mostly water (a channel narrower than two texels, the
  // band along a coast), the water's colour holds the land's and the coding's
  // tint of it: a pale or green rim; there the body is the sea's (LAND_PURE).
  vec3 sl = mix(12.92 * wat, 1.055 * pow(wat, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, wat)) * 255.0;
  vec3 ds = abs(sl - vec3(2.0, 5.0, 20.0));
  float own = smoothstep(LAND_OWN.x, LAND_OWN.y, max(max(ds.r, ds.g), ds.b)) * smoothstep(LAND_PURE.x, LAND_PURE.y, pure);
  if (own > UNSEEN(0.0)) water = vec4(waterRefl(wat), own);
  if (alpha <= 0.0 || cw <= 0.0) return 0.0;
  // A coast as sharp as the footprint where the texels are larger than it,
  // the mask's own mean where it is as large as they are.
  float w = clamp(tx / tw, 0.002, 0.5);
  float share = smoothstep(0.5 - w, 0.5 + w, alpha / (1.0 - rest));
  vec4 use;
  vec3 delta = groundStep(n);
  if (uLandOn > 1.0) share = coverAt(p,g,delta,along,share,water,use);
  share *= 1.0 - rest;
  if (share <= 0.0) return 0.0;
  albedo = col / cw;
  if (uLandOn > 1.0) {
    groundDetail(albedo,g,delta,ea,ec,use);
#ifdef AERIAL
    aerialColour(albedo,col/cw,g,delta,ga,gc);
#endif
  }
  return share;
}
#else
float materialRead(out vec4 A[3], out vec4 W[3], out float light) {
  uvec4 p = texelFetch(uSurface, ivec2(gl_FragCoord.xy), 0);
  vec2 s = unpackHalf2x16(p.w);
  light = s.y;
  W = SEA;
  if (p.z != 0u) {
    vec4 water = vec4(uvec4(p.z,p.z>>8u,p.z>>16u,p.z>>24u)&uvec4(255u))/255.0;
    vec4 B[3];
    landSpectrum(water.rgb*water.rgb, B);
    for (int k = 0; k < 3; k++) W[k] = mix(SEA[k], B[k], water.a);
  }
  if (s.x > 0.0) {
    vec3 c = vec3(uvec3(p.y, p.y >> 10u, p.y >> 20u) & uvec3(1023u)) / 1023.0;
    landRefl(c*c, A);
  }
  return s.x;
}
#endif

// The ground's light at pg: a matt surface lit by the light through the air
// and the clouds (down.x, as the sea's body) and by the sky (down.y, as the
// sea's body), by its share; no waves, glitter, foam or mirror.
void addLand(vec3 pg, vec3 d, vec3 od, float extM, float vis, vec2 down, float share, vec4 A[3], float direct, inout vec4 L[3]) {
  vec3 n = normalize(pg), ps = pg + n * 0.001;
  float c = uLandOn > 1.0 ? direct : dot(n, uLight);
  float height = max(length(pg)-RG, 0.0);
  vec4 msS[3], msM[3];
  multiScatter(height, dot(n, uSun), msS);
  multiScatter(height, dot(n, uMoon), msM);
  vec3 ol = uLightI > 0.0 && c > 0.0 ? depthToTop(ps, uLight) : vec3(0.0);
  for (int k = 0; k < 3; k++) {
    vec4 T = share * vis * exp(-(uBR[k] * od.x + extM * uMA[k] * od.y + uBO[k] * od.z));
    vec4 lit = uLightI > 0.0 && c > 0.0 ? uLightI * exp(-(uBR[k] * ol.x + extM * uMA[k] * ol.y + uBO[k] * ol.z)) * (down.x * c / PI) : vec4(0.0);
    L[k] += T * A[k] * (lit + down.y * 1.6 * (uSunI * msS[k] + uMoonI * msM[k]));
  }
}
