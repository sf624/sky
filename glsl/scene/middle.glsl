// ---------- The middle clouds ----------
// A second shell for altocumulus and altostratus. Its base can lie below
// CT, the top of the low shell. The JS uses lowTop to keep this base
// above the estimated tops of the low clouds. The density comes from
// noise (cells, a sheet, or both: midCells, midSheet), marched in a pass of
// its own (MID_PASS, midClouds) and joined to the scene as a third layer.
// These lines are in the programs only on a page that has middle clouds:
// makeSky takes the lines between "//[ middle clouds" and "//]" out of the
// others' text (and puts those after "//| without" in their place), so a
// page without them compiles the text it had before there were any.
// The layer's record, one uniform: its amount (0: none), its form (0: a
// sheet, altostratus, to 1: cells, altocumulus; between them both, each by
// its share), its base and its depth (km).
uniform vec4 uMid;
uniform float uMidRolls;

// Rays to the sun in the last row of the middle pass.
int sunSamples() { return min(64, int(ceil(uRes.x / Q_PASS))); }
// The map of the rolls (the shader "rolls" draws it once, see rollParts in the JS): ROLL_KM wide, a whole share of
// the weather map, 125 m a texel. r: the pattern of the rolls, about -1 in a trough to 1 on a crest, a roll every
// kilometre (0.75 to 1.4 km); g: how strong the rolls are at the place, 0 (none) to about 1.
uniform sampler2D uRolls;
#ifndef Q_ROLL_KM
#define Q_ROLL_KM 128.0
#endif
const float ROLL_KM = Q_ROLL_KM;
// Its depth straight up over each place is layer 4 of uShadow (on a level
// plane through the eye, warped as the others; see MID_MAP and midColumn),
// read where things were when it was drawn.
uniform vec2 uMidShift;
const float MID_KM = 6.4;            // the tile of the sheet's noise and of the fine noise (a whole share of the weather map)
const vec2 MID_SIGMA = vec2(8.0, 45.0); // extinction of a dense part, per km: a sheet's (times its thick and thin places, MID_THICK), the cells'
const float MID_FULL = 0.5;          // the density (0 to 1) that is as dense as that
const float MID_DETAIL = 5.0;        // its fine noise: tiles per tile
// A sheet's thick and thin places (see midSheet): its extinction is MID_SIGMA.x times a factor that varies from place
// to place, MID_THICK_MEAN on the mean and between MID_THICK_MIN and MID_THICK_MAX: an optical depth straight up of
// some 7 to 35, as an altostratus has (the sun's disc shows through the thinnest places only). The factor is 2 to the
// power of MID_THICK_GAIN times a sum of the noise's scales about their means, each with its weight (MID_THICK: x
// patches of some 4 to 8 km, y of 1.6 to 3 km, z of 0.8 to 1 km, w streaks along the wind).
// Thick on the mean so that the thin places still hide the sea from above: about a mean of 1 (a depth of 2 to 10 in
// the thin places) the sheet from above was torn, dark grey where the sea showed through.
const vec4 MID_THICK = vec4(1.6, 1.4, 1.2, 0.25);
const float MID_THICK_GAIN = 1.5, MID_THICK_MEAN = 2.0, MID_THICK_MIN = 0.7, MID_THICK_MAX = 4.0;
// The least cosine of the sun's light to a sheet's top, for the light that comes back out of it (see midClouds): what
// comes back leaves near where it went in, the swells' faces towards the sun, which take it more steeply than the
// level does. (Cells stand up, and a low sun lights their sides: 0.35.) What goes through to the base has spread
// over many swells, and takes the sun's light by its height alone.
const float MID_SHEET_SUN = 0.2;
// The cells' map: a cut through the noise, the same at every height. Not a
// level slice of its tile but an oblique one (two vectors at right angles, of
// 256 / 58.8 and 256 / 60.2 km to the tile: its Worley cells are of 1.1 km,
// 540 and 270 m; and the cut's normal), whose depth in the noise wanders with
// the weather map. A level slice showed the same tile of cells everywhere,
// the largest in the same places: from 40 km, with thousands of them in view,
// a lattice over the whole layer. The vectors are whole numbers over the
// weather map's 256 km, so the cut still repeats with the map (and only with
// it: no nearer place in the cut is within 0.08 of a tile of the same place in
// the noise for 10 km, and the wandering depth takes those apart).
// (Until #135 the cut was read at the sample's height too, 0.65 of a small
// cell further through the layer's depth: cells cut from noise in three
// dimensions, torn every way, a popcorn of crumbs from above and from below.
// Read at the place alone, a cell is one upright dome with one outline.)
const vec3 MID_CUT_X = vec3(-49.0, 27.0, 18.0) / 256.0, MID_CUT_Z = vec3(6.0, -26.0, 54.0) / 256.0, MID_CUT_UP = vec3(0.5441, 0.7780, 0.3141);
// (midLump: the lumps of the cells at the place of the last call with `fine`, 0 to 1, 0.5 at a tuft's rim; see there.)
// (midGap, of the last call: how far the place is, in km straight up or down, from where the column at the place has
// cloud; 1 where the column has none at all. Nought within it. The march strides only where this allows.)
float midLump, midGap;
// (midCol: the cells' optical depth straight up through the layer at the place of the last call, from their map alone,
// without the fine noise: what the pass shades a cell by, see midClouds.)
float midCol;
// (midSides: how far the place of the last call is, in km, over its cell's floor (x) and under its cell's top (y).)
vec2 midSides;
// (midMottle: the sheet's mottle at the place of the last call of midSheet, 0 to 1, 0.5 on the mean: it takes the
// place of midLump for a sheet, see midDensity.)
float midMottle = 0.5;
// The field's order over tens of km, from the weather map (see midCells):
//  - MID_EDGE: where cells stand. x, y: the amount at which half the map is field, and how fast the field grows with
//    the amount; z: how much the map's detail (under some 20 km: clusters, lanes, its streets) counts beside its systems
//    (2.5); w: how steeply the cells shrink apart at a field's edge. (At 1.5, with the detail counting 2.5 as the systems
//    and the map read over 4 km, most of the map was the edge: an even sprinkle of shrunken cells everywhere, the same
//    from the horizon to the nadir, with no field, lane or gap in it.)
//  - MID_PACK: how closely the cells of a field stand, from region to region (the map's G over some 20 km, times x):
//    from y more than the amount's own to z more: cells with seams between them, wider or narrower. (From 0.3 less,
//    as until #135's second state, half the regions were open cells with gaps as wide as themselves: from above, white
//    dots on the sea, side by side.)
//  - MID_SEAM: over x, what widens the cells counts w times: the seams between packed cells stay, and their domes keep
//    unlike heights. (Without it packed cells ran together into flat plates with jigsaw outlines.)
//  - MID_STREET: where the field stands in streets (the map's R elsewhere, over some 10 km, from x to y), the map is
//    read over z texels (1.1 km, not 4 km: its streets of 5 km and their finer ones show), and its detail widens or
//    narrows the cells within a field by w: bands, ranks and lanes inside the fields, not only at their edges.
const vec4 MID_EDGE = vec4(0.6, 1.3, 4.0, 5.0), MID_STREET = vec4(0.45, 0.55, 2.2, 6.0);
const vec3 MID_PACK = vec3(4.0, 0.3, 1.0);
//  - MID_FLOOR: the floor of a field's body. Where the field is whole (the threshold from z to w, so not in its fringe)
//    no place is lower than a height of x (where the cells stand widest) to y (closest) over the threshold: the seams
//    between the cells and the troughs between the rolls are thin low cloud, not clear air, and the field is a deck with
//    relief: from above, tops with shaded seams, where it was dots on the sea; from below, grey cells in a pale sheet
//    that lets the blue through only in places. MID_FLOOR_MORE: x, how much of the lumps and the fine noise counts on
//    a floor (whole, they cut it into crumbs; they count whole again on a roll's crest, well over the floor: a roll
//    has no outline in the map's noise as a cell has, and without them it was a smooth bar); y, how much lower the
//    floor is among rolls (dark troughs between them from above; none where the rolls are streets, MID_ROLL_OPEN);
//    z, how much higher at the top of the slider.
//    MID_LESS: with the floor a field's body is whole, where it was two thirds cells and a third gaps, so the same
//    amount covered half as much again (0.53 of the view straight down from 40 km at the altocumulus weather's 0.55,
//    main 0.34). The fields' edge takes the amount as that much less, up to 0.6, and the whole of it from 0.9: the
//    weather keeps its sky between the fields, and the top of the slider its closed deck.
const vec4 MID_FLOOR = vec4(0.6, 0.9, -0.2, 0.5);
const float MID_LESS = 0.18;
const vec3 MID_FLOOR_MORE = vec3(0.35, 0.4, 0.3);
const vec2 MID_SEAM = vec2(0.35, 0.3);
//  - MID_FRINGE: a field's fringe. Further than x under the field's threshold the cells shrink y times as slowly with
//    the map: a margin some kilometres wide of cells ever smaller, lower, thinner and further apart, not a coastline
//    of full cells. z: how dense the veil between them may be (of MID_FULL), by the region.
//  - MID_SHUT: over an amount of x the map counts less, down to y of itself at 1, and the cells stand closer, by z, and higher, by w:
//    the top of the slider is a layer nearly closed, cells with seams (with the map whole, clear lakes stayed, 0.54 of
//    the sky covered).
const vec3 MID_FRINGE = vec3(0.4, 0.35, 0.35);
const vec4 MID_SHUT = vec4(0.7, 0.25, 1.0, 0.5);
// A cell, from the noise's Worley cells (1 at a cell's middle): its height over the field's threshold is the noise
// less x, over y, and z times the next size's; over the threshold a cell rises to that height over 1 + w times it
// (so that the tallest do not all end at the layer's top, a ruled line). So steep, the lowest sixth of the noise is
// under the threshold of the closest field: packed cells keep clear seams between them, the net of blue gaps of a
// perlucidus. (At 0.22 and 0.3, as until #135, a field was cells apart or one plate, with nothing between.)
// (In a field's body the seams are not clear air but thin low cloud: MID_FLOOR.)
const vec4 MID_CELL = vec4(0.39, 0.2, 0.8, 0.6);
const float MID_RAG = 1.2;
// Rolls (altocumulus undulatus, cloud streets): in regions of the map the cells stand in rolls side by side, a
// kilometre apart, that bend, fork and end. Their pattern is a map of its own (uRolls: grown once from noise by the
// equation of convection rolls, see the shader "rolls"), not the noise: rolls at an even distance that are no
// lattice need a pattern that has settled into them. The map gives the height across a roll, and the cells ride
// along it: a roll is a row of lumps run together, with a seam to the next. Cover stays with the weather map.
//  - MID_ROLL_IN: where. The map's regions (its R less its G elsewhere, over some 10 km, times z) against the
//    layer's rolls (uMidRolls, ?midrolls: 0 none, 0.5 about half the regions, 1 all; w): rolls from x to y. And
//    MID_ROLL_AMP: only where the pattern is strong (its envelope from x to y; it is nought at a fork's middle
//    and where a roll ends), so a region of rolls fades into cells over a few kilometres, with no edge.
//  - The height across a roll: the pattern over its envelope (no less than MID_ROLL_AMP.z: faint rolls stay low),
//    as pow(0.5 + 0.5 u, MID_ROLL_SEAM): rounded tops and seams, wide valleys where the cells of a region stand
//    wide apart (x) to narrow seams where they stand close (y). MID_ROLL: x the height in a seam, y a
//    crest's over it (in the units of a cell's height over the field's threshold, see MID_CELL), z how much of a
//    crest the lumps along it take (the noise's cells of 540 m, 270 m and 1.1 km: a roll is lumpy, and broken
//    where they are low), w how much of what widens and narrows the cells of a field counts in a roll.
//    MID_ROLL_LUMP: x, the cells of 540 m lead no less than this in a roll (a lump is about as long as the roll
//    is wide); y, the height the finest cells add, crumbs on the crest and in the seam.
//  - MID_ROLL_BEND: the place in the pattern moves with the map (x of the cells' own move, up to 0.8 km over some
//    4 km: wider and narrower rolls) and with the noise (y km over a kilometre: seams that waver).
//  - MID_ROLL_SLIT: a region's rolls stand in groups some 5 km across (the map's gusts over 4 km and z of the
//    noise, from x to y), with the field's cells between the groups. So from far above a region is groups of
//    rolls among cells, not lines ruled across it from end to end: with rolls all over it, a region from 40 km
//    read as a fingerprint. (Between the groups the rolls first ran together into one deck, a crest's height
//    everywhere: seen from just over it, a white plain without relief where the cells of #135 had stood.)
//  - MID_ROLL_FAR: where the map no longer tells the rolls apart (the level of detail from x to y: a texel of
//    the map of 250 to 700 m), the cells take over again. The rolls' mean height is not the cells', and far off
//    the groups were bands of lighter and darker deck at the gusts' own distance, 32 px apart in the view of
//    mid-lattice-40km (a peak of 39 to 55 in its spectrum; 28 to 29 with this, 27 without rolls).
//  - MID_ROLL_OPEN: where the cells of a region stand wide apart (pack under y to z) and the amount is under
//    MID_ROLL_SHUT (x to y), the seams are x lower and there is no floor under them (see MID_FLOOR): streets of
//    cloud with clear air between them, blue gaps from below. Elsewhere the seams are thin low cloud: grey
//    troughs from above, bright slits between grey rolls from below.
// At ?midrolls=0 the branch costs nothing and the layer is cells alone.
// (Tried before: waves on the threshold or the height, ruled rows, a corduroy, or as even as ripples in sand, a peak
// of 49 in the spectrum from 40 km; and until #135 the noise read 5.8 times as long one way as the other, long lumps
// that began and ended anywhere: smears, not rolls at a distance of their own.)
const vec4 MID_ROLL = vec4(-0.6, 3.0, 0.5, 0.3);
const vec4 MID_ROLL_IN = vec4(-0.15, 0.15, 1.6, 1.4);
const vec3 MID_ROLL_AMP = vec3(0.15, 0.7, 0.45);
const vec2 MID_ROLL_SEAM = vec2(0.6, 0.35), MID_ROLL_BEND = vec2(0.4, 0.5), MID_ROLL_LUMP = vec2(0.7, 0.6), MID_ROLL_SHUT = vec2(0.55, 0.75);
const vec2 MID_ROLL_FAR = vec2(1.0, 2.5);
const vec3 MID_ROLL_SLIT = vec3(0.38, 0.52, 0.3), MID_ROLL_OPEN = vec3(0.8, 0.3, 0.6);
// How much greyer the pass shades a cell than its optical depth alone would (x, see midClouds), and how much the map's
// detail (what makes the fields' bodies and margins) deepens or thins the cells' columns for that (y): the body of a
// field is grey from below over kilometres, its margins white.
// z: among cells the steps towards the light reach this far up, in km, at the least (see midClouds).
const vec3 MID_SHADE = vec3(6.0, 3.0, 0.08);
// The cells' relief (see midClouds): the sky's light and the light that comes back are x in the seams and troughs, and
// whole from y km over a cell's floor; what lies towards the light beyond the place's own column shades z times as
// much as its depth alone (once in a sheet), the wide octaves too, by w; and MID_SHADOW of the light is left in the
// deepest shade (the deck's own light, scattered many times: white, where the sky's alone made the shade blue).
const vec4 MID_RELIEF = vec4(0.25, 0.12, 20.0, 0.9);
const float MID_SHADOW = 0.4;
// The cells' density at p (from the eye), 0 to 1: h its height, t its share
// of the layer's depth, x its place on the map, xw that in the weather map,
// wm, wf and wq the weather map there (see midDensity, which has the other
// arguments too).
float midCells(vec3 p, float h, float t, vec2 x, vec2 xw, float ws, vec4 wm, vec4 wf, vec4 wq, float lod, bool fine, bool fibres) {
  // (The noise's widest swell, the veil's share at this place and height, and the level where a cell is widest.)
  float swell = 0.5, veil = 0.0, t0 = 0.25, dB = 0.0;
  vec2 warp = vec2(0.5);
  float d;
  // Cells: a map in the layer's plane, the same at every height (the noise's
  // Worley cells on a cut through it, see MID_CUT_X), each cell of it a cell
  // of cloud: an upright dome as high as the cell's own height over a
  // threshold (MID_CELL), and a shallower bowl under it. The threshold is
  // the field's, not the cell's: the amount, the map (patches and lanes),
  // the noise's cells of 1.1 km and its swell (thick and thin places in a
  // patch) raise or lower it, so a patch is a field of cells with seams
  // between them, thick places are cells run together, and its edge is
  // cells that shrink and stand apart. The map's other channels move the
  // place in the noise by up to 2 km over some 4 km, and say which cells
  // lead, those of 270 m or those of 540 m: cells of unlike sizes.
  // Fields, over tens of km (MID_EDGE and the others): the map's systems and
  // its detail say where cells stand, with a steep edge, so the layer is
  // fields with ragged edges, clear lanes and gaps, not one sprinkle; and
  // from region to region the cells of a field stand closer or wider
  // apart (pack), in streets or not (street), and large or small (below).
  float wa = wm.r, wr = wf.r, street = smoothstep(MID_STREET.x, MID_STREET.y, wq.r);
  if (street > 0.0) wa = mix(wa, ws >= 0.0 ? ws : textureLod(uWeather, xw, MID_STREET.z).r, street);
  // (shut, full: the top of the slider, see MID_SHUT.)
  float full = smoothstep(MID_SHUT.x, 1.0, uMid.x), shut = 1.0 - (1.0 - MID_SHUT.y) * full;
  float pack = clamp(0.5 + MID_PACK.x * (wf.g - 0.5), 0.0, 1.0);
  float cap = mix(0.2, 0.45, smoothstep(0.6, 1.0, uMid.x)) + MID_SHUT.z * full + mix(MID_PACK.y, MID_PACK.z, pack);
  // (The amount less MID_LESS under 0.6, by degrees to the whole of it at 0.9: see there.)
  float edge = MID_EDGE.w * (MID_EDGE.y * (uMid.x - MID_LESS * (1.0 - smoothstep(0.6, 0.9, uMid.x)) - MID_EDGE.x) + shut * (2.5 * (wr - 0.5) + MID_EDGE.z * (wa - wr)));
  // (The fringe, see MID_FRINGE.)
  edge = max(edge, MID_FRINGE.y * (edge + MID_FRINGE.x) - MID_FRINGE.x);
  float grow = clamp(cap + edge, -1.6, cap);
  if (grow <= -1.55) return 0.0;
  // (The cells' level, from place to place over some 4 km: they fill 0.65 of the layer's depth, anywhere between its
  // base and its top. All on one base, the layer seen from just under it, on edge, had a ruled line for a base.)
  float span = 0.65, lev = 3.0 * (wm.g - 0.5);
  t = (t - (1.0 - span) * (0.5 + 0.5 * lev * inversesqrt(1.0 + lev * lev))) / span;
  if (t <= 0.0 || t >= 1.0) {
    midGap = span * uMid.w * max(-t, t - 1.0);
    return 0.0;
  }
  vec2 xs = x + 0.6 * MID_KM * vec2(wm.g - 0.5, 1.25 * (wm.b - 0.5));
  // (cut: how deep in the noise the cut lies here, in tiles; see MID_CUT_X.)
  float cut = 2.0 * wr + 0.6 * (wm.b - wm.g) + 0.4 * wm.r;
  // (Its texels are two thirds of those the level of detail is counted in.)
  vec4 n = textureLod(uNoise, xs.x * MID_CUT_X + xs.y * MID_CUT_Z + cut * MID_CUT_UP + vec3(0.41, 0.0, 0.77), max(lod + 0.58, 0.0));
  float wide = 1.8 * (0.8 * (n.g - 0.5) + 1.2 * (n.r - 0.66));
  // (Which cells lead, those of 270 m or those of 540 m: by the map's G elsewhere over some 10 km, so whole regions
  // of a field are fine or coarse, and by its gusts over 4 km.)
  // (By degrees: where the one size gave way to the other within a kilometre or two, a line crossed the field.)
  float coarse = smoothstep(0.3, 0.7, wq.g), lead = clamp(coarse + 1.2 * (wm.b - 0.5), 0.0, 1.0);
  float e = mix((n.a - MID_CELL.x) / MID_CELL.y + MID_CELL.z * (n.b - 0.5), (n.b - MID_CELL.x) / MID_CELL.y + 0.5 * MID_CELL.z * (n.a - 0.5), lead);
  // Rolls (uRolls, MID_ROLL and the others). rk: how far the place is in a roll; open: streets with clear air
  // between them.
  float rk = 0.0, open = (1.0 - smoothstep(MID_ROLL_OPEN.y, MID_ROLL_OPEN.z, pack)) * (1.0 - smoothstep(MID_ROLL_SHUT.x, MID_ROLL_SHUT.y, uMid.x));
  if (uMidRolls > 0.0) {
    // (Its texels are twice those the level of detail is counted in, and it is read a level smoother than that: seen
    // aslant from afar, a pixel is several times as long as wide, and rolls across the view, a pixel or two apart,
    // were ruled lines towards the horizon.)
    vec2 rf = textureLod(uRolls, (x + MID_ROLL_BEND.x * (xs - x) + MID_ROLL_BEND.y * (n.rg - vec2(0.66, 0.5))) / ROLL_KM, max(lod, 0.0)).rg;
    rk = smoothstep(MID_ROLL_IN.x, MID_ROLL_IN.y, MID_ROLL_IN.z * (wq.r - wq.g) + MID_ROLL_IN.w * (uMidRolls - 0.5)) * smoothstep(MID_ROLL_AMP.x, MID_ROLL_AMP.y, rf.g)
       * smoothstep(MID_ROLL_SLIT.x, MID_ROLL_SLIT.y, wm.b + MID_ROLL_SLIT.z * (n.r - 0.66)) * (1.0 - smoothstep(MID_ROLL_FAR.x, MID_ROLL_FAR.y, lod));
    float pr = pow(0.5 + 0.5 * clamp(rf.r / max(rf.g, MID_ROLL_AMP.z), -1.0, 1.0), mix(MID_ROLL_SEAM.x, MID_ROLL_SEAM.y, pack));
    float lumps = 0.7 * smoothstep(0.3, 0.75, mix(n.a, n.b, max(lead, MID_ROLL_LUMP.x))) + 0.3 * n.g;
    float er = MID_ROLL.x - MID_ROLL_OPEN.x * open + MID_ROLL.y * pr * (1.0 - MID_ROLL.z * (1.0 - lumps)) + MID_ROLL_LUMP.y * (n.a - 0.5);
    e = mix(e, er, rk);
    wide *= 1.0 - (1.0 - MID_ROLL.w) * rk;
  }
  e += MID_SHUT.w * full;
  wide += grow - 0.15 + shut * MID_STREET.w * clamp(wa - wr, -0.25, 0.25);
  wide = min(wide, MID_SEAM.x + MID_SEAM.y * (wide - MID_SEAM.x));
  // (The level where a cell is widest, from place to place: all at one level, the layer seen from within it, on edge,
  // was a ruled line at the eye's height. And how far down its base reaches under that level, bowl, from cell to cell:
  // all down to one floor, packed cells seen on edge had a ruled line for a base.)
  t0 = 0.1 + 0.35 * n.g;
  float ew = e + wide, bowl = 0.4 + 0.55 * n.b, ew0 = ew;
  // (The floor of a field's body, MID_FLOOR: the higher of it and the cell's own height, rounded where they meet.)
  float fl = mix(-2.0, (1.0 - MID_FLOOR_MORE.y * rk) * mix(MID_FLOOR.x, MID_FLOOR.y, pack) + MID_FLOOR_MORE.z * full, smoothstep(MID_FLOOR.z, MID_FLOOR.w, grow) * (1.0 - rk * open));
  ew = 0.5 * (ew + fl + sqrt((ew - fl) * (ew - fl) + 0.05));
  float tall = 1.0 + MID_CELL.w * max(ew, 0.0);
  d = 0.65 * (t < t0 ? bowl * min(ew, 1.0) - (t0 - t) / t0 : ew - tall * (t - t0) / (1.0 - t0));
  dB = 0.65 * (ew - tall * max(t - t0, 0.0) / (1.0 - t0));
  swell = n.r;
  warp = n.rg;
  // A veil, thin and in fibres, at the cells' widest level where the field
  // is too thin for more than scattered cells: the margins of a patch.
  // (Round every cell, it was a blur about each one from above.)
  // (Denser from region to region, the map's B over some 20 km: there a field fades out through a veil, MID_FRINGE.)
  float hazy = smoothstep(0.45, 0.58, wf.b);
  veil = smoothstep(-1.1, -0.6, wide) * (1.0 - smoothstep(-0.3, 0.1, wide)) * smoothstep(0.2, 0.45, n.b) * smoothstep(-1.55, -1.3, grow);
  // (The column at this place: the heap's height times its mean density, and the base's; see midCol.)
  {
    float ep = max(ew, 0.0), rm = smoothstep(0.05, 0.65, 0.65 * ew);
    midCol = MID_SIGMA.y * span * uMid.w * ((1.0 - t0) * ep / tall * min(0.3 * ep, 0.7) + 0.8 * t0 * bowl * rm * rm * rm + 0.12 * veil * mix(0.14, MID_FRINGE.z, hazy));
    // (Deeper in a field's body than at its margins, by the map's detail there: MID_SHADE.y.)
    midCol *= 1.0 + MID_SHADE.y * clamp(wa - wr, -0.15, 0.3);
    midSides = max(span * uMid.w * vec2(t - t0 * (1.0 - bowl * rm), t0 + (1.0 - t0) * ep / tall - t), vec2(0.01));
  }
  midGap = dB <= 0.05 && veil <= 0.0 ? 1.0 : span * uMid.w * max(max(min(0.3 * t0, t0 - 0.2) - t, t - t0 - max((1.0 - t0) * (ew + 0.1), 0.35)), 0.0);
  if (midGap > 0.0) return 0.0;
  veil *= 0.6 * smoothstep(0.0, 1.0, 1.0 - abs(t - t0) / 0.2);
  if (dB <= 0.05 && (!fibres || veil <= 0.0)) return 0.0;
  // The fine noise takes the thin places first.
  // (near2: within some 5 km of the eye, where the finest noise counts more and the edge is crisper: from so near a
  // cell is a lumpy heap, where from kilometres under it its rim is a soft fringe.)
  float er = 0.5, near2 = fine ? clamp(-3.0 - lod, 0.0, 1.0) : 0.0;
  if (fine) {
    // (Aslant through its tile too, 61 and -37 tiles up in 256 km, and by the cut's depth: its tile of 1.28 km.)
    vec3 qd = vec3(x.x, h + (61.0 * x.x - 37.0 * x.y) * (MID_KM / MID_DETAIL / 256.0) + 0.5 * cut, 0.6 * x.y) * (MID_DETAIL / MID_KM);
    vec4 e = textureLod(uNoise, qd + vec3(0.13, 0.57, 0.29), max(lod + 2.3, 0.0));
    er = 0.2 * e.g + 0.45 * e.b + 0.35 * e.a;
    {
      // Lumps: a cell is a clump of round tufts of some 350 to 45 m (the
      // heaps' heads, uHeads, four sizes in one read), nearly upright
      // columns of them (read almost in one level layer): what stands
      // upright through the layer still shows from below, where the eye
      // sees the whole depth at once and noise in three dimensions
      // averages out to a blur. They take part in the fine noise, and the
      // base is thin between them (see the end). Their lattice is turned
      // (by 2 : 1, as it must repeat in the weather map: 90 tiles of
      // sqrt(5) in 256 km) and bent by the cells' own noise, by up to 250
      // m, so that neither its rows nor its tile show.
      vec2 xl = (x + 0.5 * (warp - 0.5) + 0.1 * (e.ba - 0.5)) * (90.0 / 256.0);
      // (And aslant through their tile of 1.27 km, 53 and -29 tiles up in 256 km, at a depth that wanders with the cut's:
      // the same lumps at every tile were a finer lattice, of 570 and 640 m, over a field seen from far above.)
      vec4 hd = textureLod(uHeads, vec3(2.0 * xl.x + xl.y, 0.3 * h + (53.0 * x.x - 29.0 * x.y) / 256.0 + 1.5 * cut, 2.0 * xl.y - xl.x) + vec3(0.29, 0.43, 0.61), max(lod + 2.3, 0.0));
      // (None within some 200 m of the eye, and all from 800 m: flown through, a tuft's thin outside was a round disc of
      // haze about the eye.)
      midLump = mix(0.5, 0.25 * hd.r + 0.3 * hd.g + 0.25 * hd.b + 0.2 * hd.a, smoothstep(0.2, 0.8, length(p)));
      er = mix(er, midLump, 0.4);
    }
    // (Near the eye, the same 5 times finer: cells of 64 to 16 m.)
    float near = clamp(-0.5 - lod, 0.0, 1.0);
    if (near > 0.0 && d < 0.6) {
      e = textureLod(uNoise, qd * 5.0 + vec3(0.71, 0.23, 0.47), max(lod + 4.6, 0.0));
      er += (1.05 * near + 0.7 * near2) * (0.5 * e.g + 0.3 * e.b + 0.2 * e.a - 0.5);
    }
  }
  // (On cells it also makes lumps of the surface, in and out.)
  er = clamp(0.5 + 2.0 * (er - 0.5), 0.0, 1.0);
  // Cells, two ways, by the height in the cell:
  //  - over its widest level a crisp heap: the noise takes what is under a
  //    share of it, lumps stand on the rest, and nothing stands outside the
  //    cell (crumbs about every cell, else). Within half a kilometre of the
  //    eye the edge is four times as wide: flown through, a cell begins as
  //    a thickening haze, not as a wall.
  //    Its foot is soft-edged (from below a crisp foot showed through the
  //    base as a torn-paper outline); only its crown is crisp.
  //  - under it a soft base: a slab as deep as the cell's bowl whose density
  //    falls off outwards from the cell, as the square of a ramp that
  //    starts outside the heap's outline (rim): a translucent margin tens of
  //    metres wide, then the body. The noise is in it only where it is thin
  //    (thin), in fibres drawn out one way and bent by the noise's swell,
  //    as a factor: no part of a body is cut out by a threshold, and the
  //    noise's creases (between its Worley cells) never reach a body, where
  //    they were bright veins from below. It is thinner between the lumps,
  //    0.6 as dense, by their outsides only (within a lump and where two
  //    meet it is full: their creases were veins too).
  // (A slab, not a lens under each cell: a lens thinner than a step of the
  // march was met by one sample in some frames and by none in others.)
  // (Near the eye all of it is the heap.)
  // (Seen from over the layer, the whole heap is crisp, from lower down: its foot hides the base there, and soft, the
  // field from above was a fog of puffs.)
  float over = smoothstep(0.0, 0.3, uAlt - uMid.z - uMid.w);
  // (The base's outline, in and out by the lumps (upright, so from below too) and the fine noise: by the map alone, a
  // cell from below was a smooth blob cut out of card.)
  if (fine) dB += MID_RAG * (0.65 * (midLump - 0.5) + 0.35 * (er - 0.5));
  // (rise: the heap takes over from the base over the lower half of the dome's own height. Over a fixed 0.35 of the
  // depth, a low dome was all base, some 3 deep whatever its size; and the noise took 0.6 of a heap, now 0.3.)
  float rise = max(0.5 * (1.0 - t0) * max(ew, 0.0) / tall, 0.06);
  float top = max(near2, smoothstep(t0 - 0.1 * over, t0 + rise * (1.0 - 0.6 * over), t));
  // Thin a heap round the eye on the viewing ray. The map, kept while
  // the eye moves, must not carry that thinning along with its columns.
  // With it the light through the heap jumped when the map was redrawn,
  // each half kilometre in flight.
#ifdef MID_MAP
  const float byEye = 1.0;
#else
  float byEye = mix(0.25, 1.0, smoothstep(0.1, 0.6, length(p)));
#endif
  float heap = (1.0 + 1.2 * near2) * byEye * smoothstep(-0.05, 0.1, d) * (d + mix(1.0, MID_FLOOR_MORE.x, smoothstep(0.0, 0.5, fl) * (1.0 - rk * smoothstep(0.2, 1.0, ew0 - fl))) * (0.5 * (er - 0.5) - 0.3 * (1.0 - er))) / (1.0 - 0.3 * (1.0 - er));
  heap *= mix(smoothstep(0.0, 0.6, d), 1.0, max(max(near2, over), smoothstep(t0 + 0.4 * rise, t0 + 1.6 * rise, t)));
  float rim = smoothstep(0.05, 0.65, dB), thin = 1.0 - smoothstep(0.05, 0.6, dB), fb = 0.5;
  // (The base's floor: at the cell's own depth under its widest level in its body, bowl; higher towards its rim.)
  float tb = t0 * (1.0 - bowl * rim), base = MID_FULL * rim * rim * rim * smoothstep(tb, tb + 0.2, t);
  if (fibres && top < 1.0 && (thin > 0.0 || veil > 0.0)) {
    vec2 xf = vec2(0.8 * x.x + 0.6 * x.y, -0.6 * x.x + 0.8 * x.y);
    vec4 f = textureLod(uNoise, vec3(0.7 * xf.x + 0.3 * swell, 0.2 * h, xf.y + 0.6 * swell) * (MID_DETAIL / MID_KM) + vec3(0.37, 0.11, 0.83), max(lod + 2.3, 0.0));
    fb = 0.5 * f.b + 0.5 * f.a;
  }
  base *= mix(1.0, clamp(1.0 + 2.0 * (fb - 0.5), 0.0, 2.0), thin);
  // (Where the veil is dense its fibres are faint: as marked as elsewhere, it was a scribble of wisps from below.)
  base = max(base, MID_FULL * mix(0.14, MID_FRINGE.z, hazy) * veil * smoothstep(0.4 - 0.3 * hazy, 0.75 + 0.2 * hazy, mix(fb, 0.5, 0.5 * hazy) + 0.3 * (veil - 0.5)));
  // (Thinner between the lumps, 0.6 as dense. At a quarter, the lumps were what showed from below, a white popcorn
  // over the whole field, and the cells did not.)
  base *= mix(max(smoothstep(0.3, 0.55, midLump), 0.6), 1.0, 1.0 - smoothstep(0.8, 2.5, length(p)));
  return clamp(mix(base, heap, top), 0.0, 1.0);
}
// The sheet's density at p (the arguments as midCells'; fine: with the fine
// noise): 0 to MID_FULL, times its thick and thin places (up to
// MID_THICK_MAX).
float midSheet(float h, float t, vec2 x, float wa, float wr, float lod, bool fine) {
  // Where: the weather map's amount, elsewhere on it, over 4 km and more
  // (patches and sheets, with clear lanes), and over some 20 km (wr).
  float am = clamp(uMid.x + 0.7 * (1.0 - 0.8 * smoothstep(0.75, 1.0, uMid.x)) * (wa - 0.5), 0.0, 1.0);
  // Thick and thin places in it: patches of some 4 to 8 km drawn out along
  // the wind, and a mottle of some 200 to 400 m (read at a depth in the
  // noise that wanders with the patches, smoothly, so that its tile of 1.6
  // km does not show; by the patches' cells of 1.6 km, whose creases are
  // sharp, the mottle curled along them like the veins of marble). From
  // below an altostratus is a grey sheet, darker where it is thicker and
  // finely mottled: in photographs the luma varies by some 2 % over a few
  // degrees, and by 0.6 to 2 stops across the frame (0.35 to 1.2 once a
  // gradient across it is taken off). They are in the sheet twice:
  //  - th, on the thin fringes of the sheet, over and under its body;
  //  - thick (the last lines), the extinction of the body itself: what
  //    is seen from below is how much the whole depth lets through. With
  //    the fringes alone the body was as dense everywhere, and the sheet a
  //    flat grey card (0.2 to 0.3 stops once the gradient is taken off).
  vec4 m = textureLod(uNoise, vec3(0.65 * x.x, 0.0, x.y) / (2.0 * MID_KM) + vec3(0.37, 0.19 + 0.25 * t * uMid.w / MID_KM + wr, 0.71), max(lod - 1.0, 0.0));
  vec4 mn = textureLod(uNoise, vec3(0.6 * x.x, 0.5 * h, x.y) * (2.0 / MID_KM) + vec3(0.53, 1.7 * m.r, 0.29), max(lod, 0.0));
  midMottle = 0.5 * mn.b + 0.5 * mn.a;
  float th = clamp(1.0 + 1.4 * (m.r - 0.5) + 2.5 * (midMottle - 0.5), 0.3, 1.8);
  float d;
  // A sheet: slow swells, drawn out along the wind.
  vec3 q = vec3(0.125 * x.x, 0.0, 0.5 * x.y) / MID_KM + vec3(0.0, 0.61 + 0.5 * t * uMid.w / MID_KM + wr, 0.0);
  vec4 n = textureLod(uNoise, q, max(lod - 2.0, 0.0));
  float u = 2.0 * t - 1.0;
  d = ((0.62 + 0.38 * n.r) * (1.0 - u * u) - (1.0 - am)) / max(am, 0.05);
  if (d <= -0.35) return 0.0;
  // The fine noise takes the thin places first.
  float er = 0.5;
  if (fine && d < 0.9) {
    vec3 qd = vec3(0.25 * x.x, 2.0 * h, x.y) * (MID_DETAIL / MID_KM);
    vec4 e = textureLod(uNoise, qd + vec3(0.13, 0.57, 0.29), max(lod + 2.3, 0.0));
    er = 0.5 * e.g + 0.3 * e.b + 0.2 * e.a;
    // (Near the eye, the same 5 times finer: cells of 64 to 16 m.)
    float near = clamp(-0.5 - lod, 0.0, 1.0), near2 = clamp(-3.0 - lod, 0.0, 1.0);
    if (near > 0.0 && d < 0.6) {
      e = textureLod(uNoise, qd * 5.0 + vec3(0.71, 0.23, 0.47), max(lod + 4.6, 0.0));
      er += (1.05 * near + 0.7 * near2) * (0.5 * e.g + 0.3 * e.b + 0.2 * e.a - 0.5);
    }
  }
  er = clamp(0.5 + 2.0 * (er - 0.5), 0.0, 1.0);
  // (No read more: the scales of the three reads above.)
  float thick = MID_THICK.x * (m.r - 0.62) + MID_THICK.y * (0.6 * (m.g - 0.5) + 0.4 * (m.b - 0.5)) + MID_THICK.z * (0.5 * (m.a - 0.5) + 0.5 * (mn.r - 0.62))
              + MID_THICK.w * (0.6 * (n.b - 0.5) + 0.4 * (n.a - 0.5)) + 0.5 * (midMottle - 0.5);
  return min(clamp(d - 0.25 * (1.0 - er) * (1.0 - d), 0.0, 1.0) * 0.8 * th, MID_FULL) * clamp(MID_THICK_MEAN * exp2(MID_THICK_GAIN * thick), MID_THICK_MIN, MID_THICK_MAX);
}
// The density at p (from the eye), 0 to 1. lod as cloudShape's; fine: the
// cells with their fine noise (else its mean); eye: the eye's own samples,
// with the cells' fibres and veil and the sheet's fine noise (on the way to
// the light they are a read too many).
// Between a sheet and cells (uMid.y), both are there, each with its share of
// its own extinction: a sheet that thins as cells grow in it. The density
// is the one that midExtinction turns into the sum of the two.
float midDensity(vec3 p, float lod, bool fine, bool eye) {
  midLump = 0.5;
  midGap = 1.0;
  midCol = 0.0;
  midSides = vec2(0.01);
  float h = heightAt(p), t = (h - uMid.z) / uMid.w;
  if (t <= 0.0 || t >= 1.0) return 0.0;
  vec2 x = p.xz + uDrift, xw = x.yx / WEATHER_KM + vec2(0.21, 0.63);
  // (wm: the map over 4 km; wf: over some 20 km; wq: elsewhere on it over some 10 km, for the cells' regions; ws:
  // the streets' read, or -1 for midCells to read it.)
  vec4 wm, wf, wq;
  float ws = -1.0, turned = 0.0;
#ifdef CELLS
  // From orbit, the map read turned and shifted by cell, as the low clouds' (see mapCells), place by place as theirs
  // (turnedAt): mixed with the unturned map's everywhere by uBigOn.y, the mean of the two records had far less cloud
  // than either (a fifth of it at 70 km, the middle clouds at 0.4).
  turned = turnedAt(x);
  if (turned > 0.0) {
    wm = vec4(0.0);
    wf = vec4(0.0);
    wq = vec4(0.0);
    ws = 0.0;
    vec2 sa, sc, sn, sw;
    mapCells(p.xz, sa, sc, sn, sw);
    for (int k = 0; k < 5; k++) {
      float wk = 1.0 - turned;
      vec2 xk = xw;
      if (k < 4) {
        vec2 ck = cellAt(k, sc, sn, sw, wk);
        wk *= turned;
        xk = cellPlace(sa, ck).yx / WEATHER_KM + vec2(0.21, 0.63);
      }
      if (wk > 0.0) {
        wm += wk * textureLod(uWeather, xk, 4.0);
        wf += wk * textureLod(uWeather, xk, 6.5);
        wq += wk * textureLod(uWeather, xk + vec2(0.43, 0.29), 5.5);
        ws += wk * textureLod(uWeather, xk, MID_STREET.z).r;
      }
    }
  }
#endif
  if (turned == 0.0) {
    wm = textureLod(uWeather, xw, 4.0);
    wf = textureLod(uWeather, xw, 6.5);
  }
  float wr = wf.r, form = uMid.y, cells = 0.0, sheet = 0.0;
  if (form > UNSEEN(0.0)) cells = min(midCells(p, h, t, x, xw, ws, wm, wf, turned > 0.0 ? wq : textureLod(uWeather, xw + vec2(0.43, 0.29), 5.5), lod, fine, eye), MID_FULL);
  if (form < UNSEEN(1.0)) sheet = midSheet(h, t, x, wm.r, wr, lod, eye);
  midLump = mix(midMottle, midLump, form);
  float den = (MID_SIGMA.x * (1.0 - form) * sheet + MID_SIGMA.y * form * cells) / mix(MID_SIGMA.x, MID_SIGMA.y, form);
  // (As much as the weather at large leaves at the place, see bigShare.)
  if (uBigOn.x > 0.0 && den > 0.0) {
    float share = bigShare(p.xz, false);
    // The distant cells use the vertical column for their own light.
    if (uBigOn.x > 1.5) midCol *= share;
    return den * share;
  }
  return den;
}
float midExtinction(float den) {
  return mix(MID_SIGMA.x, MID_SIGMA.y, uMid.y) * min(den / MID_FULL, MID_THICK_MAX);
}
// What a column of the layer lets through of the light on it, direct and
// scattered together, as a slab that keeps all it scatters (Eddington's two
// streams): col its depth, m the light's cosine to the layer's normal.
float midThrough(float col, float m) {
  return min((0.5 + 0.75 * m) / (1.0 + COLUMN * col), 1.0);
}
// The middle clouds' optical depth straight up over p (from the Earth's
// centre, as cloudShadow's), through the whole layer.
// (x: as it is; z: smoothed over a kilometre, for the sky's light under it;
// y: of the field smoothed over some 300 m, for its shadow on
// what lies kilometres under it, which the sun's disc and the droplets'
// forward scattering blur.)
vec3 midColumns(vec3 p) {
  vec3 e = textureLod(uShadow, mapAt(p, vec3(0.0, 0.0, -1.0), vec3(-1.0, 0.0, 0.0), uMidShift, 4), 0.0).rgb;
  return SHADOW_ENC * e / max(1.0 - e, 1e-4);
}
float midColumn(vec3 p) {
  return midColumns(p).x;
}
// And from p towards the light, for what lies under the layer: the line of
// light crosses the layer aslant, over its depth over the tangent of the
// light's height (4.6 km of an altocumulus 0.4 km deep at 5 degrees: some
// cells), so its depth is the mean of the columns along that way over the
// light's cosine there (m): the mean of n places, at (j + f) / n of the way
// from the base to the top. (Read where the line crosses the layer's middle
// alone, a tower under the cells with the sun low wore their shadows 11 to
// 34 times smaller in height, over a cosine of some 0.06: hard bands across
// its lit side, one for each cell that the line slid across.)
float midSlant(vec3 p, int n, float f, out float m) {
  float t0 = max(raySphere(p, uLight, RG + uMid.z).y, 0.0), t1 = raySphere(p, uLight, RG + uMid.z + uMid.w).y, col = 0.0;
  for (int j = 0; j < n; j++) col += midColumns(p + uLight * mix(t0, t1, (float(j) + f) / float(n))).y;
  m = max(dot(normalize(p + uLight * mix(t0, t1, 0.5)), uLight), 0.06);
  return col / float(n);
}
float midShadow(vec3 p, int n, float f) {
  if (uMid.x <= 0.0) return 0.0;
  // The map holds the whole column. The eye can be inside it. Count
  // the part still above it, tapering at both ends as the cloud does.
  // Cutting the shadow off halfway made the glare flash on in a frame.
  float left = (uMid.z + uMid.w - (length(p) - RG)) / uMid.w;
  if (left <= 0.0) return 0.0;
  float m, col = midSlant(p, n, f, m);
  return smoothstep(0.0, 1.0, left) * col / m;
}

