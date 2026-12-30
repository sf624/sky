// ---------- Clouds ----------
// A shell from CB to CT holds them. A field says where they are: a density
// (see cloudShape), positive inside a cloud and negative outside.
const float CB = 0.6;               // cloud base, km
const float CT = 5.0;               // the highest tops, km
const float WEATHER_KM = 256.0;     // size of the weather map
const float FAR_MAP = 128.0;       // texels a side of far's map (uFar), over WEATHER_KM (FAR_MAP in the JS)
const float BIG_KM = 8192.0;       // the weather at large repeats after this many km (BIG_KM in the JS; see bigCloud)
// The weather at large is whole within BIG_NEAR.x km of the place 0,0, and its own from BIG_NEAR.y (see bigCloud).
const vec2 BIG_NEAR = vec2(1250.0, 2000.0);
// The same pattern read again BIG_FINE.x times smaller (tiles of 1170 km, 4.57 weather maps: no two weather maps side
// by side meet the same of it), which takes up to BIG_FINE.y of the cloud. (Kept whole where it is over a half, the
// decks stayed whole over a third of the planet, and showed the weather map's grid there.)
const vec2 BIG_FINE = vec2(7.0, 0.25);
// The low clouds' weather at large (bigCloud): G, the steepness of its move in logit, and m0, the median of its field
// m over the torus (measured on the far map: with m0 a half, a third of the planet was a deck at the slider's middle).
const vec2 BIG_TWO = vec2(6.0, 1.5354);
// The most low cloud the weather at large makes of a place (where the slider is less): a deck of the weather map's
// stratocumulus, its streets and open cells (as at the slider's 0.88), not a closed sheet (as at its 1). (Up to 1,
// the decks seen from orbit were even white plates without structure.)
const float DECK_TOP = 0.88;
const float BASE_KM = 8.0;          // size of one tile of the noise
const float TEXEL_KM = BASE_KM / 128.0;
const float DETAIL = 7.0;           // tiles of the fine noise per tile (whole numbers: see uDrift)
const float SIGMA = 90.0;           // extinction inside a dense cloud, per km
const float CLOUD_MIN_T = 0.01;     // stop the march when less than this gets through
const int CLOUD_STEPS = int(400.0 / Q_MARCH);
// The long marches (the clouds, the air, the sky over the sea) run to
// bounds the compiler cannot know (uRes is never negative), so that it
// keeps them as loops: Direct3D's compiler (ANGLE on Windows) may unroll a
// loop of constant bounds, which makes the program far longer to compile.
#define LONG_N(n) ((n) + int(min(uRes.x, 0.0)))
// The same for a bound of a branch: Direct3D's compiler knows that a share
// made by smoothstep is 0 to 1, finds that the branch would change nothing
// at the bound, and runs it everywhere (see cloudShape).
#define UNSEEN(v) ((v) + min(uRes.x, 0.0))
const float LIGHT_MIN = 0.015;       // the first step towards the light, at least (km)
// The light in a cloud (see clouds), fitted once to a Monte Carlo of
// spheres 50 m to 2 km in radius (extinction 90 per km, Henyey-Greenstein
// g = 0.85; see design.md). The sun's light scattered many times: a lobe
// (MS1: gain, its g, how fast it fades with the depth towards the light)
// that builds up with the cloud behind the place (MS_UP: what it keeps with
// none), and light that went into the whole mass (MSD: gain, K of
// (c + K tauB) / (1 + K (tau + tauB)), c); how much of it is left where
// little cloud surrounds a point (DARK, at the surface of the field smoothed
// over DARK_KM). The sky's light (SKYV: gain, K of 1 / (1 + K tau) through
// the cloud, and its DARK).
// Not from the Monte Carlo: in a crease on the lit side the sun's light
// scattered many times is less (CREASE: at most this share less, the
// depth towards the light over which it goes, and the share of the depth
// round the place that lies away from the light over which it comes in;
// see clouds).
const vec3 MS1 = vec3(1.386, 0.429, 0.111);
const float MS_UP = 0.704;
const vec3 MSD = vec3(5.0, 0.0074, 0.039);
const float DARK = 0.589, DARK_KM = 0.07;
const vec4 CREASE = vec4(0.8, 4.0, 0.5, 0.9);
// (The crease reads its depths near the place: out to CREASE_KM.)
const float CREASE_KM = 0.175;
const vec3 SKYV = vec3(2.205, 0.0382, 0.317);
// The sky's light on the clouds (main) is 2 sAmb times cloudSky, times
// what a white matt surface facing up under the sky as drawn sends out, of
// 2 cloudSky (uSkyLight: 0.3 to 0.7, more low down and at dusk). The Monte
// Carlo's unit is that surface. By the moon and at night, 0.35 of it
// (SKY_UNIT, as by day at 3 km: defined by the script, whose balance takes
// it for the moon's light under a deck).
// The view's optical depth into a cloud within which the light is worked
// out (see clouds).
const float LIGHT_TAU = 4.5;
// The steps of the light's marches from such a point (see clouds).
const int LIGHT_STEPS = 26;
const float UNDER = 0.3;            // the light of the sky left in the air under a full deck
const float COLUMN = 0.11;          // (1 - g) 0.75: how a deep column dims the light through it
const float PENUMBRA = 0.06;        // how far light strays sideways in a cloud, km: shadows on it are soft
const float STRAY_TAU = 8.0, STRAY_MAX = 12.0; // and how that grows with the depth the light has come through (see clouds)
const float SPREAD = 0.15;          // how far light spreads sideways on its way down through a deck, km
// (DECK_LIGHT, the gains of the sun's and the sky's light that came down
// through a deck, seen from under it, is defined by the script: see throughDeck.)
const float MAP_HELD = 0.5;         // the weight of the first stage's four maps under which the last one read round a pixel makes it up (see clouds)

