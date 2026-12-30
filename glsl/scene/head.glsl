precision highp float;
precision highp sampler2D;
precision highp sampler3D;
precision highp sampler2DArray;
precision highp int;
// The quality level's knobs (QUALITY in the JS defines them for the lower
// levels; these defaults are max's, the picture as it was before levels).
#ifndef Q_NV
#define Q_NV 20           // view samples of the air (NV)
#endif
#ifndef Q_NSHADE
#define Q_NSHADE 8        // and in the planet's shadow (NSHADE)...
#endif
#ifndef Q_NFAR
#define Q_NFAR 16         // ...and in the lit air beyond it (NFAR)
#endif
#ifndef Q_MARCH
#define Q_MARCH 1.0       // the low clouds' steps, times their length at max
#endif
#ifndef Q_SHAFTS
#define Q_SHAFTS 16       // samples of the clouds' shadow along a view ray (SHAFTS)
#endif
#ifndef Q_SHADOW_TAPS
#define Q_SHADOW_TAPS 8   // reads of the shadow map per pixel of sea (SHADOW_TAPS)
#endif
#ifndef Q_CI_STEPS
#define Q_CI_STEPS 12     // steps of the cirrus's march near the eye (CI_STEPS)
#endif
#ifndef Q_PASS
#define Q_PASS 1.0        // the passes before the scene (the low clouds', the cirrus's) draw a pixel for Q_PASS by Q_PASS of the frame's
#endif
#ifndef Q_FRAME
#define Q_FRAME 1.0       // the frame's width over the picture's (a level's `frame`): the detail is read for the picture's pixels
#endif
#ifndef Q_CI_PASS
#define Q_CI_PASS Q_PASS  // the cirrus's pass alone: a pixel for Q_CI_PASS by Q_CI_PASS of the frame's
#endif
#ifndef Q_SKY_NS
#define Q_SKY_NS 8        // samples of the air in the sky the sea mirrors (skyAt)
#endif
#ifndef Q_LITE
#define Q_LITE 0          // 1: the first stage of the clouds' light reads the sky one way, and one column (see clouds)
#endif
#ifndef Q_MICRO
#define Q_MICRO 1         // 0: no billows finer than the fine noise near the eye (cloudDetail)
#endif
#ifndef Q_FIBRES
#define Q_FIBRES 1        // 0: no fibres on the cirrus (ciFibre)
#endif
#ifndef Q_CI_SHADE
#define Q_CI_SHADE 1      // 0: the cirrus casts no shadow on the low clouds and the sea, nor dims the glare (main)
#endif
#ifndef Q_AIR_LUT
#define Q_AIR_LUT 0       // 1: the scene reads the air's light from a table made ahead (AIR_LUT), not by a march
#endif
#ifndef Q_LUT_SHADE
#define Q_LUT_SHADE 16    // pieces of the air below the tops that take the clouds' shadow, where the air is read from the table
#endif
#ifndef Q_GAP
#define Q_GAP 0           // 1: the low clouds' second stage ends its ray past the clouds near rays met, where one of them met none (see clouds)
#endif
#ifndef Q_GOLD
#define Q_GOLD 0          // 1: the jitters of the low clouds' march and of the shafts step by the golden ratio each frame (see CLOUD_PASS's main)
#endif
#ifdef Q_BENCH_CLOUD_LOD  // (?stats=bench3: the clouds' detail for the frame's pixels)
#define CLOUD_FRAME 1.0
#else
#define CLOUD_FRAME Q_FRAME
#endif
#ifndef Q_SPARKLE
#define Q_SPARKLE 1       // 0: the glitter at night is its mean, not separate sparkles (sparkle)
#endif
// The rays of a pass coarser than the frame cross its pixels at
// uPassJitter, new each frame and apart from the frame's own (uJitter): the
// scene reads the pass's ray that fell nearest each of its own, and over
// the frames that lies all round it, not always in the same square.
// (The cirrus's pass, CI_JIT. The low clouds' pass drawn coarser, at
// half the frame per side and with a jitter of its own, came out blurred at
// rest and blotched in flight: it stays at the frame's size.)
#ifdef Q_CI_JITTER
uniform vec2 uPassJitter;
#define CI_JIT uPassJitter
#else
#define CI_JIT uJitter
#endif
#if defined(CIRRUS_PASS)
#define PASS_PIX Q_CI_PASS
//[ middle clouds
#elif defined(CLOUD_PASS) || defined(MID_PASS)
//| without
#elif defined(CLOUD_PASS)
//]
#define PASS_PIX Q_PASS   // (a pixel's width, in the frame's pixels, where the passes draw)
#else
#define PASS_PIX 1.0
#endif