// (The scene adds both where it reads the low clouds' shadow, once each:
// inside cloudShadow, which the sea reads eight times, they took 1.4 s of
// Microsoft's compiler.)
// The same for what the layer's scattered light still lights from the
// sun's side, the air under it and the low clouds: the depth that takes as
// much as the layer does, counting `share` of what it scatters on downwards
// as light that still comes from the sun's side (through a veil most of it
// does: the low clouds under an altostratus keep a light and a dark side).
// (n and f as midSlant's. The air reads the middle of the way alone, n 1
// and f 0.5, at each of its many samples: its light is a mean along the
// view, which blurs the cells' shafts as it is.)
float midLight(vec3 p, float share, int n, float f) {
  if (uMid.x <= 0.0 || length(p) - RG > uMid.z + 0.5 * uMid.w) return 0.0;
  float m, col = midSlant(p, n, f, m), dir = exp(-col / m);
  // (Of a sheet, times the light's cosine: what it scatters on is spread out over the sky under it, and a level
  // plane under it takes no more of it than of the beam over it. Without, as until #146, the low cumulus under an
  // altostratus with the sun 1.5 degrees up were lit pink, as by the sun through a veil, where under a whole sheet
  // at sunset they are dark grey. Not among cells: their light comes through the gaps and thin rims forwards, more
  // than the mean column along the way lets through, and a sun 5 degrees up behind them keeps its golden glow.)
  return -log(dir + share * mix(1.0, m, 1.0 - uMid.y) * max(midThrough(col, m) - dir, 0.0));
}
// What the layer leaves of the sky's light in the air under it (h: the
// height, km), by its amount, as UNDER does for the low clouds: under a
// full layer, what a slab half as deep and dense throughout lets through
// (two streams). The low air under an altostratus is lit through it.
float midUnder(float h) {
  float through = 1.0 / (1.0 + COLUMN * 0.5 * midExtinction(MID_FULL) * uMid.w);
  return mix(1.0, through, smoothstep(0.4, 1.0, uMid.x) * (1.0 - smoothstep(uMid.z - 1.0, uMid.z, h)));
}
// The share of what the layer scatters on downwards that still lights the
// air under it from the light's side (midLight's share for the air).
const float MID_AIR = 0.3;
// The rest lights it from all sides (airDeck in addLight), by the layer's
// amount, as midUnder: of the light on the layer (m: its cosine to the
// vertical), what that slab lets through less what comes straight through,
// all but MID_AIR of it, from the sky above as an even radiance (the flux
// over pi; the air scatters a hemisphere of it towards the eye at 1 / 4 pi
// per steradian), and what the sea and the low clouds send back up. Without
// it the air under the layer was lit by little but the sky's light through
// it: far off, under the layer, the air gave back less than it took of what
// lay behind it, and the horizon under an altostratus was a dark blue band,
// over it the layer's own light, reddened by the long way, brown-pink.
float midDeck(float h, float m, vec2 xe) {
  if (uMid.x <= 0.0 || m <= 0.0) return 0.0;
  float col = 0.5 * midExtinction(MID_FULL) * uMid.w, ground = groundAt(xe);
  float down = (1.0 - MID_AIR) * m * max(midThrough(col, m) - exp(-col / m), 0.0);
  return uLightShare * down * (1.0 + ground) / (2.0 * PI) * smoothstep(0.4, 1.0, uMid.x) * (1.0 - smoothstep(uMid.z - 1.0, uMid.z, h));
}
// The layer in the sea's mirror (see addSea), along uk from ps on the sea
// (ck: uk's cosine to the vertical; c: the light's): what it leaves of the
// sky behind it, and its base's light there as midClouds lights a base seen
// from below, from the column smoothed over a kilometre (the mirror shows
// the mean of a wide patch, never single cells): the light's part, per unit
// of the light (x: what the slab lets through less what comes straight
// through, which the glitter has), the sky's per unit of twice the sky's
// mean (y: what comes through, and a share of what the sea and the low
// clouds send back up), and what it leaves of both for what lies under it
// (z; the low clouds' bases in the mirror).
float midMirror(vec3 ps, vec3 uk, float ck, float c, out vec3 base) {
  base = vec3(0.0, 0.0, 1.0);
  if (uMid.x <= 0.0) return 1.0;
  float col = midColumns(ps + uk * ((uMid.z + 0.5 * uMid.w) / ck)).z, m = max(c, 0.35), thru = 1.0 / (1.0 + COLUMN * col);
  base = vec3(m / PI * max(midThrough(col, m) - exp(-col / m), 0.0), thru + groundAt(ps.xz) * (1.0 - thru), thru);
  return exp(-col / ck);
}