// Places in the clouds are given from the eye (p less eye()). At the
// Earth's radius a float steps by half a metre, and the finest noise
// (cloudDetail) showed those steps as terraces; heightAt finds the height
// of such a place without them.
vec3 eye() {
  return vec3(0.0, RG + uAlt, 0.0);
}

float heightAt(vec3 p) {
  float r = RG + uAlt;
  return (uAlt * (2.0 * RG + uAlt) + 2.0 * r * p.y + dot(p, p)) / (length(p + eye()) + RG);
}

// Near the eye, the reads of the noise of the tile move by this much of a
// texel, a new amount each frame (-0.5 to 0.5; see cloudShape).
vec3 shake = vec3(0.0);
// What cloudShape last found: its layer's form (formAt), how high over the base of its layer the
// place is (km), and as a share of the layer's depth (0 to 1); and how
// far the fine noise is read from its own place there (cloudField).
float overBase = 0.0, heapUp = 0.0, formAt = 0.0, veil = 0.0, knob = 0.5;
// And, in clear air under a sheet's top as it stands without its domes but over the top sunk between them, how far
// over the sunk top the place is, km (-1 elsewhere: see the march).
float sheetGap = -1.0;
vec3 swirl = vec3(0.0);
// A heap (cloudShape): how far inside its dome the place is, km (negative outside); how much of the layer there is such heaps;
// how far its heads of 1 km to 125 m move its surface out, km; and how much the smallest of them lets finer ones do.
float heapKm = -9.0, heapMix = 0.0, heapHeads = 0.0, heapGate = 1.0, heapIn = 0.0, heapDeep = 9.0, heapSmall = 1.0, heapOut = 0.28, sheetF = -9.0;
// A sheet's dip between domes, relative to its mean (in units of CF_DOMES.x).
float sheetDip = 0.0;
// For the light (see CAV): on a heap's surface, whether the place is on a crown (towards 1) or in a seam (towards -1)
// between its heads, 0 elsewhere. And how far out of the domes the heads are read (heapOut and the fine heads' share).
float heapCav = 0.0, heapReach = 0.6;
bool heapAll = false;
// How much the place is a small heap's (see RAG_KM), 0 to 1.
float heapRag = 0.0;
// Whether the field is read for the column map (see columnDepth): there it holds the sheet's alone, no heaps.
float columnOnly = 0.0;