uniform vec2 uRes;
uniform mat3 uCam;      // columns: right, up, forward
uniform float uTan;     // tan(vertical fov / 2)
uniform vec3 uSun;      // unit vector towards the sun
uniform float uSunI;    // 1, or 0 when the sun is too far down to matter
uniform vec3 uMoon;     // unit vector towards the moon
uniform float uMoonI;   // moonlight relative to sunlight (0 once the moon is far below the horizon)
uniform mat3 uSky;      // rotation of the stars since noon
uniform vec3 uEcliptic; // the ecliptic's north pole, equatorial (J2000)
// Star catalogue: a grid over the sphere (octahedral map), SLOTS stars per
// cell. Texel: direction (J2000 equatorial), colour index + brightness.
uniform sampler2D uStars;
uniform float uStarRows;  // grid that sets the star's width (the picture on High, the frame elsewhere)
uniform float uHaze;    // multiplier on the aerosol (Mie) density
uniform float uExposure; // set by the meter (see "meter")
uniform float uLook;    // power of the "look" curve
// The frame's alpha holds the luminance before exposure, for the meter: log2
// of it, from uLogRange.x (0) to uLogRange.y (1).
uniform vec2 uLogRange;
uniform vec3 uBalance;   // white balance (balanceFor)
uniform float uSaturation;  // a camera's saturation (saturationFor)
uniform float uNightEye;    // how far the eye's night vision has come in, from its adaptation: 0 by day to 1 (nightEyeFor)
uniform float uNightGrey;   // how far the night's wider grey has come in, from its adaptation: 0 to 1 (nightGreyFor)
uniform float uNightDark;   // how far the night's steeper curve has come in, from its adaptation: 0 to 1 (nightDarkFor)
// Twelve wavelengths (405-680 nm), four per vec4.
uniform vec4 uBR[3];    // Rayleigh scattering per km
uniform vec4 uBO[3];    // ozone absorption per km
uniform vec4 uWR[3];    // spectrum -> linear sRGB (solar spectrum folded in)
uniform vec4 uWG[3];
uniform vec4 uWB[3];
uniform vec4 uWS[3];    // spectrum -> what the rods see (WS in the JS)
// The air's tables, one texture of AIR_TABLES texels (Direct3D 11 gives a
// program 16 textures, and the scene's reads 16 with the air's table at
// high and max). From y = 0, multiple scattering per unit of scattering
// coefficient: NMU x (MS_GROUPS * NH) texels, the three wavelength groups
// stacked in y; then the same for the light of the sky on the low clouds
// (cloudSky); then the light's mean direction, towards the sun's side and
// up (msLean); then the sky's light on the cirrus (ciSky), all over msFall;
// then the mean light's shape (msShape). Beside them, from x = NMU, what
// the aerosol scatters of that light towards a view (msHaze). From y =
// MS_GROUPS * NH, the depths of depthToTop.
uniform sampler2D uMS;
uniform vec4 uWL[3];    // wavelength / 550 nm
uniform vec4 uMA[3];    // the aerosol by wavelength, relative to 550 nm (ANGSTROM in the JS)
uniform float uNight;   // radiance of the moonless night sky (airglow)
// The aurora (see "aurora" in the JS). uAurora: 0 where none can show, and
// nothing of it is read; else the width of a pixel of its pass in the
// frame's (uPasses, layer 3). uAurLines: the light of 1 kR of its green,
// red and violet; uAurLight: the mean light it sends down.
uniform float uAurora;
uniform vec4 uAurLines[9];
uniform vec4 uAurLight[3];
uniform vec3 uAurTo;       // where in the sky that light comes from: how it leans about its mean
// The aurora's light, k of its three parts, that comes from about the direction d.
vec4 aurFrom(int k, vec3 d) { return uAurLight[k] * max(1.0 + dot(uAurTo, d), 0.15); }
uniform float uStarMoon;  // how far the moon sets what the eye sees of the stars: 0 without it (starMoonFor)
uniform vec2 uStarGap;    // stops from the exposure up to the ones the eye's stars are seen at: under a moon, at dusk (starGapFor)
uniform float uMoonLux;   // the moon's illuminance at the eye, lux (its glare in the eye)
uniform float uMoonTop;   // the moon's light outside the air, of sunlight (its phase; its glare and its disc as seen)
uniform float uAlt;     // altitude of the eye, km
uniform float uCloud;   // cloud amount: 0 (none) to 1 (overcast)
uniform float uWind;    // wind over the sea, m/s
uniform vec3 uLight;    // what lights the clouds and the sea: the sun, or the moon at night
uniform float uLightI;
uniform float uLightShare;   // how far that light has come in, 0 to 1, as the sun hands over to the moon (see celestial)
// The cirrus's own two lights (uCiLights): x, 1 while the sun can reach
// cirrus in view (else 0); y, the moon's light on it (0 while the sun is up).
uniform vec2 uCiLights;
// The view from the aircraft is a mean over frames: each frame shifts the
// rays within the pixel (uJitter, in pixels) and the samples through the
// clouds (uPass, the number of the frame).
uniform vec2 uJitter;
uniform float uPass;
// How far the aircraft has flown, km: clouds and sea are read at p.xz + uDrift.
// It wraps at the width of the weather map, which every pattern must divide.
uniform vec2 uDrift;
// The same way flown on the weather at large (see bigCloud), km: it wraps at BIG_KM. uBigOn (bigOn in the JS): x, 1
// where a place in view may be thinned by it, 2 for regional weather, else 0.
// y, in the programs with CELLS, the share of the weather map
// read turned and shifted by cell (see mapCells), 0 to 1.
uniform vec2 uPlace;
uniform vec2 uBigOn;
uniform float uCirrus;  // amount of high, thin cloud: 0 (none) to 1
// Ceiling for the low clouds and how far the tallest could reach above it (km). Normally (CT, 0).
uniform vec2 uLowLimit;
// The low layer's record (state.low in the JS; see cloudLayer). x: km added to the level of the bases; y: a factor
// on the depth; z: the form's bias, added to the amount that turns heaps into a sheet (-1: heaps at every amount,
// 1: a sheet); w: how smooth a sheet is (0: cells, 1: an even sheet). As the page opens: 0, 1, 0, 0.
uniform vec4 uLow;
uniform float uWet;   // how wet the air under a closed low layer is (0: a dry overcast, 1: rain; see mistFor)
uniform float uLowTowers;   // the record's towers: the share of them that the layer lets grow (1 as the page opens)
// Cloud noise, repeating. R: Perlin-Worley; G, B, A: Worley at rising frequencies.
uniform sampler3D uNoise;
// The heads of heaps, repeating: round heads of 2 km, 1 km, 500 m and 250 m in a tile (R, G, B, A; 0.5 at a head's rim).
uniform sampler3D uHeads;
// The towers' models, side by side along x (see cloudShape): how far inside the model's surface a place is.
uniform sampler3D uTower;
// Weather map, repeating (see cloudLayer). R: the amount of low cloud, G:
// its depth, B: gusts on the sea (and the level of the bases), A: where
// the air rises (towers).
uniform sampler2D uWeather;
// far (see cloudLayer): the weather map smoothed over tens of km, as its level 5.5 at the place of texel (i, j) i /
// FAR_MAP and j / FAR_MAP (drawn by the shader "far"), repeating, in full floats. Finer than what it holds, so that the
// GPU's filter, which takes only 8 bits of the place within a texel, steps every 1 / 256 of its texels of 2 km (7.8 m),
// where the noise moves by 4 m at most; a read of the weather map's level 5.5 stepped every 31 m, by up to 25 m.
// (Finer maps cost frame time on Direct3D 11, as they fall out of the GPU's cache: 1024 texels, 1.04 to 1.08x. So
// did the read shaken by a step from frame to frame, which would have smoothed the steps in the mean: overcast 1.15x.)
uniform sampler2D uFar;
// The tops (see clouds): for each texel of the weather map, how high the
// march may meet cloud within 1, 2, 4 and 8 texels of it (R, G, B, A: 250
// m to 2 km), as a share of CB to CT. Made with the clouds' amount.
uniform sampler2D uTops;
#ifdef LAND_PASS
layout(location = 0) out uvec4 outSurface;
#elif defined(CIRRUS_PASS)
// The cirrus's pass (see highCloud): tHigh and lk, as their bits, and Th as
// the depth. One target: see below.
layout(location = 0) out uvec4 outCirrus;
#elif defined(AIR_LUT)
// The table of the air's light (see Q_AIR_LUT): the light, four
// wavelengths a target, the optical depth, and (with Q_LUT_MRT 7, in the
// same draw) the light scattered once.
layout(location = 0) out vec4 outLut0;
layout(location = 1) out vec4 outLut1;
layout(location = 2) out vec4 outLut2;
layout(location = 3) out vec4 outLut3;
#if Q_LUT_MRT > 4
layout(location = 4) out vec4 outLut4;
layout(location = 5) out vec4 outLut5;
layout(location = 6) out vec4 outLut6;
#endif
#elif defined(CLOUD_PASS)
// The low clouds' pass (see clouds): in the first stage, the slow parts of
// their light as seven half floats; in the second, tBar, sOne + sMany, sAmb
// and sLean as their bits, and Tc as the depth.
layout(location = 0) out uvec4 outClouds;
//[ middle clouds
#elif defined(MID_PASS)
// The middle clouds' pass (see midClouds): tMid, the sun's light, the sky's
// and how far about tMid the light comes from, as their bits, and Tm as the depth.
layout(location = 0) out uvec4 outMid;
//]
#else
layout(location = 0) out vec4 outColor;
#endif
// The passes before the scene, which it reads: layer 0 the cirrus's (the
// bits of tHigh and lk, and Th), layer 1 the low clouds' (see CLOUD_PASS).
// (One texture of two layers for both, and one for their depths: Direct3D
// 11 gives a program 16 textures.)
//[ middle clouds
// (And a third layer, the middle clouds': see MID_PASS.)
//]
uniform highp usampler2DArray uPasses;
uniform highp sampler2DArray uPassDepth;
// The aircraft's frames go on to the shader that joins them into a picture
// (see there), with the distance of what each pixel shows as the depth
// (distanceCode). They are kept in steps of 1 / uSteps.
// (The distance is not a second target: ANGLE on Direct3D 11 compiles a
// program again, while the GPU process waits, at its first draw into more
// than one target, and this program takes seconds to compile.)
uniform float uSteps;
// The low clouds' pass works out their light in two stages. Each has
// its own program (CLOUD_STAGE) except where CELLS is in use.
// Stage 0 draws a quarter of the pixels (half the width and the height)
// and keeps, for the first cloud each ray meets, the parts of
// its light that change slowly across the picture: seven values as half
// floats, two to an integer (uLightMap; see lightMap); stage 1 draws the
// picture and takes them from there (see clouds); stage 2 is the sky's
// light on the clouds (SKY_LIGHT).
#ifdef CLOUD_STAGE
const float uStage = CLOUD_STAGE;
#else
uniform float uStage;
#endif
// The first stage's last four maps, the layers of uLightMap: layer l's rays
// went through one of the four frame pixels of each 2 by 2, so that
// together the four sample every pixel. uMapShift[l] is the offset
// (0 or 1 across and up) plus, as a half-size frame settles, the
// jitter of that layer less this frame's jitter. uMapNew is the layer
// drawn last. Its uMapNewShift stays at the integer offset in both
// stages. For each layer, the camera it was drawn
// with (uMapCam), how far the eye has moved since, km (uMapWay.xyz; w: 1
// where it may be read, 0 where it is from before the view or the light
// changed), and the frame's size and tan(vertical fov / 2) then (uMapView).
// (The rays always went through the corner between the four, and stage 1
// read them with weights fixed to its pixels: their light lay on the
// picture in a pattern two rows high that stayed on the screen while the
// clouds moved under it. With one map whose grid moved from frame to
// frame, the pattern was gone, but the mean of its reads over the frames
// was as soft as before.)
uniform highp usampler2DArray uLightMap;
uniform int uMapNew;
uniform mat3 uMapCam[4];
uniform vec4 uMapWay[4];
uniform vec3 uMapView[4];
uniform vec2 uMapShift[4];
// (The shift of the layer drawn last as a uniform of its own: worked out in
// the shader from uMapNew, the frame of the overcast view took 10 % more
// on Direct3D 11.)
uniform vec2 uMapNewShift;
// Where in their pixels the rays of the layer drawn cross them (-0.5 to 0.5).
uniform vec2 uMapJitter;
// The share of the soft read in motion (see clouds): it rises by 0.5 a
// frame while the view moves, to 1, and falls by 0.125 a frame at rest.
uniform float uMapSoft;
// The bits of v as a half float, rounded towards zero, as the GPU rounds
// into a target of half floats (the first stage's two targets of round 20;
// packHalf2x16 rounds to the nearest, and the picture came out some levels
// apart in a few pixels).
uint halfBits(float v) {
  uint x = floatBitsToUint(v), sign = (x >> 16) & 0x8000u, m = x & 0x7fffffu;
  int e = int((x >> 23) & 0xffu) - 112;
  if (e >= 143) return sign | 0x7c00u | (m != 0u ? 0x200u : 0u);
  if (e >= 31) return sign | 0x7bffu;
  if (e > 0) return sign | (uint(e) << 10) | (m >> 13);
  return e < -10 ? sign : sign | ((m | 0x800000u) >> uint(14 - e));
}
uint halfPair(vec2 v) {
  return halfBits(v.x) | (halfBits(v.y) << 16);
}
// The first stage's values at a texel of layer l: tIn, tauCM, above, sky
// (a), and skyLean, tauF, tauN, tauNn (b).
void lightMapAt(ivec2 ij, int l, out vec4 a, out vec4 b) {
  uvec4 u = texelFetch(uLightMap, ivec3(ij, l), 0);
  a = vec4(unpackHalf2x16(u.x), unpackHalf2x16(u.y));
  b = vec4(unpackHalf2x16(u.z), unpackHalf2x16(u.w));
}