// The field at p without the fine noise. lod: how much to smooth, as a mip
// level of the noise (negative: finer than its texels). Also gives the
// height over the base's level (y, in units of the shell's depth), the
// place in the noise (q.xyz) and the field of the base alone (base). (body
// and lump: 1 and 0; the light still takes them.)
#ifdef TOPS_MAP
// The map of the tops reads the field at a place on the map and a height.
vec2 topsX;
float topsH;
#endif
// ONE density for every low cloud, after Schneider (2015, 2017): a base
// shape from the noise, times a profile over the height of the layer there,
// less what the layer's amount takes away (remap), all of it in 3D. Finer
// Worley noise erodes its edge (cloudField). The field is CF_K times that
// density before it is clamped: nought at the surface, negative outside
// (roughly the distance in km, for the strides).
// How far the rags of a low sheet can hang under its base, in dry weather and in rain (km).
float baseDrop(float form) { return 0.145 * uWet * (1.0 - form) * (1.0 - form); }
const float CF_K = 0.5;             // the field per unit of density
const float CF_FULL = 0.18;         // the density (0 to 1) at which a cloud is as dense as SIGMA
const float CF_ERODE = 0.5;         // how much density the fine noise takes off a sheet at most
const float CF_KNOB = 0.8;          // heaps: how much density the fine noise moves their surface by, in and out
const float CF_CUT = 0.1;           // heaps: the density left that counts as none
const float CF_SHARP = 4.0;         // heaps: how much denser what is left is (a hard edge)
const float CF_LO = 0.45, CF_HI = 0.95; // the range of the heaps' base shape (Perlin-Worley)
const vec2 CF_VEIL = vec2(0.4, 0.3); // the veil at the base of a closed sheet: its density, and the share of the depth it fades over
const float CF_CLOSE = 0.68, CF_FLOOR = 0.6;  // the amount over which the cover closes, and the floor under the shape that closes it
const float CF_RELIEF = 0.35;       // a sheet: how far its cells raise and lower its top, of its height
// A sheet's domes (uHeads' balls of 2 km, 1 km and 500 m, see cloudShape): how far its top sinks at the creases
// between them, of its height, and the power on 1 - dome (broad crowns, narrow creases); the weights of the 2 km
// and the 1 km domes where the cells are small and where they are large (CF_DOME_W: 2 km small, 2 km large, 1 km
// small, 1 km large) and of the 500 m ones; and the mean of (1 - dome)^power where they are small and large,
// which the top sinks by where the domes are a few pixels wide (from a Monte Carlo of the balls).
const vec2 CF_DOMES = vec2(0.35, 1.5);
const vec4 CF_DOME_W = vec4(0.3, 1.0, 1.0, 0.6);
const float CF_DOME_B = 0.7;
const vec2 CF_DOME_MEAN = vec2(0.332, 0.306);
const float CF_SMALL = 0.35;        // heaps: the weight of the 1 km cells by themselves
const float CF_BIG = 0.25;          // heaps: the weight of the base shape read 4 times larger (8 km)
const vec2 CF_LEAN = vec2(0.22, 0.11); // how far a cloud leans with the wind's shear, km per km of height
// Heaps (cumulus): a dome over each disc of the noise's Worley cells, as a distance in km, and heads on it (uHeads), each
// moving its surface by a share of its own size (see cloudShape, cloudField).
// The discs' thresholds, for the cells of 4 km, 2 km and 500 m: at no amount; what the amount takes off; what the weather
// map's amount does (it gathers the large heaps most); and the least (clear air stays between heaps). The large discs'
// least sits over the field's saddles between two cells, so that each large heap stays one cell's, some 4 km wide at
// most. (At 0.46 to 0.56, under the saddles' level, the large discs of a place ran together into masses of 5 to 16 km:
// from 0.3 km one flat dark base over half the sky.) (The large discs are read at level 2, see cloudShape: smoother,
// they cover less, and their thresholds are lower by 0.02 to keep the cover within a twentieth of what it was: straight
// down from 11 km at half, over nine places, the longest chord 4.3 km, no masses.)
const vec3 CF_DISC = vec3(1.02, 1.05, 1.05), CF_DISC_AM = vec3(0.62, 0.62, 0.5), CF_GATHER = vec3(1.0, 0.8, 0.6);
const vec3 CF_DISC_MIN = vec3(0.52, 0.58, 0.52);
// Seen from far above, the view's reads of a heap's shape (its heads large and small, the sharpness of its edge) are
// made at this level of detail at most: as finely as from 11 km at 720 lines, however wide the pixel is. The mean over
// the frames then takes a pixel's share of each heap, as a camera does. (Read at the pixel's own level, a heap's heads
// were smoothed to their mean from some 15 km up and no longer stood out of its dome, and its edge was softer: the
// same ground had 25 % less cloud from 40 km than from 11 km, 13 % less from 20 km. Holding all of the field so fine,
// the sheets' domes speckled a deck from 40 km again: see CF_DOME_MEAN.) The large heads' read is never finer than
// level 0, so it changes only where the pixel's own level is over 0 (from some 50 km straight down at 720 lines); the
// discs' never finer than 1.5, which a held pixel reaches only on pictures of under some 470 lines. The light's reads
// near the surface (steps of 30 and 90 m) take the held level too, finer than their steps: over the frames their mean.
// How far (heapHold, see the march): by the pixel's footprint over the height it looks down, from HEAP_HOLD.x to .y km
// the level goes over to the held one. From 11 km at 720 lines that footprint is 8 m at every distance (a ray that goes
// farther goes down less steeply): the views from aircraft heights read as before. Straight down at 720 lines it is
// held from some 12 to 35 km up, at 1080 lines from 18 to 52 km, at 2160 from 35 km on (where the pixel's own level is
// finer). And back to the pixel's own level where the march's finest step in a cloud (FINE of a step, where the ray
// enters the layer) is HEAP_HOLD.z to .w km, two thirds to nine tenths of the largest fine heads (143 m): straight
// down from some 62 to 91 km on max at every size of the picture (or as far along a ray), from 53 to 76 km on high,
// and from some 20 to 30 km on mid and low. So from 100 km the picture is as without the hold. (Ended by the pixel's
// own footprint instead, as at first, the hold went on to 100 km on max at 1080 lines and to 275 km at 2160, and was
// over by 50 km on low; on low, held at 40 km, it had 16 % less cloud than without it: its steps of 0.6 km there
// stepped over more of a heap than the held detail added. On max from orbit it is no loss: there the same ground had
// 0.142 of cloud held at every size, and 0.106 to 0.171 at the pixel's own level, by the size; held, the low clouds'
// pass took 12 % longer at 1080 lines.)
const float HEAP_LOD = -2.4;
const vec4 HEAP_HOLD = vec4(0.009, 0.04, 0.09, 0.135);
float heapHold = 0.0;
float heapLod(float lod, bool fine) { return fine ? mix(lod, min(lod, HEAP_LOD), heapHold) : lod; }
// Between 40 and 100 km the map is read turned at some places and not at others, place by place, for the low and the
// middle clouds alike (turnedAt; TURN_W: the share of the go-over within which a place has both, mixed): a mean of the
// two records had less cloud than either (the lanes of one and the heaps of the other: a third less at 70 km).
const float TURN_W = 0.06, TURN_KM = 128.0;
// The clusters: the mark of the map's amount over 10 km and more under which there are no heaps, with few clouds and
// from half on, and half the width of the clusters' edge; how much the lanes raise the discs' thresholds; and how much
// lower the largest discs' is deep in a cluster.
const vec3 CF_MESO = vec3(0.54, 0.52, 0.05);
const float CF_LANE = 0.4, CF_CORE = 0.03;
const float CF_DOME = 1.0;         // a dome's height at most, of the layer's depth
// The least height of the domes of the cells of 4 km, 2 km and 500 m, of the layer's depth. The 500 m cells' domes
// have none: they keep the size law (CF_TALL), some 0.1 km high. (At 0.4 of the layer's, 0.6 km on a disc 0.7 km
// wide, a cell whose field just passed its threshold was a thin slice of that tall ellipsoid's wall: a needle 70 m
// wide and 0.3 km tall, too thin for heads, dark against a low sun from 0.3 km.)
const vec3 CF_SIZES = vec3(1.0, 0.65, 0.0);
// How far the heads stand out of what bears them, km: those of 2 km, 1 km, 500 and 250 m (the large heads, broad
// masses); of 285, 143, 71 and 36 m (the fine heads, each half its cell deep); and near the eye of 38, 19, 9 and 5 m.
const vec4 CF_HEAD = vec4(0.6, 0.45, 0.28, 0.15), CF_HEAD1 = vec4(0.14, 0.085, 0.05, 0.03), CF_HEAD2 = vec4(0.02, 0.011, 0.006, 0.003);
const float CF_SEAM = 0.3;
const float CF_RAG = 0.08;          // how far the seams between heads reach up into a heap's base, km
const float CF_HEAD0 = 0.36;         // the heads' height that moves nothing (about their mean)
const float CF_GATE = 0.6;          // how much a head carves in the seams of the size above it
// How deep all the seams between a heap's heads go together at most (eased in): CF_SEAMS.x km and CF_SEAMS.y of the
// dome's height over the place. So the heads are relief on one cloud, deeper on a tall dome, and cut only its rim and
// its thinnest parts. (With no such floor, the seams of the heads of 1 km to 250 m went in up to 0.9 km together and
// cut every dome into lumps of 0.3 to 0.6 km: from 11 km a field of grains of one size.)
const vec2 CF_SEAMS = vec2(0.25, 0.45);
// A heap is as tall as it is wide: a dome is half an ellipsoid round its cell's middle, as wide as the widest disc
// the threshold lets the cell have (rmax, km: the field reaches CF_PEAK at most, and its first octave, CF_FBM of it,
// falls by CF_SLOPE per km from a cell's middle, for the cells of 4 km, 2 km and 500 m) and CF_TALL.x of that high,
// less where the disc may be narrower than CF_TALL.y km, CF_TALL.z km at most (towers stand from 1.2 km). A disc that
// is a cut through the side of its cell's ball is a lower dome on the same ellipsoid: a heap of 1 km and one of 4 km
// stand alike, some half their width, and the middle of each is its highest. (Measured against the full cell, that
// the field never reaches, the domes were low flat caps: a heap of 4 km a raft 0.35 as high as wide from 0.3 km.)
const vec3 CF_TALL = vec3(1.2, 1.5, 2.3);
// Where two domes meet: how near, km, a dome comes to being the nearest before it has a say in the size of the heads
// there; and how far in from a disc's rim, as a share of a dome, its height over the place comes in by degrees.
const float CF_JOIN = 0.2, CF_BRIM = 0.05;
const float CF_PEAK = 0.8, CF_FBM = 0.625;
const vec3 CF_SLOPE = vec3(0.15625, 0.3125, 1.25);
// Each size of a heap's heads is as large as the heap lets it fit: whole where CF_FIT_W of the widest disc its cell may
// have (rmax) is at least the head's size, none where under half that. So a small heap keeps knobbly heads of its own
// size, and a heap of 4 km bears the heads of 2 km. (Fitted by the dome's height over the place instead, the large heads
// shrank on a large heap's flat rim, and a tall heap needed them larger again by its height: soft walls with small lumps.)
const float CF_FIT_W = 0.667;
// How far the heads may stand out of a dome, km: the reach of the march's reads of them at most (CF_OUT), and of it what
// the fine heads add (CF_FINE_OUT). The large heads together are eased outwards to the rest (heapOut: less on a low
// heap, see cloudShape), and the fine heads are added after that, never cut: so the fine heads stay on every crown.
// (The sum of the large heads cut at
// 0.28 km out of a dome 2 km tall: the dome's own shell moved out, its facets kept and the fine heads erased, a smooth
// waxen mass from 4 km.)
const float CF_OUT = 0.6, CF_FINE_OUT = 0.2;
// The light scattered many times on a heap: in a seam between its heads CAV.x of that on a crown, by the fine heads'
// height (CAV.y of the term, in 0.7 of their reach) and the large heads' (CAV.z, in theirs); over its mean (CAV_MEAN,
// so that a heap's light is about what it was without it). (Steeper, 1.8 and 1.2, crowns were bright patches with
// straight edges, where two heads meet.)
const vec3 CAV = vec3(0.62, 1.2, 0.8);
const float CAV_MEAN = 0.77;
const float CF_EDGE = 0.25;         // a heap's density per km inside its surface is 1 over this (times CF_SHARP)
// Small heaps are torn, not made of heads. The seams between the heads go in by some 0.3 km in all: a dome thinner than that
// was eaten up but for the tops of its two to five heads, a bunch of balls. A small heap's surface is moved by the
// Perlin-Worley noise instead, by RAG_KM km per unit about its mean, drawn out along the wind's shear, flat, and slanted
// (RAG_LONG and RAG_FLAT: how much finer it is across and upwards; RAG_SLANT: km along per km of height); and less stands high up
// (RAG_LOW). RAG_SIZE: how far the smoothed cells are over the disc's threshold in a small and in a large heap. RAG_CRUMB: how far, km, outside
// the surface of a heap's larger heads its fine ones still add to it.
const float RAG_KM = 1.1, RAG_MEAN = 0.64, RAG_LONG = 2.0, RAG_FLAT = 5.0, RAG_SLANT = 2.0, RAG_LOW = 0.1, RAG_CRUMB = 0.12, RAG_FINE = 0.4, RAG_SHRED = 0.46;
const float RAG_PLAIN = 0.3, RAG_BEND = 0.4;
const vec3 RAG_REACH = vec3(0.35, 0.9, 0.25);
const vec4 RAG_SIZE = vec4(-0.1, -0.05, -0.05, -0.02), RAG_LITTLE = vec4(-0.05, 0.0, 0.01, 0.06);
const float CF_SWIRL = 0.3;         // how far the base shape's noise moves the fine noise's place, in its tiles (low in a cloud)
// Towers (towering cumulus): one may stand in each cell of TW_CELL km of the weather map (a whole share of it), a model
// of stacked turrets (uTower, TW_N of them in boxes of 96 texels, the tower's height over TW_TOP a side), where the air rises
// (the weather map's A about the cell, over TW_RISE.x; whole from TW_RISE.y).
const float TW_CELL = 16.0, TW_N = 6.0;
const vec2 TW_RISE = vec2(0.03, 0.16);
// How much of whether a tower grows is chance (the cell's hash), against the air's rising: so they stand in groups
// with gaps, not one in every cell where the air rises. (At 0.12 one stood in nearly every cell, all of one height:
// on the horizon at dusk, a row of teeth.)
const float TW_CHANCE = 0.36;
// The tallest and the lowest a tower stands, km, many low and few tall (the cell's hash, squared). A tower that grows
// less is a smaller whole tower, foot and shoulders and all, not the top of a taller one sunk into the layer.
const vec2 TW_HEIGHT = vec2(1.2, 3.7);
const float TW_TOP = 0.45;          // the top of every model, of its box (a model is wider than high)
const float TW_SEAM = 0.16;         // twice how deep the seams of the large heads go into a tower, km
// (The model has a tower's forms of a km and of half a km: the heads of those sizes move its surface less, or not.)
const vec4 TW_HEAD = vec4(0.0, 0.35, 0.6, 0.8);
// On a tower: how far heads may stand out of it, km (CF_OUT on a heap: a head that far out of a turret's round side
// was cut loose by the finer ones, a crumb beside the outline), and the size of its heads of 285 m and less.
const float TW_OUT = 0.13, TW_SMALL = 0.4;
// Heaps gather round a tower's foot: within TW_FOOT.x km of its middle the discs' thresholds are lower by
// TW_FOOT.z, less and less out to TW_FOOT.y km (inside the tower's cell), and no lane is clear there. (Not the
// 500 m discs': lower, they were shreds beside the foot.)
const vec3 TW_FOOT = vec3(1.4, 3.1, 0.14);
// A layer of cloud at x (km on the weather map): the level of its bases
// (km), its depth (km), its amount (0 to 1: how much of the base shape is
// kept; over CF_CLOSE the cover closes) and its form (0: a sheet of cells,
// stratocumulus; 1: heaps, cumulus; tower: how much of a heap is a tower). From the weather map (R: amount, G: depth, B: the gusts' map,
// which also moves the bases, A: where the air rises, towers) and the cloud
// here (cloud: the Clouds slider times the weather at large, bigCloud). (One
// record per layer: a stack of layers is this, once each.)
// The place on the weather at large of the place xe (km from the eye, across), from -BIG_KM / 2 to BIG_KM / 2.
vec2 bigPlace(vec2 xe) {
  vec2 a = xe + uPlace;
  return a - BIG_KM * floor(a / BIG_KM + 0.5);
}
// The weather at large over the place xe: the share of the Clouds slider that stands there, from A of far's map (the
// shader far draws it: regions cloudy and clear, bands and spirals of hundreds to thousands of km, BIG_KM to the
// torus). A rule of the place alone, the same at every height of the eye: whole within BIG_NEAR.x of the place 0,0,
// where the page opens and the tools look (the weathers' places are within 256 km of it, and the clouds' marches reach
// 600 to 970 km below 40 km), and its own from BIG_NEAR.y. In between the field is raised by a share that falls with
// the distance: the slider's weather ends where the field's own cloud and that share make it whole, along the
// field's own shapes, not on a circle. (So flying at 11 km the weather changes from some 1250 km from the start on,
// and from orbit the start's weather is a region of cloud among the others.)
// Without land the sampler clamps level 2 to its single level. With
// land, level 2 is the same fixed map. Level 0 carries the three
// regional amounts in eye-relative km (inverse of regionalClouds in far).
vec3 localCover(vec2 xe) {
  return textureLod(uFar, 0.5 + 0.5 * xe / (768.0 + abs(xe)), 0.0).rgb;
}
float bigField(vec2 a) {
  float l = textureLod(uFar, a / BIG_KM + 0.5 / FAR_MAP, 2.0).a, m = textureLod(uFar, a * (BIG_FINE.x / BIG_KM) + 0.37, 2.0).a;
  return l * (1.0 - BIG_FINE.y * (1.0 - m));
}
// The low clouds' amount at xe. Within BIG_NEAR.x of the place 0,0 the slider's alone (and where no place in view
// lies beyond, uBigOn.x 0); from BIG_NEAR.y the weather at large's: the slider's in logit, moved by BIG_TWO.x times
// the field m less its median BIG_TWO.y, two-sided: decks where m is high, clear regions where it is low, as much of
// each as of the other at any slider. m is the large read of far's map and the same read BIG_FINE.x times smaller
// (140 to 430 km) added; in between the move grows with the distance, so that the slider's weather goes over to the
// field's along the field's own shapes, not on a circle. So the slider says the weather of the start, and the weather
// of the middle place elsewhere; beyond the start, no more than DECK_TOP or the slider's. (As s e / (1 - s + s e),
// e = exp(the move): sigma(logit(s) + move) without a log, whole at s 1 and none at 0. By the slider times a field of at most 1, as before, no place was ever a deck unless the
// slider was: from orbit the clouds were an even speckle, with no decks, no edges and no clear regions.)
// Every term that goes by how much low cloud there is reads it here: the clouds' record, their mean shade on the air
// (shadeMean), what they leave of the sky's light under them (underAt) and what they send back up (groundAt). (By the
// slider's alone, a clear region far from the start was lit as under the slider's deck: at cloud 0.9 the sea there
// got some 0.35 of its sky's light.)
float bigCloud(vec2 xe) {
  if (uBigOn.x > 1.5) return localCover(xe).r;
  vec2 a = bigPlace(xe);
  float r = length(a);
  if (r <= BIG_NEAR.x) return uCloud;
  float l = textureLod(uFar, a / BIG_KM + 0.5 / FAR_MAP, 2.0).a, f = textureLod(uFar, a * (BIG_FINE.x / BIG_KM) + 0.37, 2.0).a;
  float w = smoothstep(BIG_NEAR.x, BIG_NEAR.y, r), e = exp(BIG_TWO.x * (l + f - BIG_TWO.y) * w);
  // (The ceiling, mix(1, max(DECK_TOP, uCloud), w), written without a term of uniforms alone: Microsoft's compiler
  // took max(DECK_TOP, uCloud) out of the march's loop and kept it live through it, and on Direct3D 11 the overcast
  // at the start, where this line never runs, took 1.13 to 1.16 times main's frame time; as here, 1.01.)
  return min(uCloud * e / (1.0 - uCloud + uCloud * e), max(1.0 - (1.0 - DECK_TOP) * w, 1.0 - w + uCloud * w));
}
float cloudAt(vec2 xe) {
  return uBigOn.x > 0.0 ? bigCloud(xe) : uCloud;
}
// Effective cover for diffuse light under a deck.
float deckCover(vec2 xe) {
  return smoothstep(0.4, 1.0, cloudAt(xe));
}
// What the low clouds at xe leave of the sky's light in the air under them: UNDER under a full deck.
float underAt(vec2 xe) {
  return mix(1.0, UNDER, deckCover(xe));
}
// Sky light for the air, and how much of it arrives through
// the low cloud. If a fraction c of the sky is covered, the air
// receives 1 - c through gaps plus c * UNDER through cloud.
// Treat the latter as diffuse for scattering by the haze.
vec2 airSky(vec2 xe, float low) {
  float covered = low > 0.0 ? low * deckCover(xe) : 0.0;
  float light = mix(1.0, UNDER, covered);
  return vec2(light, covered * UNDER / light);
}
// The share of the light on them that the sea and the low clouds at xe send back up.
float groundAt(vec2 xe) {
  return 0.12 + 0.3 * cloudAt(xe);
}
// The share of the middle and the thin clouds' amount that stands at xe, by the same field and the same rule of
// place (whole within BIG_NEAR.x of the place 0,0): where the field read lead km off is over edge.x, up to
// edge.y (BIG_CI for the thin clouds, BIG_MID for the middle ones: lead in xy, edge in zw). (Cirrus lies in shields and bands ahead of the cloud of a front, and where the low clouds are thin
// and few, so is the sky above them, mostly: clear regions are clear.)
const vec4 BIG_CI = vec4(260.0, -170.0, 0.5, 0.85), BIG_MID = vec4(-90.0, 120.0, 0.4, 0.75);
float bigShare(vec2 xe, bool cirrus) {
  if (uBigOn.x > 1.5) {
    vec3 cover = localCover(xe);
    return cirrus ? cover.b : cover.g;
  }
  vec4 field = cirrus ? BIG_CI : BIG_MID;
  vec2 lead = field.xy, edge = field.zw;
  vec2 a = bigPlace(xe);
  float r = length(a);
  if (r <= BIG_NEAR.x) return 1.0;
  return min(smoothstep(edge.x, edge.y, bigField(a + lead)) + 1.0 - smoothstep(BIG_NEAR.x, BIG_NEAR.y, r), 1.0);
}
// The mean share of the light that the low clouds let through to the air at p (h km high), which the table of the
// air's light takes (it has no place for their shadows) and the scene's pieces of shade undo where the clouds' map
// has its own (see Q_LUT_SHADE): under the tops, down to 0.15 under a full deck. By the cloud at the place
// (bigCloud). (By the slider's alone, where the weather at large had cleared the place, the pieces gave back up to
// 6.7 times their light, a piece at a time: rings in the clear sea round the glint from orbit.)
float shadeMean(vec3 p, float h) {
  float c = h < CT ? cloudAt(p.xz) : uCloud;
  return mix(1.0, mix(1.0, 0.15, smoothstep(0.4, 1.0, c) * (1.0 - smoothstep(CB, CT, h))), uLightShare);
}
struct Layer { float level, depth, amount, form, tower, fair, gather, lane, core, cloud; vec4 far; };
#ifdef CELLS
// The weather map's place, turned and shifted from one cell to the next, so that the map (WEATHER_KM) shows no grid
// from orbit, and its systems (some 85 km, three to the map) no lattice: cells of SHIFT.x km over the weather at
// large (26 to its torus), each reading the map turned by an angle of its own about the cell's middle and shifted
// (cellPlace), by its place alone (also the cell of the place 0,0). Only the clouds' record is read there
// (cloudLayer: where cloud stands, how much, how deep, of what form); the noise of the tiles is read at the place
// itself, so that the clouds' own shapes do not turn. Across a border the records of the two cells are blended over
// SHIFT.y km on each side (a cell holds a half at its border), and the borders bend by up to SHIFT.z km (bend), so
// that they lie along no straight line. mapCells: the cell (c, by index), its neighbours' sides (n, 1 or -1 on each
// axis) and their weights (w, 0 to 0.5 on each axis): the cell takes (1 - w.x)(1 - w.y), the neighbour along x
// w.x (1 - w.y), and so on.
// Only in the programs compiled with CELLS, which the page draws with above ORBIT_KM.x (cellsFor in the JS): there
// uBigOn.y, the share of the turned map, goes from 0 at ORBIT_KM.x to 1 at ORBIT_KM.y (orbitShare), and the record
// is the unturned map's and the turned one's mixed by it (turnedLayer). Below, where the map's repetition is not
// seen, the programs have none of this code: on Direct3D 11 the code alone, never run, made every frame there up to
// a seventh longer.
const vec3 SHIFT = vec3(BIG_KM / 26.0, 12.0, 24.0);
vec2 bend(vec2 a) {
  vec2 k = a * (6.2831853 / BIG_KM);
  return vec2(sin(7.0 * k.y + 3.0 * k.x + 1.3 * sin(11.0 * k.x)), sin(9.0 * k.x - 4.0 * k.y + 1.1 * sin(13.0 * k.y)));
}
// The place read in the weather map in the cell c for the place a on the weather at large (bigPlace): a turned about
// the cell's middle and shifted, both by the cell's hash. (From a, not from the place on the map: that jumps by the
// map's width where the way flown wraps, and a turn of the jump is no whole number of maps.)
vec2 cellPlace(vec2 a, vec2 c) {
  vec2 m = mod(c, 26.0);
  uint h = ihash(uint(m.x) + 32u * uint(m.y) + 0x2545f491u);
  // (The turn as a unit vector from the hash: no cosine and sine at each read.)
  vec2 e = normalize(vec2(h & 255u, (h >> 8u) & 255u) - 127.5), o = vec2((h >> 16u) & 255u, h >> 24u);
  vec2 d = a - c * SHIFT.x;
  return o + vec2(e.x * d.x - e.y * d.y, e.y * d.x + e.x * d.y);
}
// (The last place found inside a cell, clear of its borders' blend: within cellsR km of it the place is in the same
// cell and clear too, so the next reads of the march and of the maps take it as it is. The bend moves a cell's
// borders by at most 0.38 km for a km of the place, so cellsR is the room to the blend over 1.5. Inside the blend
// cellsR is negative and nothing is kept: tested by its square alone, a place in the blend was taken for clear, and
// the reads after it within |cellsR| km took one cell's record unblended, a hard seam along the borders.)
vec2 cellsA = vec2(1e9), cellsC;
float cellsR = -1.0;
void mapCells(vec2 xe, out vec2 a, out vec2 c, out vec2 n, out vec2 w) {
  a = bigPlace(xe);
  n = vec2(1.0);
  w = vec2(0.0);
  vec2 to = a - cellsA;
  if (cellsR > 0.0 && dot(to, to) < cellsR * cellsR) {
    c = cellsC;
    return;
  }
  vec2 u = (a + SHIFT.z * bend(a)) / SHIFT.x, f;
  c = floor(u + 0.5);
  f = u - c;
  n = vec2(f.x < 0.0 ? -1.0 : 1.0, f.y < 0.0 ? -1.0 : 1.0);
  w = 0.5 - 0.5 * smoothstep(0.0, SHIFT.y / SHIFT.x, 0.5 - abs(f));
  cellsA = a;
  cellsC = c;
  cellsR = ((0.5 - max(abs(f.x), abs(f.y))) * SHIFT.x - SHIFT.y) / 1.5;
}
// Of the four cells of mapCells, the k-th's place on the cell grid and its weight.
vec2 cellAt(int k, vec2 c, vec2 n, vec2 w, out float wk) {
  vec2 s = vec2(k & 1, k >> 1);
  wk = mix(1.0 - w.x, w.x, s.x) * mix(1.0 - w.y, w.y, s.y);
  return c + s * n;
}
// s times sw plus w times b, field by field (the records of the cells across a border, see mapCells; and of the
// map unturned and turned, see turnedLayer).
void layerAdd(inout Layer s, float sw, Layer b, float w) {
  s.level = sw * s.level + w * b.level;
  s.depth = sw * s.depth + w * b.depth;
  s.amount = sw * s.amount + w * b.amount;
  s.form = sw * s.form + w * b.form;
  s.tower = sw * s.tower + w * b.tower;
  s.fair = sw * s.fair + w * b.fair;
  s.gather = sw * s.gather + w * b.gather;
  s.lane = sw * s.lane + w * b.lane;
  s.core = sw * s.core + w * b.core;
  s.far = sw * s.far + w * b.far;
}
// The share of the turned record at the place x (on the weather at large, as cloudShape's and midDensity's x): while
// the share over all (uBigOn.y) is between 0 and 1, 1 where a smooth noise of the place lies under it and 0 where
// over, both only within TURN_W of it. The low and the middle clouds of a place read the same record.
// (The noise's texels at that level, 8 km, are read with smooth steps between them, u: read straight, the band was a
// line of straight pieces with corners, which swept across the view in a climb.)
float turnedAt(vec2 x) {
  float turned = uBigOn.y;
  if (turned > 0.0 && turned < 1.0) {
    vec2 u = x * (16.0 / TURN_KM) + 0.5, i = floor(u), f = u - i;
    u = (i + f * f * (3.0 - 2.0 * f) - 0.5) / 16.0;
    float m = smoothstep(0.25, 0.75, textureLod(uNoise, vec3(u.x, 0.43, u.y), 3.0).g);
    turned = smoothstep(-TURN_W, TURN_W, turned - mix(TURN_W, 1.0 - TURN_W, m));
  }
  return turned;
}
#endif
Layer cloudLayer(vec2 x, float lod, float cloud) {
  Layer a;
  a.cloud = cloud;
  vec4 wide = textureLod(uWeather, x / WEATHER_KM, 6.5);
  float region = wide.r;
  // (The map's texels are 250 m; a layer is read over 1 km at least.)
  vec4 w = textureLod(uWeather, x / WEATHER_KM, max(lod - 2.0, 2.0));
  // (far: the map elsewhere, smoothed over tens of km: slow patterns. From its own map, uFar: see there. Read from
  // the weather map's level 5.5, it stepped every 1 / 256 of a texel of 8 km, along straight lines of x and z, and
  // as far moves the place in the noise, by 8 km for 1 of the map, each step moved the noise by up to 25
  // m: the clouds were cut along straight lines, which showed in near cloud as vertical seams.)
  a.far = textureLod(uFar, x / WEATHER_KM + (0.37 + 0.5 / FAR_MAP), 2.0);
  a.level = CB + 0.15 + 0.15 * smoothstep(0.25, 0.75, a.far.b) + uLow.x;
  // (The record's form is a bias inside the smoothstep, not a form set in a branch: set so, Direct3D's compiler no
  // longer knew that the form lies from 0 to 1, and the frame over a deck took 5 % longer with the same picture.)
  a.form = 1.0 - smoothstep(0.5, 0.85, cloud + 0.4 * (region - 0.5) + uLow.z);
  // Few clouds stand in fields (the map's clumps and streets), with clear
  // sea between: the map decides where, steeply; with more, it only thins
  // and thickens the cover. Heaps keep clear air between them inside a
  // field.
  // (At the top of the slider the cover is whole everywhere.)
  a.amount = 0.44 + 0.44 * cloud - 0.03 * smoothstep(0.5, 0.7, cloud) + 0.09 * smoothstep(0.6, 0.8, cloud) - 0.04 * smoothstep(0.8, 1.0, cloud) + mix(2.2, 0.6, smoothstep(0.1, 0.8, cloud)) * (1.0 - 0.85 * smoothstep(0.88, 1.0, cloud)) * (w.r - 0.5);
  a.amount = clamp(a.amount, 0.0, mix(1.0, 0.72, a.form)) * smoothstep(0.0, 0.05, cloud);
  // (Heaps: the slider says how many there are, and the map where they gather, at every amount alike.)
  a.fair = (0.63 + 0.44 * cloud) * smoothstep(0.0, 0.05, cloud);
  a.gather = w.r - 0.5;
  // Heaps stand in clusters, streets and the walls of open cells, with clear lanes between: where the map's amount
  // over some 10 km and more is under a mark, which falls as the slider rises, there are none (lane); deep in a
  // cluster the heaps are larger (core).
  // (Less most of the map's largest systems: no place is all cluster or all lane for a hundred km.)
  // (Read elsewhere on the map, as far: the clusters lie apart from the sheets' systems, and the place where the
  // page opens has heaps about it.)
  vec2 xm = x / WEATHER_KM + vec2(-0.3125, 0.469);
  float meso = textureLod(uWeather, xm, 3.5).r - 0.6 * (textureLod(uWeather, xm, 6.5).r - 0.5), mark = mix(CF_MESO.x, CF_MESO.y, min(2.0 * cloud, 1.0));
  // Where little air rises, open the lanes further in the shallow
  // parts of the layer and let them narrow along streaks of wind.
  // Leave the clusters around updraughts whole. The same lift lets
  // towers grow below.
  float lift = smoothstep(0.01, 0.025, wide.a);
  meso += (0.13 * (w.g - 0.5) + 0.07 * (w.b - 0.5) - 0.01) * (1.0 - lift);
  a.lane = 1.0 - smoothstep(mark - CF_MESO.z, mark + CF_MESO.z, meso);
  a.core = smoothstep(mark + CF_MESO.z, mark + 4.0 * CF_MESO.z, meso);
  // Towers: how far the layer lets them grow where the air rises (see cloudShape), with the slider and among heaps.
  // (Among heaps only, a form over 0.6: in a sheet that forms, the heaps gathered round a tower's foot, sunk into
  // the layer, were a flat pale plate in a gap of the deck.)
  // None where next to no air rises for some 20 km around (A of the map's mip 6.5): a third of the map, where the
  // field then skips the towers' cells altogether.
  a.tower = smoothstep(0.15, 0.4, cloud) * smoothstep(0.6, 0.95, a.form) * lift * uLowTowers;
  // (The record's smooth: an even sheet is as deep as the sheets of its region, mip 6.5, with a little of the place's
  // own: under a depth that changed every few km, its base was mottled like a stratocumulus's.)
  a.depth = mix(mix((0.5 + 0.5 * w.g) * (0.55 + 0.9 * w.r), (0.5 + 0.5 * wide.g) * (0.55 + 0.9 * wide.r), 0.85 * uLow.w), 0.6 + 1.2 * w.g * w.g, a.form) * uLow.y;
  return a;
}
// The heads of four sizes in one read of uHeads (h), the largest `cell` km: how far they move a surface out, km. Each size
// carves the crowns of the size above it fully and its seams less (gate: of the size above the largest; left as that of the
// smallest for the next read).
vec4 headsEach(vec4 h, vec4 km, inout float gate) {
  // (A seam between heads goes no deeper than CF_SEAM of a head: it has a floor, the surface that bears the heads.)
  vec4 s = max(2.0 * h - 1.0, -CF_SEAM);
  vec4 g = vec4(gate, CF_GATE + (1.0 - CF_GATE) * smoothstep(0.0, 0.5, s.rgb));
  gate = mix(CF_GATE, 1.0, smoothstep(0.0, 0.5, s.a));
  return g * (s - CF_HEAD0) * km;
}
float headsKm(vec4 h, vec4 km, inout float gate) {
  vec4 e = headsEach(h, km, gate);
  return e.r + e.g + e.b + e.a;
}

// Extinction per km at the base of a wet sheet, then its fraction at
// height x above the base. Shared by the march and the air on the ray.
const vec2 MIST = vec2(1.5, 7.0);
const float MIST_X = 0.018, MIST_UP = 0.12, MIST_HAZE = 0.65;
float mistBase(float cover, float form) {
  return cover * cover * (1.0 - form) * pow(uHaze, MIST_HAZE) * MIST.x * (pow(MIST.y, uWet) - 1.0);
}
float mistLevel(float x) {
  if (x < 0.0) return 1.0 / (1.0 - x / MIST_X);
  float y = max(1.0 - x / MIST_UP, 0.0);
  return y * y;
}
