#version 300 es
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
#ifndef Q_MIRROR
#define Q_MIRROR 4        // the clouds the sea mirrors: 4 directions a pixel, or 1 drawn among them (see addSea)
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
uniform float uStarMoon;  // how far the moon sets what the eye sees of the stars: 0 without it (starMoonFor)
uniform float uStarLift;  // the stars, the Milky Way and the zodiacal cone, of their light: the exposure they are seen at (starLiftFor)
uniform float uMoonLux;   // the moon's illuminance at the eye, lux (its glare in the eye)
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
// where a place in view may be thinned by it, else 0; y, in the programs with CELLS, the share of the weather map
// read turned and shifted by cell (see mapCells), 0 to 1.
uniform vec2 uPlace;
uniform vec2 uBigOn;
uniform float uCirrus;  // amount of high, thin cloud: 0 (none) to 1
// The low layer's record (state.low in the JS; see cloudLayer). x: km added to the level of the bases; y: a factor
// on the depth; z: the form's bias, added to the amount that turns heaps into a sheet (-1: heaps at every amount,
// 1: a sheet); w: how smooth a sheet is (0: cells, 1: an even sheet). As the page opens: 0, 1, 0, 0.
uniform vec4 uLow;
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
#ifdef CIRRUS_PASS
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
// The light of the clouds is worked out in two stages, both by the low
// clouds' pass. Stage 0 draws a quarter of the pixels (half the width and
// the height) and keeps, for the first cloud each ray meets, the parts of
// its light that change slowly across the picture: seven values as half
// floats, two to an integer (uLightMap; see lightMap); stage 1 draws the
// picture and takes them from there (see clouds); stage 2 is the sky's
// light on the clouds (SKY_LIGHT).
uniform float uStage;
// The first stage's last four maps, the layers of uLightMap: layer l's rays
// went through one of the four frame pixels of each 2 by 2, uMapShift[l] (0
// or 1 across and up), so that together the four sample every pixel.
// uMapNew: the layer drawn last (by this frame's first stage), and its
// shift (uMapNewShift). For each layer, the camera it was drawn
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

const float PI = 3.14159265359;
// The parameters of the air follow Bruneton's demo (2017): see THIRD_PARTY_NOTICES.md.
// Lengths in km.
const float RG = 6360.0;        // ground radius
const float RT = 6460.0;        // top of atmosphere
const float BETA_M = 0.044;     // aerosol scattering per km at sea level, at the default haze (1)
const float MIE_EXT = 1.05;     // extinction / scattering (a single-scattering albedo of 0.95)
const float HR = 8.0;           // Rayleigh scale height
// The haze of the lowest kilometres (the boundary layer): well mixed up to
// BL.x km, falling off over about BL.y km above it (BL in the JS).
const vec2 BL = vec2(1.5, 0.3);
// The aerosol's phase function. In the boundary layer: two Cornette-Shanks
// lobes, a sharp one (MIE_PHASE.x of the light, parameter MIE_PHASE.y) from
// the larger particles and a broad one (MIE_PHASE.z), fitted to Mie theory
// for maritime and continental aerosol (asymmetry 0.715). Above it the
// particles are small (sulphate): one broad lobe, MIE_G_UP (asymmetry
// 0.66). See design.md; the same in the JS.
const vec3 MIE_PHASE = vec3(0.149, 0.932, 0.609);
const float MIE_G_UP = 0.6;
// Aerosol above the haze of the lowest kilometres (mieDensity in the JS):
// a thin layer in the free troposphere and one in the stratosphere.
const vec3 AERO_FREE = vec3(0.048, 6.0, 5.0);    // density (as at sea level), height, half-width in km
const vec3 AERO_STRAT = vec3(0.004, 20.0, 8.0);
const float ISUN = 20.0;
const int NV = Q_NV;            // view samples: the picture is within two steps of 8 bits of 40's
const int NSHADE = Q_NSHADE;        // more samples in twilight: in the planet's shadow...
const int NFAR = Q_NFAR;          // ...and in the lit air beyond it (see shadowSpan)
const int NMU = 40;             // multiple-scattering table: sun angle
const int NH = 16;              // multiple-scattering table: altitude
const int MS_GROUPS = 18;       // ...and its groups of NH rows (MS_GROUPS in the JS)
const float MS_MU_MIN = -0.35;
const float STAR_GAIN = 20.0;   // the core of a star of magnitude 6.5, of the airglow's radiance (see main)
const float STAR_LN_MAG = 0.6447;   // a star's brightness as drawn, ln per magnitude (0.7 of the real 0.921: a "look")
const float EYE_GAIN = 6.0;     // the Milky Way and the zodiacal cone where they are faint, of their brightness (glowSeen)...
const float GLOW_SEEN = 2000.0; // ...and less, down to their own, as their brightness passes this (S10)
const float GLOW_AIR = 400.0;   // a glow this bright (S10) loses three quarters of what the air takes from a star (glowSeen)
const float STAR_LOSS = 0.4;    // under a moon: magnitudes the eye, adapted to the moonlit world, loses (see main)
const float STAR_FADE = 0.25;   // ...and a star this many magnitudes over the limit is shown in full
const vec2 MOON_VEIL = vec2(45.0, 25.0);   // the moon's glare in the eye (glareShape) fades out from MOON_VEIL.y to .x degrees (see main)
const vec2 ZODI_BAND = vec2(20.0, 2.0);   // the cone's half width as drawn, degrees, at 15 degrees from the sun and far from it (zodiacal)
const float EARTHSHINE = 1e-6;  // the moon's dark side, lit by the earth (of sunlight per steradian)
const float S10 = 6.61e-12;     // radiance of one star of the 10th magnitude per square degree, of the sun's light (V = -26.74)
const float CD = 6650.0;        // cd/m2 of a luminance of 1 here (white paper in the sun outside the air, 133000 lux, is 1 / pi)
const float ROD_HALF = 0.01;    // cd/m2 where the rods count as much as the cones in twilight (see main)
const vec2 MESOPIC = vec2(0.003, 3.0);   // cd/m2: at night the rods alone below, the cones alone above (see main)
const float NIGHT_LOOK = 1.7;   // the look's power for what the rods see (see main)...
const float LOOK_PIVOT = 0.12;  // ...the same as by day at this level
const float DARK_LOOK = 2.0;    // ...and as the eye adapts to a darker night (uNightDark), steeper...
const float DARK_PIVOT = 0.07;  // ...about this level
const vec3 ROD_TINT = vec3(0.911, 1.003, 1.235);   // the rods' grey, a little blue (luminance 1)...
const vec3 ROD_BLUE = vec3(0.666, 1.025, 1.742);   // ...and bluer, for blue light from SKY_BLUE cd/m2 up (see main)
const vec2 SKY_BLUE = vec2(0.001, 0.01);
const float METER_GLINT = 0.15;  // the share of the sun and its glitter in the meter (see main)
const vec2 SHOULDER = vec2(0.75, 1.5);   // the tone curve's knee (on the looked value) and the power of its shoulder (see main)
const float SUN_R = 0.00465;     // sine of the sun's angular radius (0.267 degrees)
const float SUN_L = 2000.0;      // the sun's radiance (see main)
const float GLARE = 0.0027;      // the glare's strength, as a share of the eye's (CIE general disability glare; see main)...
const float GLARE_EXPO = 1.3;    // ...up to this exposure (log2, a clear day's at 11 km, sun high); above it, less (see main)
const int GRID = 128;
const int SLOTS = 8;
const float LN_FLUX_MAX = 5.9915;   // ln(400)
// The eye's glare: the veiling luminance per unit of illuminance at the eye,
// t2 the square of the angle from the light in degrees (CIE 146:2002, the
// general disability glare function of a young eye; see the sun's glare).
float glareShape(float t2) { return 10.0 / (t2 * sqrt(t2)) + 5.0 / t2; }

vec2 raySphere(vec3 o, vec3 d, float r) {
  float b = dot(o, d);
  float c = dot(o, o) - r * r;
  float D = b * b - c;
  if (D < 0.0) return vec2(1e9, -1e9);
  D = sqrt(D);
  return vec2(-b - D, -b + D);
}

// Densities of (Rayleigh, Mie, ozone) at altitude h. The depth tables of
// the JS (densityRows there) repeat this profile: change both.
float aeroLayer(float h, vec3 l) { float x = (h - l.y) / l.z; return l.x * exp(-x * x); }
float boundaryLayer(float h) { return (1.0 + exp(-BL.x / BL.y)) / (1.0 + exp(min((h - BL.x) / BL.y, 60.0))); }
// w: the boundary layer's share of the aerosol (its phase function).
vec4 densities(float h) {
  h = max(h, 0.0);
  float bl = boundaryLayer(h), m = bl + aeroLayer(h, AERO_FREE) + aeroLayer(h, AERO_STRAT);
  return vec4(exp(-h / HR), m, max(0.0, 1.0 - abs(h - 25.0) / 15.0), bl / max(m, 1e-12));
}
vec3 density(float h) { return densities(h).xyz; }

// The depths of depthToTop hang only on the height of p and the angle of d
// to the vertical. They are read from a table, summed once in JS
// (buildDepths there): one filtered read instead of a march. Its axes, as
// in Bruneton (2017): the distance to the top between its least and its
// most at that height, and the distance to the horizon. They keep the
// table smooth near the horizon.
const int DEPTH_MU = 512, DEPTH_R = 128;
const vec2 AIR_TABLES = vec2(DEPTH_MU, MS_GROUPS * NH + DEPTH_R);
const float H_TOP = 1132.2544;  // distance from the ground to the top, along the horizon: sqrt(RT^2 - RG^2)

// Optical depth (per species) from p, inside the air, to its top. (From
// the eye above the air, the sun's depth is read from where its ray enters
// the air: see the sun's glare.)
vec3 depthToTop(vec3 p, vec3 d) {
  float r = length(p);
  float rho = sqrt(max((r - RG) * (r + RG), 0.0));
  float lo = RT - r, hi = rho + H_TOP;
  vec2 x = vec2(clamp((raySphere(p, d, RT).y - lo) / (hi - lo), 0.0, 1.0), clamp(rho / H_TOP, 0.0, 1.0));
  const vec2 N = vec2(DEPTH_MU, DEPTH_R);
  return textureLod(uMS, (x * (N - 1.0) + vec2(0.5, 0.5 + float(MS_GROUPS * NH))) / AIR_TABLES, 0.0).rgb;
}

// The table's light falls e-fold with each degree of the sun's below the
// horizon, and its columns stand 2 degrees apart: so it holds its light over
// msFall, a curve that falls as twilight does (MS_FALL.x per unit of the
// sun's cosine, 1 per degree, going over into level from MS_FALL.y under the
// horizon to as much above it), and what is read between two columns is
// times the curve at the sun's own height (msFall in the JS; see design.md).
const vec2 MS_FALL = vec2(57.0, 0.04);
float msFall(float mus) { return pow(1.0 + exp(-mus / MS_FALL.y), -MS_FALL.x * MS_FALL.y); }

// Where the multiple-scattering table holds height h and the sun's cosine
// mus: its column and its row within a group (not whole).
vec2 msPlace(float h, float mus) {
  return vec2(clamp((mus - MS_MU_MIN) / (1.0 - MS_MU_MIN), 0.0, 1.0) * float(NMU - 1),
              sqrt(clamp(h / (RT - RG), 0.0, 1.0)) * float(NH - 1));
}
// Bilinear lookup of the multiple-scattering table: the groups from `first`.
void msTable(float h, float mus, int first, out vec4 ms[3]) {
  vec2 xy = msPlace(h, mus);
  float x = xy.x, y = xy.y;
  float fall = msFall(MS_MU_MIN + x / float(NMU - 1) * (1.0 - MS_MU_MIN));
  // It is read through the GPU's filter (see the table of depths). The
  // groups lie one above the other: a read within one never reaches the
  // next.
  for (int k = 0; k < 3; k++) {
    ms[k] = fall * textureLod(uMS, (vec2(x, y + float((first + k) * NH)) + 0.5) / AIR_TABLES, 0.0);
  }
}
// The light scattered many times that reaches a point of the air.
void multiScatter(float h, float mus, out vec4 ms[3]) { msTable(h, mus, 0, ms); }
// The light of the sky on the low clouds there (see buildMultiScatter).
void cloudSky(float h, float mus, out vec4 ms[3]) { msTable(h, mus, 3, ms); }
// Where that light comes from: its mean over the sphere times the
// direction it comes from, towards the sun's side (lh) and up (lv).
void msLean(float h, float mus, out vec4 lh[3], out vec4 lv[3]) { msTable(h, mus, 6, lh); msTable(h, mus, 9, lv); }
// How that light is spread over the sphere, for the air's own phase
// function (see buildMultiScatter): the part of its second moments that an
// even light would not have, over the mean light, along the sun's side (hh),
// up (vv) and between the two (hv), at four wavelengths (405, 505, 580 and
// 680 nm: it changes little from one of the twelve to the next). A ratio,
// so it is read as it is (no msFall).
void msShape(float h, float mus, out vec4 hh, out vec4 vv, out vec4 hv) {
  vec2 xy = msPlace(h, mus) + 0.5;
  hh = textureLod(uMS, (xy + vec2(0.0, float(15 * NH))) / AIR_TABLES, 0.0);
  vv = textureLod(uMS, (xy + vec2(0.0, float(16 * NH))) / AIR_TABLES, 0.0);
  hv = textureLod(uMS, (xy + vec2(0.0, float(17 * NH))) / AIR_TABLES, 0.0);
}
// What the aerosol at height h scatters of that light towards a view (its
// cosines along the sun's side, ch, and from the vertical, cv), over what it
// would scatter of an even light, at the shape's four wavelengths: the
// light gathered times the aerosol's own phase function about the view
// (hazeData in the JS), read between HZ_NA azimuths from the sun's side
// (even in the sine of the half angle) and HZ_NE heights (even in the
// signed root of cv). The aerosol scatters forwards: in twilight, when the
// light comes level from the glow, some 4 times an even light's share
// towards the glow, and half of it away from the glow. (Until issue #40 the
// mean light plus 6 times its mean direction along the view, where that
// was positive: 1 for every view away from the glow, and the air in the
// Earth's shadow came out 1.2 to 1.6 times too red.)
const int HZ_NA = 6, HZ_NE = 9;
vec4 msHaze(float h, float mus, float ch, float cv) {
  float fa = sqrt(clamp(0.5 - 0.5 * ch * inversesqrt(max(1.0 - cv * cv, 1e-6)), 0.0, 1.0)) * float(HZ_NA - 1);
  float fe = (sign(cv) * sqrt(abs(cv)) + 1.0) * 0.5 * float(HZ_NE - 1);
  float a0 = min(floor(fa), float(HZ_NA - 2)), e0 = min(floor(fe), float(HZ_NE - 2));
  vec2 at = msPlace(h, mus) + 0.5 + vec2((a0 + 1.0) * float(NMU), e0 * float(NH)), da = vec2(float(NMU), 0.0), de = vec2(0.0, float(NH));
  return mix(mix(textureLod(uMS, at / AIR_TABLES, 0.0), textureLod(uMS, (at + da) / AIR_TABLES, 0.0), fa - a0),
             mix(textureLod(uMS, (at + de) / AIR_TABLES, 0.0), textureLod(uMS, (at + de + da) / AIR_TABLES, 0.0), fa - a0), fe - e0);
}
// The sky's light on the cirrus: what enters the sheet through its faces
// once the sun is under its horizon (see buildMultiScatter).
void ciSky(float h, float mus, out vec4 ms[3]) { msTable(h, mus, 12, ms); }

// hash13 of "Hash without Sine" by David Hoskins (MIT): see THIRD_PARTY_NOTICES.md.
float hash3(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x),
                 mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x),
                 mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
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

float cornetteShanks(float g, float mu) {
  return 3.0 / (8.0 * PI) * ((1.0 - g * g) * (1.0 + mu * mu)) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
}
// The boundary layer's sharp lobe (see MIE_PHASE), its share of the light
// in.
float sharpLobe(float mu) { return MIE_PHASE.x * cornetteShanks(MIE_PHASE.y, mu); }
// The air's, the boundary layer's and the higher aerosol's; broad: without
// that sharp lobe (the air's table keeps its light apart, see Q_AIR_LUT).
vec3 phases(float mu, bool broad) {
  return vec3(3.0 / (16.0 * PI) * (1.0 + mu * mu),
              (1.0 - MIE_PHASE.x) * cornetteShanks(MIE_PHASE.z, mu) + (broad ? 0.0 : sharpLobe(mu)),
              cornetteShanks(MIE_G_UP, mu));
}
vec3 phases(float mu) { return phases(mu, false); }

#ifdef AIR_LUT
// The light scattered once that addLight has added while onceOn (from the
// light whose shadows the clouds' map holds: the part they take): the air's
// table keeps it (see Q_AIR_LUT).
vec4 lightOnce[3] = vec4[3](vec4(0.0), vec4(0.0), vec4(0.0));
bool onceOn = false;
#endif
//[ middle clouds
// The light that the middle clouds scatter down on the air under them, from
// all sides, per unit of the light on them, times the phase (see midDeck;
// the caller sets it for each light).
float airDeck = 0.0;
//]
// Light from one source (sun or moon) scattered towards the eye at p:
// scattered once (times `direct`: less in the shadow of a cloud), plus what
// was already scattered (the table).
void addLight(vec3 p, float r, float h, vec3 od, vec4 dens, float scM, float extM,
              vec3 dir, float gain, float direct, float sky, vec3 phase, vec3 view, in vec4 Tv[3], inout vec4 L[3]) {
  vec4 ms[3];
  float mus = dot(p, dir) / r;
  multiScatter(h, mus, ms);
  vec3 up = p / r, side = dir - mus * up;
  float sl = length(side);
  float cv = dot(view, up), ch = sl > 1e-5 ? dot(view, side) / sl : 0.0;
  // The air scatters that light by its own phase function, 3 / 4 (1 + the
  // cosine squared): as much again along the line the light comes along as
  // across it. So it takes the mean light plus 3 / 4 of the light's second
  // moment along the view, less an even light's (msShape): in twilight,
  // when most of the light comes level from the glow, more towards a view
  // along that line (towards the glow, and away from it: the sky opposite
  // the sun), less across it and looking down. The table's light taken as
  // even, the sky opposite a sun 4 to 5 degrees down was 0.73 to 0.88 of the
  // reference's, and the air seen from above 1.2 to 1.4 times too red.
  vec4 qh, qv, qc;
  msShape(h, mus, qh, qv, qc);
  float cz = max(1.0 - ch * ch - cv * cv, 0.0);
  vec4 q = 0.75 * (qh * (ch * ch - cz) + qv * (cv * cv - cz) + 2.0 * qc * ch * cv);
  vec4 shape[3] = vec4[3](mix(q.xxxx, q.yyyy, vec4(0.0, 0.25, 0.5, 0.75)), mix(q.yyyy, q.zzzz, vec4(0.0, 1.0, 2.0, 3.0) / 3.0),
                          mix(q.zzzz, q.wwww, vec4(0.25, 0.5, 0.75, 1.0)));
  // The aerosol scatters it by its own phase function too, forwards: its
  // share by the view, from its table (msHaze), between the same four
  // wavelengths.
  q = msHaze(h, mus, ch, cv);
  vec4 haze[3] = vec4[3](mix(q.xxxx, q.yyyy, vec4(0.0, 0.25, 0.5, 0.75)), mix(q.yyyy, q.zzzz, vec4(0.0, 1.0, 2.0, 3.0) / 3.0),
                         mix(q.zzzz, q.wwww, vec4(0.25, 0.5, 0.75, 1.0)));
  bool lit = raySphere(p, dir, RG).y < 0.0;          // not behind the planet
  vec3 odl = lit ? od + depthToTop(p, dir) : vec3(0.0);
  for (int k = 0; k < 3; k++) {
    vec4 sc = uBR[k] * dens.x, sm = scM * uMA[k];
    vec4 a = Tv[k] * (sc * (1.0 + shape[k]) + sm * haze[k]) * ms[k] * sky;
    if (lit) {
//[ middle clouds
      vec4 tl = exp(-(uBR[k] * odl.x + extM * uMA[k] * odl.y + uBO[k] * odl.z));
      vec4 once = direct * tl * (sc * phase.x + sm * mix(phase.z, phase.y, dens.w));
      a += once + airDeck * tl * (sc + sm);
//| without
      vec4 once = direct * exp(-(uBR[k] * odl.x + extM * uMA[k] * odl.y + uBO[k] * odl.z)) * (sc * phase.x + sm * mix(phase.z, phase.y, dens.w));
      a += once;
//]
#ifdef AIR_LUT
      if (onceOn) lightOnce[k] += gain * once;
#endif
    }
    L[k] += gain * a;
  }
}
#ifdef AIR_LUT
// The light of the boundary layer's sharp lobe from dir, scattered once at
// p towards the eye, without its phase (sharpLobe): the part of addLight's
// once that the air's table keeps apart (see Q_AIR_LUT).
void addSharp(vec3 p, vec3 od, vec4 dens, float scM, float extM, vec3 dir, float gain, inout vec4 S[3]) {
  if (raySphere(p, dir, RG).y >= 0.0) return;          // behind the planet
  vec3 odl = od + depthToTop(p, dir);
  for (int k = 0; k < 3; k++) S[k] += gain * scM * dens.w * uMA[k] * exp(-(uBR[k] * odl.x + extM * uMA[k] * odl.y + uBO[k] * odl.z));
}
#endif

// The distance along this pixel's view ray at which it enters the air
// (airIn): 0 from an eye inside the air. The air is marched, and its table
// read, from there.
float tAir = 0.0;
// The pixel's view ray and its constants for the table's slices (lutRayOf),
// where they count the heights the ray passes (see lutQ).
vec3 lutD = vec3(0.0, -1.0, 0.0);
vec4 lutRay = vec4(0.0);

#if Q_AIR_LUT || defined(AIR_LUT)
// ---------- The air's light as a table (Q_AIR_LUT) ----------
// At the levels with a table, the scene marches the air of each pixel no
// more: the light the air scatters
// towards the eye and its optical depth are made ahead, for the view rays of
// LUT_AZ by LUT_EL directions round the eye and LUT_S distances along each
// (AIR_LUT, a program of fs of its own), as Hillaire (2020) makes his
// sky-view and aerial-perspective tables, and the scene reads them where
// each layer and the end of its ray lie. Directions: the azimuth from the
// sun's, squeezed towards it (the glow), and the elevation from the
// horizon, squeezed towards it (the horizon at v = LUT_VH). Distances: from
// LUT_T0 to LUT_T1, evenly in their log (from 12 km up the slices also
// count the heights the ray passes: lutQ). Five more slices hold the sky as
// the sea sees it (from its surface, the whole way: skyAt), round LUT_SEA,
// and one the whole ray, to the sea or out of the air (LUT_END). The sea's
// five are for places on the sea where the light stands higher or lower
// than over the eye's (lutSeaSpan): the sea seen from 40 km reaches 700
// km, 6 degrees round the Earth, and one slice made under the eye, at the
// light's height there, left the sea towards a setting sun mirroring a sky
// too dark (from 40 km, 2 to 7 degrees below the horizon, 8 levels darker
// than a march of many samples). All in one 3D texture: thirteen parts of
// its depth, LUT_S + 6 slices each (LUT_N), hold the
// three vec4 of the light (0 to 2), the depth (3), the three vec4 of the
// part of the light scattered once that the clouds' shadows take (4 to 6),
// and three vec4 each of the light of the boundary layer's sharp lobe from
// the sun (7 to 9) and from the moon (10 to 12); and two spare layers at
// its end, which nothing reads (see LUT_DRAWS). (Parts along the depth, not
// side by side in its width: AIR_LUT draws straight into the slices, each a
// layer, where a part beside another had to be drawn apart and copied in,
// 462 copies a table that took Direct3D 11 some 2 s.)
// That lobe's light is kept without its phase (sharpLobe), which the scene
// applies for each pixel: it is some 4 degrees wide round the light, where
// the table's texels lie 1 to 3 degrees apart high in the sky, too far
// apart for its peak. (Before, the scene marched the air within 8 degrees
// of the sun and the moon: a second way through the air, which Direct3D 11
// took 1.5 s longer to compile.) The rest of the light, with the broad
// lobes and the air's phase, is the table's.
// The light is divided by uLutScale (the light of the air the stronger of
// the sun and the moon makes) to keep half floats' range by night.
// The sizes are the level's (`airLut` in QUALITY).
const float LUT_AZ = float(Q_LUT_AZ), LUT_EL = float(Q_LUT_EL), LUT_S = float(Q_LUT_S), LUT_T0 = 0.05, LUT_T1 = 1200.0;
const float LUT_SEA = LUT_S + 2.0, LUT_END = LUT_S + 5.0, LUT_N = LUT_S + 6.0, LUT_PARTS = 13.0, LUT_SEA_ALT = 0.002;
// The light's height over the sea at the sea's slices LUT_SEA - 2 to + 2,
// in steps of lutSeaSpan, against over the eye: a half of the angle to the
// farthest sea seen.
float lutSeaSpan() { return 0.5 * max(acos(clamp(RG / (RG + uAlt), 0.0, 1.0)), 1e-3); }
uniform float uLutScale;
// The stronger light (the sun's or the moon's direction), which the
// azimuth is measured from: the table's seam, behind it, then lies where its
// light is the same on either side (from the sun's, the moonlit sky stepped
// there).
uniform vec3 uLutLight;
// The light's way along the ground at a place whose up is `up`, and the way across it.
void lutAxes(vec3 up, out vec3 sh, out vec3 side) {
  sh = uLutLight - up * dot(uLutLight, up);
  sh = dot(sh, sh) > 1e-8 ? normalize(sh) : normalize(cross(up, vec3(0.0, 0.0, 1.0)));
  side = cross(up, sh);
}
// The horizon's elevation (radians, negative) at a height of alt km.
float lutHorizon(float alt) { return -acos(clamp(RG / (RG + max(alt, 0.0)), 0.0, 1.0)); }
// Above the horizon, v's share of the rows above it for x, the
// elevation's share of the way from the horizon to the zenith: its square
// root (dense near the horizon), and from above 1.6 km more rows where the
// rays graze the boundary layer's top (BL.x): along such a ray the haze
// ends within some 0.6 km of height, and the ray's depth and light change
// several times over within a degree. With the square root alone a row
// spanned 0.8 km of that height at 4 km, 1.5 km at 11 km: the table mixed
// rays on either side of the top, and the sky at the horizon in twilight
// showed a band, the lower edge of a setting sun a red row (its depth from
// the table some 50 % too deep in the haze). An arctangent step adds some
// 5 rows there (LUT_WARP); a twelfth of the rows comes from below the
// horizon, where the sky changes slowly but near the horizon (LUT_VH: the
// horizon at 5/12 of the rows, not half).
const float LUT_VH = floor(LUT_EL * 5.0 / 12.0 + 0.5) / LUT_EL, LUT_WARP = 0.05;
float lutWarp(float x, float alt) {
  float c = LUT_WARP * smoothstep(1.6, 2.6, alt);
  float r0 = RG + alt, hor = lutHorizon(alt), span = 0.5 * PI - hor;
  float el0 = -acos(min((RG + BL.x) / r0, 1.0));     // the ray that grazes the top
  float x0 = (el0 - hor) / span, w = 0.6 / (r0 * max(sin(-el0), 1e-3) * span);
  return (sqrt(x) + c * (atan((x - x0) / w) - atan(-x0 / w))) / (1.0 + c * (atan((1.0 - x0) / w) - atan(-x0 / w)));
}
vec2 lutUV(vec3 d, vec3 up, float alt) {
  vec3 sh, side;
  lutAxes(up, sh, side);
  float phi = atan(dot(d, side), dot(d, sh));
  float el = asin(clamp(dot(d, up), -1.0, 1.0)), hor = lutHorizon(alt);
  float v = el >= hor ? LUT_VH + (1.0 - LUT_VH) * lutWarp((el - hor) / (0.5 * PI - hor), alt) : LUT_VH * (1.0 - sqrt((hor - el) / (hor + 0.5 * PI)));
  return vec2(0.5 + 0.5 * sign(phi) * sqrt(abs(phi) / PI), v);
}
vec3 lutDir(vec2 uv, vec3 up, float alt) {
  vec3 sh, side;
  lutAxes(up, sh, side);
  float s = uv.x - 0.5, hor = lutHorizon(alt);
  float phi = PI * sign(s) * 4.0 * s * s;
  float q = 1.0 - uv.y / LUT_VH, el = hor - (hor + 0.5 * PI) * q * q;
  if (uv.y >= LUT_VH) {
    // (lutWarp turned back, by halving.)
    float lo = 0.0, hi = 1.0, t = (uv.y - LUT_VH) / (1.0 - LUT_VH);
    for (int i = 0; i < 24; i++) {
      float m = 0.5 * (lo + hi);
      if (lutWarp(m, alt) < t) lo = m; else hi = m;
    }
    el = hor + (0.5 * PI - hor) * 0.5 * (lo + hi);
  }
  return cos(el) * (cos(phi) * sh + sin(phi) * side) + sin(el) * up;
}
// From high up, the slices lie by the heights the ray comes through, not
// by its distance alone. Evenly in log t, counted from where the ray enters
// the air, a ray straight down from 200 km spent 48 of its 64 slices on the
// thin air above 7 km, and the next slice ran from there to the sea, where
// most of the air is. Mixed linearly in t between two such slices, the
// air's transmittance to a deck at 1.3 km was up to 6 % off in green, most
// just before the next slice, and the slices' values changed fast from
// one direction of the table to the next where they ended in the dense air:
// round the nadir lay rings at fixed angles (about 24, 38 and 47 degrees),
// the same from 40 to 400 km, 4 to 6 levels deep against a march of the air
// (straight down at a sun of 10 degrees). The coordinate of the slices (lutQ)
// mixes the old log t with the heights the ray has passed: the sum of the
// changes of lutV, the log of the height plus LUT_H0 km, from where the slices
// start to t (down to the ray's lowest point, then up again), as a share of
// that from the eye's height (or the top of the air) to the sea. Straight
// down from orbit a slice then spans 8 % of the height plus 1 km: 0.17 km
// at the deck, where it spanned 16 km of the ray. The share of the heights
// (lutHeightShare) rises from LUT_UP.x to LUT_UP.y km; below, the slices are
// as before, where the air is densest near the eye: along the horizon, the
// heights hardly change for hundreds of km.
const vec2 LUT_UP = vec2(12.0, 40.0);
const float LUT_H0 = 1.0;
float lutHeightShare() { return smoothstep(LUT_UP.x, LUT_UP.y, uAlt); }
float lutV(float h) { return -log(max(h, 0.0) + LUT_H0); }
// Along the ray from o along d, the slices starting at t0 + LUT_T0: that
// start, the ray's lowest point (its nearest to the Earth's centre, not
// before the start), and lutV at both.
vec4 lutRayOf(vec3 o, vec3 d, float t0) {
  float ts = t0 + LUT_T0, tc = max(-dot(o, d), ts);
  return vec4(ts, tc, lutV(length(o + d * ts) - RG), lutV(length(o + d * tc) - RG));
}
// The slice (0 to LUT_S - 1) at t along the ray (from o, not before ray.x),
// with the heights' share beta. The distance's part runs linearly in t
// between two slices of the log, exactly as lutZ reads the table below
// LUT_UP.x: with the log itself, a point between two slices sat up to 0.02
// of a slice elsewhere just above 12 km than just below, a step as the eye
// climbed past it.
float lutQ(vec3 o, vec3 d, float t, vec4 ray, float beta) {
  float ql = 0.0;
  if (beta < 1.0) {
    float s = max(t - ray.x + LUT_T0, LUT_T0);
    float i = min(floor(clamp(log(s / LUT_T0) / log(LUT_T1 / LUT_T0), 0.0, 1.0) * (LUT_S - 1.0)), LUT_S - 2.0);
    float ti = LUT_T0 * pow(LUT_T1 / LUT_T0, i / (LUT_S - 1.0)), tj = LUT_T0 * pow(LUT_T1 / LUT_T0, (i + 1.0) / (LUT_S - 1.0));
    ql = (i + clamp((s - ti) / (tj - ti), 0.0, 1.0)) / (LUT_S - 1.0);
  }
  float vh = lutV(length(o + d * t) - RG), vm = t <= ray.y ? vh : ray.w;
  float c = abs(vm - ray.z) + abs(vm - vh);
  return clamp(mix(ql, c / log(min(uAlt, RT - RG) / LUT_H0 + 1.0), beta), 0.0, 1.0) * (LUT_S - 1.0);
}
// The distance from t0 at which slice k ends where the heights count (lutQ
// turned back, by halving in log t: the log of the distance and the heights
// have no closed form together). (A closed form for the heights alone, from
// LUT_UP.y up, took no measurable time off the frame from 400 km, and it
// changed how the compiler built AIR_LUT: the table below 12 km came out a
// bit apart from before.)
float lutSliceT(vec3 o, vec3 d, float t0, float k) {
  float beta = lutHeightShare();
  vec4 ray = lutRayOf(o, d, t0);
  float lo = 0.0, hi = 1.0;
  for (int i = 0; i < 26; i++) {
    float m = 0.5 * (lo + hi);
    if (lutQ(o, d, t0 + LUT_T0 * pow(LUT_T1 / LUT_T0, m), ray, beta) < k) lo = m; else hi = m;
  }
  return LUT_T0 * pow(LUT_T1 / LUT_T0, 0.5 * (lo + hi));
}
#endif
#if Q_AIR_LUT
uniform highp sampler3D uAirLut;
// The air's light and depth along the direction at uv in slice z (between
// two slices, a mix of them), times f; sh: the sharp lobe's phase towards
// the sun and the moon there (sharpLobe). once: the light only, part 4 (the
// part scattered once) and the sharp lobe's of the light the clouds' map
// is of; else part 0, the sharp lobe's of both, and the depth.
void airSlice(vec2 uv, float z, float f, bool once, vec2 sh, out vec4 La[3], out vec3 oda) {
  // (Between two slices of a part, the filter mixes them; the end slices
  // are read at their centres, so a part never mixes with the next.)
  vec2 xy = vec2(clamp(uv.x, 0.5 / LUT_AZ, 1.0 - 0.5 / LUT_AZ), uv.y);
  const float N = LUT_N;
  bool moonMap = once && dot(uLight, uSun) < 0.999;
  float z0 = once ? 4.0 : 0.0, zs = moonMap ? 10.0 : 7.0, ws = moonMap ? sh.y : sh.x;
  for (int k = 0; k < 3; k++) {
    vec4 l = textureLod(uAirLut, vec3(xy, ((z0 + float(k)) * N + z + 0.5) / (LUT_PARTS * N + 2.0)), 0.0)
           + ws * textureLod(uAirLut, vec3(xy, ((zs + float(k)) * N + z + 0.5) / (LUT_PARTS * N + 2.0)), 0.0);
    if (!once) l += sh.y * textureLod(uAirLut, vec3(xy, ((10.0 + float(k)) * N + z + 0.5) / (LUT_PARTS * N + 2.0)), 0.0);
    La[k] = f * uLutScale * l;
  }
  oda = once ? vec3(0.0) : f * textureLod(uAirLut, vec3(xy, (3.0 * N + z + 0.5) / (LUT_PARTS * N + 2.0)), 0.0).xyz;
}
// The slice and the factor that airSlice reads the air from the eye to t
// km with: between the slices on either side, linearly in t (a little
// nearer the march than mixed evenly in log t); from high up, linearly in
// lutQ, which counts the heights too. (Each read of the table in the scene
// is one airSlice: Direct3D 11 compiles every call apart, and the scene
// took longer to compile.) The slices' distances count from where the ray
// enters the air (tAir: 0 from an eye inside it).
vec2 lutZ(float t) {
  float beta = lutHeightShare();
  if (beta > 0.0) return vec2(lutQ(vec3(0.0, RG + uAlt, 0.0), lutD, max(t, tAir + LUT_T0), lutRay, beta), clamp((t - tAir) / LUT_T0, 0.0, 1.0));
  t -= tAir;
  float f = 1.0;
  if (t < LUT_T0) { f = max(t, 0.0) / LUT_T0; t = LUT_T0; }
  float q = clamp(log(t / LUT_T0) / log(LUT_T1 / LUT_T0), 0.0, 1.0) * (LUT_S - 1.0);
  float i = min(floor(q), LUT_S - 2.0);
  float ti = LUT_T0 * pow(LUT_T1 / LUT_T0, i / (LUT_S - 1.0)), tj = LUT_T0 * pow(LUT_T1 / LUT_T0, (i + 1.0) / (LUT_S - 1.0));
  return vec2(i + clamp((t - ti) / (tj - ti), 0.0, 1.0), f);
}
#endif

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
// For the light (see CAV): on a heap's surface, whether the place is on a crown (towards 1) or in a seam (towards -1)
// between its heads, 0 elsewhere. And how far out of the domes the heads are read (heapOut and the fine heads' share).
float heapCav = 0.0, heapReach = 0.6;
bool heapAll = false;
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
float bigField(vec2 a) {
  float l = textureLod(uFar, a / BIG_KM + 0.5 / FAR_MAP, 0.0).a, m = textureLod(uFar, a * (BIG_FINE.x / BIG_KM) + 0.37, 0.0).a;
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
  vec2 a = bigPlace(xe);
  float r = length(a);
  if (r <= BIG_NEAR.x) return uCloud;
  float l = textureLod(uFar, a / BIG_KM + 0.5 / FAR_MAP, 0.0).a, f = textureLod(uFar, a * (BIG_FINE.x / BIG_KM) + 0.37, 0.0).a;
  float w = smoothstep(BIG_NEAR.x, BIG_NEAR.y, r), e = exp(BIG_TWO.x * (l + f - BIG_TWO.y) * w);
  // (The ceiling, mix(1, max(DECK_TOP, uCloud), w), written without a term of uniforms alone: Microsoft's compiler
  // took max(DECK_TOP, uCloud) out of the march's loop and kept it live through it, and on Direct3D 11 the overcast
  // at the start, where this line never runs, took 1.13 to 1.16 times main's frame time; as here, 1.01.)
  return min(uCloud * e / (1.0 - uCloud + uCloud * e), max(1.0 - (1.0 - DECK_TOP) * w, 1.0 - w + uCloud * w));
}
float cloudAt(vec2 xe) {
  return uBigOn.x > 0.0 ? bigCloud(xe) : uCloud;
}
// What the low clouds at xe leave of the sky's light in the air under them: UNDER under a full deck.
float underAt(vec2 xe) {
  return mix(1.0, UNDER, smoothstep(0.4, 1.0, cloudAt(xe)));
}
// The share of the light on them that the sea and the low clouds at xe send back up.
float groundAt(vec2 xe) {
  return 0.12 + 0.3 * cloudAt(xe);
}
// The share of the middle and the thin clouds' amount that stands at xe, by the same field and the same rule of
// place (whole within BIG_NEAR.x of the place 0,0): where the field read lead km off is over edge.x, up to
// edge.y (BIG_CI for the thin clouds, BIG_MID for the middle ones: lead in xy, edge in zw). (Cirrus lies in shields and bands ahead of the cloud of a front, and where the low clouds are thin
// and few, so is the sky above them, mostly: clear regions are clear.)
float bigShare(vec2 xe, vec2 lead, vec2 edge) {
  vec2 a = bigPlace(xe);
  float r = length(a);
  if (r <= BIG_NEAR.x) return 1.0;
  return min(smoothstep(edge.x, edge.y, bigField(a + lead)) + 1.0 - smoothstep(BIG_NEAR.x, BIG_NEAR.y, r), 1.0);
}
const vec4 BIG_CI = vec4(260.0, -170.0, 0.5, 0.85), BIG_MID = vec4(-90.0, 120.0, 0.4, 0.75);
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
  a.far = textureLod(uFar, x / WEATHER_KM + (0.37 + 0.5 / FAR_MAP), 0.0);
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
  a.lane = 1.0 - smoothstep(mark - CF_MESO.z, mark + CF_MESO.z, meso);
  a.core = smoothstep(mark + CF_MESO.z, mark + 4.0 * CF_MESO.z, meso);
  // Towers: how far the layer lets them grow where the air rises (see cloudShape), with the slider and among heaps.
  // (Among heaps only, a form over 0.6: in a sheet that forms, the heaps gathered round a tower's foot, sunk into
  // the layer, were a flat pale plate in a gap of the deck.)
  // None where next to no air rises for some 20 km around (A of the map's mip 6.5): a third of the map, where the
  // field then skips the towers' cells altogether.
  a.tower = smoothstep(0.15, 0.4, cloud) * smoothstep(0.6, 0.95, a.form) * smoothstep(0.01, 0.025, wide.a) * uLowTowers;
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
float cloudShape(vec3 p, float lod, bool fine, out float y, out vec4 q, out float body, out float lump, out float base) {
  float lodH = heapLod(lod, fine);
#ifdef TOPS_MAP
  float h = topsH;
  vec2 x = topsX;
#else
  float h = heightAt(p);
  vec2 x = p.xz + uDrift;
#endif
  q = vec4(0.0, 0.0, 0.0, 1.0);
  body = 1.0;
  lump = 0.0;
  base = -9.0;
  heapUp = 0.0;
  veil = 0.0;
  heapKm = -9.0;
  heapMix = 0.0;
  heapAll = false;
  // (These too are set at every call, though cloudField reads them only where they are set below. Else the compiler
  // keeps each from the call before through every loop that reads the field: on Direct3D 11, under heaps at 0.3 km,
  // the frame took a quarter longer. Knob, swirl and sheetF are set below. Not heapGate: set here too, it moved a few pixels by a few levels on this machine's GL.)
  overBase = 0.0;
  formAt = 0.0;
  sheetGap = -1.0;
  heapHeads = 0.0;
  heapCav = 0.0;
  heapIn = 0.0;
  heapDeep = 9.0;
  heapOut = CF_OUT - CF_FINE_OUT;
  heapReach = CF_OUT;
  heapSmall = 1.0;
  // (And the three that the note above leaves out, to "no sheet, no swirl, the neutral knob": the returns above the
  // heaps' reach (t >= tTop) leave them unset, and cloudField then read those of the read before.)
  sheetF = -9.0;
  swirl = vec3(0.0);
  knob = 0.5;
  y = (h - CB) / (CT - CB);
  if (y <= 0.0 || y >= 1.0) return -9.0;
#ifdef TOPS_MAP
  Layer a = cloudLayer(x, lod, uCloud);
#else
  // (Not read at all where no place in view is thinned, uBigOn.x 0: read there too, the frame took up to a fifth
  // longer on Direct3D 11 among heaps at 3 km.)
  float cloud = cloudAt(p.xz);
#ifdef CELLS
  // The record, read at the cell's place in the map, and across a border blended with the neighbours' (mapCells);
  // mixed with the unturned map's by the place's share (turnedAt): the first read at x where that share is under 1,
  // else in the cell itself, then the others weighed (both only while it is between 0 and 1). The towers' cells stay those of
  // the place itself: the record says how far they grow. (The cell's own record by itself, and the neighbours' only
  // across a border: all in one loop, the frame at 11 km took a fifth longer.)
  float turned = turnedAt(x);
  vec2 sa = vec2(0.0), sc = vec2(0.0), sn, sw;
  if (turned > 0.0) mapCells(p.xz, sa, sc, sn, sw);
  Layer a = cloudLayer(turned < 1.0 ? x : cellPlace(sa, sc), lod, cloud);
  if (turned > 0.0) {
    float w0 = (1.0 - sw.x) * (1.0 - sw.y);
    if (turned < 1.0 || w0 < 1.0) {
      layerAdd(a, turned < 1.0 ? 1.0 - turned : w0, a, 0.0);
      for (int k = turned < 1.0 ? 0 : 1; k < 4; k++) {
        float wk;
        vec2 ck = cellAt(k, sc, sn, sw, wk);
        if (wk > 0.0) layerAdd(a, 1.0, cloudLayer(cellPlace(sa, ck), lod, cloud), turned * wk);
      }
    }
  }
#else
  Layer a = cloudLayer(x, lod, cloud);
#endif
#endif
  overBase = h - a.level;
  formAt = a.form;
  y = overBase / (CT - CB);
  // (The base: the field of a flat floor, steep, so that only the lowest
  // 60 m count as a base.)
  base = 8.0 * overBase;
  float t = overBase / a.depth;
  heapUp = clamp(t, 0.0, 1.0);
  // The profile 1 - t^k: flat under, round over (k = 2; a tower's is
  // lower towards its sides, below). The amount takes 1 - am of the shape;
  // no cloud above tTop: the profile there is under that. Over CF_CLOSE the
  // amount takes no more, and a floor under the shape closes the cover
  // instead (below): so a closed sheet keeps the relief of its top.
  float am = min(a.amount, CF_CLOSE), k = 2.0;
  // (A heap's heads stand out of it by up to 0.2 CF_KNOB of density, see
  // cloudField: cut off at the bound without them, distant tops had flat,
  // stepped outlines.)
  float tTop = pow(min(am * (1.0 + 0.2 * CF_KNOB * a.form), 1.0), 1.0 / k);
  // (Heaps: no higher than their domes and the heads on them.)
  // From heaps to a sheet, as the slider goes from 0.5 to 0.8 (turn: 1 from 0.575 to 0.75): the sheet's own shape
  // comes back as the form falls (keep, below), most of it while the form is still near 1, the last share slowly, over
  // a form of 0.92 to 0.4 (a slider of 0.575 to 0.7 at a mean region); and the heaps sink into the layer only as that
  // last share comes, and where a tower stands: sink, km. (A sheet whose shape came back over a form of 1 to 0.6 alone
  // covered the sea within a slider of 0.05, wherever its cover closed: the cover from 11 km rose by 0.35 there, and
  // the heaps had sunk before it came. Without turn, at 0.5 and at 0.8, both are as they were: the form there also
  // follows the region, and from 40 km some places at 0.5 have a form of 0.8.) (heapMix: 1 where there are heaps at
  // all; all: nothing but heaps.)
  float turn = smoothstep(0.5, 0.575, a.cloud) * (1.0 - smoothstep(0.75, 0.8, a.cloud));
  // (hmax: the highest a dome may be, the layer's or the tallest heap's, CF_TALL.z, within the shell with its heads;
  // hlay: the layer's. hcap: CF_TALL.z, lower where a lifted base leaves less room under CT.)
  float hlay = CF_DOME * a.depth, hcap = min(CF_TALL.z, CT - CF_OUT - 0.15 - a.level), hmax = max(hlay, hcap);
  float sink = (hmax + CF_OUT) * min((1.0 - a.form) * (1.0 - a.form) * (1.0 - turn * smoothstep(0.15, 0.92, a.form)), 1.0);
  float tHeap = (hmax + CF_OUT - sink) / a.depth;
  // (UNSEEN: Direct3D's compiler knows that the form is at most 1, and with the bare test it read the sheet's noise
  // below at every read of the field, a fifth of the frame in the default view. Until the towers were models, a
  // term from the weather map stood in this test and hid it.)
  bool all = a.form >= UNSEEN(1.0);
  heapAll = all;
  // (Not in the column map: it holds a deck's depth over each place, which the light from below goes by (see
  // columnDepth). With the heaps in it, a tall heap's column of 2 km spread over the map's texels round it, and the
  // sheet's base beside it took the light of a deck as deep: dark blocks with straight edges in front of the heap.)
  heapMix = tHeap > 0.0 && columnOnly < 0.5 ? 1.0 : 0.0;
  float tOld = tTop;
  if (heapMix > 0.0) tTop = all ? tHeap : max(tTop, tHeap);
  // A tower: the model of this cell of the map, turned and sized by the cell's hash, standing on the layer's base
  // and leaning as the heaps do. towerKm: how far inside its surface the place is, km; outside the model's bounds
  // (a cylinder about its box, up to its top), no nearer than that. It grows taller and wider, as a whole, as the
  // air rises more and as the layer lets it.
  float towerKm = -9.0, towerTop = -9.0, towerFoot = 0.0;
  if (a.tower > 0.0 && heapMix > 0.0) {
    vec2 cell = floor(x / TW_CELL), cw = cell - (WEATHER_KM / TW_CELL) * floor(cell * (TW_CELL / WEATHER_KM));
    uint h1 = ihash(uint(cw.x) + 64u * uint(cw.y) + 0x3c6ef372u);
    // (The tower stands anywhere in the middle half of its cell, and every third cell along x and along z holds
    // none whatever the air does, so that no three stand in a row: in cells of 8 km, within 0.8 km of the middle,
    // three towers in neighbouring cells stood in a row, 8 km apart; in cells of 16 km with three in ten empty by a
    // hash, three could still.)
    if ((int(cw.x) + 2 * int(cw.y)) % 3 != 1) {
      uint h2 = ihash(h1);
      vec4 r1 = vec4(h1 & 255u, (h1 >> 8u) & 255u, (h1 >> 16u) & 255u, h1 >> 24u) / 255.0;
      vec4 r2 = vec4(h2 & 255u, (h2 >> 8u) & 255u, (h2 >> 16u) & 255u, h2 >> 24u) / 255.0;
      vec2 c = (cell + 0.5 + 0.5 * (r1.xy - 0.5)) * TW_CELL;
      float grow = a.tower * smoothstep(TW_RISE.x, TW_RISE.y, textureLod(uWeather, c / WEATHER_KM, 4.0).a + TW_CHANCE * (r2.x - 0.62));
      if (grow > 0.0) {
        float ht = mix(TW_HEIGHT.x, TW_HEIGHT.y, r1.z * r1.z) * grow, side = ht / TW_TOP;
        towerTop = ht;
        towerFoot = grow * (1.0 - smoothstep(TW_FOOT.x, TW_FOOT.y, length(x - c)));
        vec2 dx = x - CF_LEAN * overBase - c;
        float outside = max(length(dx) - 0.42 * side, overBase - towerTop - CF_OUT);
#ifdef TOPS_MAP
        // (The map of the tops: the tower's top, as far out as its box and its lean reach.)
        towerKm = length(x - c) < 0.4 * side + length(CF_LEAN) * towerTop + CF_OUT + 0.15 ? a.level + towerTop + CF_OUT + 0.05 - h : -9.0;
#else
        if (outside < 0.0) {
          float ang = 6.2832 * r1.w, up = overBase / side;
          vec2 e = vec2(cos(ang), sin(ang)), l = vec2(e.x * dx.x - e.y * dx.y, e.y * dx.x + e.x * dx.y) / side + 0.5;
          // (The model by the cell's place, so that no two cells that touch, by a side or a corner, hold the same one.)
          float v = mod(cw.x + 3.0 * cw.y, TW_N);
          towerKm = (0.32 * textureLod(uTower, vec3((v + clamp(l.x, 0.008, 0.992)) / TW_N, l.y, up), clamp(lod, 0.0, 2.0)).r - 0.25 - max(up - 1.0, 0.0)) * side;
        } else {
          // (As far out as the model says just inside its bounds: nearer, the march crept round every tower.)
          towerKm = -outside - max(0.3, 0.08 * side);
        }
#endif
      }
    }
  }
#ifdef TOPS_MAP
  // (A margin: the map of the tops reads four places in each texel, and a
  // heap's depth rises steeply across one.)
  float topsOld = max(am > 0.0 && !all ? a.level + a.depth * tOld * (1.0 + 0.7 * CF_RELIEF * (1.0 - a.form)) + 0.03 + 0.06 * a.depth - h : -9.0, towerKm);
  // (Where there are heaps, their own domes say how high: below.)
  if (heapMix <= 0.0) return topsOld;
#else
  if (am <= 0.0 && heapMix <= 0.0) return -9.0;
  // (A sheet's top stands higher and lower with its cells, below: by up to
  // 0.7 CF_RELIEF of its height.)
  tTop *= 1.0 + 0.7 * CF_RELIEF * (1.0 - a.form);
  // (And lower by the least its domes sink it, below, where no heap stands: from afar that is their mean. Over the
  // old bound, the march stepped through clear air with the whole shape worked out at each step.)
  if (heapMix <= 0.0) tTop -= CF_DOMES.x * CF_DOME_MEAN.y * smoothstep(-1.75, -0.25, lod) * (1.0 - a.form) * (1.0 - uLow.w);
  if (t >= tTop && towerKm < -CF_OUT) return max(-(t - tTop) * a.depth - 0.02, towerKm + 0.5 * CF_OUT);
  if (overBase <= -0.1) return base;
#endif
  // (big, domed: a sheet's domes, below.)
  float rise = 0.0, big = 0.0, domed = 0.0;
  // The place in the noise: its tile is BASE_KM wide; a depth into it that
  // drifts from place to place (far) keeps two tiles from showing the same
  // clouds; and it leans with the wind's shear.
  vec4 far = a.far;
  vec2 xs = x - CF_LEAN * overBase;
  vec3 off = vec3(far.b, 2.5 * far.r, far.g);
  q.xyz = vec3(xs.x, h, xs.y) / BASE_KM + off;
  // (Near the eye, where a pixel is finer than 1 m, the read moves by up to
  // half a texel each frame: the mean over the frames smooths the facets of
  // the GPU's filter.)
  float shaken = fine ? clamp(-6.0 - log2(1.6 * uTan / uRes.y * length(p) / TEXEL_KM), 0.0, 1.0) * mix(1.0, 0.3, smoothstep(0.1, 0.3, length(p))) : 0.0;
  // The noise of the heaps' old shape and of the sheet: none where all is heaps (their discs are read below), and
  // what is made of it in the same branch. (One large branch: with only the two reads in it, Direct3D's compiler
  // took the branch out or kept it at a whim of the code around it, and with the reads made everywhere the clouds'
  // second stage took 1.4 ms more.)
  vec4 n = vec4(0.5), m = vec4(0.5);
  float wm = 0.625 * m.g + 0.25 * m.b + 0.125 * m.a, sm = (m.r + 1.0 - wm) / (2.0 - wm), shape = 0.0;
  // (The old heaps' shape is left to the towers, and comes back as the sheet forms: keep, see turn above.)
  float back = smoothstep(0.4, 0.92, a.form);
  float keep = mix(1.0 - smoothstep(0.6, 1.0, a.form), 1.0 - 0.12 * back * back - 0.88 * smoothstep(0.92, 1.0, a.form), turn);
#ifndef TOPS_MAP
  if (!all)
#else
  // (The map of the tops takes the heaps' domes below and the layer's bound above: no noise.)
  if (false)
#endif
  {
    n = textureLod(uNoise, q.xyz + shake * (shaken / 128.0), max(lod, 0.0));
    m = textureLod(uNoise, q.xyz * 0.25 + vec3(0.31, 0.17, 0.73), max(lod - 2.0, 0.0));
    // Heaps: Perlin-Worley, swollen by its Worley cells (2 km to 500 m), and
    // the same 4 times larger, which gathers them. A tower is a larger heap:
    // the larger cells weigh more there (broad masses, not stems). (A shape
    // drawn out upwards made stems: its cells became columns, and the carving
    // fluted them into bundles of needles, like a ridge of rock.)
    float wn = 0.625 * n.g + 0.25 * n.b + 0.125 * n.a;
    wm = 0.625 * m.g + 0.25 * m.b + 0.125 * m.a;
    float sn = (n.r + 1.0 - wn) / (2.0 - wn);
    sm = (m.r + 1.0 - wm) / (2.0 - wm);
    // (And its cells of 1 km by themselves: small heaps between the large.)
    shape = keep * clamp((mix(sn, sm, CF_BIG) - CF_LO) / (CF_HI - CF_LO) + CF_SMALL * (n.b - 0.46), 0.0, 1.0);
    // (UNSEEN: at a form of 1 a sheet's terms mix to nothing, so Direct3D's compiler dropped this branch, and every read
    // of the heaps' field read the sheet's too: the first stage of the clouds took a quarter longer.)
    if (a.form < UNSEEN(1.0)) {
      // A sheet: packed cells at every size from 8 km to 500 m (the Worley
      // cells themselves, which meet in creases: thin lines where two large
      // cells meet, and breaks where the amount is low). The small cells are
      // drawn out across the wind, here more and there less (far.g): ranks
      // as a tendency. (The matrix has whole numbers of 32nds: the pattern
      // still repeats with the weather map.)
      vec2 xa = mat2(53.0, 10.0, 10.0, 37.0) / 32.0 * xs;
      vec4 c = textureLod(uNoise, vec3(xa.x, h, xa.y) / BASE_KM + off.zxy, max(lod + 0.5, 0.0));
      c = mix(n, c, smoothstep(0.35, 0.65, far.g));
      float cells = 0.4 * (0.6 * m.g + 0.4 * m.b) + 0.6 * (0.45 * c.g + 0.35 * c.b + 0.2 * c.a);
      shape = mix(clamp((cells - 0.2) / 0.5, 0.0, 1.0), shape, a.form);
      // (The record's smooth: the cells go, and one even sheet is left, with less taken by the fine noise, see
      // cloudField. Its amount opens gaps in it where the Perlin-Worley noise of 8 km and of 2 km is low: the sheet
      // thins out towards a gap over the 0.2 of the noise about the mark thr, which falls as the amount rises; over
      // CF_CLOSE the floor below closes them, and they are shallow hollows in its top. Filled in to 1 everywhere, the
      // sheet stayed whole at every amount.)
      // (pn, pm: the Perlin-Worley noise swollen by its cells, sn and sm above, written another way. With sn and sm
      // themselves read here, the compiler summed the heaps' shape above otherwise, and a still of main's views moved
      // by 2 levels in a few pixels; so did the swells mixed in with mix().)
      float thr = 0.72 - 0.6 * (a.amount - 0.69), pn = 1.0 - (1.0 - n.r) / (2.0 - wn), pm = 1.0 - (1.0 - m.r) / (2.0 - wm);
      shape = mix(shape, 1.0 - am + am * smoothstep(thr - 0.1, thr + 0.1, 0.7 * pm + 0.3 * pn), uLow.w);
      // The top of a sheet stands higher over its cells of 4 km to 1 km and
      // over the largest of them, by up to 0.7 CF_RELIEF of its height (some 100 m): relief
      // without holes, which a low sun shows and a high one hardly. (A lower
      // floor under the shape gave relief too, and pits: specks from 40 km.)
      // (The record's smooth: long swells in place of the cells' relief, from the same Perlin-Worley noise, some 100 m
      // over 8 km and half of that over 2 km; within the same bound, 0.7 CF_RELIEF, that the map of the tops takes.)
      rise = CF_RELIEF * max(0.35 * m.b + 0.35 * c.g + 0.3 * c.b - 0.3, 0.0) * (1.0 - a.form) * (1.0 - uLow.w) + CF_RELIEF * clamp(0.8 * (pm - 0.3) + 0.4 * (pn - 0.3), 0.0, 0.7) * (1.0 - a.form) * uLow.w;
      // (Its domes, below: patches of large and of small ones, and how much they sink it.)
      big = smoothstep(0.45, 0.75, m.r);
      domed = (1.0 - a.form) * (1.0 - uLow.w);
    }
  }
  swirl = CF_SWIRL * (1.0 - 0.7 * heapUp) * (n.gba - n.bag);
  knob = 1.0 - (0.6 * n.b + 0.4 * n.a);
  // (A tower stands highest over the middle of its large cell and lower
  // towards its sides: a dome of turrets, not a block with a flat top.)
  float prof = 1.0 - pow(max(t / (1.0 + rise), 0.0), k);
  // (Where the amount is over CF_CLOSE the cover closes: no place is quite
  // empty. Only where the sheet's shape is (nearly) whole: under a shape held
  // back, the floor and the veil below were flat pale plates with straight
  // edges among the heaps, like floes, at a slider of 0.65.)
  float closed = smoothstep(CF_CLOSE + 0.1, CF_CLOSE + 0.18, a.amount) * smoothstep(0.95, 1.0, keep);
  shape = mix(CF_FLOOR * closed, 1.0, shape);
  // (Outside, the field falls about as fast as the shape does per km: the
  // march strides by it.)
  float d = shape * prof - (1.0 - am);
  // A sheet's domes of unlike size packed edge to edge: the top sinks between them (dip, a shift of the profile, so
  // that the lumps on it keep their size). Each ball of uHeads (2 km, 1 km, 500 m) as a paraboloid, 1 - d^2 / 2 of its
  // radius d: wider than the ball, to the read's floor at d^2 = 2, so that every place lies under some dome and
  // neighbours meet in V-shaped creases. (As the balls themselves, flat-topped half-spheres on a floor, the largest
  // was a pancake a km wide from 3 km, and the floor between them broad soft hollows.) Where the noise of 32 km is
  // high (big) the 2 km domes stand highest, elsewhere those of 1 km: patches of large and of small cells. (A second
  // read drawn out along or across the wind, for rows, gave streaks or nothing to see.) From afar (the read's level
  // -1.75 to -0.25) the top only sinks by the mean, unread: the creases of domes a few pixels wide were fields of
  // equal dark specks from 40 km.
  // The dip only lowers the field, so only where the sheet may hold cloud without it: elsewhere the place is outside
  // either way. (Read at every place under the layer's bound, mostly clear air over the top, the read and its dome
  // made the overcast deck's frame a quarter dearer on Direct3D 11 and on GL.) That is where its field is over 0, or
  // under it by no more than the knobs that the fine noise raises where the form is high (see cloudField): from the
  // field over 0 alone, such knobs kept the top undipped just over it, and could stand over a crease.
  if (d > -0.2 * CF_KNOB * a.form && domed > 0.0) {
    float fade = smoothstep(-1.75, -0.25, lod), fall = mix(CF_DOME_MEAN.x, CF_DOME_MEAN.y, big);
    if (fade < 1.0) {
      vec3 v = 2.0 * textureLod(uHeads, q.xyz, max(lod, 0.0)).rgb - 1.0;
      vec3 hs = clamp(0.5 * (mix(v, v * v, step(0.0, v)) + 1.0), 0.0, 1.0);
      float dome = max(mix(CF_DOME_W.x, CF_DOME_W.y, big) * hs.r, max(mix(CF_DOME_W.z, CF_DOME_W.w, big) * hs.g, CF_DOME_B * hs.b));
      fall = mix(pow(1.0 - dome, CF_DOMES.y), fall, fade);
    }
    float dip = CF_DOMES.x * fall * domed;
    prof = 1.0 - pow(max((t + dip) / (1.0 + rise), 0.0), k);
    d = shape * prof - (1.0 - am);
    // Over the sunk top: how far, km, from the profile solved for d = 0 here (see the march). Not where heaps or towers
    // stand in the sheet: the march's stride by it would not see them.
    if (d <= 0.0 && heapMix <= 0.0) sheetGap = max(t + dip - (1.0 + rise) * pow(max(1.0 - (1.0 - am) / max(shape, 1e-3), 0.0), 1.0 / k), 0.0) * a.depth;
  }
  // And a veil lies at the base of a closed sheet, which the fine noise
  // does not erode: through the thinnest places between cells one sees
  // grey cloud, not the sea (pits through a sheet were dark specks from far
  // above). Only under a sheet that the fine noise cannot take away (its
  // field over a third of what it may be at most, as a closed deck's is at
  // its base everywhere): where the cover was closing and the sheet thin,
  // the noise took the sheet and left the veil, a smooth film of haze with
  // the crisp edge of the amount's contour, over the sea in the gaps of a
  // deck (cloud 0.78 to 0.9; main too).
  veil = CF_VEIL.x * closed * clamp(1.0 - t / CF_VEIL.y, 0.0, 1.0) * smoothstep(0.28, 0.33, d / max(am, 1e-3));
  float f = CF_K * (d > 0.0 ? d / am : d);
  if (heapMix > 0.0) {
    // Heaps. Discs: the Worley cells of 4 km and of 2 km (the noise's cells of 2 km and 1 km read at half their
    // frequency) and of 500 m, read at one level (a cut through balls: discs of many sizes) and smoothed (their smaller
    // cells would stand as columns); rho: how far inside a disc's rim a place is, km. The amount sets how much of a cell
    // is disc: the weather map gathers the heaps and clears lanes between them.
    // (Never smoother than that by much: read from afar or for the depth maps, the discs would melt away.)
    // (With the cells of 2 km, 1 km and 500 m alone, the largest heaps were some 2 km wide, half the photographs' from
    // orbit: area-weighted chords straight down from 11 km of 0.9 km at the median and 1.6 km at nine tenths.)
    // The cells of 4 km and 2 km are read at level 2 at least (texels of 500 m): the GPU's linear filter makes each
    // texel a sloped flat face of the dome, and each thin fringe of the field over its threshold a wall; on a dome 2 km
    // tall, read at level 0.5 (texels of 180 m), those were slabs and blades under the heads.
    vec4 c = textureLod(uNoise, vec3(0.5 * q.x, off.y + 0.11, 0.5 * q.z), clamp(lodH - 1.0, 2.0, 2.5));
    c.a = textureLod(uNoise, vec3(q.x, off.y + 0.11, q.z), clamp(lodH, 1.5, 2.5)).a;
    vec3 thr = max(CF_DISC - CF_DISC_AM * a.fair - CF_GATHER * a.gather - vec3(CF_CORE * a.core, 0.0, 0.0) - TW_FOOT.z * towerFoot * vec3(1.0, 1.0, 0.0), CF_DISC_MIN) + CF_LANE * a.lane * (1.0 - towerFoot);
    // A dome over each disc, half an ellipsoid: as wide as the disc, and as high as the layer lets a whole cell's be
    // (the smaller cells' lower, CF_SIZES): so a small disc is a low dome and a large one a high one, and discs that
    // overlap keep their own domes, with a cleft between. In km, to first order; the nearest of the three sizes counts.
    vec3 rmax = max(CF_PEAK - thr, 0.02) / (CF_FBM * CF_SLOPE);
    vec3 hm = max(hlay * CF_SIZES, min(CF_TALL.x * rmax * min(rmax / CF_TALL.y, 1.0), hcap));
    vec3 U = max(1.0 - (c.gba - thr) / (CF_FBM * CF_SLOPE * rmax), 0.0), W = vec3(max(overBase, 0.0)) / hm;
    vec3 E = sqrt(U * U + W * W);
    vec3 km = mix(hm, (1.0 - E) * E / max(sqrt(U * U / (rmax * rmax) + W * W / (hm * hm)), 1e-4), step(1e-3, E));
    // (The seams between heads go in by a share of the dome's height here at most: its core is whole, no pit goes
    // through it.)
    vec3 top = hm * sqrt(max(1.0 - U * U, 0.0));
#ifdef TOPS_MAP
    // (The map of the tops: as high as the domes within the heads' reach of the place, and the heads on them.)
    vec3 Uo = max(U - CF_OUT / rmax, 0.0), to = hm * sqrt(max(1.0 - Uo * Uo, 0.0));
    float tall = max(to.x, max(to.y, to.z));
    return max(topsOld, tall > 0.0 ? a.level + tall + CF_OUT - sink + 0.03 + 0.06 * a.depth - h : -9.0);
#endif
    // (The nearest dome and its height here, picked without indexing: Direct3D compiles an index into a vector as a
    // loop.)
    vec2 near = km.x >= km.y && km.x >= km.z ? vec2(km.x, top.x) : km.y >= km.z ? vec2(km.y, top.y) : vec2(km.z, top.z);
    float nearW = CF_FIT_W * (km.x >= km.y && km.x >= km.z ? rmax.x : km.y >= km.z ? rmax.y : rmax.z);
    // (A tower is a heap of its own shape: its heads are the heaps', at their full size.)
    // (Its heads go over into the heaps' where a heap's dome stands out of it, within 150 m either way: switched at
    // the line where the two meet, the heads' sizes jumped there, and the dome ended in a flat face.)
    float tw = smoothstep(-0.15, 0.15, towerKm - near.x + sink);
    vec4 hd = CF_HEAD * mix(vec4(1.0), TW_HEAD, tw);
    heapDeep = mix(CF_SEAMS.x + CF_SEAMS.y * near.y, 9.0, tw);
    near = vec2(max(near.x, towerKm + sink), mix(near.y, TW_SEAM, tw));
    // (How far the large heads stand out, by the tallest dome here: 0.28 km on a heap under 0.8 km, as before the tall
    // heaps, to CF_OUT - CF_FINE_OUT on one of 2 km. The march reads the heads within that and the fine heads' share:
    // over low heaps it steps through a thinner shell.)
    heapOut = mix(clamp(0.2 + 0.1 * max(top.x, max(top.y, top.z)), 0.28, CF_OUT - CF_FINE_OUT), TW_OUT * (1.0 - CF_FINE_OUT / CF_OUT), tw);
    heapReach = heapOut + CF_FINE_OUT;
    heapKm = near.x - sink;
    // (Deep enough that the march reads the heads wherever their seams may reach, heapDeep on a heap.)
    heapIn = max(min(heapReach, 0.5 * near.y), (1.0 - tw) * (heapDeep - heapReach));
    // The heads of 1 km to 125 m, in 3D, where they may reach the surface.
    heapHeads = 0.0;
    heapGate = 1.0;
    // (The seams of the large heads go in by a share of the dome's height at most, and the smaller heads stand on
    // their floor: clamped all together, that floor was the dome itself, smooth, wherever two large seams met.)
    // (Not from so far that a texel of the read is a head and more: they are smoothed away there, and fade out before.)
    if (heapKm > -heapReach && heapKm < heapIn + heapReach && lodH < 3.5) {
      vec4 hk = (1.0 - smoothstep(2.5, 3.5, lodH)) * headsEach(textureLod(uHeads, q.xyz + shake * (shaken / 128.0), max(lodH, 0.0)), hd * vec4(vec2(smoothstep(0.0, 0.4, heapUp)), vec2(smoothstep(0.0, 0.2, heapUp))), heapGate);
      vec4 fit = mix(smoothstep(0.5, 1.0, nearW / vec4(2.0, 1.0, 0.5, 0.25)), vec4(1.0, 1.0, TW_SMALL, TW_SMALL), tw);
      heapSmall = mix(smoothstep(0.5, 1.0, nearW / 0.285), TW_SMALL, tw);
      heapHeads = max(dot(hk.rg, fit.rg), -heapIn) + dot(hk.ba, fit.ba);
    }
    sheetF = f;
    // (Outside the heads' reach the march may stride farther: the field falls faster there.)
    f = max(f, CF_K * (heapKm > 0.0 ? min(heapKm / CF_EDGE, 1.0) : min(heapKm, 2.0 * heapKm + heapReach)));
  }
  return f;
}

// The field at p; fine: with the fine noise, which erodes it (after
// Schneider 2015: a remap by Worley noise of 285 m to 71 m, wisps low in a
// cloud and billows higher up; near the eye the same noise 8 times finer).
// The base shape's noise moves the place it is read at (in place of the
// talk's curl noise), most low in a cloud. It is read at the pixel's own
// level: from far, cells smaller than a few pixels thin the cloud evenly
// and do not speckle it.
float cloudField(vec3 p, float lod, bool fine, out float y, out float bump, out float body, out float edge, out float lump,
                 out vec4 q, out float fb) {
  float base;
  float f = cloudShape(p, lod, fine, y, q, body, lump, base);
  float lodH = heapLod(lod, fine);
  float c = min(f, base);
  // (co: the sheet's and the towers' own field, which the noise erodes and carves; a heap's surface is moved by its
  // heads instead. Carved from the field of both, a heap kept a smooth dome 90 m under its surface, which showed
  // wherever a seam between heads went deeper.)
  float co = heapMix > 0.0 ? min(sheetF, base) : c;
  // (The base that the light from below goes by is the sheet's. That light is a slab's, which lets a share of what
  // falls on it through; a heap is as wide as deep, light leaves it by its sides, and its base is darker: lit so, a
  // heap's base was a bright patch with the column map's texels in it.)
  fb = (heapMix > 0.0 ? sheetF : f) - base;
  float under = min(CF_K * veil, base);
  edge = CF_K * CF_FULL;
  bump = 0.0;
  bool heap = heapMix > 0.0 && heapKm > -heapReach && base > -0.05;
  if (co > -0.2 * CF_KNOB * CF_K * formAt || heap) {
    // How much the fine noise takes, of the most it may (e). A read without
    // it (the light's long steps, the depth maps) takes its mean: with none
    // taken from a sheet, the map of the clouds' shadow held its top some
    // 50 m over the top drawn, and with the sun at 3 degrees no crest of a
    // deck was lit. Nor is it read where the cloud is dense whatever it
    // takes (it was half the cost of the clouds' pass).
    float e = 0.45;
    bool carve = fine && co < CF_K * mix(0.6, 1.0, formAt) && !heapAll;
    float heads = 0.0;
    if (carve) {
      vec3 qd = q.xyz * DETAIL + swirl;
      vec4 d = textureLod(uNoise, qd, lod + 2.8);
      // (On heaps the small cells weigh more: grain down to 70 m, and with
      // the finer read below to some 10 m near the eye.)
      float hf = dot(d.gba, mix(vec3(0.625, 0.25, 0.125), vec3(0.4, 0.33, 0.27), formAt));
      // Wisps low in a cloud (the Worley cells' middles go), billows higher
      // up (their seams go: round heads in creases). On heaps the base
      // shape's own cells of 1 km and 500 m carve too: knobs on knobs.
      e = mix(hf, mix(1.0 - hf, 0.5 * (1.0 - hf) + 0.5 * knob, formAt), smoothstep(0.05, 0.3, heapUp));
#if Q_MICRO
      float l1 = lod + 4.7;
      if (l1 < 1.5) {
        vec3 u = vec3(fract(q.x), q.y, fract(q.z));
        vec4 mm = textureLod(uNoise, vec3(50.0 * u.x + 25.0 * u.z, 56.0 * u.y, 50.0 * u.z - 25.0 * u.x), l1);
        e += mix(0.3, 0.6, formAt) * (1.0 - smoothstep(0.5, 1.5, l1)) * (1.0 - dot(mm.gba, mix(vec3(0.5, 0.3, 0.2), vec3(0.34, 0.33, 0.33), formAt)) - 0.4);
      }
#endif
    }
    if (fine && heap && heapKm < heapIn + heapReach && lodH < 1.5) {
      // A heap's heads of 143 to 18 m, and near the eye of 20 to 2.5 m.
      float gate = heapGate;
      heads += heapSmall * (1.0 - smoothstep(0.5, 1.5, lodH)) * headsKm(textureLod(uHeads, q.xyz * DETAIL, lodH + 2.8), CF_HEAD1, gate);
#if Q_MICRO
      float l1 = lod + 4.7;
      if (l1 < 1.5) {
        vec3 u = vec3(fract(q.x), q.y, fract(q.z));
        heads += (1.0 - smoothstep(0.5, 1.5, l1)) * headsKm(textureLod(uHeads, vec3(50.0 * u.x + 25.0 * u.z, 56.0 * u.y, 50.0 * u.z - 25.0 * u.x), l1), CF_HEAD2, gate);
      }
#endif
    }
    // A sheet is eroded (a remap: its thin places go first). A heap is
    // carved about its surface by CF_KNOB of density, some 200 m from the
    // deepest crease to the highest head (heads stand out where the noise is
    // under 0.2, creases go in elsewhere; its mean is 0.54): billows on its
    // whole outside, a cauliflower.
    e = clamp(e, 0.0, 1.0);
    float er = CF_ERODE * e * (1.0 - 0.75 * uLow.w);
    float dn = mix((max(co, 0.0) / CF_K - er) / (1.0 - er), co / CF_K - CF_KNOB * ((carve ? e : 0.54) - 0.2), formAt);
    // A heap is dense right behind its surface (a sheet thickens slowly):
    // what is left after the carving is CF_SHARP times as dense, up to 1.
    // So its outline is hard and knobbly, and a fragment too thin to
    // outlast the carving is gone, not a grey ghost.
    // (Less CF_CUT first: the thinnest of it, a skirt of specks smaller
    // than a step of the march, was a grain in the air round a tower.)
    dn -= CF_CUT * mix(0.5, 1.0, formAt);
    if (heapMix > 0.0) {
      // A heap: the heads move the dome's surface, in km (none at the base, which is flat).
      // (Nor do they stand out farther than they are high over the base: a heap widens upwards from a flat base, and
      // no head hangs free beside it.)
      // (The base is level but not smooth: the heads' seams reach up into it by up to CF_RAG, lighter ragged gaps
      // under a large heap; as a plane it was a featureless slab from below. Eased in and out: cut off at CF_RAG,
      // the hollows had flat roofs with hard edges, angular patches from below.)
      // The large heads eased outwards to the reach less the fine heads' share, and inwards to heapDeep; the fine heads
      // (heads, so far) added after that, uncut.
      float outL = heapOut;
      float big = heapHeads >= 0.0 ? outL * (1.0 - exp(-heapHeads / outL)) : -heapDeep * (1.0 - exp(heapHeads / heapDeep));
      // (For the light, see CAV: none over the lowest 50 to 300 m, the flat base. There the heads' crowns, lit more, were
      // pale flat plates on the base from below.)
      heapCav = (CAV.y * heads / (0.7 * CF_FINE_OUT) + CAV.z * big / (CF_OUT - CF_FINE_OUT)) * smoothstep(0.05, 0.3, overBase);
      heads += big;
      float km = min(heapKm + min(heads, max(overBase, 0.0)), overBase - CF_RAG * (1.0 - exp(-min(heads, 0.0) * min(heads, 0.0) / (CF_RAG * CF_RAG)))) / CF_EDGE;
      dn = max(dn, km < 0.0 ? 0.8 * km : km);
    }
    // (Where a pixel is wider than that edge, only as sharp as a pixel and
    // a half: a harder edge stood in steps, and fragments of a few texels
    // of the noise were small squares.)
    // (A sheet half as sharp: with a soft top, the sun at 3 degrees came
    // through a kilometre of its fringe and lit no crest of it. The reads
    // of the light take the full sharpness whatever their level: thinner,
    // they let the sun through a heap, which glowed evenly from behind.)
    float sharp = mix(0.5, 1.0, formAt) * CF_SHARP;
    // (The record's smooth: an even sheet is no sharper near the eye than far off. Twice as dense in its fringe within
    // some 15 km, it was lit otherwise there: a pale blob under the eye from 11 km.)
    if (dn > 0.0) dn = min(dn * (fine ? clamp(0.39 * exp2(-mix(lod, lodH, formAt)), 1.0, mix(sharp, 1.0, uLow.w * (1.0 - formAt))) : sharp), 1.0);
    bump = CF_K * dn - c;
  }
  return veil > 0.0 ? max(c + bump, under) : c + bump;
}

float cloudField(vec3 p, float lod, bool fine, out float y, out float bump, out float body, out float edge) {
  float lump, fb;
  vec4 q;
  return cloudField(p, lod, fine, y, bump, body, edge, lump, q, fb);
}

// Extinction (per km) for a value of the field at height y: it grows with
// the density up to CF_FULL, and with the height over the base (more water
// higher up).
float cloudExtinction(float f, float lod, float y, float body, float edge) {
  float x = clamp(f / edge, 0.0, 1.0);
  float up = pow(max(y * (CT - CB), 0.0), 2.0 / 3.0);
  // (Heaps are denser than a sheet: the air in them rises faster.)
  return SIGMA * x * mix(clamp(up, 0.3, 1.2), clamp(1.6 * up, 0.6, 1.2), formAt);
}

// Extinction (per km) at p. fine: with the fine noise.
float cloudDensity(vec3 p, float lod, bool fine) {
  float y, bump, body, edge;
  float f = cloudField(p, lod, fine, y, bump, body, edge);
  return f > 0.0 ? cloudExtinction(f, lod, y, body, edge) : 0.0;
}

// ---------- The clouds' depth maps ----------
// Two maps hold the optical depth of the clouds along straight lines, from
// SHADOW_N heights of the shell up to the tops: uShadow along the light
// (for everything outside the clouds, how deep in their shadow a point is,
// and for the clouds' own light past its first steps), uColumn straight up
// (the depth over a place: a deck's light from below). Each lies on a plane
// across its lines, through the eye; each texel is one line, marched once
// through the shell. The same shader draws both, with SHADOW_MAP defined,
// before a frame that needs them (see makeSky). After the opacity shadow
// maps of Kim and Neumann (2001), with the depths kept at heights instead
// of along the line.
// The plane is warped so that its texels are fine near the eye and grow far
// off, with no edge: x / (SHADOW_K + |x|) per axis, so SHADOW_K km away a
// texel is four times as wide as at the eye, and the far edge is infinitely
// far. A sun low in the sky lays its long shadows along few texels.
// The heights are SHADOW_N steps of the shell from CB, four to a layer of
// the texture (RGBA); the depth is 0 at the tops. A point in between takes
// the depth at its height, linearly.
// Stored as tau / (tau + SHADOW_ENC): 8 bits keep both thin shadows and deep
// ones apart.
// A map's layer is drawn again only when the aircraft has flown some way
// (one layer a frame): it is read where a point was when the layer was
// drawn, uShadowShift (km) away (uColumnShift for the column), each layer
// at its own.
uniform sampler2DArray uShadow, uColumn;
// The sky's light on a white matt surface facing up at 16 heights from CB
// to CT (x), for the four wavelengths of each of the three vec4 (y), of 2
// cloudSky there (8 bits: a quarter of it, uSkyEnc 4). fs draws it (with
// SKY_LIGHT defined, a program of its own: in the scene's, its march of the
// sky in 64 directions took 5.7 s of Direct3D's compiler) when the sun or
// the haze has changed: the table of the mean light is smooth in the sky's
// directions and missed up to 2 / 3 of it at dusk.
uniform sampler2D uSkyLight;
uniform float uSkyEnc;
bool skyMoon = true;
uniform vec2 uShadowShift[4], uColumnShift[4];
const float SHADOW_K = 40.0;
const int SHADOW_N = 16;
const float SHADOW_ENC = 4.0;
// The width of a map's texel along each axis of its plane (km), at v on the
// plane, in a map of n texels.
vec2 mapTexel(vec2 v, vec2 n) {
  return (SHADOW_K + abs(v)) * (SHADOW_K + abs(v)) / SHADOW_K * 2.0 / n;
}
// The axes of a map's plane, across its lines (dir).
void mapAxes(vec3 dir, out vec3 ax, out vec3 ay) {
  ax = normalize(cross(dir, abs(dir.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  ay = cross(dir, ax);
}
// The light's, set by main.
vec3 shX, shY;
void shadowAxes() {
  mapAxes(uLight, shX, shY);
}

// Where p lies in a layer of a map (plane axes ax, ay; shift: how far the
// aircraft has flown since the layer was drawn), moved by off (km) on the
// plane: the line off from p's.
vec3 mapAt(vec3 p, vec3 ax, vec3 ay, vec2 shift, int layer, vec2 off) {
  vec3 x = p + vec3(shift.x, -RG - uAlt, shift.y);
  vec2 v = vec2(dot(x, ax), dot(x, ay)) + off;
  return vec3(0.5 + 0.5 * v / (SHADOW_K + abs(v)), float(layer));
}
vec3 mapAt(vec3 p, vec3 ax, vec3 ay, vec2 shift, int layer) {
  return mapAt(p, ax, ay, shift, layer, vec2(0.0));
}

// The optical depth from p up to the tops along the lines of a map (map,
// its axes ax and ay, and its layers' shifts), between its heights, or by
// up (0 to 1) from the height above p alone; along the line off (km) on
// the map's plane from p's, at p's height. (The map as an argument: a
// program reads only the maps it names, and Direct3D 11 gives a program 16
// textures.)
float mapDepth(highp sampler2DArray map, vec3 ax, vec3 ay, vec2 shift[4], vec3 p, float up, vec2 off) {
  if (uCloud <= 0.0) return 0.0;
  float z = clamp((length(p) - RG - CB) / (CT - CB), 0.0, 1.0) * float(SHADOW_N);
  int k = min(int(z), SHADOW_N - 1), l = k / 4, c = k % 4;
  vec4 u = textureLod(map, mapAt(p, ax, ay, shift[l], l, off), 0.0);
  // (The height above: in this layer, the next one, or the tops.)
  float e1 = u[min(c + 1, 3)];
  if (c == 3) e1 = k == SHADOW_N - 1 ? 0.0 : textureLod(map, mapAt(p, ax, ay, shift[l + 1], l + 1, off), 0.0).x;
  vec2 e = vec2(u[c], e1);
  vec2 tau = SHADOW_ENC * e / max(1.0 - e, 1e-4);
  return mix(tau.x, tau.y, mix(z - float(k), 1.0, up));
}
float mapDepth(highp sampler2DArray map, vec3 ax, vec3 ay, vec2 shift[4], vec3 p, float up) {
  return mapDepth(map, ax, ay, shift, p, up, vec2(0.0));
}

//[ middle clouds
// ---------- The middle clouds ----------
// A second shell, over the low clouds' (its base at CT or higher, so the two
// never share a place): altocumulus and altostratus, a density from the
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
  float heap = (1.0 + 1.2 * near2) * mix(0.25, 1.0, smoothstep(0.1, 0.6, length(p))) * smoothstep(-0.05, 0.1, d) * (d + mix(1.0, MID_FLOOR_MORE.x, smoothstep(0.0, 0.5, fl) * (1.0 - rk * smoothstep(0.2, 1.0, ew0 - fl))) * (0.5 * (er - 0.5) - 0.3 * (1.0 - er))) / (1.0 - 0.3 * (1.0 - er));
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
  return uBigOn.x > 0.0 && den > 0.0 ? den * bigShare(p.xz, BIG_MID.xy, BIG_MID.zw) : den;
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
  if (uMid.x <= 0.0 || length(p) - RG > uMid.z + 0.5 * uMid.w) return 0.0;
  float m, col = midSlant(p, n, f, m);
  return col / m;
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

//]
// The optical depth of the clouds from p towards the light.
float cloudShadow(vec3 p) {
  return mapDepth(uShadow, shX, shY, uShadowShift, p, 0.0);
}
// The same along the line off (km) across the light from p's, at p's height.
float cloudShadow(vec3 p, vec2 off) {
  return mapDepth(uShadow, shX, shY, uShadowShift, p, 0.0, off);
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
  vec2 t = mapTexel(vec2(dot(x, shX), dot(x, shY)), vec2(textureSize(uShadow, 0).xy));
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
  return mapDepth(uColumn, ax, ay, uColumnShift, p, 0.0);
}

// The same on the sea, with soft edges. The sun is a disc, and the light
// that comes through the thin edge of a cloud is spread around it by the
// droplets' forward scattering; so a cloud's shadow fades over a width that
// grows with the way from the cloud down to the sea: SHADOW_PEN radians,
// from clouds about SHADOW_OCC km high (a radius of some 60 m under a high
// sun, 400 m under a low one; along the light it is longer on the sea, by
// 1 / sin of the light's height). Read once, the map's contour was the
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
  float r = min(SHADOW_PEN * SHADOW_OCC / max(uLight.y, 0.05), 0.75), spread = lightSpread(p);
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
// over tens of km, and with fewer steps they missed most clouds. Half a
// step, or the texel, sets how much the field is smoothed. A line that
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
vec4 shadowTexel(vec2 w, vec3 dir, vec3 ax, vec3 ay, int layer) {
  vec2 v = SHADOW_K * w / (1.0 - abs(w));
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
  if (top <= s.x) return vec4(0.0);
  vec2 texel = mapTexel(v, uRes);
  int steps = int(clamp((CT - CB) / max(dir.y, 0.01) / SHADOW_DS, 24.0, 96.0));
  float ds = (top - start) / float(steps);
  float lod = max(log2(0.5 * max(0.5 * ds, max(texel.x, texel.y)) / TEXEL_KM), 0.0);
  // The depth from the layer's lowest height to each of its heights
  // (below), and to the tops (sum).
  float sum = 0.0;
  vec4 below = vec4(0.0);
  for (int i = max(int(floor((s.x - start) / ds)), 0); i < steps; i++) {
    float a = start + float(i) * ds;
    float den = cloudDensity(q - eye() + dir * (a + 0.5 * ds), lod, false);
    below += den * clamp(s - a, 0.0, ds);
    sum += den * ds;
  }
  vec4 tau = sum - below;
  return tau / (tau + SHADOW_ENC);
}
#endif

// Light that came down through cloud which lets tDown of it through (two
// streams), as it leaves the base at a cosine cv to the vertical: per unit
// of sunlight with the sun at a cosine mu0 over the top (x), and per unit of
// the sky's light, 2 ms (y). A slab lets the sun's light through a little
// more with the sun high (0.5 + 0.75 mu0), and a base is brighter overhead
// than aslant (as 1 + 2 cos, the overcast sky of the CIE). The sun's part
// has the gain DECK_LIGHT.x; the sky's part DECK_LIGHT.y, the 6 % the sea
// sends back up (DECK_LIGHT in the script, which the white balance takes
// for the light under a deck: one source).
// Inside the cloud, part of that light goes back up (r of the light going
// down there): looking down, the eye sees it. The light then varies with
// the cosine, as 1 + 2 cv for the stream down and 1 - 2 cv for the stream
// up (Eddington's form), from a base looking down on the dark sea to the
// same grey all round deep in a thick deck. (Inside, the light looking
// down was that of the horizon, and a line ran across the fog there.)
vec2 throughDeck(float mu0, float tDown, float cv, float r) {
  float esc = (3.0 / 7.0) * max(1.0 + 2.0 * cv + r * (1.0 - 2.0 * cv), 0.3 + 0.7 * r);
  return vec2(DECK_LIGHT.x * mu0 * min((0.5 + 0.75 * mu0) * tDown, 1.0) * esc / PI, DECK_LIGHT.y * tDown * esc);
}

// What of the sky's light comes through cloud of optical depth tau to a
// point in it, as two streams let light through a slab.
float skyThrough(float tau) {
  return 1.0 / (1.0 + SKYV.y * tau);
}

float hg(float mu, float g) {
  return (1.0 - g * g) / (4.0 * PI * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
}

// Where the f-th share of a run of the air's march from t0 to t1 ends, as a share of the run: f^2, denser at its
// start, as tuned for an eye in the air, where the air is densest near the eye. From orbit the eye is above the
// air, and the densest air of a run is where it comes nearest the ground, at its end (a ray to the sea) or about
// its lowest point (along the limb): there each run (before, in and beyond the planet's shadow) is denser, a share
// of its samples on each side as long as it is. (With the first run alone, a ray that crossed the shadow and
// reached the sunlit sea read the aerosol as before: a step in the veil where the shadow's span began.) (With f^2 from the top of the air, the last of 20 steps of a ray straight down to the sea was 10 km long and
// read the air 5 km up: the aerosol, within 2 km of the sea, gave half its light, and the Earth by day was too
// blue under too thin a veil: 0.016 of green against the reference's 0.034, straight down from 100 or 400 km alike: the eye above the air.)
// orbit: the share of the second way (orbitShare in the scene; the air's table has its own, see AIR_LUT).
float airRunOf(float f, vec3 o, vec3 d, float t0, float t1, float orbit) {
  float c = clamp((-dot(o, d) - t0) / max(t1 - t0, 1e-6), 0.0, 1.0);
  float g = f < c ? c * (1.0 - (1.0 - f / c) * (1.0 - f / c)) : c + (1.0 - c) * ((f - c) / max(1.0 - c, 1e-6)) * ((f - c) / max(1.0 - c, 1e-6));
  return mix(f * f, g, orbit);
}
float airRun(float f, vec3 o, vec3 d, float t0, float t1) { return airRunOf(f, o, d, t0, t1, orbitShare()); }

// How far from the eye a march through a layer of cloud whose top is at
// height top (km) goes: near km, as tuned up to ORBIT_KM.x; from orbit, as
// far as a ray can meet that top, past the limb (2540 km from 400 km). Up
// to 40 km, the farthest rays reach farther than near (a ray just over the
// horizon leaves the low clouds' tops 626 km off at 11 km, 967 at 40), but
// what lies beyond near there is lost in the haze along the horizon. From
// 400 km near (600 for the low clouds) ended them in a disc of 436 km under
// the eye, where the horizon is 2290 km off. The far clouds need no more
// steps: the march's steps grow with the distance to fit its budget over
// the whole plan, and the noise's level of detail grows with them.
// (The low clouds' march takes the literal 600 below ORBIT_KM.x, not this:
// the same value, but compiled so, their march came out up to 3 levels
// apart in places at 0.3 and 6.4 km, from main's.)
float marchReach(float near, float top) {
  float graze = sqrt(uAlt * (2.0 * RG + uAlt)) + sqrt(top * (2.0 * RG + top));
  return mix(near, max(near, graze), orbitShare());
}

// The clouds along the ray from ta to tb: what gets through them (Tc), the
// light they send to the eye per unit of sunlight (sOne: scattered once;
// sMany: many times) and of skylight (sAmb), and the distance it comes from
// (tBar; negative without clouds).
void clouds(vec3 o, vec3 d, float ta, float tb, float jitter,
            out float Tc, out float sOne, out float sMany, out float sAmb, out float sLean, out float tBar, out vec4 mapA, out vec4 mapB) {
  const float DS_MIN = 0.02 * Q_MARCH, DS_NEAR = 0.008 * Q_MARCH, DS_REL = 0.0045 * Q_MARCH, COARSE = 3.0, FINE = 0.35;
  Tc = 1.0; sOne = 0.0; sMany = 0.0; sAmb = 0.0; sLean = 0.0; tBar = -1.0;
  float pix = 2.0 * uTan / uRes.y * PASS_PIX * CLOUD_FRAME;
  // The steps grow with the distance. On a long path they grow faster, to
  // end within the budget; the nearest stay fine.
  const float BUDGET = COARSE * 80.0;
  // The steps also set how a cloud looks, so the plan must not jump where
  // the end of the ray does. A ray that meets the sea ends early: plan it
  // as if the sea were a mirror and the ray went on up to the tops. A ray
  // that just meets the sea is then planned like one that just misses it,
  // and a cloud in front of the horizon looks the same above and below it.
  float plan = tb;
  vec2 sea = raySphere(o, d, RG);
  if (sea.x > 0.0 && sea.x < 1e8) {
    vec3 pg = o + d * sea.x;
    plan = min(sea.x + raySphere(pg, reflect(d, normalize(pg)), RG + CT).y, uAlt > ORBIT_KM.x ? marchReach(600.0, CT) : 600.0);
  }
  // Up to knee the steps are DS_MIN; beyond it, rel * t. On a long path,
  // rel used to grow for the whole ray, and clouds 2 to 5 km off were
  // marched in steps of 100 to 200 m: their edges came out as thin dark
  // squiggles and a hatch. Now the steps grow from DS_REL * t by 1 + t / L,
  // where L is set so that this too ends within the budget (the sum of
  // dt / (DS_REL t (1 + t / L)) from s0 to plan), and never past rel * t:
  // fine near the eye, as before far off. The whole budget is for the part
  // beyond the knee, wherever the ray enters the shell. It used to pay for
  // the part before the knee as well: once the eye came within about 6 km
  // of the tops, that part ate the budget, the steps beyond it grew three
  // times longer, and the noise read with them was smoothed as much, so the
  // clouds below went soft between 6.5 and 5.2 km. The march's own limit
  // (CLOUD_STEPS) pays for the near part.
  float knee = DS_MIN / DS_REL;
  float s0 = max(ta, knee), E = exp(DS_REL * BUDGET);
  float L = plan > E * s0 ? s0 * plan * (E - 1.0) / (plan - E * s0) : 1e9;
  float rel = DS_REL * max(1.0, log(max(plan, knee) / max(ta, knee)) / DS_REL / BUDGET);
  // Seen from far above, the steps are no longer than some DS_UP km of height (upStep): a deck is some hundreds of
  // metres deep, and steps of a share of the distance (2.5 km from 400 km, 45 degrees down) crossed it in one or
  // two, landing in it or not by the jitter: it came out a grey, see-through, grainy sheet, where photographs show
  // smooth white decks. It goes over with the eye's height from 40 to 100 km (orbitShare): up to 40 km the steps
  // are as before on every level of quality (DS_REL grows with Q_MARCH, and on low a cap alone bit from some 27 km
  // of distance on). From orbit, at max, it bites where the clouds are more than some 90 km below the eye
  // (DS_UP / DS_REL); continuous in the distance. (As a cap on the share of the distance, upStep over the
  // distance where the ray enters the clouds: through a shell of 5 km the distance grows by a few km of hundreds.
  // As a cap on each step, the frame over the overcast view took 1.15x as long on Direct3D 11.)
  // On the levels of quality whose steps are longer (Q_MARCH), the cap grows as its square root: on low (0.8 km)
  // a deck from 400 km is still a smooth sheet and the frame there takes 0.81 ms on GL against 1.14 with 0.4 km;
  // as Q_MARCH itself (1.6 km) the deck was grainy and see-through again.
  const float DS_UP = 0.4 * sqrt(Q_MARCH);
  float upCos = max(abs(dot(d, normalize(d * max(ta, 0.0) + eye()))), 0.05), upStep = DS_UP / upCos;
  // (The cap over orbitShare: none below 40 km, the cap itself from 100 km, exactly as without the going over.)
  rel = min(rel, upStep / (max(ta, knee) * max(orbitShare(), 1e-6)));
  float ds = max(DS_NEAR, ta * min(DS_REL * (1.0 + ta / L), rel)), dsAir = max(DS_MIN, ds);
  // (By the pixel's footprint over the height it looks down, and by the march's finest step in a cloud, both where the
  // ray enters the layer, km: see HEAP_LOD.)
  heapHold = smoothstep(HEAP_HOLD.x, HEAP_HOLD.y, 0.8 * pix * max(ta, 0.0) * upCos) * (1.0 - smoothstep(HEAP_HOLD.z, HEAP_HOLD.w, FINE * ds));
  // The march shakes the noise of the tile too, near the eye (see
  // cloudShape): read through the GPU's filter its surfaces are facets 62 m
  // across, and from inside a cloud's fringe the fog showed them as flat
  // grey polygons with straight edges. The mean over the frames is smooth.
  // Each pixel's shake starts where a hash of the pixel says, and steps
  // each frame by the golden ratio's, the silver ratio's and root 3's
  // fractions (uPass runs through 64 frames), so that any run of a pixel's
  // frames spreads evenly along each axis and over the cube. Within a frame
  // it is noise from pixel to pixel; over the frames of a still each pixel
  // meets every part of its texel. A new hash for each pixel and frame
  // (until #206) left the mean of the 39 frames at rest as a spray of light
  // and dark dots over a thin cloud a few tens of metres under the eye (the
  // near-veil entries of tools/look.json: 3.4 and 4.2, now 2.2 and 2.7).
  // One shake for the whole frame settled finer still (1.7 and 2.2), but in
  // flight, where the mean holds some ten frames, each frame moved the whole
  // near cloud at once, and it brightened and darkened patch by patch: the
  // change from frame to frame over 8 pixels and more was up to 50 times
  // main's. (Starts with little coarse content, IGN or the R2 dither, settled
  // no finer than the hash: 2.3 and 2.9. Roberts's R3 steps, whose 0.67 is
  // near 2/3, left gaps along one axis in 39 frames: 2.8.)
  shake = fract(vec3(hash(gl_FragCoord.xy + 13.1), hash(gl_FragCoord.yx + 15.3), hash(gl_FragCoord.xy + 19.7))
                + uPass * vec3(0.618034, 0.4142136, 0.7320508)) - 0.5;
  float t = ta + jitter * COARSE * dsAir, wsum = 0.0, tsum = 0.0, beyond = 1e9;
  // The first stage's rays round this pixel (3 by 3 of them, 6 pixels
  // across) met no cloud before the nearest that one of them met: the
  // clear air before it is not marched again, and the ray starts a little
  // before it, a share of a stride further for each pixel and frame (as at
  // ta). Where none of them met any, nor does this ray: a cloud that all
  // of them miss is under 2 pixels wide.
  if (uStage > 0.5) {
    // (The light map drawn: its texture may be larger, see `full` in the JS.)
    ivec2 c = ivec2(floor((gl_FragCoord.xy + 0.5 - uMapNewShift) * 0.5)), last = ivec2(ceil(uRes / (2.0 * Q_PASS))) - 1;
    float near = 1e9, hit = -1.0, missed = 1e9;
    for (int k = 0; k < 9; k++) {
      float a = unpackHalf2x16(texelFetch(uLightMap, ivec3(clamp(c + ivec2(k % 3, k / 3) - 1, ivec2(0), last), uMapNew), 0).x).x;
      if (a >= 0.0) near = min(near, a);
      else if (a > -1.5) missed = 0.0;
      hit = max(hit, a);
    }
    if (hit < 0.0) t = tb;
#if Q_GAP
    // Where one of them met none all the way to the end of its ray, this
    // ray ends once it is clear of the farthest cloud that the others met,
    // by a fifth of that distance and 2 km more: beyond it, the ray that
    // met none has found the air clear a pixel or two away. (Rays that
    // slipped past the edge of a near cloud marched on to the horizon, up
    // to CLOUD_STEPS steps, and the pixels that the GPU runs with them
    // waited for them.)
    beyond = missed + 1.2 * hit + 2.0;
#endif
    float s = 0.95 * near - 0.03;
    if (s > t) t = s + jitter * COARSE * max(DS_MIN, s * min(DS_REL * (1.0 + s / L), rel));
  }
  // The field tells how far the next surface is, roughly: stride through
  // clear air, and slow down to a pixel's worth near a cloud, so that its
  // edge comes out crisp. came: the step that led here.
  float fPrev = 1.0, came = COARSE * dsAir;
  int walk = 0;
  float skipped = 0.0;
  // The light is worked out at a point inside each cloud, not on its
  // surface: at a view's optical depth into the cloud between 0 and
  // LIGHT_TAU, drawn as the light seen through the cloud there falls off
  // (e^-tau), new for each pixel and frame. The samples before the point wait
  // for its light (pend: their weight); the later ones take it. So the light
  // is that of the cloud's first few metres, as the eye sees them, and the
  // mean over the frames is its integral. (Two strata, 0 to 1.5 and 1.5 to
  // 4.5, each with its point, cost 0.6 to 0.8 ms more of the frame among
  // the heaps.)
  float one = 0.0, many = 0.0, amb = 0.0, lean = 0.0, pend = 0.0;
  bool lit = false, fog = true, waiting = false;
  float under = 0.0, TcLit = 1.0, TcIn = 1.0, tIn = 0.0, tauStar = 0.0, TcStar = 0.0, tE = 0.0, cavE = 0.0, tauAt = 0.0, wIn = 0.0, tsIn = 0.0;
  float above = 0.0;
  // The march stops at each point that needs the light worked out, and
  // works it out after its loop: the pixels that the GPU runs together
  // then work out their light together. Inside the loop, each pixel that
  // met a cloud at another step made the others wait through its light
  // in turn.
  int i = 0;
  for (int pass = 0; pass < LONG_N(CLOUD_STEPS); pass++) {
    bool need = false;
    float y, bump, body, edge, lump, fb, lod, f, next, a, fbIn = -1.0;
    vec3 p;
    vec4 q;
    for (; i < LONG_N(CLOUD_STEPS); i++) {
      if (t >= tb || Tc < 0.01 || (Q_GAP == 1 && t > beyond && fPrev < 0.0 && !waiting)) {
        // (A cloud still waiting for its point takes the light of the last
        // sample.)
        need = waiting;
        tE = t - came;
        tauAt = log(TcIn / max(Tc, 1e-30));
        break;
      }
      ds = max(DS_NEAR, t * min(DS_REL * (1.0 + t / L), rel));
      dsAir = max(DS_MIN, ds);
      lod = log2(max(0.8 * pix * t, 0.2 * ds) / TEXEL_KM);
      p = d * t;
      f = cloudField(p, lod, true, y, bump, body, edge, lump, q, fb);
      if (f > 0.0) cavE = heapCav;
      if (f > 0.0 && came > 1.5 * ds) {
        // Strode into a cloud: go back and walk, though not to before the
        // start (with the eye in a cloud, that would put the cloud behind
        // it, and the sky would show through).
        skipped = t;
        t = max(t - (came - ds), ta + jitter * ds);
        came = ds;
        walk = 3;
        continue;
      }
      // Under a base, which has no fine noise, the fine steps are no finer
      // than dsAir: rays that graze it crept along it.
      float dsIn = mix(ds, dsAir, smoothstep(0.0, 0.1, fb));
      if (f > 0.0) {
        // Fine steps find the surface and what shows through its fringe;
        // where little gets through, the old steps do.
        float den = cloudExtinction(f, lod, y, body, edge);
        // In a faint fringe (a shred) a step may be as long as takes a
        // seventh of the light, up to dsAir.
        next = clamp(2.0 * f, FINE * dsIn, max(mix(dsAir, dsIn, smoothstep(0.1, 0.6, Tc)), min(dsAir, 0.15 / max(den, 1e-3))));
        a = 1.0 - exp(-den * next);
        float t0 = t;
        if (!lit) {
          // A new cloud. It is lit unless the clouds in front already hide
          // more than 85 % of what lies behind: then it takes their light
          // (it would show little of its own, and the light is most of the
          // cost).
          lit = true;
          t0 = fPrev < 0.0 ? t - came * f / (f - fPrev) : t;
          if (Tc > 0.15 || TcLit > 0.99) {
            waiting = true;
            TcIn = Tc;
            tIn = t0;
            wIn = pend;
            tsIn = tsum;
            fbIn = fb;
#if Q_GOLD
            // (By the plastic number's step, so that it runs apart from the
            // start's jitter.)
            tauStar = -log(1.0 - fract(ign(gl_FragCoord.xy + 31.0) + 0.7548777 * mod(uPass, 4096.0)) * (1.0 - exp(-LIGHT_TAU)));
#else
            tauStar = -log(1.0 - ign(gl_FragCoord.xy + 5.588238 * uPass + 31.0) * (1.0 - exp(-LIGHT_TAU)));
#endif
            // (The first stage keeps only the slow parts, which change
            // little over those metres: it takes them at the entry, and
            // marches no deeper. Deeper, it cost 0.4 ms under a deck.)
            // (The first stage takes the light a depth of 1 in: at the place
            // the ray came in, the faint fringe of a soft cloud, it was the
            // light of a wisp, or of a crease behind one, and the second
            // stage drew thin dark lines along the lobes of near tops.)
            if (uStage == 0.0) tauStar = 1.0;
            TcStar = TcIn * exp(-tauStar);
          }
        }
        float w = Tc * a;
        wsum += w;
        tsum += w * t;
        Tc *= 1.0 - a;
        // (The depths are compared as what gets through: a log at every
        // step cost 0.3 ms of the frame.)
        if (waiting) {
          pend += w;
          if (Tc <= TcStar) {
            // The point: where in this step the depth reaches it.
            float tau0 = log(TcIn / (Tc + w)), tau1 = log(TcIn / max(Tc, 1e-30));
            tE = mix(t0, t + next, clamp((tauStar - tau0) / max(tau1 - tau0, 1e-4), 0.0, 1.0));
            tauAt = tauStar;
            need = true;
            break;
          }
        } else {
          sOne += w * one;
          sMany += w * many;
          sAmb += w * amb;
          sLean += w * lean;
        }
      } else {
        // Out of the cloud: a cloud whose point the ray did not reach (a
        // thin one) takes the light where the ray left it.
        if (waiting) {
          need = true;
          // (The ray left the cloud before the depth chosen: the light is
          // worked out at the middle of what it met there, by weight. At the
          // place it left, a ray that grazed a lobe took the light of the
          // lobe's far side for the whole of its way through it: with the
          // sun behind the eye every lobe before another had a dark outline.)
          tE = pend > wIn ? (tsum - tsIn) / (pend - wIn) : t - came * f / (f - fPrev);
          tauAt = log(TcIn / max(Tc, 1e-30));
        }
        lit = false;
        fog = false;
        // (Over an even sheet, the record's smooth, the steps far off are no shorter than ds: a ray that skims its
        // level top for tens of km crept along it, ran out of steps, and showed the sea in a dark band under the
        // horizon. Only beyond 12 to 30 km: nearer, such steps left a thin ring on the sheet seen from 11 km.)
        next = clamp(-0.6 * f, mix(FINE, 1.0, uLow.w * (1.0 - formAt) * smoothstep(12.0, 30.0, t)) * dsIn, COARSE * dsAir);
        // Under a sheet's top as it stands without its domes but over the top sunk between them (sheetGap, km over it),
        // a ray going down steps as far as takes it 0.8 of the way down to the sunk top: the field there is the
        // sheet's density, near 0, and the march crept through that band at its finest steps, with the domes read at
        // each. (The same picture within the noise of the mean. Steps no finer than 1.5 ds there besides went into
        // the deck without stepping back where ds is long: from 40 km, a field of dark specks.) Only for rays going down
        // by over 0.05 to 0.1 (faded in): a ray that grazes the sheet goes far sideways in such a stride and may cut a
        // crown standing there. Less a share new for each pixel and frame, as over the tops below. (Not among heaps:
        // a stride there cut the heads off a heap standing over the band, sheetGap.)
        if (sheetGap >= 0.0) {
          float dn = dot(d, normalize(p + eye()));
          next = max(next, smoothstep(0.05, 0.1, -dn) * min((0.8 - 0.3 * jitter) * sheetGap / max(-dn, 0.05), COARSE * dsAir));
        }
        // Over the tops round here (uTops), the ray meets no cloud before it
        // has come down to them or gone as far sideways as they hold: it
        // strides there, less a share of a stride new for each pixel and
        // frame (landing in the same places, the steps after drew ripples).
        // Only where the map is read at its own level (the tops hold for
        // that), and not again over a stride that met cloud (skipped).
        if (lod < 2.0 && t > skipped) {
          vec3 up = normalize(p + eye());
          float dy = dot(d, up);
          ivec2 n = textureSize(uTops, 0);
          vec4 top = CB + (CT - CB) * texelFetch(uTops, ivec2(fract((p.xz + uDrift) / WEATHER_KM) * vec2(n)) % n, 0);
#ifdef CELLS
          // (Not where the map is read turned: the tiles' noise is not, so that the tops of the heaps are not those
          // of the map (see mapCells); this stride is only for clouds within some 100 km, where the map is read at
          // its own level.)
          if (uBigOn.y > 0.0) top = vec4(CT);
#endif
          // (Nor where the weather at large moves the slider's cloud, beyond BIG_NEAR.x of the place 0,0: the map holds
          // the tops of the slider's cloud; with less a deck goes over to heaps, whose towers stand higher than its
          // sheet did, and with more a sheet is thicker: the stride could cut a tower's head or a sheet's top. Tested
          // by the place, not by the cloud there: by cloudAt (!= uCloud), the cloud pass had 29 instructions more on
          // Direct3D 11 than with the test of before (< uCloud), and the frame at the start took up to 1.09 times as
          // long; by the place, 4 more.)
          if (uBigOn.x > 0.0 && length(bigPlace(p.xz)) > BIG_NEAR.x) top = vec4(CT);
          vec4 room = min((heightAt(p) - top) / max(-dy, 1e-4), vec4(0.25, 0.5, 1.0, 2.0) / sqrt(max(1.0 - dy * dy, 1e-6)));
          next = max(next, max(max(room.x, room.y), max(room.z, room.w)) - jitter * COARSE * dsAir);
        }
        if (walk > 0) {
          next = min(next, ds);
          walk--;
        }
        if (need) break;
      }
      fPrev = f;
      came = next;
      t += next;
    }
    if (!need) break;
    {
      TcLit = Tc;
      vec3 ps = d * tE;
      vec3 upL = normalize(ps + eye());
      float sunUp = dot(upL, uLight);
      // The steps towards the light shrink with the distance below 8 km (to
      // 15 m): a near cloud shows its small billows lit and shaded as a far
      // one shows its big ones.
      // (Not over an even sheet, the record's smooth: its billows are those of the fine noise at every distance, and
      // with short steps near the eye they no longer shaded one another there: under a low sun the sheet was flat
      // within a few km, textured beyond, and the two met in an arc.)
      float step = max(clamp(0.00625 * tE, mix(LIGHT_MIN, 0.05, uLow.w), 0.05), 0.6 * ds);
      // even: a sheet that is smooth or thin by its record (low.smooth, low.depth under 1). On its level top the depth
      // over the light's first two steps (tauF) is all or nothing as the first step's middle falls inside the cloud or
      // over it, and that follows the angle of the view: from 11 km a ring round the eye, darker inside, with blocks.
      // So those steps start anywhere in the first step (jit, new for each pixel and frame: the mean over the frames
      // is the integral), and tauF comes from the first stage at every distance (worked out here within some 10 km,
      // it was lighter there: a pale blob with a crisp edge).
      float even = clamp(max(uLow.w, 2.0 * (1.0 - uLow.y)), 0.0, 1.0);
      // The offsets of the light's later steps turn from frame to frame by
      // interleaved gradient noise, which covers the circle evenly over the
      // frames (white noise left a grain in the settled picture).
      vec3 side = normalize(cross(uLight, abs(uLight.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
      float ang = 2.0 * PI * ign2(gl_FragCoord.xy + 5.588238 * uPass + 11.0);
      vec3 off = PENUMBRA * sqrt(hash(gl_FragCoord.xy + 3.71 * uPass + 19.1)) * (cos(ang) * side + sin(ang) * cross(uLight, side));
      vec3 eastL = normalize(cross(upL, abs(upL.x) < 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0)));
      vec3 northL = cross(upL, eastL);
      // The lower part of a cloud, where its base bounds it: what faces
      // down there sees the sea, and under a deck the light that came down
      // through it. (The heaps' 3D body has no base of its own there.)
      // Where the ray came into the cloud through its base, the whole of
      // its first few metres is (fbIn, the field at the entry): the point
      // lies at a depth drawn anew each frame, and some tens of metres in,
      // where the base's field no longer bounds the cloud, it took the
      // light of the cloud's inside, far darker under a deck (a base at
      // civil twilight 20 levels as shown, against 97 at a depth of 1).
      // Drawn there in one frame in twenty-five, those dark frames left
      // the bases seen from below a grain of dark dots in flight. (fbIn is
      // declared in the pass, as the cloud's entry and its point fall in
      // one: declared with the march's state, it was held through the whole
      // march, and the overcast deck took 1.4 ms more on Direct3D 11.)
      // (Not among heaps, by the form where the light is worked out, which
      // changes over kilometres: there a piece of sheet whose base is whole
      // took the deck's light, bright and bluish beside the heaps' bases,
      // and from 0.3 km under heaps and sheet it hung under them as flat
      // pale patches with clean outlines, like holes cut out of paper:
      // issue #197.) (Out by a form of 0.7: faded out by 0.9, at cloud 0.65,
      // whose form is 0.7 to 0.8 there, such pieces kept a third to a half
      // of the deck's light, and at the same depth over them that light is
      // 2 to 8 times the heaps' from the sun and 1 to 4 times from the sky:
      // the patches stayed, pale on the heaps' dark bases.)
      float basal = smoothstep(0.0, 0.1, max(fb, fbIn)) * (1.0 - smoothstep(0.5, 0.7, formAt));
      // The slow parts of the light change little across the picture: the
      // depth towards the light
      // past its first two steps (tauCM, with the long shadows), the depth
      // straight up (above), and how much of the sky the place sees (sky,
      // skyLean). They come from the first stage, where a ray of a near
      // pixel entered the same cloud at the same distance (bilateral, after
      // Kopf et al. 2007: the near pixels that did, by their weights, however
      // small); else they are worked out here. (Also for a cloud behind a
      // thin fringe: only for the first, the outlines of billows seen
      // against those behind them were worked out in full, 4 ms of the
      // frame among the tops.)
      float tauCM = 0.0, sky = 0.0, skyLean = 0.0, tauB = 0.0, tauF = -1.0, tauN = 0.0, tauNn = 0.0, tauBn = 0.0;
      // (For the sky's directions, below.)
      bool under0 = true;
      vec3 sunSide = vec3(0.0);
      float u1 = 0.0;
      vec2 h = vec2(0.0);
      // (Q_LITE: the first stage too reads the sky one way and the column
      // once; the mean over the frames still covers both.)
      bool mapped = false, behind = uStage == 1.0 || Q_LITE == 1;
      if (uStage > 0.5) {
        // The four maps (see uLightMap): where each saw the place at which
        // this ray enters the cloud (the eye's way since taken in, as in the
        // shader "mean"). A texel stands for the frame pixel its ray went
        // through, wherever in it the ray fell: this pixel takes the texels
        // within a pixel of where its own middle lay in that map's frame,
        // by a tent a pixel wide either way (over the four maps those add
        // up to 1 everywhere), where they met the cloud at the same distance
        // from their eye. At rest that is the one texel whose ray went
        // through this pixel, and the four maps are one of the frame's full
        // size; in flight it is that map read bilinearly where the clouds
        // have gone. Where less than MAP_HELD of it met this cloud (after
        // the view changed, at outlines that the eye's way has uncovered),
        // the last map read round this pixel makes up the rest. (One map
        // read so each frame, its grid moved from frame to frame: the mean
        // over the frames was as soft as a map of a quarter of the pixels,
        // and the light of the small billows was lost; the map at the
        // frame's full size cost 1.3 to 1.5 times the frame on Direct3D 11.)
        // The values in the maps are of places on the cloud, not of the
        // eye: the depths towards the light and up, and the sky the place
        // sees. Only the distance (a.x) is the eye's: it is checked against
        // the place's distance from that map's eye.
        // Some of the values are taken from all four texels alike, wherever
        // they met this cloud at the same distance (Box: tauCM, sky,
        // skyLean, tauF; wBox their weight): a box of 2 by 2 pixels, whose
        // four samples are each new every fourth frame. In one texel alone
        // they were a sample a pixel every fourth frame, a quarter of what
        // the map at full size draws: the shade of a tower from 3 km had a
        // grain of single pixels (0.75 against 0.55 of noise between two
        // stills, 2 to 3.5 pixels, in the shade 0.87 against 0.79), and
        // these change little from one pixel to the next. Only tauF's crisp
        // shadows of the small billows hold the light of the detail (taken
        // so, the deck from 6.4 km had 0.39 of the full-size map's fine
        // energy, against 1.0): see below.
        vec3 xIn = d * tIn;
        vec4 A = vec4(0.0), B = vec4(0.0), Box = vec4(0.0);
        float ws = 0.0, wBox = 0.0, valid = 0.0, tol = 0.04 * tIn + 0.03;
        for (int l = 0; l < 4; l++) {
          vec4 way = uMapWay[l];
          vec3 view = uMapView[l], q = xIn + vec3(way.x, way.y - dot(2.0 * xIn.xz + way.xz, way.xz) / (2.0 * (RG + uAlt + xIn.y)), way.z);
          float far = length(q);
          q = q * uMapCam[l];
          vec2 s = uMapShift[l], at = 0.5 * (q.xy / (max(q.z, 1e-6) * view.z) * view.y + view.xy) / Q_PASS - uJitter;
          // (Held to a few pixels beyond the layer's frame, so that the
          // integer below stays in range where the place is far out of it or
          // behind its eye: those are not read, ij == inside fails.)
          at = clamp(at, vec2(-4.0), view.xy + 4.0);
          ivec2 ij = ivec2(floor((at - s + 0.5) * 0.5));
          vec2 tent = max(1.0 - abs(at - 2.0 * vec2(ij) - s - 0.5), 0.0);
          // (Each layer read, also where it may not be, at a weight of 0:
          // read only where it may be, the frame of the overcast view took
          // 1.5 ms more on Direct3D 11, the reads waiting one after the
          // other.)
          ivec2 inside = clamp(ij, ivec2(0), ivec2(ceil(view.xy / (2.0 * Q_PASS))) - 1);
          vec4 a, b;
          lightMapAt(inside, l, a, b);
          float met = way.w > 0.5 && q.z > 0.0 && ij == inside && a.x >= 0.0 ? max(1.0 - abs(a.x - far) / tol, 0.0) : 0.0;
          float wk = tent.x * tent.y * met;
          A += wk * a;
          B += wk * b;
          ws += wk;
          Box += met * vec4(a.y, a.w, b.xy);
          wBox += met;
          valid += way.w;
        }
        // The last map round this pixel, by bilinear weights, where its
        // texels met this cloud at the same distance: the rest below
        // MAP_HELD, and a soft read in motion and at the start (see below).
        // (Read only where it is wanted: read for every pixel, the frame of
        // the overcast view in flight took 14 % more on Direct3D 11. With
        // the four layers left unread where the read is wholly soft, the
        // loop over them a branch of its own, 10 % more.)
        // (After the view jumped or the light changed: 1, 2/3, 1/3 and 0
        // as the first, second, third and fourth layers are drawn. It was
        // 1, 1, 2/3 and 0: a snap as the picture sharpened, some four frames
        // after a slider was let go. A longer fade, 1 until the fourth
        // layer and then 1/8 a frame, cost the still of the deck from 6.4
        // km a fifth of its fine light (0.72 of the full-size map's at 2
        // to 3.5 pixels, against 0.89): the soft frames count in its mean.)
        float soft = max(uMapSoft, clamp((4.0 - valid) / 3.0, 0.0, 1.0));
        // (Where this pixel's ray crossed it, in the last map's texels: its
        // rays went through 2 i + uMapNewShift + 0.5 + uMapJitter (see the
        // first stage's viewRay), this one through gl_FragCoord + uJitter.
        // Without the two jitters the weights were off by up to half a texel,
        // at random from frame to frame.)
        vec2 hp = (gl_FragCoord.xy + uJitter - uMapJitter - 0.5 - uMapNewShift) * 0.5, fr = fract(hp);
        ivec2 i0 = ivec2(floor(hp)), top = ivec2(ceil(uRes / (2.0 * Q_PASS))) - 1;
        vec4 An = vec4(0.0), Bn = vec4(0.0);
        float wn = 0.0;
        if (ws < MAP_HELD || soft > 0.0) {
          for (int k = 0; k < 4; k++) {
            ivec2 o = ivec2(k & 1, k >> 1), ij = clamp(i0 + o, ivec2(0), top);
            vec4 a, b;
            lightMapAt(ij, uMapNew, a, b);
            float wk = (o.x == 1 ? fr.x : 1.0 - fr.x) * (o.y == 1 ? fr.y : 1.0 - fr.y)
                     * max(1.0 - abs(a.x - tIn) / tol, 0.0) * (a.x >= 0.0 ? 1.0 : 0.0);
            An += wk * a;
            Bn += wk * b;
            wn += wk;
          }
        }
        if (ws < MAP_HELD) {
          vec4 Ah = An, Bh = Bn;
          float wh = wn;
          if (wh <= 0.02) {
            // None of those met this cloud (along an outline, where this ray
            // passes the near cloud and meets one behind it): the one of the
            // twelve texels round them that matches best. (Worked out in full,
            // these few pixels made whole groups of the GPU wait.)
            float best = 0.02;
            ivec2 bij = ivec2(-1);
            for (int k = 0; k < 16; k++) {
              ivec2 o = ivec2(k & 3, k >> 2) - 1, ij = clamp(i0 + o, ivec2(0), top);
              float a = unpackHalf2x16(texelFetch(uLightMap, ivec3(ij, uMapNew), 0).x).x;
              vec2 dd = vec2(o) - fr;
              float wk = max(1.0 - abs(a - tIn) / tol, 0.0) * (a >= 0.0 ? 1.0 : 0.0) / (1.0 + dot(dd, dd));
              if (wk > best) { best = wk; bij = ij; }
            }
            if (bij.x >= 0) {
              wh = 1.0;
              lightMapAt(bij, uMapNew, Ah, Bh);
            }
          }
          if (wh > 0.02) {
            A += (MAP_HELD - ws) / wh * Ah;
            B += (MAP_HELD - ws) / wh * Bh;
            ws = MAP_HELD;
          }
        }
        if (ws > 0.02) {
          mapped = true;
          A /= ws;
          B /= ws;
          // tauF: the texels of this pixel by the tent, where the small
          // billows are many pixels wide; from the box, by degrees, where a
          // pixel is 15 to 30 m wide at the cloud (0.8 pix tE) and more:
          // there the billows are under a pixel, and their shadows, a pixel
          // apiece, were a sand of single pixels over the overcast seen from
          // 40 km (32 dark specks in 10 000 pixels, as many as the map at
          // full size gave, against 4 on main; no fewer after 128 frames:
          // detail finer than a pixel, not too few frames), and a grain on
          // the heaps seen from cruise. The box takes their mean over 2 by 2
          // pixels: 6 specks. (From 30 m on, the heaps' grain stayed, and
          // the flight from cruise differed from the still there by 0.82
          // levels, against 0.71 on main: over the limit of 0.81.)
          // (The box's weight on the tent's scale, a quarter a texel: below
          // MAP_HELD the values read above make up the rest, as the last map
          // does for the tent. Taken from the box wherever any of it met,
          // however little, one texel that barely matched decided them, and
          // they switched where none did.)
          float wb = 0.25 * wBox;
          Box = (0.25 * Box + max(MAP_HELD - wb, 0.0) * vec4(A.y, A.w, B.x, B.y)) / max(wb, MAP_HELD);
          A.yw = Box.xy;
          B.x = Box.z;
          B.y = mix(B.y, Box.w, smoothstep(0.015, 0.03, 0.8 * pix * tE));
          // In motion (uMapSoft) and while fewer than four layers may be
          // read (after the view jumped), all come by degrees from the last
          // map round this pixel, read bilinearly. The frames then
          // held are few, and a sample a pixel from every fourth of them
          // left the flight over the deck at 1.4 times main's noise (0.37 of
          // the full-size map's still at 2 to 3.5 pixels, against 0.26); so
          // read it is at main's (0.26), its detail 0.18 of that still's
          // (main 0.16, the tent's 0.37; 0.22 with the read's weights
          // fixed to the pixel, as if each texel's ray went through the
          // middle of its pixel, but the first frames after the view was
          // set were 1.18 times as noisy as main's).
          if (wn > 0.02) {
            A = mix(A, An / wn, soft);
            B = mix(B, Bn / wn, soft);
          }
          tauCM = A.y;
          above = A.z;
          sky = A.w;
          skyLean = B.x;
          if (0.8 * pix * tE > 0.01 * (1.0 - even)) tauF = B.y;
          tauN = B.z;
          tauNn = B.w;
        }
      }
      if (!mapped) {
        // The depth straight up (the map of the columns): under cloud, the
        // mean of two columns up to SPREAD off to either side, at angles new
        // each frame: light spreads sideways on its way down through a deck,
        // and its base is lit as the depth over a few hundred metres round it
        // says. (Read at one place, the creases between the noise's Worley
        // cells showed on the base as tiles with straight edges; one column a
        // frame farther off left a grain in flight.) (One column where the
        // cloud has no base, and where the first stage did not serve.)
        float ar = 2.0 * PI * ign(gl_FragCoord.xy + 5.588238 * uPass + 23.0);
        vec3 aside = SPREAD * sqrt(hash(gl_FragCoord.xy + 3.71 * uPass + 29.3)) * basal * (cos(ar) * eastL + sin(ar) * northL);
        above = columnDepth(ps + eye() + aside);
        if (basal > 0.5 && !behind) above = 0.5 * (above + columnDepth(ps + eye() - aside));
        // How much of the sky the place sees: the light that comes through
        // the cloud from directions drawn over the sky's hemisphere (by the
        // cosine to the up, new for each pixel and frame), each through
        // the depth that way as two streams let it through. The mean over
        // the frames is the whole sky: a top sees all of it, a wall half,
        // a base under a deep cloud the little that comes through it. Two
        // directions mirrored about the vertical: on a wall one goes into
        // it and one away. skyLean: the same times how far each direction
        // lies towards the sun's side (the lean of the sky's light with the
        // sun low), only as far as the sky shows through unscattered that
        // way: the light that came through cloud has forgotten where it
        // came from. (Through the two streams, a face turned from the glow
        // got nearly as much of it as one turned to it, and a deck at dusk
        // had no relief.)
        // (Not where the light that came down through a deck takes over,
        // seen from under it or from inside a cloud: there neither is used.
        // Only in the second stage: the first stage's maps give the sky to
        // pixels nearby whose own share of that light is less, where a base
        // goes over into a cloud's inside. Left at 0 there, it drew a thin
        // dark line along such an edge under a deck: issue #197.)
        under0 = fog || uStage > 0.5 && basal * smoothstep(2.0, 6.0, above) > 0.999;
        sunSide = uSun - dot(uSun, upL) * upL;
        sunSide /= max(length(sunSide), 1e-4);
        u1 = ign(gl_FragCoord.xy + 5.588238 * uPass + 61.0);
        float u2 = ign2(gl_FragCoord.xy + 5.588238 * uPass + 73.0);
        h = sqrt(u1) * vec2(cos(2.0 * PI * u2), sin(2.0 * PI * u2));
        sky = 0.0;
        skyLean = 0.0;
        // The depth away from the light (tauB, out to 1.5 km): how much of
        // the mass lies behind the place, as the light sees it. Light that
        // went into a big mass comes back out of its lit face; a small one
        // lets it through.
        tauB = 0.0;
      }
      // The depth towards the light. Under a deck with the light above it
      // (more than 14 of depth overhead), that of a flat sheet: the steps
      // towards the light would only find the deck. (By degrees from 8 to 14
      // of depth: a sudden change drew lines.) Only where the cloud has a
      // base: on the side of a heap, under a bulge of it, the sheet made the
      // light's path run through all of the bulge, and with the sun low such
      // places were black pits on lit cloud.
      float slabbed = sunUp > 0.0 ? smoothstep(8.0, 14.0, above) * basal : 0.0;
      bool slab = slabbed == 1.0;
      // The marches of the light, as one loop of LIGHT_STEPS reads of the
      // field: the sky's two directions (steps 0 to 9, five each), the depth
      // away from the light (tauB, 10 to 15) and towards it (16 to 25). Each
      // call of cloudDensity is a copy of the field for Direct3D's compiler
      // (ANGLE on Windows), which took far longer over four loops, each with
      // its call. (The way on to the map of the shadow is a loop of its own,
      // below: as steps 26 to 33 of this one, it took no read where the sun
      // was high, yet the frame over a deck took a seventh longer on
      // Direct3D 11.)
      // The sky's: the first two steps, 30 and 90 m, see the fine turrets (a
      // seam between heads sees less of the sky than a crown).
      // tauB's: the first three steps, out to 175 m, see the fine turrets:
      // the side of a head away from the light has little behind it, and is
      // grey, as the Monte Carlo has it for small spheres. Always in the
      // second stage, at the point (backOn): taken from the first, where the
      // ray entered the cloud, at half the size, the shaded sides of near
      // towers were flat plates of one grey with angular outlines (the light
      // that went into the mass grows fivefold as tauB goes from 0 to 20).
      // The rest, out to
      // 1.575 km, with the light high (overMap), is the map of the clouds'
      // shadow: the depth between two places on the line of light (moved
      // aside by off: light strays in a cloud). With the light low, its
      // heights lie kilometres apart along the light, and the depth read
      // between them drew bands across the sides of heaps every height of
      // the map: there three more steps, by degrees.
      // The light's: the optical depth of the clouds towards the light, step
      // by step (the first: step) until the steps have passed 27.8 first
      // steps' worth of distance (reach); the steps grow by 1.6, so the last
      // ends at 43 (2.15 km for steps of 50 m), and the way on starts there
      // (see below). All read the field at the level of the first; the
      // first three see the fine noise, smoothed over some tens of metres
      // (light spreads that far in a cloud), and the depth of the first two
      // comes apart (crisp, for tauF, where it is wanted: see below): bumps
      // shade the creases beside them softly. The others make tauCM, where
      // the first stage did not serve. (Read half a level coarser at each
      // step, a small heap had too little depth towards the light: the
      // smoothed field falls under the edge of the cloud where the field
      // itself does not, and a heap of 6 seen towards the sun was lit as
      // one of 3, through and through. With the fine noise in every step
      // too, the depth came out right, 6 to 7, but the shaded sides of
      // towers were mottled.) The levels of the reads shrink with the step
      // below 50 m (kl < 0), so that a nearer cloud is shaded as a far one
      // is, at a smaller size. The later steps are moved
      // aside by off, each a third of a turn from the one before: light
      // strays inside a cloud, and over the frames the shadows of other
      // clouds soften. The stray grows with the depth the light has come
      // through (STRAY_TAU): light that went far through a cloud comes from
      // a wide part of it.
      bool skyOn = !mapped && !under0, backOn = uStage > 0.5 && !fog && basal * smoothstep(2.0, 6.0, above) <= 0.999, wantF = tauF < 0.0 && !slab, wantCM = !mapped && !slab;
      float overMap = smoothstep(0.25, 0.45, uLight.y);
      // (By a hash of its own: by interleaved gradient noise the mean kept a diagonal hatch, as for offB above. And as
      // a vector chosen with offL below: added to the steps' place in a term of its own, with a factor of 0, the
      // compiler still summed the place otherwise, and the default picture moved by a few levels in a few pixels.)
      vec3 jit = uLight * (even * (hash(gl_FragCoord.yx + 9.37 * uPass + 3.3) - 0.5) * step);
      float tw = 0.0, sw = 0.0, dw = 0.03, sb = 0.0, db = 0.025, tauL = 0.0, crisp = 0.0;
      // (The depth away from the light strays by off turned at random: by
      // the same interleaved gradient noise as the point and the steps
      // towards the light, the mean over the frames kept a diagonal hatch.)
      float ab = 2.0 * PI * hash(gl_FragCoord.xy + 7.13 * uPass + 41.7);
      vec3 w = vec3(0.0), offL = off, offB = cos(ab) * off + sin(ab) * cross(uLight, off);
      float sl = 0.0, dl = step, kl = min(log2(step / 0.05), 0.0), reach = 27.8 * max(step, 0.015), moveAt = 5.1 * max(step, 0.015);
      int i0 = wantF ? 0 : 2, i1 = wantCM ? 10 : 2;
      // (To bounds the compiler cannot know, as the long marches: unrolled, the field's code stood 26 times here,
      // and every line added to it made the scene's programs that much longer to compile.)
      for (int n = 0; n < LONG_N(LIGHT_STEPS); n++) {
        int j = n < 10 ? n % 5 : n < 16 ? n - 10 : n - 16;
        vec3 x;
        float l, wt;
        bool fine, moved = false;
        if (n < 10) {
          if (!skyOn || (n >= 5 && behind)) continue;
          if (j == 0) {
            w = (n == 0 ? 1.0 : -1.0) * (h.x * eastL + h.y * northL) + sqrt(1.0 - u1) * upL;
            tw = 0.0;
            sw = 0.0;
            dw = 0.03;
          }
          if (j == 4) dw = 2.4 - sw;
          x = ps + w * (sw + 0.5 * dw);
          l = max(log2(0.5 * dw / TEXEL_KM), lod);
          fine = j < 2;
          wt = dw;
        } else if (n < 16) {
          if (!backOn || (j >= 3 && overMap == 1.0)) continue;
          x = ps - uLight * (sb + 0.5 * db) + offB * min(sb / 0.3, 1.0);
          l = max(log2(0.5 * db / TEXEL_KM), lod);
          fine = j < 3;
          wt = db * (j < 3 ? 1.0 : 1.0 - overMap);
        } else {
          if (sl >= reach || j >= i1) continue;
          moved = sl > moveAt;
          l = max(lod, kl - 1.0);
          x = ps + uLight * (sl + 0.5 * dl) + (moved ? offL * min(1.0 + tauL / STRAY_TAU, STRAY_MAX) : jit);
          fine = !moved;
          wt = dl;
        }
        float dt = n < 16 || j >= i0 ? cloudDensity(x, l, fine) * wt : 0.0;
        if (n < 10) {
          tw += dt;
          sw += dw;
          dw *= 3.0;
          if (j == 4) {
            float tk = skyThrough(tw);
            sky += tk;
            skyLean += exp(-tw) * dot(w, sunSide);
          }
        } else if (n < 16) {
          tauB += dt;
          if (j < 3) tauBn += dt;
          sb += db;
          db *= 2.0;
        } else {
          if (j < 2) crisp += dt; else tauL += dt;
          if (j >= 2 && sl + dl <= CREASE_KM) tauNn += dt;
          if (moved) offL = -0.5 * offL + 0.866 * cross(uLight, offL);
          sl += dl;
          dl *= 1.6;
        }
      }
      if (skyOn) {
        if (!behind) {
          sky *= 0.5;
          skyLean *= 0.5;
        }
      }
      if (backOn && overMap > 0.0) tauB += overMap * max(cloudShadow(ps + eye() + off - 1.575 * uLight) - cloudShadow(ps + eye() + off - 0.175 * uLight), 0.0);
      if (!mapped) {
        if (slab) {
          tauCM = above / max(sunUp, 0.05);
        } else {
          // Beyond the light's own steps (some 0.65 to 2.15 km), the map of
          // the clouds' shadow: the other heaps towards the light, out to
          // tens of km, so that with the sun low they shade one another.
          // It holds the depth along the line of light through this place
          // from a height upwards, so read where the steps ended. With the
          // light low it is read one step of the map's heights (275 m)
          // farther up the line of light, up to 14 km on with the sun on the
          // horizon: there it lies between the map's next two heights above
          // the place, both of which cross the line ahead of the place, so
          // neither takes in the cloud itself behind it. The way to there is
          // marched here, in 8 steps at about the map's own level. (Read at
          // the place between its two heights, the one below took in the
          // cloud behind the place, and drew a band across the lit walls of
          // towers for each height of the map. Read at the next height above
          // the place alone, with the way to it marched, the way went from a
          // few metres to 14 km as the place rose through a height of the
          // map: a heap lit by a light on the horizon was cut at that height,
          // lit red over it and grey under it along a straight edge.)
          // (From the reach, 27.8 first steps on, where the steps ended at 43:
          // the stretch between was counted twice, by the steps and by the
          // way on, or with the sun over 27 degrees by the map, and the
          // shaded sides of towers and heaps under a low sun were 2 to 6 %
          // darker.)
          vec3 xe = ps + uLight * sl, xr = xe;
          float tauGap = 0.0;
          if (overMap < 1.0) {
            // (Between 15 and 27 degrees, by degrees towards the map read at
            // the place, as by day.)
            // (The level of the field from the whole step: from the way
            // shortened by degrees, near 27 degrees the field was read at its
            // finest, and the frame of the overcast view with the sun at 49
            // degrees took 13 % more on Direct3D 11, whose compiler seems to
            // run this branch for every place.)
            float step = (CT - CB) / float(SHADOW_N) / max(dot(uLight, normalize(xe + eye())), 0.02), L = (1.0 - overMap) * step;
            float lg = max(log2(0.04 * step / TEXEL_KM), lod);
            for (int n = 0; n < LONG_N(8); n++) tauGap += cloudDensity(xe + uLight * (L * (float(n) + 0.5) / 8.0), lg, false) * 0.125 * L;
            xr = xe + uLight * L;
          }
          tauCM = tauL + tauGap + cloudShadow(xr + eye());
          tauCM = mix(tauCM, above / max(sunUp, 0.05), slabbed);
        }
      }
      // At the point: the depth towards the light over its first two
      // steps, with the fine noise (tauF: the crisp shadows of the small
      // billows). Where a pixel is wider than 10 m (beyond some 12 km at
      // 1440p), from the first stage too: its billows are many pixels wide
      // there. (Worked out in the second stage everywhere, it cost 0.5 ms of
      // the frame in cruise.)
      if (tauF < 0.0) tauF = (slab ? 0.0 : crisp) * (1.0 - slabbed);
      // The depth towards the light over the light's own steps past the
      // first two, without the map of the clouds' shadow (tauN: the crease
      // below).
      if (!mapped) {
        tauN = tauL * (1.0 - slabbed);
        tauNn *= 1.0 - slabbed;
      }
      if (uStage == 0.0) {
        // The first stage keeps these, and its ray ends here.
        mapA = vec4(tIn, tauCM, above, sky);
        mapB = vec4(skyLean, tauF, tauN, tauNn);
        return;
      }
      // How deep the point lies under the cloud's surface (P: 0 there, 1 at
      // DARK_KM of dense cloud, as the view's optical depth to it says): the
      // light scattered many times builds up over the first tens of metres,
      // as the Monte Carlo shows. So a thin billow, a shred or a rim, which
      // the eye sees through before it gets deep, is darker than a deep one.
      // (From the field smoothed over 70 m, it came out in blotches: 0 or 1
      // over whole billows.)
      float P = clamp(tauAt / (SIGMA * DARK_KM), 0.0, 1.0);
      P = P * P * (3.0 - 2.0 * P);
      float mu = dot(d, uLight);
      // Light scattered once keeps the forward peak of the droplets. With
      // the sun on the horizon, the thin fringes towards it glowed like
      // red-hot wire against clouds near black; in photographs at sunset
      // the rims are pink or gold and faint. Their forward peak is halved
      // then. (Here, not before the march: held through it, they slowed it.)
      float p0 = mix(0.8, 0.4, 1.0 - smoothstep(-0.02, 0.12, uLight.y)) * hg(mu, 0.8) + 0.2 * hg(mu, -0.25);
      float tauS = tauF + tauCM;
      one = p0 * exp(-tauS);
      // Light scattered many times, from the depths towards the light
      // (tauS, tauCM) and away from it (tauB) alone, no normals: a lobe of
      // the first few orders (Wrenninge et al. 2013), which fades slowly
      // with the depth towards the light and builds up with the cloud
      // behind the place; and light that went into the whole mass and comes
      // back out (the larger the mass behind the place, the more), less the
      // deeper the place lies from the light. So a big mass is brilliant on
      // its lit face and grey on its shaded one, and a small head is lit
      // through. It is less where less cloud surrounds the point (dark: a
      // rim, a billow that stands out). The constants come from a Monte
      // Carlo of spheres (see design.md).
      float dark = mix(DARK, 1.0, P), kb = MSD.y * tauB;
      float ms = MS1.x * hg(mu, MS1.y) * exp(-MS1.z * tauS) * (MS_UP + kb) / (1.0 + kb);
      float diffuse = MSD.x / (4.0 * PI) * dark * (MSD.z + kb) / (1.0 + MSD.y * tauCM + kb);
      // In a crease on the lit side, between heads that shade it, less of
      // that light. The spheres of the Monte Carlo have no creases: there,
      // a place with much cloud behind it and some depth towards the light
      // lies near the edge of the lit face, where light goes in beside it.
      // In a crease the heads beside it take that light, and photographs
      // show creases 0.6 to 0.8 as bright as the heads round them (0.85 to
      // 0.9 only with the sun behind the eye, where the creases are lit). So
      // the light scattered many times is less by up to CREASE.x as the
      // depth towards the light over the light's own steps (tauLoc, without
      // the map of the clouds' shadow: its heights lie hundreds of metres
      // apart, and with the sun low it drew bands across towers) grows past
      // CREASE.y; only where the place lies on the side of its mass that the
      // light falls on (much more cloud behind it than towards the light,
      // tauB against tauLoc): the shaded side keeps its light.
      // Both depths are read near the place (CREASE_KM): a crease is shaded
      // by the heads beside it. (Over the light's own steps and tauB out to
      // 1.5 km, with the sun high every wall had the deck and the tower
      // under it behind and the tower's top towards the light, and was
      // darkened as a crease: grey walls under white ledges, like snow on
      // rocks.)
      // (With the sun behind the eye the eye sees what the sun sees, and the
      // depth over the first steps, tauF, finds only the shadows of small
      // heads just beside the place: on the lit walls of towers they were
      // grey blotches. Photographs show creases nearly as bright as the
      // heads then.)
      float tauLoc = tauF * smoothstep(-0.95, -0.6, mu) + tauNn;
      float crease = 1.0 - CREASE.x * smoothstep(CREASE.z, CREASE.w, tauBn / (tauBn + tauLoc + 1e-3)) * (1.0 - exp(-tauLoc / CREASE.y));
      ms *= crease;
      diffuse *= crease;
      // On a heap, less in the seams between its heads and more on their crowns (CAV), by the heads' heights at the
      // march's last read in the cloud (cavE; 0 where no heap is), some metres from the place. (The depth towards the
      // light cannot tell a crown from a seam on a mass 2 km thick: a tall heap was lit evenly, a waxen mass. Read
      // again at the place itself, the same picture, a field's read more per pixel.)
      if (cavE != 0.0) {
        float cavK = mix(CAV.x, 1.0, smoothstep(-1.0, 1.0, cavE)) / CAV_MEAN;
        ms *= cavK;
        diffuse *= cavK;
      }
      // The level of the sun's light scattered many times, where the cloud
      // has depth overhead, goes by the layer's form alone (formSheet: 1 up
      // to a form of 0.5, 0 from 0.7, the range over which basal fades),
      // which changes over kilometres and with the slider: where the layer
      // is a sheet, the slab's level (throughDeck) for the light marched at
      // a base as for the deck's light; among heaps, the marched level for
      // both, as before. So the two lights agree on both sides of a base's
      // outline (within 1.3 times by day). (basal, by the base's field,
      // changes over a few hundred metres: with the deck's light at the
      // slab's level and the marched light beside it at its own, two to
      // three times apart at the same depth, its contours drew pale ovals
      // and arcs on the bases under a layer of cloud 0.7 by day: issue
      // #197.)
      // The slab's level is that of the light leaving its base downwards,
      // so only for a place seen from below (the view's cosine to the up
      // from 0 to 0.25, as the slab's own view factor counts it), and only
      // in the lower part of the column over the sea (above over all of it,
      // from 0.4 to 0.7), where a base is: both change over hundreds of
      // metres or more, not as the base's field. (Seen from above or from
      // the side, the lower walls and rims of a sheet took it too: by day
      // pale flat patches along the gaps' edges, at a low sun darker
      // specks. Without the column's part, the hollows between the heads of
      // an overcast seen from above, under 2 to 6 of depth, took the slab's
      // light from below: the deck from 11 km turned blue between its
      // heads, a field of dark specks.)
      float formSheet = fog ? 1.0 : 1.0 - smoothstep(0.5, 0.7, formAt);
      float slabLevel = fog ? 0.0 : formSheet * smoothstep(2.0, 6.0, above) * smoothstep(0.0, 0.25, dot(d, upL));
      // Seen from below, a cloud under more of itself shows the light that
      // came down through it, the sun's and the sky's, spread out
      // (throughDeck): a slab of optical depth above lets through 1 / (1 +
      // COLUMN above) of what falls on it. So a base follows the depth over
      // each place: dark under thick cells and rolls, light under thin
      // gaps. Inside a cloud (the eye in it), the light there is that of
      // two streams in a slab, one down and one back up: from about all of
      // it near the top to 1 / (1 + COLUMN above) at the base, as the depth
      // under the place (under) is to the whole. (It was lit as a surface,
      // and the fog was a dark, flat grey.)
      // (One read of the column at the base serves both. UNSEEN: the
      // branch changes nothing where slabLevel is 0, and Direct3D's
      // compiler would run it at every light point.)
      float colUnder = 0.0;
      if (fog || slabLevel > UNSEEN(0.0)) {
        vec3 pa = ps + eye();
        colUnder = max(columnDepth(pa * (RG + CB) / length(pa)) - columnDepth(pa), 0.0);
      }
      if (fog) under = colUnder;
      slabLevel *= smoothstep(0.4, 0.7, above / max(colUnder + above, 1e-3));
      float mu0 = clamp(sunUp, 0.0, 1.0), tDown = (1.0 + COLUMN * under) / (1.0 + COLUMN * (above + under));
      vec2 deck = fog ? throughDeck(mu0, tDown, dot(d, upL), COLUMN * under / (1.0 + COLUMN * under))
                      : throughDeck(mu0, tDown, max(dot(d, upL), 0.0), 0.0);
      float below = fog ? 1.0 : basal * smoothstep(2.0, 6.0, above);
      // From below, a deck shows its cells: thick middles darker, thin rims
      // lighter, by up to half (at a fifth, a base seen from just under it
      // was a smooth blur), some 600 m and 100 m across (Worley cells of the
      // noise, read at 3.5 and 10 times the tile's frequency: texels of 18
      // and 6 m, whose facets do not show). They are read in one level layer
      // of the noise: a base is nearly level, and where it crossed from one
      // layer to the next the bends of the GPU's filter drew long straight
      // lines. (Beyond a few km they fade: seen so far aslant, they made
      // streaks.)
      float cells = 1.0;
      if ((below > 0.0 || slabLevel > 0.0) && !fog) {
        vec3 qs = q.xyz + vec3(ps.x - p.x, heightAt(ps) - heightAt(p), ps.z - p.z) / BASE_KM;
        vec4 cn = textureLod(uNoise, vec3(qs.x * 3.5, 0.37, qs.z * 3.5), max(lod + 1.8, 0.0));
        float cell = 0.65 * cn.g * (2.0 - cn.g) + 0.35 * textureLod(uNoise, vec3(qs.x * 10.0, 0.61, qs.z * 10.0), max(lod + 3.3, 0.0)).g;
        // (An even sheet, the record's smooth, shows 0.3 of them: a ceiling faintly mottled.)
        cells = mix(1.0, clamp(exp(-5.5 * (cell - 0.66)), 0.5, 1.6), 1.0 - smoothstep(2.0, 6.0, tE));
        cells += 0.7 * uLow.w * (1.0 - cells);
      }
      // The marched light keeps its relief over the level of a march at the
      // slab's depth (dSlab: diffuse with the depth towards the light that
      // of a flat sheet, above / sunUp, as slabbed sets it). (below holds
      // formSheet already, through basal: the deck's light at the slab's
      // level goes with about its square between forms of 0.5 and 0.7.)
      float dSlab = MSD.x / (4.0 * PI) * dark * (MSD.z + kb) / (1.0 + MSD.y * above / max(sunUp, 0.05) + kb) * crease;
      many = ms + mix(diffuse * mix(1.0, cells * deck.x / dSlab, slabLevel), mix(diffuse, cells * deck.x, formSheet), below);
      // The sky's light, by how much of the sky the place sees; less where
      // less cloud surrounds the point, as the sun's light scattered many
      // times.
      float skyDark = mix(SKYV.z, 1.0, P);
      // The sky's light through a deck, seen from under it or from inside
      // it (fog: below is 1 there), is in the unit of the rest, the white
      // surface's light under the sky as drawn (main scales all of this by
      // it, unit): there it agrees with
      // the sky's light marched in the heaps beside it within a quarter, at
      // every depth and height of the sun. (It kept the unit it was set in,
      // 2 cloudSky, some twice as bright: where a deck's base met the
      // heaps', the two lights drew pale ovals and arcs, most with the sun
      // low.) The moon's, the night sky's and the middle clouds' light on a
      // deck go through this share too (main: sAmb), and changed with it.
      amb = mix(SKYV.x * sky * skyDark, cells * deck.y, below);
      // With the sun low, the sky's light comes more from the sun's side
      // (the glow) than from the other: what sees the sky on that side gets
      // more of it, warm, and what sees it on the other side less, the blue
      // of the sky above (main, with the lean of the mean light: msLean).
      // Not through a deck (that light has forgotten where it came from),
      // and not by day, where the sky's light was set against photographs
      // with the mean light alone. (3 pi / 4: a wall towards the sun's side
      // gets as much as it did by its normal.)
      float low = 1.0 - smoothstep(0.05, 0.35, uLight.y);
      lean = (1.0 - below) * low * SKYV.x * skyDark * 2.356 * skyLean;
      // The samples that waited for this point take its light.
      sOne += pend * one;
      sMany += pend * many;
      sAmb += pend * amb;
      sLean += pend * lean;
      pend = 0.0;
      waiting = false;
    }
    fPrev = f;
    came = next;
    t += next;
    i++;
  }
  if (Tc < 0.01) Tc = 0.0;
  if (wsum > 0.0) tBar = tsum / wsum;
  // (Only the first stage, which returns above, keeps a light. -2: its
  // march ran out of steps before the end of the ray, so it did not see
  // that the rest is clear: see Q_GAP.)
  mapA = vec4(Q_GAP == 1 && t < tb ? -2.0 : -1.0);
  mapB = vec4(0.0);
}

// ---------- Sea ----------
// Light scattered back out of clear ocean water, per unit of light going
// in (as a matt surface would), for the twelve wavelengths: blue, and hardly
// any red. (Within what open-ocean water with 0.03 to 0.1 mg of chlorophyll
// per m3 sends back: the reflectance just below the surface of Morel and
// Maritorena, 2001, times 0.529 pi / Q above it, Q 3.5 to 4.5.)
const vec4 SEA[3] = vec4[3](
  vec4(0.026, 0.028, 0.026, 0.019), vec4(0.012, 0.0070, 0.0038, 0.0017), vec4(0.0006, 0.0004, 0.0003, 0.0002));

// The sky as the sea sees it, towards dir: a short march, enough for a
// reflection.
void skyAt(vec3 p0, vec3 dir, float betaM, float extM, out vec4 S[3]) {
  const int NS = Q_SKY_NS;
  S[0] = vec4(0.0); S[1] = vec4(0.0); S[2] = vec4(0.0);
#if Q_AIR_LUT && !defined(SKY_LIGHT)
  // (From the table's slices round LUT_SEA: the sky as the sea sees it,
  // read between them by the height of the light over that place of the
  // sea. Not for the sky's light on the clouds, drawn now and then from
  // their heights.
  // The sharp lobe's phase as the pixel's: with the table's alone, the
  // sun's glow spread wide, and mirrored in the glitter it filled the
  // clouds' shadows on the sea.)
  vec3 odS;
  vec3 up = normalize(p0);
  float dl = asin(clamp(dot(uLutLight, up), -1.0, 1.0)) - asin(clamp(uLutLight.y, -1.0, 1.0));
  airSlice(lutUV(dir, up, LUT_SEA_ALT), LUT_SEA + clamp(dl / lutSeaSpan(), -2.0, 2.0), 1.0, false, vec2(sharpLobe(dot(dir, uSun)), sharpLobe(dot(dir, uMoon))), S, odS);
#else
  float tmax = raySphere(p0, dir, RT).y;
  vec3 phaseSun = phases(dot(dir, uSun));
  vec3 phaseMoon = phases(dot(dir, uMoon));
  vec3 od = vec3(0.0);
  vec4 Tv[3];
  float prev = 0.0;
  for (int i = 0; i < LONG_N(NS); i++) {
    float f = (float(i) + 1.0) / float(NS);
    float t1 = tmax * f * f;
    float dt = t1 - prev;
    vec3 p = p0 + dir * (prev + 0.5 * dt);
    prev = t1;
    float r = length(p);
    float h = max(r - RG, 0.0);
    vec4 dens = densities(h) * vec4(dt, dt, dt, 1.0);
    od += 0.5 * dens.xyz;
    float scM = betaM * dens.y;
    for (int k = 0; k < 3; k++) {
      Tv[k] = exp(-(uBR[k] * od.x + extM * uMA[k] * od.y + uBO[k] * od.z));
    }
    if (uSunI > 0.0) addLight(p, r, h, od, dens, scM, extM, uSun, uSunI, 1.0, 1.0, phaseSun, dir, Tv, S);
    if (uMoonI > 0.0 && skyMoon) addLight(p, r, h, od, dens, scM, extM, uMoon, uMoonI, 1.0, 1.0, phaseMoon, dir, Tv, S);
    od += 0.5 * dens.xyz;
  }
#endif
}

// How much of a rough sea hides behind its own waves, seen from a direction
// with cosine c to the vertical (Smith's term for Gaussian slopes, in the
// rational form of Walter et al., 2007).
float waveShade(float c, float s2) {
  float a = c / sqrt(s2 * max(1.0 - c * c, 1e-6));
  return a < 1.6 ? (1.0 - 1.259 * a + 0.396 * a * a) / (3.535 * a + 2.181 * a * a) : 0.0;
}

// The reflectance of water (index 1.34) for light that is not polarised, by
// Fresnel's formulas, over Schlick's form of it (0.02 + 0.98 (1 - c)^5), at
// the cosine c of the angle to the face's normal: Schlick's form is too low
// from 30 to 65 degrees (0.0221 against 0.0288 at 45 degrees), and a little
// too high beyond 67.
float waterOverSchlick(float c) {
  float g = sqrt(0.7956 + c * c), a = (g - c) / (g + c), b = (c * (g + c) - 1.0) / (c * (g - c) + 1.0);
  return 0.5 * a * a * (1.0 + b * b) / (0.02 + 0.98 * pow(1.0 - c, 5.0));
}

// Maps of the waves, repeating (drawn at start). Layer 0: R, G: the slope
// of a wind sea along x and z, in units of its rms; B: the slope squared;
// A: streaks. Layer 1: fields of roughness and foam (see the waves shader).
uniform sampler2DArray uWaves;
const vec2 WIND = vec2(0.8944, 0.4472);              // the wind blows this way (x, z)
// Swell from far storms: plane waves with a whole number of crests (x, z)
// in WEATHER_KM, and the amplitude of their slope along x and z. Two
// trains, each spread over its wavelengths and directions, so that the
// crests break into groups (a few crests long and wide) instead of
// running on as parallel lines: twenty waves of about 260 m within some
// 20 degrees, and eight of about 150 m from elsewhere, weaker (rms slopes
// 0.010 and 0.004), each of an amplitude drawn at random.
const int SWELLS = 28;
const vec4 SWELL[SWELLS] = vec4[SWELLS](
  vec4(-747.0, 418.0, -0.0038, 0.0021), vec4(-678.0, 631.0, -0.0025, 0.0023),
  vec4(-721.0, 75.0, -0.0050, 0.0005), vec4(-1023.0, 330.0, -0.0011, 0.0004),
  vec4(-744.0, -228.0, -0.0038, -0.0012), vec4(-729.0, 206.0, -0.0026, 0.0007),
  vec4(-1067.0, 218.0, -0.0015, 0.0003), vec4(-1018.0, 43.0, -0.0023, 0.0001),
  vec4(-834.0, -221.0, -0.0030, -0.0008), vec4(-1094.0, 173.0, -0.0035, 0.0006),
  vec4(-891.0, -145.0, -0.0038, -0.0006), vec4(-727.0, 665.0, -0.0007, 0.0007),
  vec4(-932.0, 88.0, -0.0027, 0.0003), vec4(-918.0, 414.0, -0.0026, 0.0012),
  vec4(-893.0, 137.0, -0.0010, 0.0001), vec4(-1080.0, 294.0, -0.0021, 0.0006),
  vec4(-984.0, -5.0, -0.0014, -0.0000), vec4(-770.0, 187.0, -0.0034, 0.0008),
  vec4(-962.0, 158.0, -0.0037, 0.0006), vec4(-961.0, -160.0, -0.0048, -0.0008),
  vec4(-660.0, -1989.0, -0.0006, -0.0018), vec4(484.0, -1363.0, 0.0010, -0.0029),
  vec4(441.0, -1614.0, 0.0006, -0.0021), vec4(-1472.0, -642.0, -0.0026, -0.0012),
  vec4(-1224.0, -1456.0, -0.0007, -0.0009), vec4(-1106.0, -1134.0, -0.0004, -0.0004),
  vec4(-1616.0, -429.0, -0.0017, -0.0004), vec4(-706.0, -1636.0, -0.0005, -0.0012));

// The glitter at night as the eye sees it: separate sparkles, not their
// mean. The sea is cut into facets of FACET km, each with its own slope
// drawn from the slopes the glitter leaves to the ripples (variance s2r);
// a facet sparkles where its slope is within FACET_TOL (of that variance)
// of the one that mirrors the light to the eye (zh), as a spot of SPOT
// facets at a place of its own in the facet. Divided by the mean of that
// over all facets, so that the glitter keeps its light. The spot is read
// over the pixel's footprint (fa, fc; as the foam's breakers), so that it
// shows as a point however far. Where the footprint is wider than a facet,
// the facets are taken four at a time, level by level, as one that
// sparkles four times as often; where it holds more than a few sparkles,
// they are counted (sparkleCount). The facets stay put on the sea: a still
// holds still; in flight zh moves and they twinkle.
const float FACET = 0.0005;
const float GRAIN_FEW = 0.5, GRAIN_CELL = 1.0;       // see footprintTilt
// The variance of the slopes of a sea under a wind of u m/s (Cox and Munk, 1954).
float coxMunk(float u) { return 0.003 + 0.00512 * u; }
// The old sea: under 6 m/s the lengths of the waves follow a wind whose
// square is OLD_SEA (1 - U^2 / 36)^2 more than the wind's, in (m/s)^2 (see
// addSea). SHARP: the wave map is read at this share of the footprint's
// size, where a trilinear read keeps what the mean over the footprint
// keeps (at the footprint's own size it keeps what a box 1.6 times as wide
// would: 0.39 of a band's variance for 6 texels, against 0.66). LIFT: the
// level sea's mirrored direction is lifted by this much of the vertical
// (rough water mirrors a higher part of the sky; see addSea).
const float OLD_SEA = 18.0, SHARP = 0.62, LIFT = 0.3;
const float FACET_TOL = 0.02;
const float SPOT = 0.1;
float sparkleAt(float size, float tol, vec2 x, vec2 zh, float s2r, vec2 fa, vec2 fc, int one) {
  float tau2 = tol * s2r;
  float mean = tau2 / (s2r + tau2) * exp(-dot(zh, zh) / (s2r + tau2));
  float n = round(WEATHER_KM / size);                // facets to the map's side (a power of 2 times 1000)
  vec2 g = x / size, g0 = floor(g);
  vec2 ha = 0.5 * fa / size, hc = 0.5 * fc / size;
  vec3 cov = vec3(ha.x * ha.x + hc.x * hc.x, ha.x * ha.y + hc.x * hc.y, ha.y * ha.y + hc.y * hc.y) + vec3(SPOT * SPOT, 0.0, SPOT * SPOT);
  float det = cov.x * cov.z - cov.y * cov.y;
  float sum = 0.0;
  for (int j = -1; j <= one; j++) {
    for (int i = -1; i <= one; i++) {
      vec2 c = mod(g0 + vec2(i, j), n);
      vec2 lo = mod(c, 1000.0), hi = floor(c / 1000.0);
      vec3 h = vec3(lo, hi.x * 512.0 + hi.y + size * 7919.0);
      float u1 = hash3(h + 0.37), u2 = hash3(h + 0.71);
      vec2 sf = sqrt(-s2r * log(max(u1, 1e-7))) * vec2(cos(2.0 * PI * u2), sin(2.0 * PI * u2));
      float w = exp(-dot(zh - sf, zh - sf) / tau2);
      if (w > 1e-3) {
        vec2 e = g0 + vec2(i, j) + vec2(hash3(h + 0.13), hash3(h + 0.53)) - g;
        sum += w * exp(-0.5 * (cov.z * e.x * e.x - 2.0 * cov.y * e.x * e.y + cov.x * e.y * e.y) / det) / (2.0 * PI * sqrt(det));
      }
    }
  }
  return sum / max(mean, 1e-6);
}
// Many sparkles to a pixel: their count. A cell of the sea of the given
// size holds lam of them on average (p of its facets); its light over the
// mean is drawn as a lognormal of variance GRAIN / lam, from a hash of the
// cell, and read as value noise (bilinear between cells) at GRAIN_N points
// along the footprint. The mean stays 1 at every size; the grain gets finer
// and fainter as the count grows with distance, and holds still on the sea.
const float GRAIN = 4.0;
const int GRAIN_N = 6;
float sparkleCell(vec2 c, float n, float size) {
  c = mod(c, n);
  vec2 lo = mod(c, 1000.0), hi = floor(c / 1000.0);
  vec3 h = vec3(lo, hi.x * 512.0 + hi.y + size * 7919.0);
  return sqrt(-2.0 * log(max(hash3(h + 0.29), 1e-7))) * cos(2.0 * PI * hash3(h + 0.83));
}
float sparkleCount(float size, float p, vec2 x, vec2 fa, int one) {
  float lam = p * (size / FACET) * (size / FACET);
  float v = min(log(1.0 + GRAIN / max(lam, 1e-6)), 2.5), s = sqrt(v);
  float n = round(WEATHER_KM / size);
  float sum = 0.0;
  for (int i = 0; i < GRAIN_N * one; i++) {
    vec2 g = (x + fa * ((float(i) + 0.5) / float(GRAIN_N) - 0.5)) / size - 0.5;
    vec2 g0 = floor(g), f = g - g0;
    vec4 e = exp(s * vec4(sparkleCell(g0, n, size), sparkleCell(g0 + vec2(1.0, 0.0), n, size),
                          sparkleCell(g0 + vec2(0.0, 1.0), n, size), sparkleCell(g0 + 1.0, n, size)) - 0.5 * v);
    sum += mix(mix(e.x, e.y, f.x), mix(e.z, e.w, f.x), f.y);
  }
  return sum / float(GRAIN_N);
}
float sparkle(vec2 x, vec2 zh, float s2r, vec2 fa, vec2 fc) {
  // p: the share of facets that sparkle here. Where the footprint holds
  // few sparkles (counted at the middle of the path, zh = 0), they are
  // drawn one by one; from 1 to 8 they hand over to their count.
  float tau2 = FACET_TOL * s2r;
  float p = tau2 / (s2r + tau2) * exp(-dot(zh, zh) / (s2r + tau2));
  float across = length(fc), along = length(fa);
  float count = smoothstep(0.0, 3.0, log2(along * across / (FACET * FACET) * FACET_TOL / (1.0 + FACET_TOL)));
  float s = 0.0, c = 0.0;
  // The loops below run to a bound the compiler cannot know (one is 1):
  // unrolled, they made the whole shader heavier for the GPU even by day,
  // when no sparkle is drawn (4.5 ms of 17 at 2560 x 1440, November 2026).
  int one = int(step(0.0, uNightEye));
  if (count < 1.0) {
    float level = max(log2(along / FACET), 0.0);
    float k = floor(level), f = level - k;
    float tol = FACET_TOL * exp2(2.0 * k);
    float many = smoothstep(2.0, 32.0, FACET_TOL * exp2(2.0 * level));   // so many facets: their mean
    s = many >= 1.0 ? 1.0 : mix(mix(sparkleAt(FACET * exp2(k), tol, x, zh, s2r, fa, fc, one),
                                    sparkleAt(FACET * exp2(k + 1.0), 4.0 * tol, x, zh, s2r, fa, fc, one), f), 1.0, many);
  }
  if (count > 0.0) {
    // Cells about as wide as the footprint, or a GRAIN_N-th of its length.
    float level = max(log2(max(across, along / float(GRAIN_N)) / FACET), 0.0);
    float k = floor(level), f = level - k;
    float a = sparkleCount(FACET * exp2(k), p, x, fa, one) - 1.0, b = sparkleCount(FACET * exp2(k + 1.0), p, x, fa, one) - 1.0;
    c = max(1.0 + ((1.0 - f) * a + f * b) / sqrt((1.0 - f) * (1.0 - f) + f * f), 0.0);
  }
  return mix(s, c, count);
}

// Foam (see addSea). The slope that breaks a crest is that of the middle
// band's longer waves (A of layer 1 of the wave map; given BODY of a
// band's variance), with CAP of the longest band's and of the shortest
// one's (CAP_VAR: the variance of the three, in units of one band's).
// FRESH, AGED: of the whitecaps' cover, the share that is breaking now, and
// the share that carries aged foam; aged foam is read WIDE of the middle
// band's tile wide, with LONG0 of the long band's slope. GROUP: the
// variance that a noise adds to the slope that breaks (the fresh foam's,
// the aged foam's), so that the foam does not repeat with the band's map:
// see addSea. FOAM: what thick
// fresh foam, the lace of aged foam and the plume of bubbles under it send
// back of the light (Whitlock et al., 1982: fresh foam some 0.5 to 0.6;
// their sum over the cover is about a quarter of it, near Koepke's 0.22,
// 1984). PLUME: the plume's colour, white light that has gone some 3 m
// through clear water (the absorption of Pope and Fry, 1997): pale
// blue-green.
const float BODY = 0.36, WIDE = 8.0 / 512.0, LONG0 = 0.3;
const vec2 CAP = vec2(0.25, 0.3), GROUP = vec2(0.5, 0.5);
const float CAP_VAR = BODY + 0.25 * 0.25 + 0.3 * 0.3 + 0.5;
const float FRESH = 0.3, AGED = 0.35;
const vec3 FOAM = vec3(0.5, 0.18, 0.08);
const vec4 PLUME[3] = vec4[3](
  vec4(0.98, 0.98, 0.97, 0.96), vec4(0.93, 0.88, 0.84, 0.76), vec4(0.48, 0.42, 0.33, 0.25));
// The share of a normal variable that lies over t standard deviations (in
// the logistic form of Page, 1977: within 1.4e-4), and the t that a share
// p lies over (that form, solved for t: a cubic with one root).
float tail(float t) { return 1.0 / (1.0 + exp(clamp(1.5976 * t * (1.0 + 0.04417 * t * t), -30.0, 30.0))); }
float tailAt(float p) {
  float r = 0.5 * log(1.0 / p - 1.0) / 0.035283;     // t^3 + t / 0.04417 = r
  return 5.494 * sinh(asinh(r / 41.46) / 3.0);
}

// The few waves in a footprint. A footprint far wider than a wave holds
// many of them and shows their mean: the slopes it averages away only widen
// the glitter (hidden, in addSea). A footprint about as wide as the waves
// holds a few, and shows those few: one pixel of a photograph is brighter,
// the next darker, down to its finest detail (in the glitter from aircraft
// and from orbit 6 to 20 % of contrast per octave at 1 to 4 px, where the
// mean alone gave the page 1 to 4 %: a blur). The glitter of n waves, each
// tilted by its own slope, differs from the mean of all as that of one
// tilt of a variance n times smaller (to first order). So of the variance
// that a footprint averages away, addSea draws the share of one wave among
// those it holds as a tilt of the whole footprint for the glitter, a
// random one for each place on the sea: two numbers of mean 0 and variance
// 1 for each cell of a grid GRAIN_CELL times as wide as the footprint is
// long (FACET km times a power of 2; read between the cells, and between
// that grid and the next for the widths between), from a hash of the cell.
// They stay put on the sea: a still holds still, and in flight the grain
// moves with the water.
vec2 tiltCell(vec2 c, float n, float k) {
  c -= n * floor((c + 0.5) / n);                     // the map repeats (by hand: see the GLSL rules on mod)
  uint h = ihash(uint(c.x) + ihash(uint(c.y) + ihash(uint(k) + 0x51ed27u)));
  // Each the sum of two bytes: a triangle, near enough to a Gaussian once eight cells are mixed.
  vec4 b = vec4(h & 255u, (h >> 8u) & 255u, (h >> 16u) & 255u, h >> 24u);
  return (vec2(b.x + b.y, b.z + b.w) - 255.0) / 104.51;
}
vec2 footprintTilt(vec2 x, float width) {
  // Up to cells of 2 km (FACET 2^12: beyond, a cell is no whole share of the map).
  float level = clamp(log2(width / FACET), 0.0, 12.0), k0 = floor(level), f = level - k0;
  vec2 sum = vec2(0.0);
  // The four cells around the place in each of the two grids, in one loop
  // whose bound the compiler cannot know: one copy of the cell for
  // Direct3D's compiler, not eight (some 230 instructions fewer).
  for (int i = 0; i < LONG_N(8); i++) {
    float up = float(i >> 2), k = k0 + up;
    float size = FACET * exp2(k), n = round(WEATHER_KM / size);
    vec2 g = x / size - 0.5, g0 = floor(g), fr = g - g0, o = vec2(i & 1, (i >> 1) & 1);
    vec2 w = mix(1.0 - fr, fr, o);                   // this cell's share
    vec2 v = fr * fr + (1.0 - fr) * (1.0 - fr);      // what the mixing takes of the variance
    sum += tiltCell(g0 + o, n, k) * (w.x * w.y / sqrt(v.x * v.y) * mix(1.0 - f, f, up));
  }
  return sum / sqrt((1.0 - f) * (1.0 - f) + f * f);
}

// The water's body: the sea's (SEA), or with ?land=1 the map's colour of the
// water where it has one (landAt), set before addSea.
#ifdef LAND
vec4 seaBody[3];
#define SEA_BODY(k) seaBody[k]
#else
#define SEA_BODY(k) SEA[k]
#endif

// The sea at pg, at distance t along d, behind air of depth od and under
// clouds of depth tau towards the light: the glitter of the sun on the
// waves, the mirrored sky, and the blue light from below.
// The slopes of the waves have the variance of Cox and Munk (1954). The
// waves long enough for the picture to show tilt the surface: swell, and
// three bands of the wind sea from the map. What a pixel's footprint
// averages away stays in the variance, so that the light of the glitter
// is the same from near and far.
// G: the glitter alone (for the meter).
void addSea(vec3 pg, vec3 d, float t, vec3 od, float betaM, float extM, float vis, float tau, vec2 down, inout vec4 L[3], inout vec4 G[3]) {
  vec3 n = normalize(pg);
  vec3 ps = pg + n * 0.001;
  float cv = max(dot(n, -d), 0.0);
  float pix = 2.0 * uTan / uRes.y * Q_FRAME;
  // Axes on the sea along the map's x and z, and the footprint of the pixel
  // on them: fa along the view (long when seen aslant), fc across.
  vec3 ex = normalize(vec3(1.0, 0.0, 0.0) - n * n.x), ez = cross(ex, n);
  vec2 x = pg.xz + uDrift;
  vec2 dh = vec2(dot(d, ex), dot(d, ez));
  float dl = length(dh);
  vec2 ua = dl > 1e-4 ? dh / dl : vec2(1.0, 0.0);
  float across = pix * t, along = across / max(cv, 0.02);
  vec2 fa = along * ua, fc = across * vec2(-ua.y, ua.x);

  // The wind varies: gusts and calms over kilometres (the weather map),
  // more so in light airs, and streaks within them. Within those, patches
  // of rougher and smoother water from some 50 m to 3 km (cat's paws,
  // gusts), stronger in light airs: from high up they mottle the glitter,
  // as in photographs, where before it was an even blur (layer 1, R, read
  // at two sizes). Rows along the wind (B: windrows, some 25 to 100 m
  // apart) where the water is a little smoother.
  float gust = textureLod(uWeather, x / WEATHER_KM, log2(max(along / (WEATHER_KM / 1024.0), 1.0))).b;
  float streak = textureGrad(uWaves, vec3(x * (40.0 / WEATHER_KM), 0.0), fa * (40.0 / WEATHER_KM), fc * (40.0 / WEATHER_KM)).a;
  const float RP1 = 32.0 / WEATHER_KM, RP2 = 192.0 / WEATHER_KM, RS = 24.0 / WEATHER_KM, RW = 128.0 / WEATHER_KM;
  float p1 = textureGrad(uWaves, vec3(x * RP1 + 0.21, 1.0), fa * RP1, fc * RP1).r;
  float p2 = textureGrad(uWaves, vec3(x * RP2 + 0.63, 1.0), fa * RP2, fc * RP2).r;
  vec2 sl = textureGrad(uWaves, vec3(x * RS + 0.47, 1.0), fa * RS, fc * RS).gb;
  float rows = textureGrad(uWaves, vec3(x * RW + 0.11, 1.0), fa * RW, fc * RW).b;
  float patches = 7.2 * (p1 - 0.5) + 3.6 * (p2 - 0.5);  // rms 1, mostly the larger
  float wind = uWind * exp(mix(1.2, 0.4, smoothstep(2.0, 9.0, uWind)) * (2.0 * gust - 1.0) + 0.3 * (streak - 0.5)
                         + mix(0.3, 0.12, smoothstep(2.0, 9.0, uWind)) * patches);
  float s2 = coxMunk(wind);
  // Slicks: films on the water damp the short waves, to the slopes of
  // Cox and Munk's slick sea (0.008 + 0.00156 U), in meandering lines some
  // 200 m wide where a smooth noise (G) crosses its mean; waves of over
  // 7 m/s break them up. Seen from far, a line is spread over the
  // footprint, with its share kept.
  float ns = 8.0 * (sl.x - 0.5);
  float gs = 3.0 * 2.0 * PI * RS;                      // the noise's slope per km, about
  float ws = 0.35, wf = sqrt(ws * ws + gs * gs * (0.25 * along * along + 0.25 * across * across));
  float slick = 0.6 * smoothstep(0.45, 0.65, p1) * ws / wf * (1.0 - smoothstep(0.0, wf, abs(ns))) * (1.0 - smoothstep(4.0, 8.0, wind));
  s2 = mix(s2, min(0.008 + 0.00156 * wind, s2), slick) * exp(0.07 * 8.0 * (rows - 0.5));

  // Wind waves. The longest are as long as a grown sea has them
  // (0.9 U^2 metres), ten to a tile of the map; each band reaches down to a
  // sixth of that, and holds the same variance (0.0075, from the constant
  // of Phillips), up to a fifth of the whole. slope: the tilt of the
  // footprint; hidden: the variance within it.
  float share = min(0.0075 / s2, 0.2) * s2;
  // The sea remembers the wind of the days before: in light airs its
  // waves are still those that a breeze of some 4 m/s left (the old sea),
  // and only from 6 m/s on are they the wind's own. w2: the square of the
  // wind that the lengths of the waves follow (the slopes stay those of
  // the wind that blows). Before, a sea at 2 m/s had no wave longer than
  // 3.8 m: from 0.3 km it was a flat gradient.
  float calm = 1.0 - min(uWind * uWind / 36.0, 1.0), w2 = uWind * uWind + OLD_SEA * calm * calm;
  float rep = max(round(WEATHER_KM / (0.0096 * w2)), 1.0) / WEATHER_KM;
  vec2 slope = vec2(0.0);
  float hidden = 0.0, rep1 = 6.0 * rep;
  // For the breakers (see the foam): x, the slope down the wind of the long
  // band and of the short one, weighed (CAP); y, what the footprint hides of
  // the breakers' slope: of those two, and of the middle band's longer
  // waves (BODY: it hides them once it has hidden the shorter ones: none
  // of them while it hides under 0.45 of the band, all from 0.9, measured
  // on the map); z, how far the middle band has faded into its mean; w, of
  // y, the share of the few waves in the footprint (as few). long0: the
  // long band's slope down the wind, and what the footprint hides of it.
  vec4 steep = vec4(0.0);
  vec2 long0 = vec2(0.0);
  // few: of what the footprint averages away, the share of one wave among
  // those it holds (footprintTilt): GRAIN_FEW of it while the footprint is
  // no longer and no wider than the longest waves of a band (the waves just
  // under its size are few, the shorter ones many), then less: as their
  // length over the footprint's, along the view and across it, each on its
  // own (a footprint seen aslant is long: it holds many waves one behind
  // the other, though it is narrower than one).
  float few = 0.0;
  // A footprint as wide as the waves averages them all (R, G 0.5, B 0.125).
  // The read still has some of the longest in it at 0.12 of the map: it
  // fades into that mean over the factor of three before, so that no edge
  // shows where the read stops. The fade is of R, G and B, and h is taken
  // after it: what slope loses, hidden gains.
  for (int i = 0; i < 3; i++) {
    float far = smoothstep(-1.585, 0.0, log2(along * rep / 0.12));
    vec4 w = vec4(0.5, 0.5, 0.125, 0.0);
    if (far < 1.0) w = mix(textureGrad(uWaves, vec3(x * rep + 0.37 * float(i), 0.0), fa * (SHARP * rep), fc * (SHARP * rep)), w, far);
    vec2 s = 8.0 * w.rg - 4.0;
    float h = max(8.0 * w.b - dot(s, s), 0.0);
    slope += s;
    hidden += h;
    float one = GRAIN_FEW * min(0.1 / (rep * along), 1.0) * min(0.1 / (rep * across), 1.0);   // the longest: a tenth of the tile
    few += h * one;
    float cap = i == 0 ? CAP.x : i == 2 ? CAP.y : 0.0, hc = i == 1 ? BODY * clamp((h - 0.45) / 0.45, 0.0, 1.0) : cap * cap * h;
    steep += vec4(-cap * dot(s, WIND), hc, i == 1 ? far : 0.0, hc * one);
    if (i == 0) long0 = vec2(-dot(s, WIND), h);
    rep *= 6.0;
  }
  slope *= sqrt(share);
  hidden *= share;
  few *= share;
  float micro = s2 - 3.0 * share;
  // Swell, smoothed over the footprint. Currents bend its crests: the map
  // of the streaks, read wide, shifts it by up to some 200 m.
  vec2 xs = (x + (textureLod(uWaves, vec3(x * (5.0 / WEATHER_KM), 0.0), 2.0).a - 0.5) * vec2(0.24, 0.32)) / WEATHER_KM;
  // (Of a swell, the share that tilts the footprint, as of a band above: the two trains' lengths, 0.26 and 0.15 km.)
  vec2 swellFew = GRAIN_FEW * min(vec2(0.26, 0.15) / along, 1.0) * min(vec2(0.26, 0.15) / across, 1.0);
  for (int i = 0; i < SWELLS; i++) {
    vec2 k = SWELL[i].xy * (2.0 * PI / WEATHER_KM);
    float keep = exp(-0.125 * (dot(k, fa) * dot(k, fa) + dot(k, fc) * dot(k, fc)));
    float var = 0.5 * dot(SWELL[i].zw, SWELL[i].zw);
    slope += SWELL[i].zw * (keep * cos(2.0 * PI * fract(dot(SWELL[i].xy, xs))));
    hidden += var * (1.0 - keep * keep);
    few += var * (1.0 - keep * keep) * (i < 20 ? swellFew.x : swellFew.y);
    micro -= var;
  }
  // What is left for the ripples no picture shows.
  float s2r = max(micro, 0.1 * s2) + hidden;
  // The few waves in the footprint tilt it for the glitter (tilt, and s2g:
  // what is left to spread the glitter's light). The glitter is the light
  // of the rare faces that mirror the sun: a small tilt changes their
  // number much, most at its edges. The mirrored sky is the light of all
  // the faces, whose slopes are spread far wider than the tilt: it keeps
  // its mean (slope and s2r, as before). With the tilt on the mirror too
  // (the first state of #163), the far sea from 0.3 km away from the sun
  // was a grain of bright dots that drowned the forms of the waves, twice
  // the contrast of photographs from low level (11, 9, 6 % per octave at 1
  // to 4 px against 5, 3, 2 %, which is what the waves drawn give), and up
  // to 2 levels lighter. Seen aslant, the tilt stays small against the
  // slope of the view (an rms of a third of cv along each axis: the eye
  // sees the faces turned towards it). The cells are as wide as the
  // footprint is long: seen aslant they are streaks along the horizon, a
  // pixel high, as the crests one behind the other are.
  few = min(few, 0.22 * cv * cv);
  vec2 grain = footprintTilt(x, GRAIN_CELL * along), tilt = sqrt(0.5 * few) * grain;
  float s2g = s2r - few;

  // Whitecaps: foam where the waves drawn break, and where they broke.
  // Fresh foam is white (FOAM.x of the light): where the slope of the
  // waves down the wind is over a threshold, on the steep front of a crest.
  // The slope is that of the middle band's longer waves (A of layer 1 of
  // the map, read where the band is read: without the band's shortest
  // waves, whose crests alone would break the foam into specks), with CAP
  // of the long band's and of the short one's (steep): waves of some metres
  // break, more of them on the front of a long wave, and the short ones
  // fray the edge. So a breaker is a ragged piece of the crest it lies on,
  // from a speck to some metres, and stands where the waves of the picture
  // stand. (The middle band's map repeats every ten of its longest waves,
  // and without more, a quarter of the breakers stood again one tile on:
  // so a noise of another tile counts as slope too, GROUP: it says which
  // of the crests break.) The threshold is the one that a share FRESH of Monahan and
  // O'Muircheartaigh's cover (1980: 2.95e-6 U^3.52) of a normal field
  // passes; a footprint that hides waves shows the share of it that is
  // over the threshold (from the mean and the variance hidden in it), and
  // far off that is the cover itself: one expression from a crest seen
  // sharp to the mean of the sea. A footprint that holds a few of the
  // waves it hides shows those few, as the glitter does (footprintTilt):
  // their share of the hidden variance moves the footprint's slope by a
  // number drawn for the place, so that foam too small to show stays
  // separate specks, some pixels white and most none, not a pale wash.
  // Aged foam lies where crests broke of late: the share of the water
  // around (the middle band read WIDE of its tile wide, 8 texels, and up
  // to 20 along the wind in a strong wind, a little down the wind: the
  // crest has run on; with LONG0 of the long band's slope) that is over a lower threshold, AGED of the cover on average
  // (dens). A patch has no sharp edge, and some lie where no crest breaks
  // now. Of it, a lace of thin foam (FOAM.y) as dense as that share: where
  // a noise (R of layer 1, in a frame along the wind, drawn out along it
  // the more the wind blows: marbled in a breeze, streaks at a gale) is
  // over the threshold that such a share passes; and under it the bubbles
  // the breaker left in the water, a smooth pale blue-green (FOAM.z times
  // PLUME). Before, a breaker was a white blob of
  // a size and place drawn by lot in a cell of a grid, the same comet
  // everywhere: a head with a combed trail up the wind.
  float white = min(2.95e-6 * pow(wind, 3.52), 1.0);
  vec2 foam = vec2(0.0);                             // white light, and the plume's
  if (white > 1e-6) {
    const float DOWN = 0.761;                        // of a band's slopes, the share down the wind
    // Which crests break: a noise counts as slope too (R of layer 1, 0.6
    // of the middle band's tile to a tile, so that the two do not repeat
    // together: some 6 to 46 m at 12 m/s), for the fresh foam and for the
    // aged (GROUP of a band's variance). gk: what the footprint keeps of it.
    float z = steep.x, some = 0.0, gk = 0.0, lim = sqrt(DOWN * CAP_VAR);
    if (steep.z < 1.0) {
      float rg = max(round(WEATHER_KM / (9.6e-4 * w2)), 1.0) / WEATHER_KM, gl = along * rg, gs = max(across * rg, gl / 8.0);
      gk = (1.0 - steep.z) * inversesqrt((1.0 + 453.0 * gl * gl) * (1.0 + 453.0 * gs * gs));
      some = (1.0 - steep.z) * 8.5 * (textureGrad(uWaves, vec3(x * rg + 0.19, 1.0), fa * rg, fc * rg).r - 0.5);
      z += sqrt(DOWN * GROUP.x) * some + sqrt(DOWN * BODY) * (1.0 - steep.z) * (8.0 * textureGrad(uWaves, vec3(x * rep1 + 0.37, 1.0), fa * (SHARP * rep1), fc * (SHARP * rep1)).a - 4.0);
    }
    float hid = steep.y + GROUP.x * (1.0 - gk);
    float fresh = tail((lim * tailAt(FRESH * white) - z - sqrt(DOWN * steep.w) * grain.y) / max(sqrt(DOWN * (hid - steep.w)), 0.08));
    vec4 wb = vec4(0.5, 0.5, 0.125, 0.0);
    if (steep.z < 1.0) {
      vec2 wx = vec2(-WIND.y, WIND.x), wa = vec2(WIDE * mix(1.0, 2.5, smoothstep(8.0, 18.0, wind)), WIDE);
      vec2 fu = vec2(dot(fa, WIND), dot(fc, WIND)) * rep1, fw = vec2(dot(fa, wx), dot(fc, wx)) * rep1;
      wb = mix(textureGrad(uWaves, vec3(x * rep1 + 0.37 + 0.4 * wa.x * WIND, 0.0), WIND * sqrt(wa.x * wa.x + dot(fu, fu)), wx * sqrt(wa.y * wa.y + dot(fw, fw))), wb, steep.z);
    }
    vec2 sb = 8.0 * wb.rg - 4.0;
    float dens = tail((sqrt(DOWN * (1.0 + LONG0 * LONG0 + GROUP.y)) * tailAt(AGED * white) - LONG0 * long0.x + dot(sb, WIND) - sqrt(DOWN * GROUP.y) * some)
                      / max(sqrt(DOWN * (LONG0 * LONG0 * long0.y + max(8.0 * wb.b - dot(sb, sb), 0.0) + GROUP.y * (1.0 - gk))), 0.08));
    float lace = dens;
    if (steep.z < 1.0 && dens > 1e-3) {
      // The noise in a frame along the wind (a whole number of tiles along
      // it and across it in the weather map: it repeats), some U^2 / 8 m
      // wide; keep: the share of its variance that the footprint keeps.
      float kc = max(round(WEATHER_KM / (2.7e-4 * w2)), 1.0), ka = max(round(kc / mix(1.0, 3.0, smoothstep(10.0, 20.0, uWind))), 1.0);
      vec2 ja = vec2(ka * (2.0 * fa.x + fa.y), kc * (2.0 * fa.y - fa.x)) / WEATHER_KM, jc = vec2(ka * (2.0 * fc.x + fc.y), kc * (2.0 * fc.y - fc.x)) / WEATHER_KM;
      float wl = max(length(ja), length(jc)), ws = max(min(length(ja), length(jc)), wl / 8.0);
      float keep = inversesqrt((1.0 + 453.0 * wl * wl) * (1.0 + 453.0 * ws * ws));
      float nl = textureGrad(uWaves, vec3(vec2(ka * (2.0 * x.x + x.y), kc * (2.0 * x.y - x.x)) / WEATHER_KM, 1.0), ja, jc).r;
      lace = tail((tailAt(clamp(dens, 1e-4, 0.9999)) - 8.5 * (nl - 0.5)) / max(sqrt(1.0 - keep), 0.15));
    }
    foam = vec2(FOAM.x * fresh + FOAM.y * lace * (1.0 - fresh), FOAM.z * dens * (1.0 - fresh));
  }

  vec4 T[3], lit[3];
  for (int k = 0; k < 3; k++) {
    T[k] = vis * exp(-(uBR[k] * od.x + extM * uMA[k] * od.y + uBO[k] * od.z));
    lit[k] = vec4(0.0);
  }
  // A cloud blocks the direct light, but lets diffuse light through (down:
  // the light's and the sky's, see main).
  float soft = down.x;
  float c = dot(n, uLight);
  if (uLightI > 0.0 && c > 0.0) {
    vec3 ol = depthToTop(ps, uLight);
    // Glitter: the share of the waves tilted so as to mirror the light to
    // the eye. That takes the slope zh; the ripples spread around the tilt
    // of the footprint.
    vec3 hv = normalize(uLight - d);
    float ch = max(dot(hv, n), 1e-3);
    vec2 zh = -vec2(dot(hv, ex), dot(hv, ez)) / ch - slope - tilt;
    float F = 0.02 + 0.98 * pow(1.0 - clamp(dot(hv, -d), 0.0, 1.0), 5.0);
    float glint = F * exp(-dot(zh, zh) / s2g)
                / (4.0 * PI * s2g * max(cv, 1e-3) * ch * ch * ch * ch)
                / (1.0 + waveShade(max(cv, 1e-3), s2) + waveShade(c, s2));
#if Q_SPARKLE
    if (uNightEye > 0.0) glint *= mix(1.0, sparkle(x, zh, s2g, fa, fc), uNightEye);
#endif
    float direct = exp(-tau);
    for (int k = 0; k < 3; k++) {
      lit[k] = uLightI * exp(-(uBR[k] * ol.x + extM * uMA[k] * ol.y + uBO[k] * ol.z));
      vec4 g = T[k] * lit[k] * direct * glint;
      G[k] += g;
      L[k] += g + T[k] * lit[k] * soft * c / PI * (SEA_BODY(k) + foam.x + foam.y * PLUME[k]);
    }
  }
  // The sky, mirrored by the tilted footprint. Rough water mirrors less at
  // grazing angles than flat water (the mean Fresnel factor of Bruneton et
  // al., 2010, from the spread of the slopes along the view: half the
  // variance), and mirrors a higher part of the sky.
  vec3 nr = normalize(n - slope.x * ex - slope.y * ez);
  float sigma = sqrt(0.5 * s2r);
  // (The factor is fitted to Schlick's form of the reflectance, which is a
  // fifth too low about 45 degrees: times Fresnel's own over it, where that
  // is over 1.)
  float cm = max(dot(nr, -d), 0.0);
  float Fm = (0.02 + 0.98 * pow(1.0 - cm, 5.0 * exp(-2.69 * sigma)) / (1.0 + 22.7 * pow(sigma, 1.5))) * max(waterOverSchlick(cm), 1.0);
  // (The lift is the level sea's: the slope of the footprint then turns the
  // mirrored direction by its whole angle. Lifted after the turn, as
  // before, a slope moved the mirrored sky by two thirds of its turn at 45
  // degrees down. The sea's mean light stays as it was. A lift that falls
  // off with the view's slant, as the faces that the eye sees give it
  // (the slopes' variance over the cosine of the view), mirrors a lower and
  // lighter sky from 10 to 40 degrees down, as a model of a real sea asks
  // (see the document), but the sea was then 5 to 28 % lighter from 0.3
  // and 1 km, most at dusk: not taken.)
  vec3 lvl = reflect(d, n);
  lvl += max(0.02 - dot(lvl, n), 0.0) * n;           // never into the sea
  vec3 up = normalize(lvl + LIFT * n) + reflect(d, nr) - reflect(d, n);
  up = normalize(up + max(0.02 - dot(up, n), 0.0) * n);
  vec4 S[3], msS[3], msM[3];
  skyAt(ps, up, betaM, extM, S);
  multiScatter(0.0, dot(n, uSun), msS);
  multiScatter(0.0, dot(n, uMoon), msM);
  // Clouds in the mirror. The waves too small to show (s2r) spread what the
  // sea mirrors over some ten to twenty degrees each way, so it shows the
  // mean light of a wide patch of the clouds, more of it the more the view
  // grazes, never their single cells. (Mirrored along one direction, the
  // cells of a deck came out as sharp dark ovals on a pale sheet: wet sand,
  // not a sea.) Four directions stand for the spread (the slopes at plus or
  // minus sigma along two axes, turned anew each frame, so that the mean
  // over the frames covers it), each weighed by how much of its facets the
  // eye sees (more of those tilted towards it: the mirror shows a higher
  // part of the sky). Each reads the cloud straight up through the shell
  // where it meets the clouds' middle (four reads), smoothed over the patch
  // it stands for: what is left of the sky behind it (seen), and the light
  // of the base there as clouds draws it (throughDeck, from the depth
  // overhead), seen aslant.
  vec4 mir[3];
  float seen = 1.0;
  for (int k = 0; k < 3; k++) mir[k] = 0.75 * (uSunI * msS[k] + uMoonI * msM[k]) + 0.035 * soft * c * lit[k];
//[ middle clouds
  // (With middle clouds alone too: the same four directions, and no read of the low clouds.)
  if (uCloud > 0.0 || uMid.x > 0.0) {
//| without
  if (uCloud > 0.0) {
//]
    float wsum = 0.0;
    vec2 e1 = sigma * ua, e2 = vec2(-e1.y, e1.x);
    mir[0] = vec4(0.0); mir[1] = vec4(0.0); mir[2] = vec4(0.0);
    float wSky = 0.0;
#if Q_MIRROR == 1
    // One of the four directions, drawn by its weight, new for each pixel
    // and frame: the mean over the frames is the same.
    vec4 ws4;
    for (int j = 0; j < 4; j++) {
      vec2 o = slope + (j < 2 ? e1 : -e1) + ((j & 1) == 0 ? e2 : -e2);
      ws4[j] = max(dot(normalize(n - o.x * ex - o.y * ez), -d), 0.0);
    }
    float pick = ign(gl_FragCoord.xy + 4.27 * uPass + 37.0) * (ws4.x + ws4.y + ws4.z + ws4.w);
    int one = pick < ws4.x ? 0 : pick < ws4.x + ws4.y ? 1 : pick < ws4.x + ws4.y + ws4.z ? 2 : 3;
    for (int j = one; j <= one; j++) {
#else
    for (int j = 0; j < 4; j++) {
#endif
      vec2 o = slope + (j < 2 ? e1 : -e1) + ((j & 1) == 0 ? e2 : -e2);
      vec3 nk = normalize(n - o.x * ex - o.y * ez);
      float wk = max(dot(nk, -d), 0.0);
      vec3 uk = reflect(d, nk);
      uk = normalize(uk + max(0.03 - dot(uk, n), 0.0) * n);
      float ck = dot(uk, n), dist = (CB + 0.5) / ck;
      // The patch on the clouds that this direction stands for: the spread
      // of a quarter of the slopes (some 2 sigma of angle) at that distance
      // and slant. The field is smoothed over it, but its edge is not made
      // as wide (that is for a pixel's footprint across an outline): read
      // so, a deck far off let nearly all the light through, and the sea
      // towards the horizon mirrored a white sky.
      float lodk = log2(max(2.0 * sigma * dist / ck, 0.06) / TEXEL_KM);
      vec3 xk = ps - eye() + uk * dist;
      float tv = 0.0;
//[ middle clouds
      for (int i = 0; i < LONG_N(uCloud > 0.0 ? 4 : 0); i++) {
//| without
      for (int i = 0; i < LONG_N(4); i++) {
//]
        vec2 h = i == 0 ? vec2(-0.275, 0.25) : i == 1 ? vec2(0.0, 0.3) : i == 2 ? vec2(0.375, 0.45) : vec2(1.3, 1.4);
        float y, bump, body, edge;
        float f = cloudField(xk + n * h.x, lodk, false, y, bump, body, edge);
        if (f > 0.0) tv += cloudExtinction(f, min(lodk, 2.0), y, body, edge) * h.y;
      }
      vec2 deck = throughDeck(max(c, 0.0), 1.0 / (1.0 + COLUMN * tv), ck, 0.0);
      float sk = exp(-tv / ck);
//[ middle clouds
      // (Behind the low clouds, the middle clouds: their base over what is left of the sky; and they dim the low bases,
      // which they light as a sky, with half of what they scatter on downwards, as the scene does (midDown). Without it,
      // the low bases in the mirror were lit by the clear sky's blue light alone: dark blue streaks on a pale grey sea.
      // They stay darker than the layer's base there, as the low bases are.)
      // (Their base through the air under them, aslant: what the air takes of it, the air's own light gives back, lit
      // through the layer. Half the air's molecules lie under the layer, and nearly all its haze.)
      vec3 mb, ola = depthToTop(ps, up) * (dot(up, n) / ck);
      float sm = midMirror(ps, uk, ck, c, mb);
      for (int k = 0; k < 3; k++) {
        vec4 sky2 = 2.0 * (uSunI * msS[k] + uMoonI * msM[k]), ta = exp(-(0.5 * uBR[k] * ola.x + extM * uMA[k] * ola.y));
        vec4 base = mb.z * deck.x * lit[k] + deck.y * 0.5 * mb.x * lit[k];
        mir[k] += wk * mix(base, mix(mix(mb.z * S[k], mb.x * lit[k] + mb.y * sky2, ta), S[k], sm), sk);
      }
      wSky += wk * (1.0 - sk) * mb.z * deck.y;
//| without
      for (int k = 0; k < 3; k++) mir[k] += wk * mix(deck.x * lit[k], S[k], sk);
      wSky += wk * (1.0 - sk) * deck.y;
//]
      wsum += wk;
    }
    // The sky's light through the base, as main draws it on a deck: 2
    // cloudSky at the base, times the white surface's light there
    // (uSkyLight); by the moon SKY_UNIT of 2 cloudSky, and the night sky's
    // own light. Each light only when it shines, and only where the
    // directions saw a base (wSky, their weights through it), once after
    // them. (It was 2 multiScatter at sea level, the air's mean light
    // there: kept so after #204 moved the deck's own sky light from 2
    // cloudSky to this unit, the sea under an overcast deck came out
    // brighter than the deck it mirrors. Read before the directions and
    // kept through them, it made the frame up to 6 % slower on Direct3D 11
    // where the sea showed.)
    if (wSky > UNSEEN(0.0)) {
      vec4 dSky[3], cS[3], cM[3];
      for (int k = 0; k < 3; k++) dSky[k] = SKY_UNIT * 0.5 * uNight * pow(uWL[k], vec4(-3.0));
      if (uSunI > 0.0) {
        cloudSky(CB, dot(n, uSun), cS);
        for (int k = 0; k < 3; k++) dSky[k] += 2.0 * uSunI * uSkyEnc * textureLod(uSkyLight, vec2(0.5 / 16.0, (float(k) + 0.5) / 3.0), 0.0) * cS[k];
      }
      if (uMoonI > 0.0) {
        cloudSky(CB, dot(n, uMoon), cM);
        for (int k = 0; k < 3; k++) dSky[k] += 2.0 * SKY_UNIT * uMoonI * cM[k];
      }
      for (int k = 0; k < 3; k++) mir[k] += wSky * dSky[k];
    }
    for (int k = 0; k < 3; k++) mir[k] /= max(wsum, 1e-6);
    seen = 0.0;
  }
  // Under a cloud less light comes down to the water, of any kind.
  for (int k = 0; k < 3; k++) {
    vec4 sky = uSunI * msS[k] + uMoonI * msM[k];
    L[k] += T[k] * (Fm * mix(mir[k], S[k], seen) + down.y * 1.6 * (SEA_BODY(k) + foam.x + foam.y * PLUME[k]) * sky);
  }
}

#ifdef LAND
// ---------- Land (a probe, ?land=1) ----------
// The ground's colour and the land mask from NASA's Blue Marble: Next
// Generation (see THIRD_PARTY_NOTICES.md and tools/make-land-tiles.py), in
// tiles of three levels (land/ beside the page): level 0 the whole Earth at
// 12 texels a degree (9.3 km), tiles of 90 degrees; level 1 at 60 a degree
// (1.9 km), tiles of 18; level 2 at 240 a degree (0.46 km), tiles of 4.5.
// Each tile is LAND_C texels of its own and a border of LAND_B of its
// neighbours'. They are layers of one array on unit 31 (the scene reads 15
// textures, and Direct3D 11 gives a program 16): layers 0 to 7 hold level
// 0, 8 to 23 a window of 4 x 4 tiles of level 1 round the eye, 24 to 39 one
// of level 2; a tile (ix, iy) of a window is in its slot (ix mod 4, iy mod
// 4). RGB: the colour, as sRGB (decoded by the texture's format): the mean
// of the land's and the water's in the texel (see LAND_SEA); A: how much of
// the texel is land.
uniform highp sampler2DArray uLand;
// The page's axes at the eye (x west, y up, z south) on the Earth's (x to
// 0 N 0 E, z to the north pole): where a point of the sphere lies.
uniform mat3 uLandFrame;
uniform float uLandOn;               // 1 once the array is made
// The three reflectance spectra whose sum, weighed by a linear sRGB colour,
// has that colour in the sun (from the JS: landBasis).
uniform vec4 uLandRGB[9];
// What each layer holds: the tile's ix and iy, how far it has faded in (0
// to 1), and its kind (1: an image; 0: a tile with neither land nor water
// of its own colour, not loaded: the open sea; -1: nothing yet).
uniform vec4 uLandSlot[40];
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

vec4 landLevel(int k, vec2 p, vec2 ga, vec2 gc, out float a, out float tx, out float img, out vec3 wat, out float pw) {
  float deg = LAND_DEG[k], cols = LAND_COLS[k];
  // (f from the row as held at the poles: at a pole t.y is the rows' end,
  // the last row's far edge, not the next row's near one.)
  vec2 t = p / deg, i = floor(t);
  i.y = clamp(i.y, 0.0, cols * 0.5 - 1.0);
  vec2 f = t - i;
  i.x -= cols * floor((i.x + 0.5) / cols);
  int layer;
  a = landHas(k, i, layer);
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
      if (n != 4 && w < 1.0) a *= mix(landHas(k, i + o, l), 1.0, w);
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
  vec4 m = textureGrad(uLand, vec3(uv, float(layer)), ga * per, gc * per);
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
      vec4 r = textureGrad(uLand, vec3(uv + o, l), ra, rc);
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
float landAt(vec3 pg, vec3 d, float t, out vec4 A[3], out vec4 W[3]) {
  A[0] = vec4(0.0); A[1] = vec4(0.0); A[2] = vec4(0.0);
  W = SEA;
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
  if (own > UNSEEN(0.0)) {
    vec4 B[3];
    landSpectrum(waterRefl(wat), B);
    for (int k = 0; k < 3; k++) W[k] = mix(SEA[k], B[k], own);
  }
  if (alpha <= 0.0 || cw <= 0.0) return 0.0;
  // A coast as sharp as the footprint where the texels are larger than it,
  // the mask's own mean where it is as large as they are.
  float w = clamp(tx / tw, 0.002, 0.5);
  float share = smoothstep(0.5 - w, 0.5 + w, alpha / (1.0 - rest));
  share *= 1.0 - rest;
  if (share <= 0.0) return 0.0;
  landRefl(col / cw, A);
  return share;
}

// The ground's light at pg: a matt surface lit by the light through the air
// and the clouds (down.x, as the sea's body) and by the sky (down.y, as the
// sea's body), by its share; no waves, glitter, foam or mirror.
void addLand(vec3 pg, vec3 d, vec3 od, float extM, float vis, vec2 down, float share, vec4 A[3], inout vec4 L[3]) {
  vec3 n = normalize(pg), ps = pg + n * 0.001;
  float c = dot(n, uLight);
  vec4 msS[3], msM[3];
  multiScatter(0.0, dot(n, uSun), msS);
  multiScatter(0.0, dot(n, uMoon), msM);
  vec3 ol = uLightI > 0.0 && c > 0.0 ? depthToTop(ps, uLight) : vec3(0.0);
  for (int k = 0; k < 3; k++) {
    vec4 T = share * vis * exp(-(uBR[k] * od.x + extM * uMA[k] * od.y + uBO[k] * od.z));
    vec4 lit = uLightI > 0.0 && c > 0.0 ? uLightI * exp(-(uBR[k] * ol.x + extM * uMA[k] * ol.y + uBO[k] * ol.z)) * (down.x * c / PI) : vec4(0.0);
    L[k] += T * A[k] * (lit + down.y * 1.6 * (uSunI * msS[k] + uMoonI * msM[k]));
  }
}
#endif

// ---------- High, thin cloud ----------
// A sheet of cirrus along the ray (as far as tmax): what it lets through
// (Th), the light it sends to the eye (H, like C of the clouds in main) and
// the distance it comes from (tHigh; negative without any).
// It fills a shell from CI_LO to CI_HI, drawn on CI_LAYERS thin layers
// through it: two decks of cirrus, each reading the ice in a frame of its
// own.
const float CI_LO = 12.2, CI_HI = 12.8;    // km
const float CI_TAU = 4.0;                  // the vertical optical depth of the ice, per unit of it
const float CI_VEIL = 0.4;                 // and of the veil, its mean
const float CI_BAND = 0.8;                 // and of the body of a band of tufts, its median
const float CI_THIN = 0.03;                // and of the thin veil where the cirrus gathers, its median
const float CI_HALO = 0.05;                // which grows into an even veil, the halo's (at the top of the slider)
const float CI_GAP = 0.05;                 // the share of the veil between the forms
const vec4 CI_HALOT = vec4(0.01, 0.08, 0.02, 0.1); // the halo veil's depth over which the ring grows, at night and by day
const vec2 CI_FORM = vec2(0.06, 0.4);       // the ice round about from which the veil is in full
const int CI_LAYERS = 2;
// The decks as volumes (km): the lower from 12.2 to 12.6, the upper from
// 12.35 to 12.8. Each holds its ice by age (ciHeight).
const vec2 CI_DECK[2] = vec2[2](vec2(12.2, 12.6), vec2(12.35, 12.8));
// Near the eye the shell is marched (see highCloud): where the ray enters
// it within CI_NEAR.x km fully, fading out by CI_NEAR.y, over CI_NEAR.z km
// of the ray, in CI_STEPS steps.
const vec3 CI_NEAR = vec3(2.0, 3.5, 3.0);
const int CI_STEPS = Q_CI_STEPS;
// The sheets of a deck near the eye, at fixed heights, where its fibres
// are read (see highCloud).
const int CI_SHEETS = 3;
// The ice is never read over less than this (km): a finer read magnified
// the texels of the ice into rows of beads. (The fibres, ciFibre, are the
// detail finer than that.)
const float CI_MINF = 0.02;
const float CI_ROLL = 1.8;                 // the light scattered forward rolls off towards it
const float CI_METER = 12.0;               // ...and for the meter, towards this many times the light of the sky at the sheet
// The share of the ice's extinction that is diffraction by its crystals
// (some 100 um): light turned by less than a degree, which goes on as if
// not scattered. What lies behind the cirrus (the sky, the sea, the
// clouds) shows through by that share as well, softened; a point (the
// sun, the moon, a star) is spread into the glow round it instead.
const float CI_FWD = 0.4;
const float CI_REFR = 0.02;     // radians: the bend of a ray that grazes the ground, both ways (see cirrusLight)
// The way a low sun's light runs through the shell to reach the ice (km
// a unit of 1 / sin of its height), how wide that read is, and the phase of
// the light that has spread through the sheet (see highCloud).
// And how much of a dense core's own depth the sunlight on it feels, against
// the depth of its body: the light enters the sheet aslant and spreads
// through it over some 0.5 km (see highCloud).
const float CI_SHADE = 0.3;
const float CI_PATH = 0.45, CI_PATHW = 0.3, CI_DIFF = 0.08;
// The light scattered more than once, per unit of its share and path (see
// highCloud): so much that the sheet sends out all the sunlight it takes.
const float CI_MANY = 2.3;
// The ice (uIce, built at start by the ice shader): a tile of ICE_KM
// (40.5 km) of four fields of ice, R: heads with tails, G: sheets and
// streets, B: flocks, A: large systems. Each deck reads it in a frame of
// its own (ciTile), and mixes the fields by the cirrus's map.
uniform sampler2D uIce;
const float ICE_KM = 40.477;   // the tile's side, as in the ice shader
// The way the ice's fibres run, a quarter as wide (built with the ice, see
// iceWay in the ice shader): the gradient of the ice at twice its angle.
uniform sampler2D uIceWay;
// The cirrus's map (built with the ice, see ciMap in the ice shader), over
// the map: R and G, how much cirrus the upper and the lower deck have; B,
// the share of sheets and streets; A, the share of flocks against large
// systems.
uniform sampler2D uCiMap;

// Loops of the cirrus run to bounds the compiler cannot know (uCirrus is
// never negative), so that it keeps them as loops: unrolled, the bends'
// code (and that of the hairs drawn before the fibres) was copied many
// times over, and the driver took
// longer to finish the scene's program, on every page. Such a loop writes
// no array at its index (vectors instead): Direct3D's compiler may have to
// unroll a loop that writes an array at an index it cannot know, and
// cannot unroll one whose bound it cannot know (see the GLSL rules).
#define CI_N(n) ((n) + int(min(uCirrus, 0.0)))

// Gradient noise in 2D (within about -0.7 to 0.7), repeating every `per`
// cells (whole numbers); the lattice wraps by hand (see the GLSL rules).
float ciNoise(vec2 q, vec2 per, uint seed) {
  vec2 i = floor(q), f = q - i, u = f * f * (3.0 - 2.0 * f);
  vec2 i0 = i - per * floor((i + 0.5) / per), i1 = i0 + 1.0;
  i1 -= per * floor((i1 + 0.5) / per);
  float n[4];
  for (int k = 0; k < 4; k++) {
    vec2 c = vec2(float(k & 1), float(k >> 1));
    uvec2 l = uvec2(mix(i0, i1, c) + 0.5);
    uint h = ihash(l.x * 0x9e3779b9u + ihash(l.y + seed));
    vec2 g = vec2(float(h & 65535u), float(h >> 16u)) / 32767.5 - 1.0;
    n[k] = dot(g, f - c);
  }
  return mix(mix(n[0], n[1], u.x), mix(n[2], n[3], u.x), u.y);
}

// The same noise (x) with its gradient over q (yz).
vec3 ciNoiseD(vec2 q, vec2 per, uint seed) {
  vec2 i = floor(q), f = q - i, u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);
  vec2 i0 = i - per * floor((i + 0.5) / per), i1 = i0 + 1.0;
  i1 -= per * floor((i1 + 0.5) / per);
  float n[4];
  vec2 g[4];
  for (int k = 0; k < 4; k++) {
    vec2 c = vec2(float(k & 1), float(k >> 1));
    uvec2 l = uvec2(mix(i0, i1, c) + 0.5);
    uint h = ihash(l.x * 0x9e3779b9u + ihash(l.y + seed));
    g[k] = vec2(float(h & 65535u), float(h >> 16u)) / 32767.5 - 1.0;
    n[k] = dot(g[k], f - c);
  }
  float a = mix(n[0], n[1], u.x), b = mix(n[2], n[3], u.x);
  vec2 ga = mix(g[0], g[1], u.x) + vec2((n[1] - n[0]) * du.x, 0.0);
  vec2 gb = mix(g[2], g[3], u.x) + vec2((n[3] - n[2]) * du.x, 0.0);
  return vec3(mix(a, b, u.y), mix(ga, gb, u.y) + vec2(0.0, (b - a) * du.y));
}

// Bands along x at q bend: the shift across (y) of the place at q, at
// three sizes (`per` cells to a unit and more), and the slope of the bands
// there. With amp 1, the bands turn by some 0.3 rad either way.
vec2 ciBend(vec2 q, float per, float amp, uint seed) {
  // Whole numbers of cells, so that the bends repeat with q.
  vec3 b = vec3(0.0);
  for (int i = 0; i < CI_N(3); i++) {
    float pi = floor((i == 0 ? 1.0 : i == 1 ? 2.7 : 6.7) * per + 0.5);
    b += (i == 0 ? 0.18 : i == 1 ? 0.045 : 0.012) / per * ciNoiseD(q * pi, vec2(pi), seed + uint(i)) * vec3(1.0, pi, pi);
  }
  b *= amp;
  return vec2(b.x, -b.y / max(1.0 + b.z, 0.2));
}

// The density of the body of ice at the last place ciDensity was asked
// about: the ice seen over a wider footprint, as the light inside the
// sheet feels it.
float ciBody = 0.0;
// And the share of that depth in a milky veil (cirrostratus), which draws
// the halo.
float ciVeil = 0.0;
// And its depth over some 10 km, for the glow next to the sun and the moon.
float ciWide = 0.0;
// The share of the glow on the sheet's horizon (the mean light less the
// light through its faces, ciSky) that reaches the ice: it comes in level,
// as a low sun does, between the strands, through the depth over the way
// towards the sun (tauP, ciLowSun), as the low sun's light scattered once.
float ciGlow = 1.0;
// The depth at the last place ciDensity was asked about, without its
// fibres.
float ciPlain = 0.0;

// The ice's tile for deck k at uv on the map: the upper deck (1) along
// (3, 1) and across (-1, 3), two tiles to a unit of 81 km; the lower (0)
// along (1, 1) and across (-1, 1), four tiles to a unit of 181 km, so that
// its forms are a little larger and run 27 degrees from the upper's. Both
// step by whole numbers, so that they repeat with the map. J: the tile's
// coordinates over km on the map. Each deck's tile is shifted so that the
// place where the page starts (and every view without `at`) has some of
// its cirrus overhead: from near the shell a view sees only a few km of
// it, and there the tile had a gap.
const vec2 CI_START[2] = vec2[2](vec2(0.528, 0.851), vec2(0.431, 0.129));
vec2 ciTile(vec2 uv, int k, out mat2 J) {
  vec2 tc;
  if (k == 0) {
    tc = 4.0 * vec2(uv.x + uv.y, uv.y - uv.x);
    J = mat2(1.0, -1.0, 1.0, 1.0) * (4.0 / WEATHER_KM);
  } else {
    tc = 2.0 * vec2(3.0 * uv.x + uv.y, 3.0 * uv.y - uv.x);
    J = mat2(3.0, -1.0, 1.0, 3.0) * (2.0 / WEATHER_KM);
  }
  tc += CI_START[k];
  return tc - floor(tc);
}

// Deck k's tile at x on the map (km): its coordinates there (ciTile), and
// J, them over km on the map.
// (Not kept from call to call: kept, the last place and its warp
// (ciWarp) took Microsoft's compiler (ANGLE on Direct3D 11) more than half
// as long again over the cirrus's pass.)
// The wind turns from region to region. The places the cirrus is read at
// (its ice, its map, its bands) are moved by a smooth displacement over the
// map, so that its forms turn with the region by some 0.3 rad (a standard
// deviation), and up to some 0.7, over 30 to 60 km: with one way for the whole sky, every streak
// ran to one vanishing point, a radial fan seen from below (round 18's g3,
// c3). The displacement is four shear waves (CI_WAVES: whole waves to the
// map along (x, y), and a phase), each moving the place across its own way
// by CI_SHEAR of its wavelength over 2 pi: shear moves without bunching or
// folding (it keeps areas), and four of them in different ways do not
// stand as a pattern. (Noise of some 128 and 51 km did as well, at four
// times the cost of the frame under the shell.) It is 0 at the place where
// the page starts. ciWarpM: the displaced place over the place (km over
// km), for the footprints.
const vec3 CI_WAVES[4] = vec3[4](vec3(1.0, 2.0, 0.7), vec3(3.0, -1.0, 2.1), vec3(2.0, 3.0, 4.0), vec3(4.0, 1.0, 5.3));
const float CI_SHEAR = 0.3;
mat2 ciWarpM = mat2(1.0);
vec2 ciWarp(vec2 x) {
  vec2 uv = x / WEATHER_KM, w = vec2(0.0);
  mat2 g = mat2(0.0);
  // (Unrolled: as a loop, the frame under the shell took some 0.4 ms more.)
  for (int i = 0; i < 4; i++) {
    vec3 wv = CI_WAVES[i];
    float kl = length(wv.xy), ph = 6.2831853 * dot(wv.xy, uv) + wv.z;
    vec2 kn = wv.xy / kl, across = vec2(-kn.y, kn.x);
    w += CI_SHEAR * WEATHER_KM / (6.2831853 * kl) * (sin(ph) - sin(wv.z)) * across;
    g += CI_SHEAR * cos(ph) * outerProduct(across, kn);
  }
  ciWarpM = mat2(1.0) + g;
  return x + w;
}
vec2 ciPlace(vec2 x, int k, out mat2 J) {
  vec2 tc = ciTile(ciWarp(x) / WEATHER_KM, k, J);
  J = J * ciWarpM;
  return tc;
}

// The veil's thickness at tc (tile units of deck k's frame, where x runs
// with the wind), seen over a footprint of gl: noise at eight sizes, as
// the exponent of the depth, so that the depth spreads as cloud depths do
// (log-normal: some 0.2 to 5 times its median). Bands along the wind from
// 40 by 10 km down to 250 by 13 m, the largest no more than 4 times as
// long as wide (longer, they stood as a fan of streaks to the vanishing
// point), the smaller ones longer for their width (fibres), and waves
// across the wind of some 2 km; the amplitude
// falls by 0.8 an octave, as the spectrum of cloud does (-5/3), so that
// seen from near the shell the veil still has thick and thin patches. An
// octave fades out before its bands get narrower than a few footprints.
const int CI_VEIL_N = 9;
const vec3 CI_VEIL_OCT[CI_VEIL_N] = vec3[CI_VEIL_N](vec3(1.0, 4.0, 0.9), vec3(4.0, 10.0, 0.7), vec3(20.0, 5.0, 0.25),
  vec3(8.0, 24.0, 0.35), vec3(12.0, 80.0, 0.3), vec3(24.0, 200.0, 0.3), vec3(40.0, 500.0, 0.25), vec3(80.0, 1200.0, 0.2), vec3(160.0, 3000.0, 0.15));
float ciVeilNoise(vec2 tc, float gl, uint seed) {
  float n = 0.0;
  // The bands bend and wave (by some 0.4 rad over 20, 7.5 and 3 km), so
  // that they do not run straight to a vanishing point.
  tc.y += ciBend(tc, 2.0, 3.0, seed + 50u).x;
  // Its fibres (the sizes under some 0.5 km across) are as strong as the
  // veil is fibrous there (noise of some 13 by 10 km): a milky body, smooth
  // in parts, finely fibrous in others. Fibrous all over, the veil stood as
  // a fan of streaks to the vanishing point.
  float fr = 0.2 + 0.6 * smoothstep(-0.2, 0.45, ciNoise(tc * vec2(3.0, 4.0), vec2(3.0, 4.0), seed + 90u));
  for (int o = 0; o < CI_N(CI_VEIL_N); o++) {
    vec3 oc = CI_VEIL_OCT[o];
    float vis = smoothstep(2.0, 4.0, 1.0 / (oc.y * gl));
    if (vis <= 0.0) break;
    n += oc.z * vis * (o >= 4 ? fr : 1.0) * ciNoise(tc * oc.xy, oc.xy, seed + uint(o));
  }
  return n;
}

// ---- The fibres ----
// Cirrus is fibrous at every scale down to what the eye resolves: strands,
// knots and thin places inside a form, and an edge that frays into
// filaments with gaps between them and melts into the sky. The ice's
// texture holds nothing finer than some 100 m, so the scene draws the rest
// itself, as detail that only shapes what the ice gives (after Schneider's
// Nubis, 2023: detail erodes the base shape, most where it is thin): noise
// drawn out along the way the ice runs there, which thins and thickens the
// depth, strongly at thin rims and little in dense cores (ciDensity).
// - The noise is the clouds' (uNoise: Worley cells at three sizes in G, B
//   and A), read twice in a plane, drawn out along the fibres: cells of
//   0.32, 0.16 and 0.08 km across and CI_FIB_LONG.x times as long, then of
//   a eighth of that and CI_FIB_LONG.y times as long (down to some 5 m).
//   Its mipmaps fade each size into its mean as the pixel's footprint
//   grows, so that the fibres neither shimmer nor vanish at a distance:
//   the level is the pixel's footprint across the fibres (or along them,
//   where that is longer for the cells' length), never the step's length
//   along the ray: over that, nothing fine was left from just under a deck.
// - The way: the ice's (uIceWay), and where the ice has none, one way for
//   both decks, between their flows. The tile is cut into patches
//   (CI_FIB_P to a side, some 2.5 km): each has the noise in a frame of its
//   own, turned along the bisector of the way at its anchor and the way at
//   the place, so that its fibres are arcs along a turning flow (a tail's
//   hook keeps its fibres along the hook), and the three patches round a
//   place blend, their variance kept (after Heitz and Neyret, 2018), so
//   that no patch's edge shows. A patch whose way is far from the place's
//   weighs little: blended evenly, two sets of fibres crossed as a weave.
// - Each patch's fibres curve and fan out a little their own way (over
//   km: never a wiggle at a scale near their width), and how fibrous the
//   cirrus is changes over 1 to 3 km (0.45 to 1.4 of the strength): alike
//   and straight everywhere, the fibres stood as combed hair.
// It gives the noise (x, variance 1 when every size shows; its y is the
// variance that the footprint leaves), which ciDensity turns into a factor
// of the depth with the mean 1 whatever the footprint leaves (ciFibShape).
const float CI_FIB_P = 16.0;                   // patches to a side of the tile
const float CI_FIB_KM = 1.28;                  // the noise's tile across the fibres, at the coarse read (km)
const vec2 CI_FIB_LONG = vec2(12.0, 32.0);     // the cells' length over their width, at the coarse and at the fine read
const float CI_FIB_FINE = 0.3;                 // the fine read's weight
const vec3 CI_FIB_W = vec3(1.0, 0.7, 0.45);    // the weights of the noise's G, B and A
const vec3 CI_FIB_B = vec3(1.0, 0.35, 0.32);   // how strongly the fibres shape thin ice, dense ice and the veil
const float CI_FIB_SHIFT = 0.3;                // how far the ice is read moved along the fibres (km, at a spread of 1)
// The mean and the spread of the noise's G, B and A (measured: read back
// from uNoise, each level of its mipmaps), and how much of the spread a
// level keeps.
const vec3 CI_FIB_MEAN = vec3(0.4826, 0.478, 0.478), CI_FIB_STD = vec3(0.099, 0.103, 0.122);
vec3 ciFibKeep(float l) {
  return 1.0 - smoothstep(vec3(2.5, 1.5, 0.5), vec3(6.0, 5.0, 4.0), vec3(l));
}
// A unit vector at half the angle of the unit vector d (the branch cut
// along -x).
vec2 ciHalf(vec2 d) {
  return vec2(sqrt(max(0.5 + 0.5 * d.x, 0.0)), (d.y < 0.0 ? -1.0 : 1.0) * sqrt(max(0.5 - 0.5 * d.x, 0.0)));
}
// The factor the fibres' noise makes of a depth: x, the noise times its
// strength there, and s, the spread of x that the pixel's footprint leaves.
// Below the mean the exponent of x (gaps and thin places, never a hole
// with a hard rim), above it 1 + x (the dense strands only so much
// denser), over the mean of that for a normal x: 1 at s = 0, 1.16 at 1,
// 1.27 at 1.4 (fitted within 1 %), so that the depth keeps its mean
// whatever the footprint leaves. (The exponent on both sides, as at first:
// its long tail drew a few thin bright threads on a dark sky from just
// under a sheet. 1 + x on both sides, cut at 0: dark pits in the forms.)
// In a dense core (core, 0 to 1) the fibres are bright strands alone: 1 +
// x above the mean, 1 below it, over its mean 1 + 0.399 s. (With thin
// places there too, a dense plume seen from just under the deck showed
// the grey shaded layer under it through them, as dark threads, issue
// #234.)
float ciFibShape(float x, float s, float core) {
  return mix((x > 0.0 ? 1.0 + x : exp(x)) / (1.0 + s * s * (0.2 - 0.04 * s)), (1.0 + max(x, 0.0)) / (1.0 + 0.3989 * s), core);
}
// How fibrous the cirrus of deck k is at tc (its tile), seen over a
// footprint of fp (tile units), 0.45 to 1.4 of the strength: the noise
// again (its B: cells of 1.3 km, with 0.6 and 0.3 km on them), so that
// some stretches are a nearly smooth veil and others stranded. (Alike
// everywhere, the fibres stood as combed hair; by each patch's own number,
// 0.25 to 1.35, the patches could show.)
float ciFibrous(vec2 tc, int k, float fp) {
  float n = textureLod(uNoise, vec3(tc * 4.0, k == 0 ? 0.21 : 0.67), log2(512.0 * max(fp, 1e-7))).b;
  return mix(0.45, 1.4, smoothstep(-1.0, 0.4, (n - CI_FIB_MEAN.y) / CI_FIB_STD.y));
}
// The fibres of deck k at tc (its tile; J: tc over km on the map, see
// ciPlace), seen over the pixel's footprint h1, h2 (km on the map); st: how
// fibrous the cirrus is there (ciFibrous).
vec4 ciFibre(vec2 tc, mat2 J, int k, vec2 h1, vec2 h2, float st) {
#if Q_FIBRES
  vec2 g1 = J * h1, g2 = J * h2;
  vec2 pc = tc * CI_FIB_P, pi = floor(pc), pf = pc - pi;
  int lodA = int(log2(float(textureSize(uIceWay, 0).x) / CI_FIB_P) + 0.5);
  // The way the fibres run at the place, over some 1.3 km (at twice the
  // angle of the ice's gradient, as uIceWay holds it). Where the ice has no
  // clear way, both decks' fibres run one way, 13 degrees from each deck's
  // flow: along each deck's own, the veils' fibres of two decks crossed as
  // a weave seen from just under them. (Over some 0.45 km, the way wrapped
  // round the lumps of a head, and the fibres with it: the edge of a plume
  // stood as marbled swirls, and a dense plume seen from below had dark
  // wavy threads, issue #234. There the ways of the lumps cancel over 1.3
  // km, and the way of the plume, or the flow, leads.)
  vec2 flow = vec2(-0.894, k == 0 ? 0.447 : -0.447);
  vec2 wp = textureLod(uIceWay, tc, float(lodA) - 1.0).rg * 2.0 - 1.0;
  wp += 0.6 * (1.0 - min(length(wp) * 2.0, 1.0)) * flow;
  wp /= max(length(wp), 1e-4);
  // The pixel's footprint across and along the fibres (km), and the levels
  // of the noise for it.
  vec2 np = ciHalf(wp);
  float fa = ICE_KM * length(vec2(dot(g1, np), dot(g2, np))), fl = ICE_KM * length(vec2(np.x * g1.y - np.y * g1.x, np.x * g2.y - np.y * g2.x));
  float l1 = log2(128.0 * max(max(fa, fl / CI_FIB_LONG.x) / CI_FIB_KM, 1e-6)) + 0.3;
  float l2 = log2(128.0 * max(8.0 * max(fa, fl / CI_FIB_LONG.y) / CI_FIB_KM, 1e-6)) + 0.3;
  vec3 w2 = CI_FIB_W * CI_FIB_W, k1 = ciFibKeep(l1), k2 = ciFibKeep(l2), wn = CI_FIB_W / CI_FIB_STD;
  float full = (1.0 + CI_FIB_FINE * CI_FIB_FINE) * dot(w2, vec3(1.0));
  float var = dot(w2, k1 * k1) + CI_FIB_FINE * CI_FIB_FINE * dot(w2, k2 * k2);
  float sum = 0.0, sw2 = 0.0;
  // The three patches round the place: the corners of its half of the
  // patch's square. (A loop the compiler unrolls: kept as a loop, CI_N, the
  // frame under a deck took 0.45 ms longer.)
  for (int j = 0; j < 3; j++) {
    vec2 c = j == 0 ? vec2(0.0) : j == 2 ? vec2(1.0) : pf.x > pf.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    float w = j == 0 ? 1.0 - max(pf.x, pf.y) : j == 2 ? min(pf.x, pf.y) : abs(pf.x - pf.y);
    vec2 cell = pi + c, cw = cell - CI_FIB_P * floor((cell + 0.5) / CI_FIB_P);
    vec2 da = texelFetch(uIceWay, ivec2(cw + 0.5), lodA).rg * 2.0 - 1.0;
    da += 0.6 * (1.0 - min(length(da) * 2.0, 1.0)) * flow;
    da /= max(length(da), 1e-4);
    w = w * w * (3.0 - 2.0 * w) * (0.05 + max(dot(da, wp), 0.0));
    // Across the fibres: the anchor's own way (its branch is cut once a
    // patch), turned by half the angle to the bisector of its way and the
    // place's. (By the place's way alone, the fibres curved against the
    // flow's turn; by the anchor's alone, they ran straight through it.)
    vec2 dd = da + wp;
    dd /= max(length(dd), 1e-4);
    vec2 na = ciHalf(da), hf = ciHalf(vec2(dot(dd, da), dd.y * da.x - dd.x * da.y));
    vec2 nn = vec2(na.x * hf.x - na.y * hf.y, na.x * hf.y + na.y * hf.x);
    vec2 r = (pc - cell) / CI_FIB_P;
    float u = (nn.x * r.y - nn.y * r.x) * ICE_KM, v = dot(r, nn) * ICE_KM;
    uint h = ihash(uint(cw.x + 0.5) * 0x9e3779b9u + ihash(uint(cw.y + 0.5) + (k == 0 ? 5100u : 5200u))), h2 = ihash(h);
    vec3 ra = vec3(float(h & 255u), float((h >> 8u) & 255u), float((h >> 16u) & 255u)) / 255.0;
    vec2 rb = vec2(float(h2 & 255u), float((h2 >> 8u) & 255u)) / 255.0;
    // The patch's fibres curve (by up to 0.03 per km) and fan out (by up
    // to 0.1 per km) their own way: bends over km, never at a scale near a
    // fibre's width. (Waved by a sine of 1 to 2 km, and the place moved by
    // the noise over cells of 0.3 to 1.3 km, the fibres wiggled in step
    // with their neighbours, strand after strand: hair, or kelp.)
    v += 0.03 * (2.0 * rb.x - 1.0) * u * u;
    v *= 1.0 + 0.1 * (2.0 * rb.y - 1.0) * u;
    // (A plane of the noise of its own for each patch and deck.)
    float z = ra.z + (k == 0 ? 0.0 : 0.43);
    vec3 n = (textureLod(uNoise, vec3(u / (CI_FIB_KM * CI_FIB_LONG.x) + ra.x, v / CI_FIB_KM + ra.y, z), l1).gba - CI_FIB_MEAN) * wn;
    if (l2 < 6.0) n += CI_FIB_FINE * (textureLod(uNoise, vec3(8.0 * u / (CI_FIB_KM * CI_FIB_LONG.y) + ra.y, 8.0 * v / CI_FIB_KM + ra.x, z + 0.37), l2).gba - CI_FIB_MEAN) * wn;
    sum += w * (n.x + n.y + n.z);
    sw2 += w * w;
  }
  // Each strand starts and ends at a place of its own: the ice is read
  // moved along the fibres by their own noise (CI_FIB_SHIFT km at a spread
  // of 1: the dense strands one way, the thin places the other), so that
  // at a head and at the end of a tail the strands stick out one by one.
  // (Moved by noise of its own, the edge of a dense plume broke into teeth
  // with hard sides, a comb; by 0.5 km, into blades.) (Shaped by the fibres alone, every strand
  // stopped where the ice stopped: a short tail seen along its length stood
  // as a brush mark, its strands ending on one curve, issue #234.) The move
  // is along the fibres' axis times its share of the deck's flow (x in the
  // tile): no sign to choose, so nothing jumps where the axis turns.
  vec2 al = vec2(-np.y, np.x) * np.y;
  return vec4(st * sum / sqrt(sw2 * full), st * st * var / full, al * (CI_FIB_SHIFT / ICE_KM * sum / sqrt(sw2 * full)));
#else
  return vec4(0.0);
#endif
}

// How much veil (cirrostratus) the slider c and the map m make: from c =
// 0.35 it grows to CI_VEIL of vertical depth at its median.
float veilOn0(float c, float m) {
  return CI_VEIL * pow(smoothstep(0.35, 1.0, c), 1.6) * m;
}
// The thin, even veil (the crystals that draw the halo): CI_THIN from 0.15
// to 0.45, growing to CI_HALO by 1 (ciHaloGrow, 0 to 1).
float ciHaloGrow(float c) {
  return smoothstep(0.55, 1.0, c);
}
float ciThin(float c) {
  return CI_THIN * smoothstep(0.15, 0.45, c) + (CI_HALO - CI_THIN) * ciHaloGrow(c);
}

// The cirrus at x on the map (km), on deck k (0: the lower, 1: the upper),
// seen over a footprint with the axes f1 and f2 (km on the map). In units
// of the vertical optical depth of the whole shell: the deck's share of
// it. Without `fibres`, as the light of the sun feels it over a wide
// footprint, where the veil's noise averages out: the code that reads it
// is left out. fibIn: the fibres there (ciFibre, read by the caller at the
// place it chose; 0 for none). `lite`: the depth alone, for the steps of the march near the eye
// and the second read of a long crossing; ciBody, ciVeil and ciWide
// are not set. Each call is a copy of this code for the compiler,
// and the page's first picture waits for it.
// Where the cirrus gathers (ciEnv, 0 to 1): broad bands along the wind (some 80 by
// 27 km and 40 by 12 km) in groups of some 130 and 50 km, whose share of the
// sky grows with the slider, from some two fifths at 0.15 to three quarters
// at 0.6 and all of it by 0.95. The tails, sheets and the bands' body lie in them,
// with wide clear or thinly veiled sky between: spread evenly over the sky,
// mid amounts stood as a crowd of similar streaks to one vanishing point,
// where photographs show a few broad bands and groups of tails. ciGather
// sums the noise of it (x) and of where the tails are (y, below) at uv on
// the map for deck k, in one loop over the sizes (each call of ciNoise is a
// copy for the compiler). Coarse (for the light of the sun over a wide
// footprint), the two smaller sizes are left out.
const vec4 CI_GATHER[6] = vec4[6](vec4(1.0, 3.0, 0.6, 0.0), vec4(2.0, 7.0, 0.3, 0.0), vec4(2.0, 2.0, 1.0, 1.0),
  vec4(5.0, 5.0, 0.5, 1.0), vec4(6.0, 6.0, 1.0, 2.0), vec4(13.0, 13.0, 0.5, 2.0));
vec2 ciGather(vec2 uv, int k, bool coarse) {
  vec2 q[3];
  q[0] = vec2(dot(uv, vec2(3.0, 1.0)), dot(uv, vec2(-1.0, 3.0))) + (k == 0 ? vec2(0.31, 0.57) : vec2(0.0));
  q[1] = uv + (k == 0 ? vec2(0.62, 0.57) : vec2(0.8, 0.11));
  q[2] = uv + (k == 0 ? vec2(0.88, 0.73) : vec2(0.08, 0.65));
  vec2 e = vec2(0.0);
  for (int i = 0; i < CI_N(6); i++) {
    vec4 g = CI_GATHER[i];
    if (coarse && (i == 1 || i == 5)) continue;
    int j = int(g.w);
    float n = g.z * ciNoise(q[j] * g.xy, g.xy, 841u + 10u * uint(k) + uint(i));
    if (j < 2) e.x += n; else e.y += n;
  }
  return e;
}
float ciEnv(float e) {
  float t = 0.1 - 0.5 * uCirrus - 0.1 * smoothstep(0.5, 1.0, uCirrus);
  return smoothstep(t - 0.12, t + 0.12, e);
}
// Where in them the tails are (0 to 1), from that noise: groups of some 40
// and 20 km, a third of the sky up to 0.4, nearly all of it by 1. (Fall
// streaks hang from generating cells, which come in groups; at every place
// in the bands, the tails were the crowd of streaks.)
float ciTailsAt(float e) {
  float t = 0.09 - 0.36 * smoothstep(0.4, 1.0, uCirrus);
  return smoothstep(t - 0.1, t + 0.1, e);
}
// Where the tufts gather (see ciDensity): in bands (x) and, with little
// cirrus, in fields (y), at uv on the map, for deck k; and where the cirrus
// gathers (z, ciEnv) and the noise of where its tails are (w, ciGather). The bands are noise of
// some 80 by 20 km with weaker noise of some 40 by 7 and 27 by 3.5 km on it:
// led by the 40 by 7 km, as up to round 18, they were many narrow bands
// evenly spaced, a crowd of streaks seen from below.
vec4 ciFields(vec2 uv, int k, vec2 gat) {
  vec2 cfr = vec2(dot(uv, vec2(3.0, 1.0)), dot(uv, vec2(-1.0, 3.0))) + (k == 0 ? vec2(0.31, 0.57) : vec2(0.0));
  // The bands bend (by some 0.4 rad over 27, 10 and 4 km).
  cfr.y += ciBend(cfr, 3.0, 2.0, k == 0 ? 831u : 832u).x;
  float n5 = ciNoise(uv * 5.0, vec2(5.0), k == 0 ? 811u : 812u);
  float bandN = ciNoise(cfr * vec2(1.0, 4.0), vec2(1.0, 4.0), k == 0 ? 825u : 826u) + 0.45 * ciNoise(cfr * vec2(2.0, 12.0), vec2(2.0, 12.0), k == 0 ? 821u : 822u) + 0.25 * ciNoise(cfr * vec2(3.0, 23.0), vec2(3.0, 23.0), 823u) + 0.5 * n5;
  float widen = 0.7 * min(uCirrus, 0.4) + 0.4 * clamp(uCirrus - 0.4, 0.0, 0.35);
  return vec4(smoothstep(0.25 - widen, 0.55 - widen, bandN),
              smoothstep(-0.25, 0.25, n5 + 0.5 * ciNoise(uv * 11.0, vec2(11.0), 813u)), ciEnv(gat.x), gat.y);
}
vec4 ciFieldsOut = vec4(0.0);

// The weights of the ice's four kinds (see ciDensity), by the bands and
// fields, where the cirrus and its tails gather (env, tl), the shares of
// sheets (sr) and of flocks (sf), and how banded the cirrus is. Little
// cirrus (under 0.45) is fewer tails and thinner large systems: a few
// translucent sweeps, as photographs of thin cirrus show; with the tails'
// full weight, their dense cores alone passed the floor (see ciDensity)
// and stood as many small spindles with sharp ends, and with the large
// systems at 1.8 (round 18) the sweeps were opaque white. The tails lie
// in their groups, and in the bands once the cirrus is banded; the sheets
// and streets weigh 0.15 up to 0.6 and fully by 0.95: their short streaks
// were most of the crowd at mid amounts, where the bands' body now carries
// the cover.
vec4 ciKinds(float fields, float spread, float env, float tl, float sr, float sf, float banded) {
  float few = 1.0 - smoothstep(0.1, 0.45, uCirrus);
  return vec4(1.0 - 0.55 * few, 1.0, 1.0, 1.0 - 0.2 * few) * vec4(env * tl, env, 0.3 + 0.7 * env, (0.1 + 0.9 * env) * (0.3 + 0.7 * tl)) * vec4((1.0 - 0.5 * sr) * mix(0.15 + 1.1 * spread, 0.05 + 0.75 * fields, banded),
              (0.25 + 0.9 * sr) * smoothstep(0.15, 0.65, uCirrus) * (0.15 + 0.85 * smoothstep(0.6, 0.95, uCirrus)) * mix(1.0, 0.4 + 0.8 * fields, banded), 0.5 * sf,
              (1.2 - 0.6 * sf) * (1.0 + 1.0 * smoothstep(0.15, 0.85, uCirrus)) * mix(1.0, 0.1 + 0.8 * fields, banded));
}

// The ice over a footprint of many pixels (g1 along the ray's way, g2
// across, in tile units): the mean of eight reads, four along it and two
// across, each at the level of half their spacing. (Read by the anisotropic
// filter, the number of its reads changed with the footprint's shape, and
// the mean jumped there: arcs and straight edges in the glow round the
// sun, issue #54. Eight reads along g1 alone drew the glow out into streaks
// towards the horizon. The glow is some 15 % fainter than the filter's,
// which read finer than the footprint; read as finely, the ice's forms
// stood in the glow several times over, side by side.)
vec4 ciIceWide(vec2 tc, vec2 g1, vec2 g2) {
  float lod = log2(float(textureSize(uIce, 0).x) * max(0.5 * length(g2), 0.25 * length(g1))) - 1.0;
  vec4 s = vec4(0.0);
  for (int i = 0; i < CI_N(8); i++) s += textureLod(uIce, tc + g1 * ((float(i % 4) - 1.5) / 4.0) + g2 * ((float(i / 4) - 0.5) / 2.0), lod);
  return 0.125 * s;
}

float ciDensityAll(vec2 x, int k, vec2 f1, vec2 f2, bool fibres, bool lite, vec4 fieldsIn, vec4 fibIn) {
  ciBody = 0.0;
  ciVeil = 0.0;
  ciWide = 0.0;
  ciPlain = 0.0;
  // (The map and the bands turn with the ice: see ciWarp.)
  vec2 uv = ciWarp(x) / WEATHER_KM;
  float lod = log2(max(max(length(f1), length(f2)), 1.0));
  // The map: how much cirrus this deck has here, and of what kinds. The
  // lower deck reads another place of it and needs more, so that the decks
  // come and go apart. Over some 16 km it tells where there is none, and
  // most of the sky costs little.
  vec2 muv = k == 0 ? uv + vec2(0.383, 0.617) : uv;
  float thr = 0.72 - 0.85 * uCirrus + (k == 0 ? 0.12 : 0.0);
  vec4 cf = textureLod(uCiMap, muv, max(lod, 4.0));
  float near = smoothstep(thr - 0.5, thr - 0.38, k == 0 ? cf.g : cf.r);
  if (near <= 0.0) return 0.0;
  vec4 cm = textureLod(uCiMap, muv, lod);
  float m = smoothstep(thr - 0.3, thr + 0.15, k == 0 ? cm.g : cm.r) * near;
  // The kinds: tails everywhere, fewer where sheets are many; sheets
  // and streets, which come in from 0.2 to 0.75 (so that little cirrus
  // is a few tails, more is streets and sheets); flocks or large systems.
  float sr = smoothstep(0.35, 0.75, cm.b), sf = smoothstep(0.45, 0.8, cm.a);
  // The tufts gather in bands along the wind, some 40 km long and a few
  // km wide, with clear lanes between (noise in the cirrus's frame, over
  // the map), and in fields of some 50 km: seen from below, far off, they
  // close up into long thin bands, as cirrus does at dusk; spread evenly
  // (round 10), they stood in rows like the scales of a fish. As the
  // slider goes up, the bands widen and join.
  // (Without the fibres, for the sun's light over a wide footprint, their
  // mean: the code is left out of those copies.)
  // Little cirrus is tufts in fields of some 50 km (spread: round 10's,
  // kept: from the ground they stand apart with blue between); from 0.3
  // the bands take over, though a field's tufts keep most of their weight.
  // (Read once per deck and pixel, and passed to the march's reads as
  // fieldsIn: they change over tens of km.)
  vec2 gat = lite && fibres ? vec2(0.0) : ciGather(uv, k, !fibres);
  vec4 fsp = !fibres ? vec4(0.55, 0.55, ciEnv(gat.x), gat.y) : lite ? vec4(max(fieldsIn.xyz, 0.0), fieldsIn.w) : ciFields(uv, k, gat);
  ciFieldsOut = fsp;
  float fields = fsp.x, spread = fsp.y, env = fsp.z, tl = ciTailsAt(fsp.w);
  float banded = smoothstep(0.3, 0.6, uCirrus);
  vec4 wk = ciKinds(fields, spread, env, tl, sr, sf, banded);
  // The ice in the deck's frame. The footprint's axes go along, through
  // the mipmaps and the anisotropic filter.
  mat2 J;
  vec2 tc = ciPlace(x, k, J) + fibIn.zw, g1 = J * f1, g2 = J * f2;
  vec4 si = textureGrad(uIce, tc, g1, g2);
  // A tuft of a flock is crisp: its thin edge is cut off and its core
  // made denser, so that it stands as a small, bright, ragged cell. Only
  // where the footprint is finer than the tufts (some 0.1 km): over a wider
  // one the cut fell on their mean, which it either erased or cut into a
  // hard-edged lump, issue #234.
  vec4 q = si * si;
  q.b *= mix(2.0 * smoothstep(0.01, 0.08, q.b), 1.0, smoothstep(0.05, 0.3, max(length(f1), length(f2))));
  // The faint trace under the sheets (a streaky veil) shows only near the
  // top of the slider.
  q.g = max(q.g - 0.035 * (1.0 - smoothstep(0.6, 0.95, uCirrus)), 0.0);
  float ice = dot(q, wk), F = 1.0;
  // How dense the ice is, from 0 to 1, for the fibres' strength.
  float dense = 1.0 - exp(-7.0 * ice);
  // The fibres (ciFibre, read by the caller at the place it chose) shape
  // the depth (ciFibShape: gaps and thin places below the mean, strands
  // above it, the mean kept for the variance the pixel's footprint leaves,
  // so that the ice keeps its depth on average at any distance).
  // Thin ice by CI_FIB_B.x (a rim frays into filaments with gaps between,
  // and thin ice is fibres all through), dense cores by CI_FIB_B.y (soft
  // and milky, with strands and thin places), from 0.015 to 0.23 of ice.
  // In the densest cores (from 0.05 to 0.33 of ice) bright strands alone.
  float fb = mix(CI_FIB_B.x, CI_FIB_B.y, smoothstep(0.1, 0.8, dense));
  F = ciFibShape(fb * fibIn.x, fb * sqrt(fibIn.y), smoothstep(0.3, 0.9, dense));
  // The optical depth follows the ice: thin almost everywhere (some 0.05
  // to 0.5 seen straight up), the cores 1 to 2. Little cirrus is the same
  // ice less a floor: the weak tails and the thin edges go first, and
  // what is left fades in from nothing along its own fibres, with no
  // outline of its own. The floor is soft (a square at first), so that the
  // depth grows smoothly from 0. The fibres shape the depth after the floor:
  // laid on the ice before it, at a thin edge the cores of the hairs drawn
  // up to issue #9's fibres alone passed it and stood as short bright
  // dashes beyond the body (from 11 to 12 km, looking out at the edge of a
  // plume). (Where the cirrus gathers does
  // much of what the floor did: at 0.1 (1 - c)^6, as up to round 18, the
  // thin fibrous sides of the few forms of little cirrus were cut off.)
  float c = uCirrus;
  float floor0 = 0.04 * pow(1.0 - c, 6.0) + 0.02 * (1.0 - m), knee = 0.5 * floor0 + 0.004;
  float gain = CI_TAU * (0.6 + 0.8 * c) * (0.3 + 0.7 * m);
  float y = max(ice - floor0, 0.0);
  // Dense cores up to 1.5 times as deep (from 0.04 to 0.3 of ice above the
  // floor): a tuft has a dense white body under its feathered edges, as
  // photographs show; the edges, and so the cover, are as before. (Twice
  // as deep, large plumes near the deck stood as opaque white masses.)
  float d = gain * y * y / (y + knee) * (1.0 + 0.5 * smoothstep(0.04, 0.3, y)) * F;
  // The veil (cirrostratus), and in the bands a body of ice (from 0.2):
  // both have the veil's banded noise as the exponent of their depth, so
  // that a band is long and continuous with streaks along it, and tufts
  // in it, not a row of separate dabs. Seen from below at dusk, the
  // bodies are the long lit bands of photographs: at half the depth, under
  // the sheets' streaks and the tails' commas, they did not show. Both lie
  // where the cirrus gathers, with a thin veil there (from 0.15 to 0.45,
  // CI_THIN, less outside the bands): the milky sky between the bands.
  float vn = fibres && (veilOn0(c, m) > 0.0 || banded > 0.0) ? ciVeilNoise(tc, max(max(length(g1), length(g2)), 1e-7), k == 0 ? 600u : 700u) : 0.0;
  // (It follows the ice's own texture: thinner in the lanes between the
  // patches of strands, so that a deck seen from near it is streaky, not a
  // fog of soft blobs; up to 0.45 by half, 0.5 + 0.75 tex: by all of it, as
  // up to round 18, the shapes of the tails and the streaks were drawn into
  // it. From 0.45 to 0.85 (fk) the space between the forms opens: there
  // only CI_GAP of it, and in full only over ice of CI_FORM.y, so that much
  // cirrus is more and longer strands with blue between them, as
  // photographs show. Evened out over the sky, as up to issue #9, 90 % of
  // a view towards the sun at 0.85 was deeper than 0.78: a milky sheet.)
  // (Far off, the ice over some 0.4 km, read below for the body the light
  // feels: following the ice at the pixel, the veil and the bands took up
  // its strands and stood as streaks.)
  float gl = max(max(length(g1), length(g2)), 1e-7);
  float sb = max(4.0, 0.01 / gl);
  vec4 sbs = lite ? si : textureGrad(uIce, tc, g1 * sb, g2 * sb);
  float fk = smoothstep(0.45, 0.85, c), gap = mix(0.5, CI_GAP, fk);
  float tex = smoothstep(fk * CI_FORM.x, mix(0.08, CI_FORM.y, fk), lite ? ice : dot(sbs * sbs, wk));
  float body = CI_BAND * smoothstep(0.2, 0.6, c) * fields * fields * env * m * exp(2.2 * vn - 0.4) * (gap + (1.25 - gap) * tex);
  // Much cirrus (from 0.7 to 1) closes up: the veil fills the lanes between
  // the bands (where there is ice) and its patches even out, and the thin
  // veil (ciThin) spreads over the whole sky, the even sheet the moon's
  // ring shows on; with lanes, much cirrus at night stood as dark lanes
  // across the moonlit veil, and the ring had no even sheet to show on. It keeps
  // faint streaks (its noise and the fibres weaker by only a little): from
  // 0.55, the even veil wiped out the texture of the decks seen from near
  // the shell (round 14's k5, c2).
  float even = smoothstep(0.7, 1.0, c);
  // The veil, the bands' body and the thin veil take the fibres by
  // CI_FIB_B.z (less as the veil evens out): a milky body with fine
  // streaks. As strongly as the ice, a deck seen from just under it was all
  // hair, where photographs show soft streaks.
  float fv = CI_FIB_B.z * (1.0 - 0.35 * even), Fv = ciFibShape(fv * fibIn.x, fv * sqrt(fibIn.y), 0.0);
  // The veil is thicker and thinner over tens of km (0.55 to 1.45 of its
  // depth, by the noise of where the tails are: thicker round the
  // generating cells): even all over, a deck seen from just under it was a
  // featureless grey (round 18's k4, s3). Until it evens
  // out, it lies where the cirrus gathers (0.15 of it elsewhere), and comes
  // in sooner there (its floor less by 0.6). The thin veil does not follow
  // the forms: it is the sheet of smooth crystals that draws the halo.
  float vary = 0.55 + 0.9 * smoothstep(-0.3, 0.3, fsp.w);
  float thinAt = ciThin(c) * mix(env * (0.25 + 0.75 * fields), 1.0, even) * m;
  float thin = thinAt * exp((1.6 - 0.8 * even) * vn - 0.3);
  float sheet0 = (veilOn0(c, m) * vary * mix(0.15 + 0.85 * env, 1.0, even) * (0.1 + 1.2 * even + 1.5 * fields * fields) * max(exp((2.2 - 0.6 * even) * vn - 0.4) - 6.0 * pow(1.0 - c, 1.5) * (1.2 - fields) * (1.0 - 0.6 * env), 0.0) * (gap + (1.2 - gap) * tex) + body + thin);
  if (lite) return d + sheet0 * Fv;
  // The ice over some 0.4 km (or four footprints, if that is wider, sbs,
  // above): the body that the light inside the sheet feels.
  float yb = max(dot(sbs * sbs, wk) - floor0, 0.0);
  float db = gain * yb * yb / (yb + knee);
  // Much cirrus also makes a veil (cirrostratus): the same ice at twice
  // the size, read at another place and softened over some 0.15 km, so
  // that the veil has bands and fibres of its own, thick patches and clear
  // lanes (its depth from some 0.1 to 3), instead of an even sheet. It
  // comes in by degrees from 0.5; from 0.85 a trace of it fills the lanes.
  float s3 = max(1.0, 0.25 / gl);
  vec4 svb = ciIceWide(tc, g1 * s3, g2 * s3);
  // (The depth over some 10 km weighs the kinds by bands and fields evened
  // out by most of the way: by the local ones, the moonlit veil, which
  // follows it, stood in lanes at night.)
  float vb = dot(svb * svb, ciKinds(mix(fields, 0.6, 0.8), mix(spread, 0.6, 0.8), mix(env, 0.6, 0.8), mix(tl, 0.6, 0.8), sr, sf, banded));
  float veilOn = veilOn0(c, m);
  // Without the fibres (the sun's light through the sheet, over a wide
  // footprint) the veil's noise averages out: its median is enough, and
  // the code is left out of those copies.
  float sheet = sheet0 * Fv;
  float yw = max(vb - floor0, 0.0);
  // The glow round the sun and the moon reads the veil's mean (and the
  // thin veil's).
  float sheetM = veilOn + thinAt;
  // (The body the light feels, the halo's veil and the column that shades
  // the march's steps are those without the fibres: the read far off
  // leaves the fibres out where the march covers the deck.)
  ciBody = db + sheet0;
  ciVeil = thin;
  ciPlain = d / F + sheet0;
  ciWide = gain * yw * yw / (yw + knee) + sheetM;
  return d + sheet;
}
// The same, as much of it as the weather at large leaves at the place (bigShare: none read where no place in view
// may be thinned, uBigOn.x 0). The depth and the reads beside it (ciBody, ciVeil, ciPlain, ciWide) by the same
// share: thinned in the depth alone, a sky the weather at large had cleared of cirrus still drew its glow round the
// sun, its shading and the halo's veil at full strength.
float ciDensity(vec2 x, int k, vec2 f1, vec2 f2, bool fibres, bool lite, vec4 fieldsIn, vec4 fibIn) {
  float d = ciDensityAll(x, k, f1, f2, fibres, lite, fieldsIn, fibIn);
  if (uBigOn.x > 0.0 && d + ciBody + ciVeil + ciWide > 0.0) {
    float s = bigShare(x - uDrift, BIG_CI.xy, BIG_CI.zw);
    d *= s;
    ciBody *= s;
    ciVeil *= s;
    ciPlain *= s;
    ciWide *= s;
  }
  return d;
}

// The height (km) of the ice of deck k by its age: the heads near the top
// of the deck, the ice lower as it ages (it falls), down to near the
// deck's base by 0.6 of a life. And the spread round that height (the
// standard deviation of a Gaussian, km): wider for older ice.
float ciHeight(int k, float age) {
  vec2 dk = CI_DECK[k];
  return dk.y - (dk.y - dk.x) * (0.15 + 0.7 * clamp(age / 0.6, 0.0, 1.0));
}
float ciSpread(int k, float age) {
  vec2 dk = CI_DECK[k];
  return (dk.y - dk.x) * (0.08 + 0.14 * clamp(age / 0.6, 0.0, 1.0));
}
// The normal distribution's integral, through erf after Winitzki (2008;
// within 1.2e-4), as in the ice shader.
float ciPhi(float z) {
  float x = 0.70710678 * z, x2 = x * x;
  return 0.5 + 0.5 * sign(x) * sqrt(1.0 - exp(-x2 * (1.2732395 + 0.147 * x2) / (1.0 + 0.147 * x2)));
}

// The mean age of the ice of deck k at x on the map, seen over some foot
// km (see iceWay in the ice shader): 0 at its head, 1 at the end of a
// life. Where there is little ice, it tends to 0.3. It is read over
// CI_AGEF at least: the age changes sharply at the edge of each strand of
// a tail over a sheet, and read finer, the place read (the height of that
// ice) jumped with it, drawing hard lines with strings of beads across a
// deck seen from just under it.
const float CI_AGEF = 0.15;
float ciAge(vec2 x, int k, float foot) {
  mat2 J;
  vec2 tc = ciPlace(x, k, J);
  vec2 v = textureLod(uIceWay, tc, log2(max(foot * length(J[0]) * float(textureSize(uIceWay, 0).x), 1.0))).ba;
  // A blend, not a threshold: cut where the weight passed 0.02, the age
  // jumped, and with it the ice's height, which drew hard stepped edges
  // across the decks from just under the shell (round 13's k5).
  return (v.x + 0.3 * 0.03) / (v.y + 0.03);
}

// The depth as the light of the sun feels it, the ice seen over the
// footprint f1, f2 (km on the map): the mean over the shell. (One loop over
// the decks: each call of ciDensity is a copy for the compiler.)
float cirrusDepth(vec2 x, vec2 f1, vec2 f2) {
  float s = 0.0;
  for (int k = 0; k < CI_N(CI_LAYERS); k++) s += ciDensity(x, k, f1, f2, false, true, vec4(-1.0), vec4(0.0));
  return 0.5 * s;
}
float cirrusDepth(vec2 x, float foot) {
  return cirrusDepth(x, vec2(foot, 0.0), vec2(0.0, foot));
}

// Light scattered once by a sheet of depth te along the view, lit through a
// depth ts: the sheet sends te times the mean of exp(-t - ts(t)) along the
// view, lit on the side the eye is on (sameSide), or through it.
// (sameSide: 0 to 1, a mix of the two: see highCloud.)
float ciOnce(float te, float ts, float sameSide) {
  float same = te * (1.0 - exp(-te - ts)) / max(te + ts, 1e-6), through = abs(te - ts) < 1e-3 ? te * exp(-te) : te * (exp(-ts) - exp(-te)) / (te - ts);
  return sameSide >= 1.0 ? same : sameSide <= 0.0 ? through : mix(through, same, sameSide);
}

// The phase of ice crystals without their diffraction peak: rough compact
// aggregates of columns, which retrievals find in most cirrus (Cole et al.
// 2014), scatter smoothly, with no halo and little light back: a lobe
// forward and a broad part to the side, together of mean cosine 0.59, so
// that with the peak (CI_FWD) the mean cosine is 0.75, as retrieved. (Up to
// round 19, a lobe of 0.7 and one back of -0.3 had 0.55 with the peak: the
// sheet sent three times as much light back as such ice does, and less to
// within 40 degrees of the sun.)
float ciGeo(float mu) {
  return 0.733 * hg(mu, 0.75) + 0.267 * hg(mu, 0.15);
}
// The same for two lights at once (x the sun, y the moon: see highCloud).
// (One body for both: two copies, or a loop over them, made Microsoft's
// compiler take some 1.5 s longer over the cirrus's pass.)
vec2 hg2(vec2 mu, float g) {
  return (1.0 - g * g) / (4.0 * PI * pow(1.0 + g * g - 2.0 * g * mu, vec2(1.5)));
}
vec2 ciGeo2(vec2 mu) {
  return 0.733 * hg2(mu, 0.75) + 0.267 * hg2(mu, 0.15);
}
vec2 ciOnce2(float te, vec2 ts, vec2 sameSide) {
  vec2 same = te * (1.0 - exp(-te - ts)) / max(te + ts, 1e-6), dt = te - ts, near = step(abs(dt), vec2(1e-3));
  vec2 through = mix(te * (exp(-ts) - exp(-te)) / mix(dt, vec2(1.0), near), vec2(te * exp(-te)), near);
  return mix(through, same, sameSide);
}

// How much a low sun runs along the decks at pc (x, from some 30 degrees
// down: a smoothstep of 1 / sin of its height, while the sun lights the
// cirrus: uCiLights), and the depth
// its light meets on its way in there (y, tauP: both decks, read over
// CI_PATH km a unit of that towards the sun, CI_PATHW across; see
// highCloud).
vec2 ciLowSun(vec3 pc) {
  vec3 up = normalize(pc);
  float mus = dot(up, uSun), li = 1.0 / max(abs(mus), 0.15);
  float duskK = uCiLights.x > 0.0 ? smoothstep(2.0, 6.0, li) : 0.0, tauP = 0.0;
  // (Also with the sun under the sheet's horizon, for the glow there: see
  // ciGlow.)
  if (duskK > 0.0 || (uSunI > 0.0 && mus < 0.0)) {
    vec2 sh = uSun.xz - up.xz * mus;
    sh = length(sh) > 1e-6 ? normalize(sh) : vec2(1.0, 0.0);
    float L = CI_PATH * li;
    vec2 f1 = sh * (0.5 * L), f2 = vec2(-sh.y, sh.x) * CI_PATHW, xs = pc.xz + uDrift + sh * (0.5 * L);
    tauP = 2.0 * cirrusDepth(xs, f1, f2);
  }
  return vec2(duskK, tauP);
}

// The cirrus along the ray (drawn by its own pass, CIRRUS_PASS): what it
// lets through (Th), the distance its light comes from (tHigh; negative:
// none), and the numbers of that light (lkA, lkL; see cirrusLight).
void highCloud(vec3 o, vec3 d, float tmax, out float Th, out float tHigh, out float lkA, out vec4 lkL) {
  Th = 1.0;
  tHigh = -1.0;
  lkA = 0.0;
  lkL = vec4(0.0);
  // Where the ray is inside the shell: t0 to t1. From its base, a ray down
  // leaves it at once (lo.x is 0).
  vec2 lo = eyeSphere(o, d, CI_LO), hi = eyeSphere(o, d, CI_HI);
  float t0, t1;
  if (uAlt < CI_LO) {
    t0 = lo.y; t1 = hi.y;
  } else if (uAlt < CI_HI) {
    t0 = 0.0; t1 = lo.y > lo.x && lo.x >= 0.0 ? lo.x : hi.y;
  } else {
    t0 = hi.x; t1 = lo.y > lo.x && lo.x >= 0.0 ? lo.x : hi.y;
  }
  t1 = min(t1, tmax);
  if (t0 < 0.0 || t1 <= t0) return;
  float pix = 2.0 * uTan / uRes.y * PASS_PIX * Q_FRAME;
  // Each deck is a volume (CI_DECK) that the ice fills by its age (ciAge,
  // ciHeight): heads near its top, older ice lower down, as it has fallen;
  // its vertical depth (ciDensity) is spread over the height round there
  // (ciSpread), so that a column holds the depth a flat read gives.
  // Far off, each deck is read once, where the ray crosses the height of
  // its ice there (from the age where the ray crosses the deck's middle:
  // one step of parallax mapping), its depth times the way through the
  // deck over the deck's thickness.
  float tau = 0.0, tauV = 0.0, bodyT = 0.0, veilT = 0.0, wideT = 0.0, wtt = 0.0, tSum = 0.0, nSum = 0.0;
  // Near the eye (where the ray enters the shell within CI_NEAR.y km) the
  // shell is marched over CI_NEAR.z km instead; the flat reads then cover
  // only the part of each deck beyond the march. The two are blended (wn)
  // as the shell's distance goes from CI_NEAR.x to CI_NEAR.y.
  // Rays that run low through the shell (under some 10 degrees where they
  // enter it) are read flat too: through the march such a ray crossed
  // several km of ice, which averaged its bands into one smooth sheet (at
  // dusk, from just under the shell, a soft glow where photographs show
  // thin lit bands). The blend goes by the ray's slope, which flight does
  // not change, so it draws no edge that moves.
  vec3 pe = o + d * t0;
#if Q_CI_STEPS > 0
  float wn = (1.0 - smoothstep(CI_NEAR.x, CI_NEAR.y, t0)) * smoothstep(0.12, 0.3, abs(dot(d, normalize(pe))));
#else
  float wn = 0.0;                                    // (no march: every ray is read flat)
#endif
  float tE = wn > 0.0 ? min(t1, t0 + CI_NEAR.z) : t0;
  float tauR = 0.0, wttR = 0.0;
  // Per deck (x: the lower, y: the upper; the fields, one vector a deck).
  vec2 colK = vec2(0.0), bodyK = vec2(0.0);
  vec4 fieldsK0 = vec4(-1.0), fieldsK1 = vec4(-1.0);
  // Each deck's tile at the place read (xy), that place (zw) and the tile
  // over the map there, for the sheets of the march.
  vec4 tcK0 = vec4(0.0), tcK1 = vec4(0.0);
  mat2 JK0 = mat2(0.0), JK1 = mat2(0.0);
  vec2 stK = vec2(1.0);          // how fibrous each deck is there (ciFibrous)
  // (A loop the compiler cannot unroll: unrolled, its two copies took
  // Microsoft's compiler, ANGLE on Direct3D 11, half as long again over the
  // cirrus's pass.)
  for (int k = 0; k < CI_N(CI_LAYERS); k++) {
    float lo = CI_DECK[k].x, hi = CI_DECK[k].y, th = hi - lo;
    vec2 el = eyeSphere(o, d, lo), eh = eyeSphere(o, d, hi);
    float s0, s1;
    if (uAlt < lo) {
      s0 = el.y; s1 = eh.y;
    } else if (uAlt < hi) {
      s0 = 0.0; s1 = el.y > el.x && el.x >= 0.0 ? el.x : eh.y;
    } else {
      s0 = eh.x; s1 = el.y > el.x && el.x >= 0.0 ? el.x : eh.y;
    }
    s0 = max(s0, t0);
    s1 = min(s1, t1);
    if (s0 < 0.0 || s1 <= s0) continue;
    float hm = 0.5 * (lo + hi);
    vec2 em = eyeSphere(o, d, hm);
    float tm = uAlt < hm ? em.y : em.x;
    if (tm < s0 || tm > s1) tm = 0.5 * (s0 + s1);
    // (The age, and so the height read, over the way the ray crosses a
    // head's spread at least (below): read finer, the place read jumped at
    // the edge of a small dense form, a few km along a grazing ray, and cut
    // it into hard pieces, issue #234.)
    float ag = ciAge((o + d * tm).xz + uDrift, k, max(max(pix * tm, CI_AGEF), 2.35 * ciSpread(k, 0.0) * (s1 - s0) * length(d.xz) / th));
    float hc = ciHeight(k, ag);
    vec2 ec = eyeSphere(o, d, hc);
    float t = ec.x > 1e8 ? tm : clamp(uAlt < hc ? ec.y : ec.x, s0, s1);
    vec3 p = o + d * t, up = normalize(p);
    float cv = abs(dot(d, up));
    // The footprint on the deck: a pixel, drawn out along the ray's way over
    // the map; and aslant, the way through the deck blurs the ice along it:
    // the ray crosses the deck over that much of the map. Never under
    // CI_MINF. A form's ice spans more height than the march's spread
    // (fall streaks hang over km), and a ray that grazes a form narrower
    // than its crossing leaves it through its side: over the whole
    // crossing, such a form has the depth of that share of it. (Over the
    // height of the ice's spread alone, ciSpread's full width at half the
    // peak, a tail some 8 to 30 km off and 3 to 10 degrees up from 11 km
    // was a flat sheet seen edge on: an opaque white plate with pointed
    // ends, issue #234. At 0.08 of the crossing, before, a small dense form
    // by the sun was two white flecks a few pixels high.)
    vec2 dh = d.xz - up.xz * dot(d, up);
    float lh = length(dh);
    vec2 dn = lh > 1e-6 ? dh / lh : vec2(1.0, 0.0);
    vec2 f1 = dn * max(pix * t / max(cv, 1e-3) + (s1 - s0) * lh, CI_MINF);
    vec2 f2 = vec2(-dn.y, dn.x) * max(pix * t, CI_MINF);
    mat2 Jp;
    vec2 tcp = ciPlace(p.xz + uDrift, k, Jp);
    // (Where the march near the eye covers the whole deck, the sheets read
    // the fibres, and this read's are not seen.)
    // (How fibrous the deck is here is read once, and serves its sheets.)
    float fst = ciFibrous(tcp, k, length(Jp[0]) * pix * t / max(cv, 1e-3));
    vec4 hr = wn >= 1.0 && s1 <= tE ? vec4(0.0) : ciFibre(tcp, Jp, k, dn * (pix * t / max(cv, 1e-3)), vec2(-dn.y, dn.x) * (pix * t), fst);
    float rho = ciDensity(p.xz + uDrift, k, f1, f2, true, false, vec4(-1.0), hr), way = (s1 - s0) / th;
    float cBody = ciBody, cVeil = ciVeil, cWide = ciWide, plain = ciPlain / max(rho, 1e-6);
    if (k == 0) { fieldsK0 = ciFieldsOut; tcK0 = vec4(tcp, p.xz); JK0 = Jp; stK.x = fst; }
    else { fieldsK1 = ciFieldsOut; tcK1 = vec4(tcp, p.xz); JK1 = Jp; stK.y = fst; }
    // A ray that grazes the deck crosses it over km: one read stood for all
    // of that, while the march near the eye reads it all along, and where
    // the two met, a patch of ice near the eye stood apart from the same
    // ice read farther on. Over a long crossing a second read (of the
    // depth alone) is averaged in, from the part the march leaves, a
    // quarter of the way on from the first.
    // (Faded in over the last 0.3 km that the march leaves: cut where the
    // march came to leave none, it drew a hard line with a string of beads
    // across the deck seen from just under it, round 15's 11 km views.)
    // Where the march fades out (wn from 1 to 0), the part read from moves
    // with wn from the part the march leaves to the whole deck, where a
    // ray read with no march at all (wn = 0, tE = t0) reads it. (Taken from
    // the part left up to wn = 0, the second read jumped to the whole deck
    // there: a line across the sky where the march ends, some 20 degrees up
    // from 11 km, through the sun of a November afternoon, issue #54.)
    // It is read over the stretch from the first read on, at least: it
    // stands for that stretch, and read over a pixel alone, it was a second
    // copy of a small form under the first, issue #234.
    float ra = s0 + wn * max(tE - s0, 0.0), many = smoothstep(2.0, 4.0, way) * smoothstep(0.01, 0.3, s1 - ra);
#ifdef Q_BENCH_CI_ONCE
    many = 0.0;                                      // (?stats=bench3: one read of each deck)
#endif
    if (many > 0.0) {
      float tj = clamp(t + 0.25 * (s1 - s0), ra, s1);
      tj = tj - t < 0.1 * (s1 - s0) ? mix(ra, s1, 0.25) : tj;
      rho = mix(rho, 0.5 * (rho + ciDensity((o + d * tj).xz + uDrift, k, dn * max(length(f1) * (tj / t), abs(tj - t) * lh), f2 * (tj / t), true, true, ciFieldsOut, vec4(0.0))), many);
    }
    tau += rho * way;
    tauV += rho;
    bodyT += cBody;
    veilT += cVeil * way;
    wideT += cWide * way;
    wtt += rho * way * t;
    tSum += t;
    nSum += 1.0;
    colK[k] = rho * plain;
    bodyK[k] = cBody;
    float wr = max(s1 - max(s0, tE), 0.0) / th;
    tauR += rho * wr;
    wttR += rho * wr * max(t, tE);
  }
  // The march near the eye: CI_STEPS steps over the shell from t0 to tE.
  // In each, a deck's ice is read once over the step (its footprint drawn
  // out along it), and the part of its column the step crosses is taken
  // from the spread in closed form, so that no step shows. The light
  // scattered once is summed step by step: what reaches a step from the
  // light has crossed the column above it (or below it, for a low light
  // from under the shell), so that the heads shade the ice under them and
  // the tops of a deck are brighter than its base.
  // The steps' bounds move from frame to frame by a fraction of a step
  // (the first and the last step are parts of one): on a fixed grid, the
  // edge of a band seen along a grazing ray stood in stairs, a step each.
  // (Two lights, x the sun and y the moon: see uCiLights.)
  float tauN = 0.0, wttN = 0.0;
  vec2 onceN = vec2(0.0), onceDN = vec2(0.0);
  // A low sun's light reaches the ice near the eye through the depth on its
  // way in as well (tauP, read once, at the middle of the march; farther
  // on, where the flat reads put the ice): through the columns above the
  // steps alone, the cirrus overhead at dusk stood dim and brown against
  // the same cirrus lit gold farther off.
  float tPre = tau > 0.0 ? wtt / tau : tSum / max(nSum, 1.0);
  vec2 lowSun = ciLowSun(o + d * mix(tPre, 0.5 * (t0 + tE), wn));
  ciGlow = exp(-0.6 * lowSun.y / 0.15);
#if Q_CI_STEPS > 0
  if (tE > t0) {
    float dt = (tE - t0) / float(CI_STEPS), jit = ign(gl_FragCoord.xy + 2.718 * uPass + 5.0);
    // The fibres of each sheet, read once where the ray crosses it, with
    // the pixel's footprint (before the steps, the same for every pixel:
    // read inside the steps, as each pixel came to a new sheet, the hairs
    // drawn before them cost ten times as much; and over a step's footprint
    // along the ray, nothing fine is left).
    // (One vector a deck, a sheet a component, the noise and its variance:
    // CI_SHEETS is at most 4.)
    vec4 fibS0 = vec4(0.0), fibS1 = vec4(0.0), varS0 = vec4(0.0), varS1 = vec4(0.0);
    vec4 offX0 = vec4(0.0), offX1 = vec4(0.0), offY0 = vec4(0.0), offY1 = vec4(0.0);
#if Q_FIBRES
    for (int n = 0; n < CI_N(CI_LAYERS * CI_SHEETS); n++) {
      int k = n / CI_SHEETS;
      float hs = CI_DECK[k].x + (float(n - k * CI_SHEETS) + 0.5) * (CI_DECK[k].y - CI_DECK[k].x) / float(CI_SHEETS);
      vec2 es = eyeSphere(o, d, hs);
      float tsh = uAlt < hs ? es.y : es.x;
      if (es.x > 1e8 || tsh < t0 - 0.5 || tsh > tE + 0.5) continue;
      vec3 ps = o + d * tsh, us = normalize(ps);
      float cs = dot(d, us);
      vec2 dhs = d.xz - us.xz * cs;
      float lhs = length(dhs);
      vec2 dns = lhs > 1e-6 ? dhs / lhs : vec2(1.0, 0.0);
      // (The tile there, from the deck's place read: the wind's turn over
      // the map, ciWarp, changes over tens of km.)
      mat2 Js = k == 0 ? JK0 : JK1;
      vec4 tk = k == 0 ? tcK0 : tcK1;
      if (Js[0] == vec2(0.0)) continue;
      vec2 tcs = tk.xy + Js * (ps.xz - tk.zw);
      vec4 hn = ciFibre(tcs, Js, k, dns * (pix * tsh / max(abs(cs), 1e-3)), vec2(-dns.y, dns.x) * (pix * tsh), stK[k]);
      if (k == 0) { fibS0[n] = hn.x; varS0[n] = hn.y; offX0[n] = hn.z; offY0[n] = hn.w; }
      else { fibS1[n - CI_SHEETS] = hn.x; varS1[n - CI_SHEETS] = hn.y; offX1[n - CI_SHEETS] = hn.z; offY1[n - CI_SHEETS] = hn.w; }
    }
#endif
    for (int i = 0; i <= CI_N(CI_STEPS); i++) {
      float ta = i == 0 ? t0 : t0 + dt * (float(i - 1) + jit), tb = i == CI_STEPS ? tE : t0 + dt * (float(i) + jit);
      if (tb <= ta) continue;
      float tmid = 0.5 * (ta + tb), dts = tb - ta;
      vec3 pm = o + d * tmid, up = normalize(pm);
      float ha = length(o + d * ta) - RG, hb = length(o + d * tb) - RG, hmid = length(pm) - RG;
      float cv = dot(d, up);
      vec2 mus = vec2(dot(up, uSun), dot(up, uMoon));
      vec2 dh = d.xz - up.xz * cv;
      float lh = length(dh);
      vec2 dn = lh > 1e-6 ? dh / lh : vec2(1.0, 0.0);
      vec2 f1 = dn * max(max(dts * lh, pix * tmid), CI_MINF), f2 = vec2(-dn.y, dn.x) * max(pix * tmid, CI_MINF);
      // The light comes from above (1) or below (0). A low sun runs along
      // the decks and crosses as much ice as their whole columns (as the
      // flat reads take it): there each step feels the whole column. With
      // half of it, low sunlit ice near the eye was brighter than the same
      // ice farther off, a patch with the outline of the ice; and a sharp
      // switch at the sun's height 0 drew a seam.
      vec2 fromAbove = smoothstep(-0.1, 0.1, mus), steep = smoothstep(0.1, 0.35, abs(mus));
      float tauS = 0.0;
      vec2 tsS = vec2(0.0);
      for (int k = 0; k < CI_N(CI_LAYERS); k++) {
        float lo = CI_DECK[k].x, hi = CI_DECK[k].y;
        if (min(ha, hb) >= hi || max(ha, hb) <= lo) {
          // The deck lies wholly above or below the step: its column shades
          // the step if the light comes from that side.
          tsS += mix(bodyK[k], max(colK[k], bodyK[k]), CI_SHADE) * mix(vec2(1.0), hmid < lo ? fromAbove : 1.0 - fromAbove, steep);
          continue;
        }
        vec2 x = pm.xz + uDrift;
        // The fibres of the sheet nearest the step's middle (CI_SHEETS to a
        // deck, at fixed heights), read where the ray crosses it: the
        // steps move from frame to frame, the sheets do not, so that the
        // fibres stay crisp.
        int ns = clamp(int(floor((hmid - lo) / (hi - lo) * float(CI_SHEETS))), 0, CI_SHEETS - 1);
        vec4 hr = vec4((k == 0 ? fibS0 : fibS1)[ns], (k == 0 ? varS0 : varS1)[ns], (k == 0 ? offX0 : offX1)[ns], (k == 0 ? offY0 : offY1)[ns]);
        float col = ciDensity(x, k, f1, f2, true, true, k == 0 ? fieldsK0 : fieldsK1, hr);
        if (col <= 0.0) continue;
        float age = ciAge(x, k, max(pix * tmid, CI_AGEF));
        float hc = ciHeight(k, age), sg = ciSpread(k, age);
        float pl = ciPhi((lo - hc) / sg), ph = ciPhi((hi - hc) / sg), nrm = max(ph - pl, 1e-3);
        float qa = ciPhi((clamp(ha, lo, hi) - hc) / sg), qb = ciPhi((clamp(hb, lo, hi) - hc) / sg);
        float dz = abs(hb - ha), z = (clamp(hmid, lo, hi) - hc) / sg;
        // The column's share per km of height here, times the way.
        float per = dz > 1e-4 * sg ? abs(qb - qa) / dz : 0.39894 * exp(-0.5 * z * z) / sg;
        tauS += col * per / nrm * dts;
        float qm = ciPhi(z);
        tsS += mix(bodyK[k], max(col, bodyK[k]), CI_SHADE) * mix(vec2(1.0), mix(vec2(qm - pl), vec2(ph - qm), fromAbove) / nrm, steep);
      }
      if (tauS <= 0.0) continue;
      vec2 li = 1.0 / max(abs(mus), 0.15);
      float tr = exp(-tauN - 0.5 * tauS) * tauS;
      tsS.x = mix(tsS.x, lowSun.y, lowSun.x);
      onceN += tr * exp(-0.6 * tsS * li);
      onceDN += tr * exp(-0.15 * tsS * li);
      wttN += tauS * tmid;
      tauN += tauS;
    }
  }
#endif
  float tauF = tau;
  tau = mix(tauF, tauN + tauR, wn);
  wtt = mix(wtt, wttN + wttR, wn);
  // Where there is no ice in the pixel but some around, the glow round
  // the sun or the moon is still drawn (below).
  if (tau <= 0.0 && wideT <= 0.0) return;
  tHigh = tau > 0.0 ? wtt / tau : tSum / nSum;
  ciBody = bodyT;
  Th = exp(-tau);
  vec3 pc = o + d * tHigh, up = normalize(pc);
  float a = 1.0 - Th;

  // Light. Ice crystals scatter forward: a narrow peak (diffraction by
  // crystals of some 100 um, within a degree or two of the sun, so that the
  // glow round the sun stays small), CI_FWD of the light, and the rest by
  // refraction and reflection (ciGeo); and the halo at 22 degrees from the
  // sun, red inside, which a min-deviation prism of ice draws.
  // The light, by each of the two lights (uCiLights): the sun, by day
  // and wherever it still reaches the sheet in the twilight, and the moon;
  // the moon's ring and aureole as by night (nightK), the sun's as by day.
  // The light scattered forward, by wavelength, is that light where it
  // reaches the sheet times lkL.x + lkL.y times the halo's shape there for
  // the sun, lkL.z + lkL.w for the moon (cirrusLight); lkA is the share of
  // the light from round about (a).
  // Sunlight dims on its way into the sheet (less the forward peak, which
  // goes on as if not scattered): its depth ts there, against te along
  // the view. Scattered once, the sheet sends to the eye te times the mean
  // of exp(-t - ts(t)) along the view: lit on the side the eye is on, or
  // through it. A low sun lights it from below.
  // A fibre in a thick body of ice is lit through the body. A low sun
  // does not cross the whole sheet edgewise: it finds its way in between
  // the clouds within some seven times the sheet's thickness.
  // (By degrees, over 3 degrees each way of the light's level: switched there, the sheet lit from above met the sheet
  // lit from below in a straight seam, fixed in the world, while the sun stood at 0 degrees.)
  // Near the eye, the march's own sum, and the flat reads behind it.
  // A low sun (from some 30 degrees down) runs along the decks: its light
  // reaches the ice through the ice on its way in, CI_PATH km a unit of
  // li towards the sun, not through the column above it alone. So the
  // light it meets, and the share of it scattered more than once, which
  // spreads through the sheet, follow the depth over that way (tauP, read
  // over it, CI_PATHW across), smooth over km: at dusk a whole band glows,
  // its thin parts with its dense ones. Read through the local column, only
  // the dense cores were lit by the light scattered many times (it grew as
  // the cube of the depth), and dusk stood as a field of bright dashes and
  // hooked heads. The light so scattered goes about evenly (CI_DIFF, the
  // isotropic phase).
  // (Read before the march, ciLowSun.)
  // The narrow peak, a few degrees round the sun or the moon, is a round
  // glow (an aureole): it follows the sheet's depth over some 10 km, and
  // the ice just in front of the light only by 0.4 (0.1 at night: by
  // more, a band through the moon stood as a bright streak). Drawn from the
  // ice in front (round 8), a plume round the moon lit up as a bright
  // patch of its own shape; from the depth over 2.5 km (round 7), as a
  // smooth bright lens.
  // Along a long path most light is scattered more than once, which
  // spreads the peak and the halo out; a thicker sheet sends more back.
  // Scattered twice or more, the light still goes mostly forward, as by a
  // lobe of mean cosine 0.5 that widens as the sheet thickens round about
  // (phM, by the body: by the depth at the pixel, each dense strand next to
  // the sun stood as a dark stroke on the bright veil): next
  // to the moon or the sun dense ice glows, and does not stand dark against
  // thinner ice. CI_MANY sets its amount so that the sheet sends out the
  // sunlight it takes. (Up to round 19 most of it went evenly, as much back
  // as forward: a thick sheet was as bright away from the sun as near it,
  // a milky veil without depth.) At dusk, where the low sun's light has
  // spread along the sheet, it goes about evenly (CI_DIFF, below).
  // (At night the halo and the aureole follow the sheet over some 10 km:
  // nightK, below.)
  // The light scattered many times has mostly gone forward at each step: on
  // its way in it fades with a quarter of the depth that the light
  // scattered once feels (1 - g of ice). With the depth of the single
  // scattering, thick ice towards a low sun went darker than the sky behind
  // it.
  // The halo needs smooth hexagonal crystals, which thin cirrus has: it
  // shows faintly in thin fibrous cirrus (as in photographs of halos in
  // cirrus fibratus), more in the thin, even veil (ciThin: veilT is its
  // depth along the ray), the more as that veil grows at the top of the
  // slider (ciHaloGrow: the strands there are thick and the space between
  // them clear, and without it the ring at 1 lost 6 % of its contrast),
  // and fades where the ice is thick enough to scatter the light again. By
  // day it is faint (0.03) and only in a veil: photographs of much cirrus towards
  // the sun mostly show none, and 0.05 to 0.17 drew a clear coloured ring
  // in any veil. At night (the moon's light) it is as before.
  // (The light scattered more than once loses it: F takes the halo by
  // 1 - many, as the rest of the light scattered once. Taken by it twice,
  // as before, the ring did not show through a veil at night, where the
  // photographs show it.)
  // At night (nightK) the ring is 0.17 in thin cirrus, up to 0.25 in a
  // veil, and fades by the depth over some 10 km as much as by the depth
  // here, and a broader aureole (some 7 degrees) is added: photographs of a
  // lunar halo show a bright aureole and a clear ring. The sheet's own light
  // keeps the depth here, by night as by day: photographs of moonlit cirrus
  // show its streaks and veils, as by day. (Before PR #136 that light, too,
  // followed the depth over some 10 km by 0.9, so that the lanes between
  // bands would not stand dark across a grey veil: the moonlit cirrus, and
  // from 4 degrees under the horizon on the cirrus of the twilight's sky,
  // stood as one smooth veil with no streaks.)
  // Where the halo shows, a share haloW of the crystals is smooth, and
  // smooth prisms send no light between their diffraction peak and the
  // ring: the light scattered once is less there. (With the rough ice's
  // lobe there in full, the inside of the moon's ring filled up, and from
  // 11 km the ring lost half its contrast; with twice haloW, it stood out
  // three times as much as in a photograph of a lunar halo.)
  lkA = a;
  vec2 mu = vec2(dot(d, uSun), dot(d, uMoon)), mus = vec2(dot(up, uSun), dot(up, uMoon));
  vec2 dayK = vec2(1.0, 0.0), nightK = 0.9 * (1.0 - dayK);
  vec2 ph = (1.0 - CI_FWD) * ciGeo2(mu), peak = CI_FWD * hg2(mu, 0.99);
  vec2 sameSide = smoothstep(-0.05, 0.05, dot(d, up) < 0.0 ? mus : -mus);
  vec2 li = 1.0 / max(abs(mus), 0.15);
  vec2 duskK = vec2(lowSun.x, 0.0), tauP = vec2(lowSun.y, 0.0);
  vec2 tsV = mix(vec2(mix(bodyT, max(tauV, bodyT), CI_SHADE)), tauP, duskK);
  vec2 once = mix(ciOnce2(tauF, 0.6 * tsV * li, sameSide), onceN + exp(-tauN) * ciOnce2(tauR, 0.6 * tsV * li, sameSide), wn);
  vec2 onceW = ciOnce2(wideT, 0.6 * wideT / max(abs(mus), 0.15), sameSide);
  vec2 many = mix(vec2(1.0 - exp(-0.3 * tau)), 1.0 - exp(-0.3 * tauP * li), duskK);
  vec2 phM = mix(CI_MANY * hg2(mu, 0.5 / (1.0 + 0.25 * bodyT)), CI_DIFF + 0.3 * hg2(mu, 0.5), duskK);
  vec2 onceD = mix(ciOnce2(tauF, 0.15 * tsV * li, sameSide), onceDN + exp(-tauN) * ciOnce2(tauR, 0.15 * tsV * li, sameSide), wn);
  vec2 haloW = mix(vec2(0.17 + 0.08 * smoothstep(CI_HALOT.x, CI_HALOT.y, veilT) + 0.08 * ciHaloGrow(uCirrus)), vec2(0.03 * smoothstep(CI_HALOT.z, CI_HALOT.w, veilT)), dayK)
             * smoothstep(0.02, 0.15, mix(vec2(tau), vec2(wideT), nightK));
  vec2 u = (1.0 - many) * once;
  ph *= 1.0 - haloW * smoothstep(0.92, 0.94, mu) * (1.0 - smoothstep(0.985, 0.995, mu));
  vec2 fw = ph * u + phM * many * onceD + (peak + nightK * 0.45 * hg2(mu, 0.9)) * exp(-0.3 * wideT) * mix(onceW, once, 0.4 - 0.3 * nightK);
  lkL = vec4(fw.x, haloW.x * u.x, fw.y, haloW.y * u.y);
}

// The light of the cirrus (H) at tHigh along the ray, from the numbers lk
// of its pass (see highCloud).
void cirrusLight(vec3 o, vec3 d, float extM, float tHigh, uvec3 bits, out vec4 H[3], out vec4 HM[3]) {
  vec3 pc = o + d * tHigh, up = normalize(pc);
  vec2 aG = unpackUnorm2x16(bits.x);
  float a = aG.x;
  vec4 lkL = uCiLights.x > 0.0 && uCiLights.y > 0.0 ? vec4(unpackHalf2x16(bits.y), unpackHalf2x16(bits.z))
           : uCiLights.x > 0.0 ? vec4(uintBitsToFloat(bits.yz), 0.0, 0.0) : vec4(0.0, 0.0, uintBitsToFloat(bits.yz));
  float wBelow = 0.5 + 0.35 * dot(d, up);
  vec4 msS[3] = vec4[3](vec4(0.0), vec4(0.0), vec4(0.0)), msM[3] = msS, F[3] = msS, B[3] = msS;
  float rc = length(pc);
  // The sky's light through the sheet's faces (ciSky), and the share
  // ciGlow (aG.y) of the rest of the mean light, the glow on the sheet's
  // horizon, that finds its way to the ice between the strands.
  if (uSunI > 0.0) {
    vec4 mS[3];
    ciSky(rc - RG, dot(pc, uSun) / rc, msS);
    multiScatter(rc - RG, dot(pc, uSun) / rc, mS);
    for (int k = 0; k < 3; k++) msS[k] += aG.y * (mS[k] - msS[k]);
  }
  if (uMoonI > 0.0) {
    vec4 mM[3];
    ciSky(rc - RG, dot(pc, uMoon) / rc, msM);
    multiScatter(rc - RG, dot(pc, uMoon) / rc, mM);
    for (int k = 0; k < 3; k++) msM[k] += aG.y * (mM[k] - msM[k]);
  }
  // Each light (uCiLights): the sun's, where it reaches the sheet past the
  // planet, through the air above (reddened low), and the moon's.
  // The halo's angle of least deviation, by wavelength (ice's index n, in
  // 0.55 um units), is the same for both: found once, before the loop.
  // (Found in the loop, it took Microsoft's compiler some 0.3 to 0.5 s
  // longer over the scene: as long as the moon's whole light there.)
  vec4 dev[3];
  for (int k = 0; k < 3; k++) dev[k] = 2.0 * asin(0.5 * (1.2998 + 0.00316 / (0.3025 * uWL[k] * uWL[k]))) - PI / 3.0;
  for (int l = 0; l < CI_N(2); l++) {
    float I = l == 0 ? 1.0 : uCiLights.y;
    if ((l == 0 ? uCiLights.x : uCiLights.y) <= 0.0) continue;
    vec3 L = l == 0 ? uSun : uMoon;
    vec2 lk = l == 0 ? lkL.xy : lkL.zw;
    // Refraction: a ray that passes low over the planet is bent round it,
    // by CI_REFR where it grazes the ground (twice the 34' of the horizon
    // seen from the ground) and less as the air it grazes thins (HR), so
    // that seen from the sheet in the twilight the light stands higher and
    // its rays reach the sheet past the planet for up to a degree longer.
    // The bend hangs on how low the bent ray grazes: three steps, each
    // halfway to the bend at the lowest point of the last (taken from the
    // straight ray alone, it lifted the light by a degree everywhere, and
    // the cirrus overhead stood bright red with the sun 4.5 degrees down,
    // where its shadow's edge is). From 1.5 degrees under the sheet's
    // horizon (as ciSky), by degrees.
    // The bent rays also spread: the sun's disc seen past the planet is
    // flattened by 1 + the change of the bend with the height (dim, the
    // flattened setting sun), and a ray that the air bends round the planet
    // stays low for longer: its depth grows as 1 / sqrt(1 - kappa), kappa
    // the bend of the ray over the planet's (`air`, some 0.22 where it
    // grazes the ground). (Without them, with the sun 4.5 degrees down,
    // the whole deck below an eye at 40 km stood lit brick red by rays
    // that had grazed the planet within a few km.)
    float mus = dot(up, L), dim = 1.0, air = 1.0;
    if (mus < -0.026) {
      float lift = 0.5 * CI_REFR, s = 0.0, graze = 0.0;
      for (int i = 0; i < CI_N(3); i++) {
        s = -mus * cos(lift) - sqrt(1.0 - mus * mus) * sin(lift);   // the sine of the bent ray's depression
        graze = s > 0.0 ? rc * sqrt(1.0 - s * s) - RG : rc - RG;
        lift = 0.5 * (lift + CI_REFR * exp(-max(graze, 0.0) / HR));
      }
      float w = smoothstep(-0.026, -0.05, mus), e = exp(-max(graze, 0.0) / HR);
      L = normalize(L + tan(lift * w) * normalize(up - mus * L));
      mus = dot(up, L);
      dim = 1.0 / (1.0 + w * CI_REFR / HR * e * rc * max(s, 0.0));
      air = 1.0 + w * (inversesqrt(1.0 - CI_REFR * sqrt(RG / (2.0 * PI * HR)) * e) - 1.0);
    }
    float mu = dot(d, L), th = acos(clamp(mu, -1.0, 1.0));
    if (raySphere(pc, L, RG).y >= 0.0) continue;
    vec3 ol = air * depthToTop(pc, L);
    // Light from below: the low clouds, lit by the same light, add to the
    // sea that the mean sky already holds. Forward scattering sends more of
    // it to an eye below the sheet.
    float below = 0.35 * clamp(1.4 * cloudAt(pc.xz) - 0.1, 0.0, 1.0) * max(mus, 0.0) / PI;
    for (int k = 0; k < 3; k++) {
      vec4 x = th - dev[k];
      vec4 halo = mix(exp(-x * x / 1.2e-3), exp(-max(x, 0.0) / 0.05), step(0.0, x));
      vec4 sun = exp(-(uBR[k] * ol.x + extM * uMA[k] * ol.y + uBO[k] * ol.z));
      B[k] += I * sun * wBelow * below;
      F[k] += I * dim * sun * (lk.x + lk.y * halo);
    }
  }
  // The sky's light (ciSky), the night's glow, and the light from below.
  for (int k = 0; k < 3; k++)
    H[k] = a * ((1.0 - CI_FWD) * (uSunI * msS[k] + uMoonI * msM[k] + uNight * pow(uWL[k], vec4(-3.0))) + B[k]);
  // Towards the sun the sheet sends far more light than the sky round it
  // (thirty to fifty times, ten degrees off), more than the screen can
  // show: on the screen its thick and thin parts would be one white glow.
  // A photograph through such a veil keeps them apart. The light scattered
  // forward rolls off smoothly towards some 2.2 times the screen's white
  // (after the exposure), so that the texture of the ice stays.
  float lum = ISUN * uExposure * (dot(uWG[0], F[0]) + dot(uWG[1], F[1]) + dot(uWG[2], F[2]));
  float roll = lum > 1e-4 ? CI_ROLL * (1.0 - exp(-lum / CI_ROLL)) / lum : 1.0;
  // The meter does not see that roll, which hangs on the exposure (a
  // brighter exposure would meter a darker sheet, and the first picture
  // would have to be drawn again until the two agree): it sees the light
  // rolled off towards CI_METER times the light of the sky at the sheet,
  // about where the screen rolls it off by day. HM is what main takes out
  // of the light it meters, with the sun's disc (G), for the difference.
  float sky = dot(uWG[0], uSunI * msS[0] + uMoonI * msM[0]) + dot(uWG[1], uSunI * msS[1] + uMoonI * msM[1])
            + dot(uWG[2], uSunI * msS[2] + uMoonI * msM[2]);
  float rel = (dot(uWG[0], F[0]) + dot(uWG[1], F[1]) + dot(uWG[2], F[2])) / max(CI_METER * sky, 1e-30);
  float rollM = rel > 1e-4 ? (1.0 - exp(-rel)) / rel : 1.0;
  for (int k = 0; k < 3; k++) {
    H[k] += roll * F[k];
    HM[k] = (roll - rollM) / (1.0 - METER_GLINT) * F[k];
  }
}

// A distance (km; negative: infinitely far) as a number from 0 to 1, in 16
// bits: the depth of the frame, c / 65536 (exact in its 32-bit floats).
// The scene adds a share (`astray`, 0 to 1) times 0.75 / 65536: below the
// next code, and kept to 1/256 of a step.
float distanceCode(float t) {
  float c = floor((t > 0.0 ? clamp(0.5 + log2(t) / 20.0, 0.0, 0.99) : 1.0) * 65535.0 + 0.5);
  return c / 65536.0;
}

#ifdef CIRRUS_PASS
// The cirrus along each ray, before the scene: its program alone is the
// size of the rest of the scene's, and ANGLE on Direct3D 11 compiles the
// two at once, where the whole took minutes (Microsoft's compiler takes
// far longer than twice as long for a program twice the size).
void main() {
  vec2 uv = ((gl_FragCoord.xy + CI_JIT) * Q_CI_PASS * 2.0 - uRes) / uRes.y;
  vec3 d = normalize(uCam * vec3(uv * uTan, 1.0));
  vec3 o = vec3(0.0, RG + uAlt, 0.0);
  float tmax = max(raySphere(o, d, RT).y, 0.0);
  vec2 tg = raySphere(o, d, RG);
  if (tg.x > 0.0 && tg.x < 1e8) tmax = tg.x;
  float Th, tHigh, lkA;
  vec4 lkL;
  highCloud(o, d, tmax, Th, tHigh, lkA, lkL);
  // With both lights on (the moon in the twilight), each light's two
  // numbers as halves; with one, as floats.
  uvec2 lb = uCiLights.x > 0.0 && uCiLights.y > 0.0 ? uvec2(packHalf2x16(lkL.xy), packHalf2x16(lkL.zw))
                                                     : floatBitsToUint(uCiLights.x > 0.0 ? lkL.xy : lkL.zw);
  outCirrus = uvec4(floatBitsToUint(tHigh), packUnorm2x16(vec2(lkA, ciGlow)), lb);
  gl_FragDepth = Th;
}
#elif defined(SHADOW_MAP)
// A layer (uLayer) of a map of the clouds' depths along uDir, uRes texels
// square.
void main() {
  vec3 ax, ay;
  mapAxes(uDir, ax, ay);
  columnOnly = uColumnMap;
  outColor = shadowTexel(gl_FragCoord.xy / uRes * 2.0 - 1.0, uDir, ax, ay, int(uLayer));
}
#elif defined(TOPS_MAP)
// The map of the tops (see uTops), uRes texels square, in two draws: first
// the highest place over each texel where the march may meet cloud (R),
// then the highest within 1, 2, 4 and 8 texels of it (RGBA, from uTopsIn).
uniform sampler2D uTopsIn;
uniform float uTopsPass;
// Over x, at the height h: at or above nought where cloudShape takes
// neither of its early ways out (where it takes one, it gives the march no
// cloud: no fine noise either). The second, after the slope, is the
// tighter: the first allows walls six times as steep everywhere, and its
// tops stood so high that the march skipped next to nothing.
float topsBound(vec2 x, float h) {
  topsX = x;
  topsH = h;
  float y, body, lump, base;
  vec4 q;
  return cloudShape(vec3(0.0), -4.0, false, y, q, body, lump, base);
}
// The highest such place over x (km over the sea); CB where there is none.
// The bound falls with the height over the lowest 180 m of the field (rim),
// so a search between there and CT finds it: at CT, at CB + 0.3 km (for the
// level of the base), at the rim, at the base if not at the rim, else
// halving 11 times. (One loop with one read of the field: each call of it is
// a copy of the field for the compiler.)
float topAt(vec2 x) {
  float level = 0.0, lo = 0.0, hi = CT;
  for (int k = 0; k < LONG_N(15); k++) {
    float h = k == 0 ? CT - 0.001 : k == 1 ? CB + 0.3 : k == 2 ? lo : k == 3 ? level + 0.001 : 0.5 * (lo + hi);
    float b = topsBound(x, h);
    if (k == 0) {
      if (b >= 0.0) return CT;
    } else if (k == 1) {
      level = CB + 0.3 - overBase;
      lo = level + 0.04 * (CT - CB);
    } else if (k == 2) {
      // (On to the halving, past the base's read.)
      if (b >= 0.0) k = 3;
    } else if (k == 3) {
      return b < 0.0 ? CB : lo;
    } else if (b >= 0.0) {
      lo = h;
    } else {
      hi = h;
    }
  }
  return hi;
}
void main() {
  ivec2 n = ivec2(uRes), ij = ivec2(gl_FragCoord.xy);
  if (uTopsPass == 0.0) {
    // Four places in the texel, a quarter of it from its middle. (In a loop,
    // for one copy of topAt.)
    vec2 c = gl_FragCoord.xy / uRes * WEATHER_KM, e = 0.25 * WEATHER_KM / uRes;
    float m = -1e9;
    for (int k = 0; k < LONG_N(4); k++) m = max(m, topAt(c + vec2((k & 1) == 1 ? e.x : -e.x, k > 1 ? e.y : -e.y)));
    // 50 m more, and rounded up to the 8 bits kept.
    outColor = vec4(ceil(clamp((m + 0.05 - CB) / (CT - CB), 0.0, 1.0) * 255.0) / 255.0);
    return;
  }
  vec4 m = vec4(0.0);
  // (To bounds the compiler cannot know, as the long marches.)
  for (int j = -8; j <= LONG_N(8); j++) {
    for (int i = -8; i <= LONG_N(8); i++) {
      float v = texelFetch(uTopsIn, (ij + ivec2(i, j) + n) % n, 0).r;
      int r = max(abs(i), abs(j));
      m = max(m, v * vec4(r <= 1, r <= 2, r <= 4, true));
    }
  }
  outColor = m;
}
#elif defined(AIR_LUT)
// One texel of the air's table (see Q_AIR_LUT), slice uLutSlice: the air
// marched from the eye along the texel's direction to the slice's distance
// (or to the end of the ray, if nearer), as main marches it with
// LUT_NV, LUT_NSHADE and LUT_NFAR samples (the level's own, but at least 14,
// 6 and 10: more than low's; with 14 at max, the air seen from 40 km, whose
// light comes from the far end of the ray where the samples are sparse,
// was a little darker than the march's), and
// without the clouds' shadows; in the slices round LUT_SEA, from the sea's
// surface up through the whole air, under the light raised by (k -
// LUT_SEA) lutSeaSpan; in LUT_END, from the eye to the end of the ray.
uniform float uLutSlice;
// Each slice in two draws with seven targets (Q_LUT_MRT 7): 0, the parts 0
// to 6 of the table; 1, the sharp lobe's (7 to 12). With four, in four: 0,
// the light and the depth (0 to 3); 1, the light scattered once (4 to 6);
// 2 and 3, the sharp lobe's (7 to 10, 11 and 12). A draw of the sharp
// lobe's light marches the same samples, but only for that light.
uniform float uLutPart;
const int LUT_NV = Q_NV > 14 ? Q_NV : 14, LUT_NSHADE = Q_NSHADE > 6 ? Q_NSHADE : 6, LUT_NFAR = Q_NFAR > 10 ? Q_NFAR : 10;
void main() {
  vec2 uv = vec2(mod(gl_FragCoord.x, LUT_AZ), gl_FragCoord.y) / vec2(LUT_AZ, LUT_EL);
  bool sea = abs(uLutSlice - LUT_SEA) < 2.5;
  float alt = sea ? LUT_SEA_ALT : uAlt;
  // (The sea's slices: the sky turned about the axis square to the
  // light's vertical, the light raised by (k - LUT_SEA) lutSeaSpan, as
  // over a place on the sea that far towards it or away.)
  vec3 lh = vec3(uLutLight.x, 0.0, uLutLight.z);
  lh = dot(lh, lh) > 1e-8 ? normalize(lh) : vec3(1.0, 0.0, 0.0);
  float rot = sea ? (uLutSlice - LUT_SEA) * lutSeaSpan() : 0.0;
  vec3 ax = cross(lh, vec3(0.0, 1.0, 0.0));
  vec3 sunD = cos(rot) * uSun + sin(rot) * cross(ax, uSun) + (1.0 - cos(rot)) * dot(ax, uSun) * ax;
  vec3 moonD = cos(rot) * uMoon + sin(rot) * cross(ax, uMoon) + (1.0 - cos(rot)) * dot(ax, uMoon) * ax;
  vec3 o = vec3(0.0, RG + alt, 0.0), d = lutDir(uv, vec3(0.0, 1.0, 0.0), alt);
  vec2 top = raySphere(o, d, RT);
  float tmax = max(top.y, 0.0);
  vec2 tg = raySphere(o, d, RG);
  if (tg.x > 0.0 && tg.x < 1e8) tmax = tg.x;
  // From above the air, the ray is marched from where it enters it (t0; 0
  // from inside), and the slices' distances count from there (see lutZ).
  float t0 = min(max(top.x, 0.0), tmax);
  // (From high up, by the heights too: see lutQ.)
  float tk = LUT_T0 * pow(LUT_T1 / LUT_T0, uLutSlice / (LUT_S - 1.0));
  if (lutHeightShare() > 0.0) tk = lutSliceT(o, d, t0, uLutSlice);
  if (uLutSlice < LUT_S - 0.5) tmax = min(tmax, t0 + tk);
  float betaM = BETA_M * uHaze, extM = betaM * MIE_EXT;
  vec3 phaseSun = phases(dot(d, sunD), true), phaseMoon = phases(dot(d, moonD), true);
  bool sharp = uLutPart > (Q_LUT_MRT > 4 ? 0.5 : 1.5);
  vec3 od = vec3(0.0);
  vec4 L[3], Tv[3], S[3], M[3];   // S, M: the sharp lobe's light from the sun, the moon
  for (int k = 0; k < 3; k++) { L[k] = vec4(0.0); S[k] = vec4(0.0); M[k] = vec4(0.0); }
  float sa = tmax, sb = tmax, prev = t0;
  // A long ray has more samples, up to 4 times the level's: with 20 from
  // the eye to the end of a ray that runs 1000 km to the top along the
  // horizon, the first steps were 2.5, 7.5 and 12.5 km long, where a
  // slice of 150 km had steps of 0.4 to 3 km. In haze the light of the air
  // comes from those first km: the whole ray's light (LUT_END) came out
  // darker than a slice's, and clouds at the horizon, whose air is read
  // from the slices, stood out pale against the haze beside them. The
  // first step is now some 0.4 km on every ray.
  float more = clamp(sqrt((tmax - t0) / 150.0), 1.0, 4.0);
  int nv = int(ceil(float(LUT_NV) * more)), ns = int(ceil(float(LUT_NSHADE) * more)), nf = int(ceil(float(LUT_NFAR) * more));
  int n = nv, j = 0;
  if (uSunI > 0.0 && shadowSpan(o, d, tmax, sunD, sa, sb)) {
    // (A shadow wholly before the air is none.)
    if (sb <= t0) { sa = tmax; sb = tmax; }
    else {
      sa = max(sa, t0);
      n = sb < tmax ? nv + ns + nf : nv + ns;
      if (sa <= t0) j = nv;
    }
  }
  float gain = 1.0 / max(uLutScale, 1e-30);
  bool sunLight = dot(uLight, uSun) > 0.999;
  // The samples spread as from orbit already where the slices count the
  // heights (lutHeightShare): there many slices end in the dense air near
  // the sea, far from the eye, where f^2 left the last steps longest. With
  // f^2 up to 40 km, a deck straight down from 40 km came out 1.2 levels
  // brighter than a march of six times the samples, heaps 25 to 30 degrees
  // down 2.5 darker; with this, within 0.4 from 20 km up.
  float runShare = max(orbitShare(), lutHeightShare());
  for (int i = 0; i < LONG_N(4 * (LUT_NV + LUT_NSHADE + LUT_NFAR)); i++) {
    if (j >= n) break;
    float t1;
    if (j < nv) {
      float f = (float(j) + 1.0) / float(nv);
      t1 = t0 + (sa - t0) * f * f;
      if (runShare > 0.0) t1 = t0 + (sa - t0) * airRunOf(f, o, d, t0, sa, runShare);
    } else if (j < nv + ns) {
      float f = (float(j - nv) + 1.0) / float(ns);
      t1 = sa + (sb - sa) * f * f;
      if (runShare > 0.0) t1 = sa + (sb - sa) * airRunOf(f, o, d, sa, sb, runShare);
    } else {
      float f = (float(j - nv - ns) + 1.0) / float(nf);
      t1 = sb + (tmax - sb) * f * f;
      if (runShare > 0.0) t1 = sb + (tmax - sb) * airRunOf(f, o, d, sb, tmax, runShare);
    }
    j++;
    float dt = t1 - prev;
    vec3 p = o + d * (prev + 0.5 * dt);
    prev = t1;
    float r = length(p);
    float h = max(r - RG, 0.0);
    vec4 dens = densities(h) * vec4(dt, dt, dt, 1.0);
    od += 0.5 * dens.xyz;
    float scM = betaM * dens.y;
    // The clouds' shadows, by their mean (shadeMean): below the tops, a deck
    // lets through little of the light (the table has no place for them;
    // without this, the air under a deck shone orange at its far edge at dusk).
    float direct = shadeMean(p, h);
    if (sharp) {
      if (uSunI > 0.0) addSharp(p, od, dens, scM, extM, sunD, uSunI * gain * (sunLight ? direct : 1.0), S);
      if (uMoonI > 0.0) addSharp(p, od, dens, scM, extM, moonD, uMoonI * gain * (sunLight ? 1.0 : direct), M);
    } else {
      for (int k = 0; k < 3; k++) Tv[k] = exp(-(uBR[k] * od.x + extM * uMA[k] * od.y + uBO[k] * od.z));
//[ middle clouds
      float low = 1.0 - smoothstep(0.6, 2.0, h), sky = (low > 0.0 ? mix(1.0, underAt(p.xz), low) : 1.0) * midUnder(h);
      // (What the layer scatters down, from the light its shadows are of: see midDeck.)
      airDeck = sunLight ? midDeck(h, dot(p, sunD) / r, p.xz) : 0.0;
//| without
      float low = 1.0 - smoothstep(0.6, 2.0, h), sky = low > 0.0 ? mix(1.0, underAt(p.xz), low) : 1.0;
//]
      onceOn = sunLight;
      if (uSunI > 0.0) addLight(p, r, h, od, dens, scM, extM, sunD, uSunI * gain, sunLight ? direct : 1.0, sky, phaseSun, d, Tv, L);
      onceOn = !sunLight;
//[ middle clouds
      airDeck = sunLight ? 0.0 : midDeck(h, dot(p, moonD) / r, p.xz);
//]
      if (uMoonI > 0.0) addLight(p, r, h, od, dens, scM, extM, moonD, uMoonI * gain, sunLight ? 1.0 : direct, sky, phaseMoon, d, Tv, L);
//[ middle clouds
      airDeck = 0.0;
//]
    }
    od += 0.5 * dens.xyz;
  }
#if Q_LUT_MRT > 4
  outLut0 = sharp ? S[0] : L[0];
  outLut1 = sharp ? S[1] : L[1];
  outLut2 = sharp ? S[2] : L[2];
  outLut3 = sharp ? M[0] : vec4(od, 0.0);
  outLut4 = sharp ? M[1] : lightOnce[0];
  outLut5 = sharp ? M[2] : lightOnce[1];
  outLut6 = lightOnce[2];
#else
  int part = int(uLutPart + 0.5);
  outLut0 = part == 0 ? L[0] : part == 1 ? lightOnce[0] : part == 2 ? S[0] : M[1];
  outLut1 = part == 0 ? L[1] : part == 1 ? lightOnce[1] : part == 2 ? S[1] : M[2];
  outLut2 = part == 0 ? L[2] : part == 1 ? lightOnce[2] : S[2];
  outLut3 = part == 0 ? vec4(od, 0.0) : M[0];
#endif
}
#elif defined(SKY_LIGHT)
// One texel of uSkyLight: the sky's light (the sun's part) on a white
// matt surface facing up (its irradiance over pi), from 64 directions over
// the sky by the cosine, against 2 cloudSky.
// (The directions' loop has a bound the compiler cannot know: with 64,
// Microsoft's compiler tried to unroll it and kept it as a loop anyway,
// after 2.2 s; now 0.2 s.)
vec4 skyLightTexel(ivec2 ij) {
  float h = CB + (CT - CB) * float(ij.x) / 15.0;
  vec3 pc = vec3(0.0, RG + h, 0.0);
  vec4 ms[3], S[3];
  cloudSky(h, uSun.y, ms);
  vec4 E = vec4(0.0);
  skyMoon = false;
  for (int j = 0; j < LONG_N(64); j++) {
    float u1 = (float(j / 8) + 0.5) / 8.0, a = 2.0 * PI * (float(j % 8) + 0.5 * float(j / 8 % 2)) / 8.0;
    skyAt(pc, vec3(sqrt(u1) * vec2(cos(a), sin(a)), sqrt(1.0 - u1)).xzy, BETA_M * uHaze, BETA_M * uHaze * MIE_EXT, S);
    E += (ij.y == 0 ? S[0] : ij.y == 1 ? S[1] : S[2]) / 64.0;
  }
  vec4 m = 2.0 * uSunI * (ij.y == 0 ? ms[0] : ij.y == 1 ? ms[1] : ms[2]);
  return mix(vec4(SKY_UNIT), E / max(m, 1e-30), step(1e-30, m)) / uSkyEnc;
}

void main() {
  outColor = skyLightTexel(ivec2(gl_FragCoord.xy));
}
#else
// The ray of this pixel, of the picture's uRes (scale 2: every second
// pixel's, for the first stage of the clouds' light): from the eye o along
// d to tmax, where it leaves the air or meets the sea (ground).
void viewRay(float scale, float spread, vec2 jitter, out vec3 o, out vec3 d, out float tmax, out bool ground) {
  vec2 uv = ((gl_FragCoord.xy * scale + jitter * spread) * 2.0 - uRes) / uRes.y;
  d = normalize(uCam * vec3(uv * uTan, 1.0));
  o = vec3(0.0, RG + uAlt, 0.0);
  // (0 for a ray from above the air that misses it.)
  tmax = max(raySphere(o, d, RT).y, 0.0);
  vec2 tg = raySphere(o, d, RG);
  ground = tg.x > 0.0 && tg.x < 1e8;
  if (ground) tmax = tg.x;
}

#ifdef CLOUD_PASS
// The low clouds along each ray, before the scene, which reads them: on
// its own, the march and the light of the clouds compile in a time of their
// own on Direct3D 11 (ANGLE), beside the scene's (see the cirrus's pass).
void main() {
  shadowAxes();
  vec3 o, d;
  float tmax;
  bool ground;
  viewRay((uStage == 0.0 ? 2.0 : 1.0) * Q_PASS, Q_PASS, uStage == 0.0 ? uMapJitter + uMapNewShift - 0.5 : uJitter, o, d, tmax, ground);
  float Tc = 1.0, tBar = -1.0, sOne = 0.0, sMany = 0.0, sAmb = 0.0, sLean = 0.0;
  vec4 mapA = vec4(-1.0), mapB = vec4(0.0);
  vec2 top = raySphere(o, d, RG + CT), base = raySphere(o, d, RG + CB);
  float ta = max(uAlt > CT ? top.x : uAlt < CB ? base.y : 0.0, 0.0);
  float tb = min(ground ? (uAlt < CB ? -1.0 : base.x) : top.y, uAlt > ORBIT_KM.x ? marchReach(600.0, CT) : 600.0);
  if (uCloud > 0.0 && tb > ta) {
    // (Q_GOLD: the march's jitters over the frames, here and for the
    // light's point (tauStar), step by the golden ratio and the plastic
    // number. IGN shifted along the diagonal each frame runs through its
    // values unevenly at each pixel; with low's long steps the light's point
    // stayed in the mean at rest as a fine diagonal hatch over the bases.)
#if Q_GOLD
    float jitter = fract(ign(gl_FragCoord.xy) + 0.618034 * mod(uPass, 4096.0));
#else
    float jitter = ign(gl_FragCoord.xy + 5.588238 * uPass);
#endif
    clouds(o, d, ta, tb, jitter, Tc, sOne, sMany, sAmb, sLean, tBar, mapA, mapB);
  }
  if (uStage == 0.0) {
    outClouds = uvec4(halfPair(mapA.xy), halfPair(mapA.zw), halfPair(mapB.xy), halfPair(mapB.zw));
  } else {
    outClouds = floatBitsToUint(vec4(tBar, sOne + sMany, sAmb, sLean));
    gl_FragDepth = Tc;
  }
}
//[ middle clouds
#elif defined(MID_MAP)
// The middle clouds' depth straight up, layer 4 of the light's map (see
// midColumns), uRes texels square: of the field as it is (x), smoothed
// over some 300 m (y) and over a kilometre (z).
void main() {
  vec2 w = gl_FragCoord.xy / uRes * 2.0 - 1.0, v = SHADOW_K * w / (1.0 - abs(w));
  vec2 texel = mapTexel(v, uRes);
  // (v along the axes of midColumns: -z and -x; the plane lies level at the eye, each sample on the sphere of its
  // own height, as midColumns looks a place up by its place across. On a parabola of RG, the map was marched too
  // high far off: 0.45 km at 1000 km from under the eye, 2.3 km at 1500, and from some 1000 to 1200 km on it read
  // no column at all. Up to ORBIT_KM.x the parabola still, as the views there were tuned: the sphere moved them by
  // up to 5 levels in a few pixels, the march's own noise, and the places there are within some 1000 km. From
  // there to ORBIT_KM.y it goes over to the sphere (orbitShare), with no jump at 40 km.)
  float vv = dot(v, v);
  float lod = max(log2(0.5 * max(texel.x, texel.y) / TEXEL_KM), 0.0);
  vec3 tau = vec3(0.0);
  const int N = 8;
  for (int i = 0; i < LONG_N(3 * N); i++) {
    float hh = uMid.z + uMid.w * (float(i / 3) + 0.5) / float(N);
    float r = RG + hh;
    float par = -vv / (2.0 * RG) + (hh - uAlt);
    vec3 q = vec3(-v.y, uAlt > ORBIT_KM.x ? mix(par, hh - uAlt - vv / (r + sqrt(max(r * r - vv, 0.0))), orbitShare()) : par, -v.x);
    float den = midExtinction(midDensity(q, max(lod, i % 3 == 0 ? 0.0 : i % 3 == 1 ? 1.8 : 4.0), false, false)) * uMid.w / float(N);
    tau += den * vec3(equal(ivec3(i % 3), ivec3(0, 1, 2)));
  }
  outColor = vec4(tau / (tau + SHADOW_ENC), 0.0);
}
#elif defined(MID_PASS)
// The middle clouds along each ray, before the scene, which reads them as
// its third layer: what gets through (Tm), the light they send to the eye
// per unit of the light's (sSun) and of the sky's on a white matt surface
// (sAmb), the mean distance it comes from (tMid; negative: none), and how
// far about that mean it comes from (tWide, the standard deviation).
// The light at each sample, from optical depths alone: towards the light
// (five steps that grow, then the column's share aslant), and the column
// over and under the place (midColumn).
//  - scattered once, through tauS;
//  - the aureole and two octaves of the next orders, through thin cloud;
//  - two streams through the layer as a slab that keeps all it scatters
//    (midThrough): what goes on away from the light (seen from the far
//    side: a base by day, white where the column is thin, grey where it is
//    deep), and what comes back (seen from the light's side: the tops by
//    day), the more the more cloud lies behind the place.
void midClouds(vec3 o, vec3 d, float ta, float tb, float plan, float jitter, out float Tm, out float sSun, out float sAmb, out float tMid, out float tWide) {
  const int MID_STEPS = 128;
  const float DS_REL = 0.006, K = COLUMN;
  // (The shortest step: 20 m from outside the layer, 40 m from within it, where every ray starts in the layer and the
  // first steps were most of the pass's time; changing over the first 150 m outside. With it goes the noise's level of
  // detail, and so the crisp heaps near the eye: from within, the cells near the eye are soft.)
  float outside = smoothstep(0.0, 0.15, max(uMid.z - uAlt, uAlt - uMid.z - uMid.w)), DS_NEAR = mix(0.04, 0.02, outside), above = smoothstep(0.0, 0.15, uAlt - uMid.z - uMid.w);
  Tm = 1.0; sSun = 0.0; sAmb = 0.0; tMid = -1.0; tWide = 0.0;
  float pix = 2.0 * uTan / uRes.y * PASS_PIX;
  float knee = DS_NEAR / DS_REL;
  // (Planned to where the ray leaves the layer's top, or twice as far as it goes, if that is less: a ray that just
  // meets the base ends at half the way to the top, and the steps do not jump there, a line across the picture.)
  float rel = max(DS_REL, log(max(plan, knee) / max(ta, knee)) / 88.0);
  // (And ten steps at least through the layer where the ray crosses it (cross): the steps grow with the distance, and
  // from 20 km over the layer and more one was longer than the ray's whole way through it. A ray then met a cell in
  // some frames and none in others, by its jitter: from 40 km the cells were a dim grey-blue grain, white and solid from
  // 11 km, in a checker of the jitter where the mean over the frames holds to the frame.)
  float cross = (tb - ta) / 10.0;
  float ds = max(DS_NEAR, min(ta * rel, cross));
  float extPrev = -1.0, sunPrev = 0.0, ambPrev = 0.0, came = jitter * 2.5 * ds, t = ta + came, wsum = 0.0, tsum = 0.0, t2sum = 0.0, walk = 0.0;
  float mu = dot(d, uLight);
  // (A level layer seen aslant: a pixel covers more of it along the view, and the noise is read that much smoother, up to
  // 2.5 times: at 70 to 80 degrees from the zenith the cells were a shimmer of dots.)
  float steep = abs(dot(d, normalize(o + d * ta))), aslant = min(inversesqrt(max(steep, 0.03)), 2.5);
  // (Through the thinnest cloud in longer steps, on a shallow ray only: along the layer thin cloud is smooth for a long
  // way; across it the soft base is a few steps deep, and longer ones made it flicker from frame to frame.)
  float thinStep = mix(2.5, 1.0, smoothstep(0.1, 0.3, steep));
  // (Towards the sun the march goes on through thick cloud: its disc shows through a depth of 10. Elsewhere it ends where
  // 0.03 gets through: from there on the samples take no light, see below.)
  float least = mu > 0.9995 ? 1e-6 : 0.03;
  float ph = 0.5 * hg(mu, 0.9) + 0.4 * hg(mu, 0.6) + 0.1 * hg(mu, -0.3), phWide = hg(mu, 0.45);
  for (int i = 0; i < LONG_N(MID_STEPS); i++) {
    if (t >= tb || Tm < least) break;
    // (A sheet is smooth: three times the steps, and three steps towards the light.)
    // (Half as long again from some 10 km on: the far field, where a step is still a fraction of a cell.)
    ds = max(DS_NEAR, min(t * rel * (1.0 + 0.5 * smoothstep(4.0, 10.0, t)), cross)) * mix(3.0, 1.0, uMid.y);
    // (From over the layer, the noise as fine as a pixel within 1.5 km, by degrees to 5 km, and down to an eighth of a
    // step: the tops just under the eye were smooth, without billows. From within, no finer than a quarter of a step:
    // there the cloud about the eye is most of the picture, and finer noise than the steps meet is its grain. Nor from
    // below: so fine, the cells 5 km over the eye counted as near (near2 in midDensity), all heap, with torn outlines.)
    float lod = log2(max(0.8 * pix * t * mix(aslant, 1.0, above * (1.0 - smoothstep(1.5, 5.0, t))), mix(0.25, 0.12, above) * ds) / TEXEL_KM);
    vec3 p = d * t;
    float den = midDensity(p, lod, true, true), lump = midLump, gap = midGap, colCells = midCol;
    vec2 sides = midSides;
    if (den >= 0.06 && came > 1.5 * ds) {
      // Strode into a cloud: back, and walk.
      walk = t;
      t -= came - ds;
      came = ds;
      continue;
    }
    // (Clear air: a stride of 2.5 steps only where the column has no cloud, or none within the stride's rise or fall
    // (midGap); else a step. Striding wherever a sample was clear, the march stepped over thin sheets in some frames and
    // met them in others: a flicker in flight, and less cloud in the picture than in the field. And after stepping back,
    // steps as far as the place of the hit. Each sample counts for the way come to it (came).)
    if (den <= 0.0) {
      if (extPrev > 0.0) {
        // (Out of the cloud: the way come counts too, lit as the last sample.)
        float a = 1.0 - exp(-0.5 * extPrev * came), w = Tm * a, tw = t - 0.5 * came;
        sSun += w * sunPrev;
        sAmb += w * ambPrev;
        wsum += w;
        tsum += w * tw;
        t2sum += w * tw * tw;
        Tm *= 1.0 - a;
      }
      extPrev = 0.0;
      came = (t < walk || gap < 2.5 * ds * steep + 0.03 ? 1.0 : 2.5) * ds;
      t += came;
      continue;
    }
    float len = ds * (den < 0.06 ? thinStep : 1.0);
    // (The way come, at the mean of the densities at its two ends: at the sample's own alone, what a ray took from a soft
    // edge a few steps wide hung on where its samples fell, anew each frame: a grain that the mean over the frames cannot
    // take from cloud near the eye in flight, see the scene. The first sample's way counts at its own.)
    float ext = midExtinction(den), a = 1.0 - exp(-0.5 * (ext + (extPrev < 0.0 ? ext : extPrev)) * came), w = Tm * a;
    extPrev = ext;
    if (Tm > 0.03) {
      vec3 P = o + p, upv = normalize(P);
      float sunUp = dot(upv, uLight);
      // (fromUp: how far the light comes from above the level here, 0 to 1, over 3 degrees each way. The column the light
      // goes through is the share over the place (from above) or under it (from below): switched at the level, the side
      // of the layer that the light had set just over the horizon met the side that it had just under it in a straight
      // seam across the layer, pink against lavender, fixed in the world, while the sun stood at 0 degrees.)
      float fromUp = smoothstep(-0.05, 0.05, sunUp);
      float tf = clamp((heightAt(p) - uMid.z) / uMid.w, 0.0, 1.0);
      // (The steps end where the light's line leaves the layer, at the latest: grown with the distance alone, the last and
      // longest stood outside it from some 10 km on, and the layer was lit there as if thin, from an arc across the sky on.)
      // (Among cells, where it leaves the cell's own top or floor, and the share is the cell's: the steps then span the cell
      // the place is in, whatever its height. Planned to the layer's top, the last and longest step stood over a cell of
      // 150 m, the depth towards the light came out a third too small, and a cell from below was white to its middle.)
      float towards = mix(sides.x, sides.y, fromUp), share = mix(mix(tf, 1.0 - tf, fromUp), towards / (sides.x + sides.y), uMid.y);
      // (And MID_SHADE.z up at the least: a place on a cell's top or side has its column's top just over it, the steps
      // ended there, and no cell shaded its neighbour or its own far side: from above at a low sun the field was white
      // all over, without relief.)
      float reach = mix(tf, 1.0 - tf, fromUp) * uMid.w;
      reach = mix(reach, max(towards, min(reach, MID_SHADE.z)), uMid.y) / max(abs(sunUp), 0.1);
      // (Each step `longer` times the one before, 5 in a sheet, which is smooth, and 3 among cells, by the form; the
      // first so long that three of them reach as far. Among cells two, which reach as far: a cell is a few steps deep,
      // and with the floor under the cells the third was a twelfth of the frame from below on Direct3D 11.)
      float longer = mix(5.0, 3.0, uMid.y);
      float tauS = 0.0, s = min(max(0.03, 0.004 * t), reach / mix(1.0 + longer + longer * longer, 1.0 + longer, uMid.y)), acc = 0.0;
      // (None for the cells' thinnest cloud, a veil or a rim: it is lit as the layer's column says.)
      for (int k = 0; k < LONG_N(den < 0.1 * uMid.y ? 0 : Tm < mix(0.3, 1.01, uMid.y) ? 2 : 3); k++) {
        // (The first with the cells' fine noise: the lumps shade one another.)
        // (Among cells half a level and a level finer than in a sheet: read over three and more cells, the depth towards
        // the light was the same on a cell's lit side and on its far side.)
        tauS += midExtinction(midDensity(p + uLight * (acc + 0.5 * s), lod + mix(1.5 + float(k), 0.5 + 0.5 * float(k), uMid.y), k < 1, false)) * s;
        acc += s;
        s *= longer;
      }
      // (Past the steps, the rest of the layer on that side as a slab.)
      vec3 pe = p + uLight * acc;
      float te = clamp((heightAt(pe) - uMid.z) / uMid.w, 0.0, 1.0), slant = max(abs(sunUp), 0.1);
      // (Less among cells: light comes in through the gaps between them.)
      tauS += mix(1.0, 0.4, uMid.y) * midColumn(o + pe) * mix(te, 1.0 - te, fromUp) / slant;
      float cv = dot(d, upv);
      // (The column by the lumps: the map of the columns is of the field without them. Only seen from under or over the
      // layer and from some way off: from within and aslant, a lump's column showed as a grey disc.)
      // (A cell's own column, of its map at this very place (midCol), MID_SHADE times: the light's map is too coarse for
      // cells some kilometres off, and with its columns a field from below was white lumps with grey blots that kept to
      // no cell. So the pass shades each cell by itself: grey in its thick middle, white where it is thin, at its rim.
      // More than its depth alone says: a cell's sides let light out, and its middle is the greyer for it.)
      // (own: only where the view is not level, or from some kilometres on. The column straight up says how deep a cell
      // is for an eye under it or over it; seen level from within the layer, a cell near the eye wore its thick middle as
      // a grey disc with a hard rim on its side, a barrel. There the layer's column from the light's map stands in, as
      // in a sheet, and the cell is a soft white puff.)
      float own = uMid.y * max(smoothstep(0.05, 0.25, abs(cv)), smoothstep(3.0, 8.0, t)), greyer = mix(1.0, MID_SHADE.x, own);
      float col = mix(own < UNSEEN(1.0) ? midColumn(P) : 0.0, MID_SHADE.x * colCells, own) * mix(1.0, max(2.0 * lump, 0.1), 0.4 * smoothstep(0.15, 0.5, abs(cv)) * smoothstep(0.3, 1.5, t));
      // (The light's cosine to the layer, for the light that falls on it: no less than 0.35 for cells, whose sides a low
      // light falls on. For a sheet, m, for what goes through to its base, by the light's height alone: a level
      // sheet, however it swells, takes no more of a beam than the beam brings to a level plane over it. With no less
      // than MID_SHEET_SUN, as until #146, a sun 0 to 3 degrees up brought the base 4 to 8 times that, of its red
      // light, and the sheet from below was an even salmon wall where photographs show it slate grey, warm only
      // towards the sun. mTop, for what comes back out of its top, keeps MID_SHEET_SUN: the top from above at sunset
      // stays as it was, lit pink.)
      // (slab: a sheet seen from below, by the form and the view (wd: how far the view looks up), and wherever the eye
      // is under the layer: a far base seen a few degrees up is a base too.)
      float wd = smoothstep(-0.25, 0.25, cv), slab = max(wd, smoothstep(0.0, 0.15, uMid.z - uAlt)) * (1.0 - uMid.y);
      float mTop = max(abs(sunUp), mix(MID_SHEET_SUN, 0.35, uMid.y)), m = mix(mTop, abs(sunUp), slab);
      // Two streams through the layer as a slab that keeps all it scatters
      // (Eddington's): of the light on its sun side, e0 / (1 + K col) comes
      // out of the far side; at a place with `over` of the column behind it
      // towards the light, the stream away from the light is that times
      // 1 + K (col - over), and the stream back K (col - over) times it.
      // The eye sees the first looking towards the light's side of the
      // layer, less the light not yet scattered (that is the first term
      // below), and the second from that side: by the view's cosine to the
      // middle between the light and the layer's normal on its side (a
      // cell's side towards the sun shows what comes back, from below too).
      // So a cell seen from below is white where it is thin and a soft grey
      // in its thick middle.
      // (The depth behind a place is the less of its own share of the column and the depth along the light, upright: the
      // lumps shade one another, and along a low sun's line the depth is many cells', not the layer's.)
      // (Upright: times the cosine that the column aslant was divided by, for a sheet. Times m, whose floor is higher,
      // the depth of an even sheet under a sun lower than 20 degrees came out more than its own column, as if a
      // neighbour shaded it: the sun's light through it fell away as the sun sank (to a fifth at 8 degrees, through a
      // depth of 8), the sky's stayed, and the sheet turned blue. Cells keep m: their look was set with it.)
      // (greyer: among cells the depth towards the light counts as often as the cell's column does, MID_SHADE.)
      float upright = greyer * tauS * mix(slant, m, uMid.y);
      float over = min(upright, col * share), e0 = midThrough(col, m);
      // (What lies towards the light beyond the place's own column, a neighbour or a lump, shades both, softly. Little
      // in a sheet: the light spreads sideways in it on its way through, and a thick place does not shade the
      // base of its neighbour as a cell shades a cell.)
      // (Among cells much, and with some light left in the deepest shade; low: less of the sky's light and of what
      // comes back in the seams and troughs, which the cells about them hide from the sky. MID_RELIEF.)
      float shade = 1.0 / (1.0 + mix(1.0, MID_RELIEF.z, uMid.y) * K * max(upright - over, 0.0));
      shade += MID_SHADOW * uMid.y * (1.0 - shade);
      float low = 1.0 - (1.0 - MID_RELIEF.x) * own * (1.0 - smoothstep(0.0, MID_RELIEF.y, sides.x));
      float on = shade * min(e0 * (1.0 + K * (col - over)), 1.0), onD = max(on - exp(-tauS), 0.0), up = low * shade * midThrough(col, mTop) * K * (col - over);
      float c = clamp(0.5 + 0.9 * dot(d, normalize((2.0 * fromUp - 1.0) * upv + uLight)), 0.0, 1.0);
      // (A sheet seen from the side away from the light shows what came through it whichever way the eye looks: its
      // base, looking up and away from a low sun, took a share of the stream that goes back, nothing there, and was
      // darker and bluer than towards the sun.)
      c = mix(c, 1.0, mix(1.0 - wd, wd, fromUp) * (1.0 - uMid.y));
      // (limb: what comes through a thick slab leaves it brighter straight down than aslant, by 1 + 1.5 times the
      // view's cosine to the vertical over 2 (Eddington's, as the two streams; a flux the same as an even radiance's,
      // for a base seen from below, slab). Even, as until #146, the far base near the horizon was as bright as the
      // base overhead, the haze before it took the blue of its light away and gave back less than it took, and the
      // sheet from 0.3 km at noon turned cream towards the horizon where photographs go grey to blue-grey and darker.)
      float limb = mix(1.0, 0.5 + 0.75 * max(cv, 0.0), slab);
      // Scattered once; the aureole (the droplets send half of what they
      // scatter on within a degree: that light fades half as fast, and is
      // the small glow round a sun seen through a veil); then the next
      // orders as two octaves of the first (Wrenninge's: each of half the
      // light, through 0.4 of the depth, with half the forward lean): the
      // glow of thin cloud about the sun and the light in a cell's rim;
      // then the two streams.
      float sun = ph * exp(-tauS) + 0.2 * hg(mu, 0.98) * (exp(-0.5 * tauS) - exp(-tauS)) + mix(1.0, shade, MID_RELIEF.w * uMid.y) * (0.5 * phWide * exp(-0.4 * tauS) + 0.25 * hg(mu, 0.2) * exp(-0.16 * tauS)) + limb / PI * mix(mTop * up, m * onD, c);
      // The sky's light, as two streams too: from above, and what the sea,
      // the low clouds and the air below send up.
      float above = col * (1.0 - tf), under = col * tf, thru = 1.0 / (1.0 + K * col);
      float down = (1.0 + K * under) * thru, upG = (1.0 + K * above) * thru;
      float ground = groundAt(p.xz);
      // (In the unit the low clouds' sky light was set in against photographs, SKYV.x: with the slab's alone, a fifth
      // to a half of theirs, the middle clouds at dusk, lit by the sky alone, were darker than the low cumulus under
      // them and than the sea between them, though higher up and nearer the light.)
      float amb = SKYV.x * (low * mix(down - thru, down, wd) + ground * mix(upG, upG - thru, wd));
      // A sheet seen from below (sheet: by the form and the view) is lit through itself alone: of the sky's light on
      // its top, what the slab lets through, once, not SKYV.x times; and of all that came down through it, the sun's
      // and the sky's, what the sea and the low clouds send back up and the sheet sends down again (back), each in
      // its own colour. (With SKYV.x and the ground's share counted in the sky's light alone, the sky's blue was 2.5
      // times what a slab lets through: a third to a half of the sheet's light with the sun at 19 degrees, where
      // photographs of an altostratus from below are grey at every height of the sun. Cells keep it: the sky lights
      // their bases through the gaps between them.)
      float back = ground * (upG - thru), sheet = slab;
      amb = mix(amb, (down + thru * back) * limb, sheet);
      sun += sheet * fromUp * m / PI * shade * e0 * back * limb;
      // (Light from under the level here, from a sun just under it: on its way it went down through the layer further
      // towards the sun, and on under it; of a sheet it lights the base only where the layer there lets it through,
      // at the far edge of a sheet or through a gap: midSlant reads the column along that way. Without it, the base
      // was lit from below wherever the sun stood under the level at its place, through no cloud at all: half the
      // sheet in view was salmon with the sun 0 degrees up.)
      // (For a base seen from below, slab: from above, the top keeps its light as it was.)
      if (fromUp < 1.0 && slab > 0.0) {
        float mf, cf = midSlant(P, 1, 0.5, mf);
        sun *= mix(1.0, mix(exp(-cf / mf), 1.0, fromUp), slab);
      }
      sSun += w * sun;
      sAmb += w * amb;
      sunPrev = sun;
      ambPrev = amb;
    }
    wsum += w;
    tsum += w * t;
    t2sum += w * t * t;
    Tm *= 1.0 - a;
    came = len;
    t += len;
  }
  if (Tm < least) Tm = 0.0;
  if (wsum > 1e-4) {
    tMid = tsum / wsum;
    tWide = sqrt(max(t2sum / wsum - tMid * tMid, 0.0));
  }
}
void main() {
  vec3 o, d;
  float tmax;
  bool ground;
  viewRay(Q_PASS, Q_PASS, uJitter, o, d, tmax, ground);
  float Tm = 1.0, tMid = -1.0, sSun = 0.0, sAmb = 0.0, tWide = 0.0;
  float lo = uMid.z, hi = uMid.z + uMid.w;
  vec2 top = eyeSphere(o, d, hi), base = eyeSphere(o, d, lo);
  bool down = base.x > 0.0 && base.x < 1e8;
  float ta = uAlt > hi ? (top.x > 0.0 && top.x < 1e8 ? top.x : 1e9) : uAlt < lo ? (ground ? 1e9 : base.y) : 0.0;
  float reach = marchReach(400.0, hi), tb = min(uAlt >= lo && down ? base.x : top.y, reach);
  if (uMid.x > 0.0 && tb > ta) midClouds(o, d, ta, tb, min(min(top.y, 2.0 * tb), reach), ign(gl_FragCoord.xy + 5.588238 * uPass), Tm, sSun, sAmb, tMid, tWide);
  // The sun's disc through the layer. The picture's sun is SUN_DIM times
  // dimmer than the real one (SUN_L against ISUN over the disc's solid
  // angle), white on the screen all the same; so through cloud it stays
  // white as long as the real one would, to a depth of ln SUN_DIM, 5, and
  // fades from there: a small white disc in a grey veil up to a depth of 10.
  const float SUN_DIM = ISUN / (PI * SUN_R * SUN_R) / SUN_L;
  if (length(cross(d, uSun)) < SUN_R + 0.0004 && dot(d, uSun) > 0.0) Tm = min(Tm * SUN_DIM, 1.0);
  outMid = floatBitsToUint(vec4(tMid, sSun, sAmb, tWide));
  gl_FragDepth = Tm;
}
//]
#else
void main() {
  shadowAxes();
  vec3 o, d;
  float tmax;
  bool ground;
  viewRay(1.0, 1.0, uJitter, o, d, tmax, ground);
  tAir = airIn(o, d, tmax);
#if Q_AIR_LUT
  if (lutHeightShare() > 0.0) {
    lutD = d;
    lutRay = lutRayOf(o, d, tAir);
  }
#endif

  float betaM = BETA_M * uHaze;
  float extM = betaM * MIE_EXT;

  // The clouds first. They enter the march through the air below as one
  // layer at distance tBar: it sends the light C and lets Tc through. The
  // high, thin cloud is a second layer: tHigh, H, Th. Both come from their
  // passes (uPasses).
  float Tc = 1.0, tBar = -1.0, Th = 1.0, tHigh = -1.0;
  // The sunlight on the clouds (lit, its depth through the air above, and
  // sOne + sMany): added once the thin cloud's shadow on them is known.
  bool cloudLit = false;
  vec3 cloudOl = vec3(0.0);
  float cloudSun = 0.0;
//[ middle clouds
  float cloudAmb = 0.0, midDown = 0.0;
//]
  vec4 C[3] = vec4[3](vec4(0.0), vec4(0.0), vec4(0.0));
  vec4 H[3] = vec4[3](vec4(0.0), vec4(0.0), vec4(0.0)), HM[3] = H;
  if (uCloud > 0.0) {
    ivec3 here = ivec3(gl_FragCoord.xy / Q_PASS, 1);
    uvec4 cl = texelFetch(uPasses, here, 0);
    Tc = texelFetch(uPassDepth, here, 0).r;
    tBar = uintBitsToFloat(cl.x);
    float sAmb = uintBitsToFloat(cl.z), sLean = uintBitsToFloat(cl.w);
//[ middle clouds
    cloudAmb = sAmb;
//]
    if (tBar > 0.0) {
      // The colours of the light there: sunlight through the air above,
      // and skylight (the multiple-scattering table is the mean sky).
      vec3 pc = o + d * tBar;
      float rc = length(pc);
      bool lit = uLightI > 0.0 && raySphere(pc, uLight, RG).y < 0.0;
      cloudOl = lit ? depthToTop(pc, uLight) : vec3(0.0);
      cloudLit = lit;
      cloudSun = uintBitsToFloat(cl.y);
      vec4 msS[3], msM[3], lhS[3], lvS[3];
      cloudSky(rc - RG, dot(pc, uSun) / rc, msS);
      cloudSky(rc - RG, dot(pc, uMoon) / rc, msM);
      msLean(rc - RG, dot(pc, uSun) / rc, lhS, lvS);
      float sh = clamp((rc - RG - CB) / (CT - CB), 0.0, 1.0) * 15.0 / 16.0 + 0.5 / 16.0;
      for (int k = 0; k < 3; k++) {
        vec4 unit = uSkyEnc * textureLod(uSkyLight, vec2(sh, (float(k) + 0.5) / 3.0), 0.0);
        // The sky's light on a face is the mean light plus twice its lean
        // along the face's normal (a first moment: msLean); the light from
        // above is in the table already, so only the lean towards the sun's
        // side is added here (sLean). A face turned away keeps at least a
        // quarter: there the sky above still lights it, where a first moment
        // would leave nothing of the red.
        vec4 sky = unit * max(2.0 * sAmb * msS[k] + 4.0 * sLean * lhS[k], 0.5 * sAmb * msS[k]);
        C[k] = uSunI * sky + SKY_UNIT * sAmb * (2.0 * uMoonI * msM[k] + 0.5 * uNight * pow(uWL[k], vec4(-3.0)));
      }
    }
  }
  if (uCirrus > 0.0) {
    // (The pass's pixel whose ray fell nearest this one's: see CI_JIT.)
    ivec2 last = ivec2(ceil(uRes / Q_CI_PASS)) - 1;
    ivec3 here = ivec3(clamp(ivec2(floor((gl_FragCoord.xy + uJitter) / Q_CI_PASS - CI_JIT)), ivec2(0), last), 0);
    uvec4 ci = texelFetch(uPasses, here, 0);
    Th = texelFetch(uPassDepth, here, 0).r;
    tHigh = uintBitsToFloat(ci.x);
    if (tHigh >= 0.0) cirrusLight(o, d, extM, tHigh, ci.yzw, H, HM);
  }
//[ middle clouds
  // The middle clouds: a third layer, tMid, M, Tm (see MID_PASS).
  float Tm = 1.0, tMid = -1.0, midSun = 0.0, midWide = 0.0;
  bool midLit = false;
  vec3 midOl = vec3(0.0);
  vec4 M[3] = vec4[3](vec4(0.0), vec4(0.0), vec4(0.0));
  if (uMid.x > 0.0) {
    ivec3 here = ivec3(gl_FragCoord.xy / Q_PASS, 2);
    uvec4 mi = texelFetch(uPasses, here, 0);
    Tm = texelFetch(uPassDepth, here, 0).r;
    tMid = uintBitsToFloat(mi.x);
    vec2 midSA = vec2(uintBitsToFloat(mi.y), uintBitsToFloat(mi.z));
    midWide = uintBitsToFloat(mi.w);
    // Cloud within 2 km of the eye, by degrees from 0.8 km: the mean of the
    // pass over the pixel and the eight around it. In flight such cloud
    // passes what is behind it by pixels a frame, a soft rim over the sea or
    // the sky is two things that move apart, and the mean over the frames
    // can hold one of them at most (see the distance, below): there the
    // pass's grain, new each frame, showed as a stipple. The grain is spread
    // evenly over any three by three pixels (ign), so their mean takes most
    // of it; and cloud so near is soft by itself.
    if (max(uMid.z - uAlt, uAlt - uMid.z - uMid.w) < 2.0) {
      ivec2 last = ivec2(ceil(uRes / Q_PASS)) - 1;
      float wc = tMid > 0.0 ? 1.0 - Tm : 0.0, k = tMid > 0.0 ? 1.0 - smoothstep(0.8, 2.0, tMid) : 0.0;
      vec4 sum = vec4(Tm, midSA, wc);
      float ts = wc * tMid;
      for (int j = 0; j < 9; j++) {
        if (j == 4) continue;
        ivec3 at = ivec3(clamp(here.xy + ivec2(j % 3 - 1, j / 3 - 1), ivec2(0), last), 2);
        uvec4 mj = texelFetch(uPasses, at, 0);
        float Tj = texelFetch(uPassDepth, at, 0).r, tj = uintBitsToFloat(mj.x), wj = tj > 0.0 ? 1.0 - Tj : 0.0;
        sum += vec4(Tj, uintBitsToFloat(mj.y), uintBitsToFloat(mj.z), wj);
        ts += wj * tj;
        if (tj > 0.0) k = max(k, 1.0 - smoothstep(0.8, 2.0, tj));
      }
      if (k > 0.0) {
        sum /= 9.0;
        ts /= 9.0;
        float wt = mix(wc, sum.w, k);
        tMid = wt > 1e-5 ? mix(wc * tMid, ts, k) / wt : tMid;
        Tm = mix(Tm, sum.x, k);
        midSA = mix(midSA, sum.yz, k);
      }
    }
    if (tMid > 0.0) {
      vec3 pc = o + d * tMid;
      float rc = length(pc), sAmb = midSA.y;
      midLit = uLightI > 0.0 && raySphere(pc, uLight, RG).y < 0.0;
      midOl = midLit ? depthToTop(pc, uLight) : vec3(0.0);
      midSun = midSA.x;
      vec4 msS[3], msM[3];
      cloudSky(rc - RG, dot(pc, uSun) / rc, msS);
      cloudSky(rc - RG, dot(pc, uMoon) / rc, msM);
      for (int k = 0; k < 3; k++) {
        // (The sky's unit from its table's highest height, CT.)
        vec4 unit = uSkyEnc * textureLod(uSkyLight, vec2(15.5 / 16.0, (float(k) + 0.5) / 3.0), 0.0);
        M[k] = uSunI * unit * 2.0 * sAmb * msS[k] + SKY_UNIT * sAmb * (2.0 * uMoonI * msM[k] + 0.5 * uNight * pow(uWL[k], vec4(-3.0)));
      }
    }
  }
//]
  float mu = dot(d, uSun);
  vec3 phaseSun = phases(mu);
  vec3 phaseMoon = phases(dot(d, uMoon));

  // What the clouds leave of the light of the sky in the low air.
  // The clouds shade the air below their tops (see cloudShadow). Light
  // scattered once by the air there is sampled more finely than the march
  // below: SHAFTS samples of the shadow over that part of the ray, ca to
  // cb, denser near the eye, at new places each frame. Each step of the
  // march takes the mean light of those that fall in it (weighed by the
  // air's scattering there), or reads the map once if none does.
  const int SHAFTS = Q_SHAFTS;
  float ca = 0.0, cb = -1.0;
//[ middle clouds
  if ((uCloud > 0.0 || uMid.x > 0.0) && uLightI > 0.0) {
    // (With middle clouds, the air below them.)
    float shTop = uMid.x > 0.0 ? uMid.z : CT;
    vec2 ct = eyeSphere(o, d, shTop);
    if (uAlt < shTop) cb = ct.y;
//| without
  if (uCloud > 0.0 && uLightI > 0.0) {
    vec2 ct = eyeSphere(o, d, CT);
    if (uAlt < CT) cb = ct.y;
//]
    else if (ct.x >= 0.0 && ct.x < 1e8) { ca = ct.x; cb = ct.y; }
    cb = min(cb, tmax);
  }
#if Q_GOLD
  float shaftJitter = fract(ign(gl_FragCoord.xy + 11.0) + 0.618034 * mod(uPass, 4096.0));
#else
  float shaftJitter = ign(gl_FragCoord.xy + 3.137 * uPass + 11.0);
#endif
  int shaft = 0;
  // The thin cloud is not in the map: its shadow on the clouds (dim), and
  // where the ray meets the sea, which dims the air near the sea and shades
  // the sea below; and its depth towards the sun, which dims the glare (see
  // there). The shadow is the depth between the point and the light, as
  // direct light feels it: ice scatters mostly forward, and that light
  // still arrives, so half of the depth counts; the width of the sun and
  // the light scattered forward blur the fibres' shadows into their mean.
  // One loop reads them all: each call of cirrusDepth is a copy of the
  // cirrus's code for the compiler, and Microsoft's (ANGLE on Direct3D 11)
  // took 13.7 s over the scene's program with three copies, 8 s with one.
  float ciCloud = 0.0, ciSea = 0.0, ciGlare = 0.0;
//[ middle clouds
  float ciMid = 0.0;
//]
  bool glareCi = uSunI > 0.0 && mu > 0.9 && raySphere(o, uSun, RG).y < 0.0 && uCirrus > 0.0 && uAlt < CI_HI;
  vec3 glarePc = o + uSun * raySphere(o, uSun, RG + max(0.5 * (CI_LO + CI_HI), uAlt)).y;
#if Q_CI_SHADE
//[ middle clouds
  for (int i = 0; i < CI_N(4); i++) {
    bool want = i == 0 ? cloudLit && uCirrus > 0.0 : i == 1 ? uCirrus > 0.0 && uLightI > 0.0 && ground && Tc > 0.0 : i == 2 ? glareCi : midLit && uCirrus > 0.0;
//| without
  for (int i = 0; i < CI_N(3); i++) {
    bool want = i == 0 ? cloudLit && uCirrus > 0.0 : i == 1 ? uCirrus > 0.0 && uLightI > 0.0 && ground && Tc > 0.0 : glareCi;
//]
    if (!want) continue;
//[ middle clouds
    vec3 p = i == 0 ? o + d * tBar : i == 3 ? o + d * tMid : o + d * tmax;
//| without
    vec3 p = i == 0 ? o + d * tBar : o + d * tmax;
//]
    // (On the low clouds, from near where the ray crosses 1.1 km, not from
    // the mean place it met them: with the sun at 3 degrees a place 50 m
    // higher takes the shadow of cirrus 1 km farther off, and on a soft
    // deck, whose mean place jumps from pixel to pixel, the shadow's edge
    // stood in steps. The way along the ray is the height to go over the
    // ray's slope there, s, less where the ray is nearly level (s^2 +
    // 0.03^2 for s^2), and at most 10 km. Where the ray crossed 1.1 km, if
    // within 30 km, with the eye near the clouds' height the place jumped
    // from that crossing to the cloud across one row, and raced along the
    // ray over the rows where the ray grazes that height: a thin dark line
    // and flat bright slabs across the clouds a degree below the eye's
    // level.)
    if (i == 0) {
      // (From 1 to 1.4 km over that height, on a tower, the place moves less and less, and the ray counts as level
      // over a wider range of slopes, 0.03 and 0.15 for each km more: a tower's side 2 km over it took the cirrus's
      // shadow from 10 km behind it just over the eye's level and from 10 km before it just under, and a
      // razor-straight dark line crossed the tower there at dusk, with a pale cap above it. A tower's edge is hard:
      // its mean place does not jump.)
      // (Not on rays within some 3 to 9 degrees of level (s under 0.05 to 0.15): there the place a ray takes moves
      // little in height as it jumps along the ray, so it needs no move, and the move ran from 8 km behind the cloud
      // to 8 km before it over the few rows round the eye's level. A heap seen level from 1.66 km took the cirrus's
      // shadow from a streak of a different place on each row: a level band at the eye's height across it, and flat
      // dark slabs among the far heaps.)
      float s = dot(normalize(p), d), dh = length(p) - RG - CB - 0.5, lev = 0.03 + 0.15 * max(abs(dh) - 1.0, 0.0);
      p += d * smoothstep(0.05, 0.15, abs(s)) * (1.0 - smoothstep(1.0, 1.4, abs(dh))) * clamp(-s * dh / (s * s + lev * lev), -min(tBar, 10.0), 10.0);
    }
    float far = raySphere(p, uLight, RG + 0.5 * (CI_LO + CI_HI)).y;
    vec3 pc = i == 2 ? glarePc : p + uLight * far;
    // (On the low clouds the cirrus's shadow is as soft as the sun's disc makes it, 0.0093 of the way to the cirrus:
    // 1.5 km with the sun 3 degrees high. There 50 m of a tower's height are 1 km of cirrus, and read over 0.5 km
    // each streak of the cirrus drew a dark level band across the tower.)
//[ middle clouds
    // (On the middle clouds, read over half as far as the pixel's light comes from about its mean place (midWide, at most
    // 8 km): where a near cell's rim lies over far cloud, the mean place runs from the one to the other over a few pixels,
    // and across the shadows of every streak between them: thin dark lines along the rims.)
    float depth = cirrusDepth(pc.xz + uDrift, i == 2 ? 0.3 : i == 0 ? max(0.5, 0.0093 * far) : i == 3 ? clamp(0.5 * midWide, 0.5, 8.0) : 0.5);
//| without
    float depth = cirrusDepth(pc.xz + uDrift, i == 2 ? 0.3 : i == 0 ? max(0.5, 0.0093 * far) : 0.5);
//]
    float shade = 0.5 * depth / max(dot(normalize(pc), uLight), 0.05);
    if (i == 0) ciCloud = shade;
    else if (i == 1) ciSea = shade;
//[ middle clouds
    else if (i == 2) ciGlare = depth;
    else ciMid = shade;
//| without
    else ciGlare = depth;
//]
  }
#endif
//[ middle clouds
  if (midLit) {
    float dim = exp(-ciMid);
    for (int k = 0; k < 3; k++) M[k] += uLightI * midSun * dim * exp(-(uBR[k] * midOl.x + extM * uMA[k] * midOl.y + uBO[k] * midOl.z));
  }
  if (uMid.x > 0.0 && tBar > 0.0) {
    // The middle clouds shade the low ones: the sun's light by their depth
    // towards it, the sky's as a slab lets it through.
    vec3 pc = o + d * tBar;
    // (The sun's light through places scattered within 150 m round it, anew each frame, as the sea's shadow is read:
    // the low cloud itself spreads the light as far; each the mean along the light's slanting way through the layer,
    // at four places drawn anew each frame by the golden ratio, which covers the way evenly within a few frames (midSlant;
    // the step of 4.71 pixels a frame repeats every five frames: the way's four places drew four thin bands). The sky's and the layer's own come from all of it overhead:
    // through the column smoothed over a kilometre. Read at the place alone, a heap wore the cells' outlines as a map.)
    float jit = ign(gl_FragCoord.xy + 4.71 * uPass + 23.0), along = fract(ign2(gl_FragCoord.xy) + 0.618034 * mod(uPass, 4096.0)), midLitS = 0.0;
    for (int i = 0; i < 2 + int(min(uRes.x, 0.0)); i++) {
      float a = 6.2832 * jit + 2.39996 * float(i), ri = 0.15 * sqrt((float(i) + jit) / 2.0);
      midLitS += exp(-midLight(pc + ri * vec3(cos(a), 0.0, sin(a)), 0.5, 4, fract(along + 0.5 * float(i))));
    }
    float col = midColumns(pc).z, sky = 1.0 / (1.0 + COLUMN * col), slant = max(dot(normalize(pc), uLight), 0.06);
    for (int k = 0; k < 3; k++) C[k] *= sky;
    ciCloud -= log(max(0.5 * midLitS, 1e-6));
    // (And what of the sun's light they scatter on downwards lights the low clouds as a sky does.)
    // (Half of it: the other half lights them from the sun's side, with the light that came straight through; see midLight.)
    midDown = 0.5 * cloudAmb * slant / PI * max(midThrough(col, slant) - exp(-col / slant), 0.0);
  }
//]
  if (cloudLit) {
    float dim = exp(-ciCloud);   // the thin cloud above shades them
    for (int k = 0; k < 3; k++) C[k] += uLightI * cloudSun * dim * exp(-(uBR[k] * cloudOl.x + extM * uMA[k] * cloudOl.y + uBO[k] * cloudOl.z));
  }
//[ middle clouds
  if (cloudLit && midDown > 0.0) {
    for (int k = 0; k < 3; k++) C[k] += uLightI * midDown * exp(-(uBR[k] * cloudOl.x + extM * uMA[k] * cloudOl.y + uBO[k] * cloudOl.z));
  }
//]
  float ciShade = exp(-ciSea);
  // The map is the light's: in twilight the sun still lights the air
  // while the moon lights the clouds and the sea.
  bool sunLight = dot(uLight, uSun) > 0.999;

  // March along the view ray; samples are denser near the eye. An extra
  // sample ends at each layer, the nearer one first.
  vec3 od = vec3(0.0);
  vec4 L[3], G[3];
  L[0] = vec4(0.0); L[1] = vec4(0.0); L[2] = vec4(0.0);
  G[0] = vec4(0.0); G[1] = vec4(0.0); G[2] = vec4(0.0);
  vec4 Tv[3];
  // vis: what gets through the layers so far; visX, the same for what is
  // wide (the air, the sea, the clouds), which the thin cloud's diffraction
  // lets through by CI_FWD of what it takes.
  float prev = 0.0, vis = 1.0, visX = 1.0;
  bool cloudsFirst = tHigh < 0.0 || (tBar > 0.0 && tBar <= tHigh);
  float tSecond = cloudsFirst ? tHigh : tBar;
  float tLayer = cloudsFirst ? tBar : tHigh;         // the next layer; negative: none
  if (tLayer < 0.0) tLayer = 1e9;
  int layer = 0;
//[ middle clouds
  // The layers in order, nearest first: which (0: the low clouds, 1: the
  // thin cloud, 2: the middle clouds) and how far (1e9: none).
    vec3 tOrd = vec3(tLayer, tSecond > 0.0 ? tSecond : 1e9, 1e9);
  ivec3 iOrd = ivec3(cloudsFirst ? 0 : 1, cloudsFirst ? 1 : 0, 2);
  if (tMid > 0.0) {
    if (tMid < tOrd.x) {
      tOrd = vec3(tMid, tOrd.xy);
      iOrd = ivec3(2, iOrd.xy);
    } else if (tMid < tOrd.y) {
      tOrd = vec3(tOrd.x, tMid, tOrd.y);
      iOrd = ivec3(iOrd.x, 2, iOrd.y);
    } else tOrd.z = tMid;
    tLayer = tOrd.x;
  }
//]
#if Q_AIR_LUT
  // The air from the table (see airSlice and lutZ). The segments between
  // the eye, the layers and the end: the light of each is the table's at
  // its end less at its start, seen through the layers before it, as the
  // march adds it.
  {
    vec2 uv = lutUV(d, vec3(0.0, 1.0, 0.0), uAlt), sh = vec2(sharpLobe(mu), sharpLobe(dot(d, uMoon)));
    vec4 La[3], Lb[3];
    vec4 Sc[3], Sd[3];
    vec3 odb, odx;
    La[0] = vec4(0.0); La[1] = vec4(0.0); La[2] = vec4(0.0);
    // (Each piece reads the light's map at a place of its own across the
    // light, over lightSpread: see acrossLight.)
    float acrossJit = fract(ign2(gl_FragCoord.xy + 23.0) + 0.618034 * mod(uPass, 4096.0));
    // The table has the clouds' shadows only by their mean: the air between
    // the eye and a cloud towards the sun, which lies in that cloud's shadow,
    // shone there with the sun's glow, and the cloud looked thin enough to see
    // the sun through; and the shafts of shadow on the air over the sea were
    // gone. So the part of each segment below the tops, [ca, cb], is cut
    // into Q_LUT_SHADE pieces (shorter near the eye, as the march's steps),
    // and each takes the shadow at a place in it (new each frame, as the
    // march's SHAFTS) over the mean the table took there. (One shadow, the
    // mean of its places, over the whole part: at sunset the shafts of light
    // and shadow under the clouds towards the sun faded to a haze. With one
    // place, the mean at rest kept the jitter's pattern over the far air.) The shadows take only
    // the light scattered once there, from the light the map is of (the
    // moon's, where it lights the clouds while the sun still lights the air),
    // not the sky's, scattered many times: the table keeps that light apart,
    // for each wavelength. (With a share fixed at 0.65, the low air at sunset, lit
    // almost only by the sky, went dark under the clouds' long shadows; with
    // one share for all wavelengths, the shadows took too little of the red
    // light scattered once and too much of the sky's blue, and the horizon
    // under an overcast towards a low sun turned yellow.)
    // (Without low clouds, the part below 2 km, for the thin cloud's shade.)
    float sa0 = ca, sb0 = cb;
    if (sb0 <= sa0 && ciShade < 1.0) {
      vec2 lo2 = eyeSphere(o, d, 2.0);
      if (uAlt < 2.0) { sa0 = 0.0; sb0 = lo2.y; }
      else if (lo2.x >= 0.0 && lo2.x < 1e8) { sa0 = lo2.x; sb0 = lo2.y; }
      sb0 = min(sb0, tmax);
    }
    bool shade = sb0 > sa0;
    float tA = 0.0;
//[ middle clouds
    for (int s = 0; s < 4; s++) {
      float tEnd = s == 3 ? tmax : tLayer;
      bool atLayer = s < 3 && tEnd < tmax;
//| without
    for (int s = 0; s < 3; s++) {
      float tEnd = s == 2 ? tmax : tLayer;
      bool atLayer = s < 2 && tEnd < tmax;
//]
      if (!atLayer) tEnd = tmax;
      // (The ray's end from its own slice: mixed from the slices of distance
      // on either side, a ray that met the sea between them lost the light
      // of the dense air near its end.)
      vec2 zf = atLayer ? lutZ(tEnd) : vec2(LUT_END, 1.0);
      airSlice(uv, zf.x, zf.y, false, sh, Lb, odb);
      for (int k = 0; k < 3; k++) L[k] += visX * max(Lb[k] - La[k], 0.0);
      float a = max(tA, sa0), b = min(tEnd, sb0);
      if (shade && b > a) {
        // (The light scattered once in each piece: the table's at its end
        // less at its start; at the ray's end, from its own slice.)
        zf = lutZ(a);
        airSlice(uv, zf.x, zf.y, true, sh, Sc, odx);
        for (int m = 0; m < Q_LUT_SHADE; m++) {
          float f = (float(m) + shaftJitter) / float(Q_LUT_SHADE), ts = a + (b - a) * f * f;
          float h = length(o + d * ts) - RG;
          // (The thin cloud's shade on the low air too, as the march takes it.)
//[ middle clouds
          float lit = mix(1.0, exp(-cloudShadow(o + d * ts, acrossLight(o + d * ts, (float(m) + acrossJit) / float(Q_LUT_SHADE), 6.2832 * acrossJit + 2.39996 * float(m))) - midLight(o + d * ts, MID_AIR, 1, 0.5)) * mix(1.0, ciShade, 1.0 - smoothstep(0.6, 2.0, h)), uLightShare);
//| without
          float lit = mix(1.0, exp(-cloudShadow(o + d * ts, acrossLight(o + d * ts, (float(m) + acrossJit) / float(Q_LUT_SHADE), 6.2832 * acrossJit + 2.39996 * float(m)))) * mix(1.0, ciShade, 1.0 - smoothstep(0.6, 2.0, h)), uLightShare);
//]
          float mean = shadeMean(o + d * ts, h);
          f = float(m + 1) / float(Q_LUT_SHADE);
          zf = m + 1 == Q_LUT_SHADE && b >= tEnd && !atLayer ? vec2(LUT_END, 1.0) : lutZ(a + (b - a) * f * f);
          airSlice(uv, zf.x, zf.y, true, sh, Sd, odx);
          for (int k = 0; k < 3; k++) L[k] += visX * (lit / mean - 1.0) * max(Sd[k] - Sc[k], 0.0);
          Sc = Sd;
        }
      }
      tA = tEnd;
      od = odb;
      if (!atLayer) break;
//[ middle clouds
      int which = layer == 0 ? iOrd.x : layer == 1 ? iOrd.y : iOrd.z;
      for (int k = 0; k < 3; k++) {
        vec4 to = visX * exp(-(uBR[k] * od.x + extM * uMA[k] * od.y + uBO[k] * od.z));
        L[k] += to * (which == 0 ? C[k] : which == 1 ? H[k] : M[k]);
        if (which == 1) G[k] += to * HM[k];
      }
      vis *= which == 0 ? Tc : which == 1 ? Th : Tm;
      visX *= which == 0 ? Tc : which == 1 ? Th + CI_FWD * (1.0 - Th) : Tm;
      layer++;
      tLayer = layer == 1 ? tOrd.y : layer == 2 ? tOrd.z : 1e9;
      if (vis <= 0.0) break;
//| without
      bool isClouds = (layer == 0) == cloudsFirst;
      for (int k = 0; k < 3; k++) {
        vec4 to = visX * exp(-(uBR[k] * od.x + extM * uMA[k] * od.y + uBO[k] * od.z));
        L[k] += to * (isClouds ? C[k] : H[k]);
        if (!isClouds) G[k] += to * HM[k];
      }
      vis *= isClouds ? Tc : Th;
      visX *= isClouds ? Tc : Th + CI_FWD * (1.0 - Th);
      layer++;
      tLayer = layer == 1 && tSecond > 0.0 ? tSecond : 1e9;
      if (vis <= 0.0) break;
//]
      La = Lb;
    }
  }
#else
  // Without the planet's shadow on the ray, NV samples from the eye to the
  // end. With it, NV up to the shadow, NSHADE in it and NFAR beyond, each
  // run denser at its start; a run of no length is skipped.
  // From above the air, from where the ray enters it (tAir).
  float sa = tmax, sb = tmax;
  int n = NV, j = 0;
  prev = tAir;
  if (uSunI > 0.0 && shadowSpan(o, d, tmax, uSun, sa, sb)) {
    if (sb <= tAir) { sa = tmax; sb = tmax; }
    else {
      sa = max(sa, tAir);
      n = sb < tmax ? NV + NSHADE + NFAR : NV + NSHADE;
      if (sa <= tAir) j = NV;
    }
  }
  for (int i = 0; i < LONG_N(NV + NSHADE + NFAR + 2); i++) {
    if (j >= n) break;
    float t1;
    if (j < NV) {
      float f = (float(j) + 1.0) / float(NV);
      t1 = tAir + (sa - tAir) * f * f;
      if (uAlt > ORBIT_KM.x) t1 = tAir + (sa - tAir) * airRun(f, o, d, tAir, sa);
    } else if (j < NV + NSHADE) {
      float f = (float(j - NV) + 1.0) / float(NSHADE);
      t1 = sa + (sb - sa) * f * f;
      if (uAlt > ORBIT_KM.x) t1 = sa + (sb - sa) * airRun(f, o, d, sa, sb);
    } else {
      float f = (float(j - NV - NSHADE) + 1.0) / float(NFAR);
      t1 = sb + (tmax - sb) * f * f;
      if (uAlt > ORBIT_KM.x) t1 = sb + (tmax - sb) * airRun(f, o, d, sb, tmax);
    }
    bool atLayer = tLayer < t1;
    if (atLayer) t1 = tLayer; else j++;
    float dt = t1 - prev;
    vec3 p = o + d * (prev + 0.5 * dt);
    prev = t1;
    float r = length(p);
    float h = max(r - RG, 0.0);
    vec4 dens = densities(h) * vec4(dt, dt, dt, 1.0);
    od += 0.5 * dens.xyz;
    float scM = betaM * dens.y;
    for (int k = 0; k < 3; k++) {
      Tv[k] = exp(-(uBR[k] * od.x + extM * uMA[k] * od.y + uBO[k] * od.z));
    }
    float direct = 1.0;
    if (prev - dt < cb && prev > ca) {
      float lit = 0.0, sum = 0.0;
      for (int m = shaft; m < SHAFTS; m++) {
        float f = (float(m) + shaftJitter) / float(SHAFTS);
        float ts = ca + (cb - ca) * f * f;
        if (ts >= prev) break;
        shaft++;
        if (ts < prev - dt) continue;
        vec3 ps = o + d * ts;
        vec3 w = density(length(ps) - RG);
        float wt = uBR[1].z * w.x + betaM * w.y;
//[ middle clouds
        lit += wt * exp(-cloudShadow(ps) - midLight(ps, MID_AIR, 1, 0.5));
//| without
        lit += wt * exp(-cloudShadow(ps));
//]
        sum += wt;
      }
//[ middle clouds
      direct = sum > 0.0 ? lit / sum : exp(-cloudShadow(p) - midLight(p, MID_AIR, 1, 0.5));
//| without
      direct = sum > 0.0 ? lit / sum : exp(-cloudShadow(p));
//]
    }
    // Under a deck the light of the sky reaches the low air only through
    // the deck: else the air under it, a hundred km of it towards the
    // horizon, glowed as a thin pale blue band.
//[ middle clouds
    float low = 1.0 - smoothstep(0.6, 2.0, h), sky = (low > 0.0 ? mix(1.0, underAt(p.xz), low) : 1.0) * midUnder(h);
//| without
    float low = 1.0 - smoothstep(0.6, 2.0, h), sky = low > 0.0 ? mix(1.0, underAt(p.xz), low) : 1.0;
//]
    direct *= mix(1.0, ciShade, low);
    direct = mix(1.0, direct, uLightShare);          // the clouds' shadows come and go with their light
//[ middle clouds
    airDeck = sunLight ? midDeck(h, dot(p, uSun) / r, p.xz) : 0.0;
//]
    if (uSunI > 0.0) addLight(p, r, h, od, dens, scM, extM, uSun, uSunI * visX, sunLight ? direct : 1.0, sky, phaseSun, d, Tv, L);
//[ middle clouds
    airDeck = sunLight ? 0.0 : midDeck(h, dot(p, uMoon) / r, p.xz);
//]
    if (uMoonI > 0.0) addLight(p, r, h, od, dens, scM, extM, uMoon, uMoonI * visX, sunLight ? 1.0 : direct, sky, phaseMoon, d, Tv, L);
//[ middle clouds
    airDeck = 0.0;
//]
    od += 0.5 * dens.xyz;
    if (atLayer) {
//[ middle clouds
      int which = layer == 0 ? iOrd.x : layer == 1 ? iOrd.y : iOrd.z;
      for (int k = 0; k < 3; k++) {
        vec4 to = visX * exp(-(uBR[k] * od.x + extM * uMA[k] * od.y + uBO[k] * od.z));
        L[k] += to * (which == 0 ? C[k] : which == 1 ? H[k] : M[k]);
        if (which == 1) G[k] += to * HM[k];
      }
      vis *= which == 0 ? Tc : which == 1 ? Th : Tm;
      visX *= which == 0 ? Tc : which == 1 ? Th + CI_FWD * (1.0 - Th) : Tm;
      layer++;
      tLayer = layer == 1 ? tOrd.y : layer == 2 ? tOrd.z : 1e9;
      if (vis <= 0.0) break;
//| without
      bool isClouds = (layer == 0) == cloudsFirst;
      for (int k = 0; k < 3; k++) {
        vec4 to = visX * exp(-(uBR[k] * od.x + extM * uMA[k] * od.y + uBO[k] * od.z));
        L[k] += to * (isClouds ? C[k] : H[k]);
        if (!isClouds) G[k] += to * HM[k];
      }
      vis *= isClouds ? Tc : Th;
      visX *= isClouds ? Tc : Th + CI_FWD * (1.0 - Th);
      layer++;
      tLayer = layer == 1 && tSecond > 0.0 ? tSecond : 1e9;
      if (vis <= 0.0) break;
//]
    }
  }
#endif

  float starL = 0.0;                                 // the stars' light in L[1] (below)
  // The airglow's layer seen aslant: up to ORBIT_KM.x as tuned from below
  // (the van Rhijn factor of a layer whose 3.2 at the horizon takes in the
  // air's loss there), then its depth along the ray (airglowDepth): from
  // above the layer it lies along the limb, and the sky over it is black.
  // There the part of the layer before the ray's lowest point (glowNear)
  // lies in front of the air and of the clouds, and keeps all its light:
  // taken out with the rest, the rays that graze the limb low, through air
  // of great depth, lost it, a dark line between the line and the planet.
  // (Added after the rest, whatever lies behind: added with the light from
  // space, it was lost where a deck along the limb hid that, a darker line
  // under the airglow's and a step at each cloud's edge.)
  float orbit = orbitShare(), glowNear = ground || orbit <= 0.0 ? 0.0 : orbit * airglowDepth(o, d, max(-dot(o, d), 0.0));
  if (vis <= 0.0) {
    // Behind a thick cloud.
  } else if (ground) {
    // The shadow on the sea: the clouds' (the map, softened) and the thin cloud's.
    vec3 pg = o + d * tmax;
    float seaJit = ign(gl_FragCoord.xy + 7.31 * uPass + 3.0);
    float low = uLightI > 0.0 ? uLightShare * seaShadow(pg, seaJit) : 0.0;
//[ middle clouds
    float over = uLightI > 0.0 ? uLightShare * (midShadow(pg, 4, fract(ign2(gl_FragCoord.xy + 41.0) + 0.618034 * mod(uPass, 4096.0))) + ciSea) : 0.0;
//| without
    float over = uLightI > 0.0 ? uLightShare * ciSea : 0.0;
//]
    // The light that comes down onto the water there, of what open water
    // gets: the light's own (straight through the low clouds, and what they
    // let down diffusely) and the sky's, dimmed under the clouds as in the
    // air below them (under); both through the sheets above, the middle
    // clouds and the thin cloud, as slabs where the ray meets the sea.
    vec2 down = vec2(uLightI > 0.0 ? exp(-low) + seaThrough(pg, seaJit) : 1.0, underAt(pg.xz)) / (1.0 + 0.1 * over);
#ifdef LAND
    // Land where the map has it: the sea's light by what is not land.
    // (Water of the map's own colour: its body, seaBody, for addSea.)
    vec4 A[3];
    seaBody = SEA;
    float land = uLandOn > 0.0 ? landAt(pg, d, tmax, A, seaBody) : 0.0;
    // The sea's light is made apart (Ls, Gs) and added by its share. (Made
    // in L and mixed back with a copy of L from before, it was not: on
    // ANGLE over Mesa's Direct3D 12 the copy read as L after addSea, so a
    // coast had all of the sea's light and the land's over it: a pale line.)
    if (land < 1.0) {
      vec4 Ls[3], Gs[3];
      for (int k = 0; k < 3; k++) { Ls[k] = vec4(0.0); Gs[k] = vec4(0.0); }
      addSea(pg, d, tmax, od, betaM, extM, visX, low + over, down, Ls, Gs);
      for (int k = 0; k < 3; k++) {
        L[k] += (1.0 - land) * Ls[k];
        G[k] += (1.0 - land) * Gs[k];
      }
    }
    if (land > 0.0) addLand(pg, d, od, extM, visX, down, land, A, L);
#else
    addSea(pg, d, tmax, od, betaM, extM, visX, low + over, down, L, G);
#endif
  } else {
    // Beyond the atmosphere: the sun, the moon, airglow, the Milky Way,
    // the zodiacal light and stars, all dimmed and reddened by the air.
    float pix = 2.0 * uTan / uRes.y;
    // Sun disc (angular radius 0.267 degrees).
    float sun = mu > 0.0 ? SUN_L * smoothstep(SUN_R + 0.00035, SUN_R - 0.00035, length(cross(d, uSun))) : 0.0;
    // Moon: a sphere lit by the sun, so the phase comes out by itself.
    const float MOON_R = 0.00454;                    // sin(0.26 degrees)
    vec3 em = (d - uMoon * dot(d, uMoon)) / MOON_R;
    float rm = length(em);
    float moonMask = 0.0, moon = 0.0;
    if (dot(d, uMoon) > 0.0 && rm < 1.0) {
      vec3 nm = em - uMoon * sqrt(1.0 - rm * rm);
      float seas = 0.65 + 0.6 * noise3(nm * 2.2 + 7.0);
      moon = 0.05 * seas * pow(max(dot(nm, uSun), 0.0), 0.6) + EARTHSHINE;
      moonMask = smoothstep(1.0, 1.0 - 1.5 * pix / MOON_R, rm);
    }
    vec3 c = d * uSky;                               // equatorial direction (J2000)
    // Every light here is drawn with its own brightness at every hour, and
    // only the air hides it: it is dimmed on its way to the eye (tk, tg),
    // and the light the air scatters towards the eye (L, so far) lies over
    // it. The exposure and the tone curve then decide what shows. A star by
    // day is lost under the bright sky, not switched off, and the stars and
    // the Milky Way come out by themselves as the twilight fades.
    // (The airglow's layer: see glowNear above.)
    float vanRhijn = mix(1.0 / sqrt(1.0 - 0.90 * (1.0 - d.y * d.y)), airglowDepth(o, d, 1e9), orbit) - glowNear;
    float free = 1.0 - moonMask;                     // the moon hides what lies behind it
    // Airglow and the Milky Way, relative to the airglow. The zodiacal light
    // (zodiacal), of the sun's colour: its floor and the gegenschein, and its
    // cone as drawn, of the fit's brightness along the ecliptic and the
    // band's shape across it. The Milky Way and the cone are drawn as the
    // dark-adapted eye sees them (glowSeen), at every hour: by their own
    // brightness together, EYE_GAIN times their light where they are faint,
    // less where they are bright. One factor for both keeps their ratio.
    float mw = milkyWay(c);
    vec4 z = zodiacal(dot(d, uSun), dot(c, uEcliptic));
    vec2 seen = glowSeen(uNight / S10 * mw + z.z * z.w);
    vec4 tk[3];
    vec4 tg[3];                                      // ...for the airglow and the zodiacal light's floor...
    vec4 tz[3];                                      // ...and for the Milky Way and the cone (below)
    for (int k = 0; k < 3; k++) {
      vec4 depth = uBR[k] * od.x + extM * uMA[k] * od.y + uBO[k] * od.z;
      tk[k] = vis * exp(-depth);
      // The air dims the airglow, the Milky Way and the zodiacal light, but
      // scatters much of that light back towards the eye: the airglow and
      // the zodiacal light's floor, all over the sky, bear half the loss, a
      // brighter glow more of it (glowSeen).
      tg[k] = vis * exp(-0.5 * depth);
      tz[k] = vis * exp(-seen.y * depth);
    }
    // The glow of the night sky (and the zodiacal light) is wide: thin
    // cloud scatters it on forward and lets it through by CI_FWD of what
    // it takes, as it does the air behind it (visX), and adds the rest as
    // its own light (H); taken out whole, dense ice stood as dark streaks
    // across the moonlit sky.
    float vg = visX / max(vis, 1e-6);
    // The glows at the eye: the airglow and the zodiacal light's floor
    // (wide), and the Milky Way and the cone as drawn (own).
    vec4 wide[3], own[3];
    for (int k = 0; k < 3; k++) {
      vec4 blue = pow(uWL[k], vec4(-3.0));
      wide[k] = vg * free * tg[k] * (uNight * vanRhijn * blue + S10 * z.y);
      own[k] = vg * free * seen.x * tz[k] * (uNight * mw * blue + S10 * z.z * z.w);
    }
    // Under a moon what the eye sees of the stars is set by the light round
    // each: the sky behind it (the air's light so far and the glows, as
    // drawn) and the moon's glare in the eye, and by the eye's
    // adaptation to the moonlit world. The faintest star seen, mLim, is
    // Crumey's (2014) for that background, less STAR_LOSS. A star is then
    // shown as a star of the moonless night's scale that much fainter
    // (shift), at the exposure of a moonless night (uStarLift), and fades
    // out over its last STAR_FADE magnitudes; so do the Milky Way and the
    // zodiacal cone. Without a moon (uStarMoon 0) nothing of this applies,
    // and the stars are as the exposure shows them.
    float mLim = 99.0, shift = 0.0, ext = 1.0;
    if (uStarMoon > 0.0) {
      vec4 bg[3];
      for (int k = 0; k < 3; k++) bg[k] = L[k] + wide[k] + own[k] + uNight * glowNear * pow(uWL[k], vec4(-3.0));
      float bgY = ISUN * (0.2126 * (dot(uWR[0], bg[0]) + dot(uWR[1], bg[1]) + dot(uWR[2], bg[2]))
                        + 0.7152 * (dot(uWG[0], bg[0]) + dot(uWG[1], bg[1]) + dot(uWG[2], bg[2]))
                        + 0.0722 * (dot(uWB[0], bg[0]) + dot(uWB[1], bg[1]) + dot(uWB[2], bg[2])));
      float tm = max(degrees(acos(clamp(dot(d, uMoon), -1.0, 1.0))), 1.0);
      float cd = CD * max(bgY, 0.0) + uMoonLux * glareShape(tm * tm) * smoothstep(MOON_VEIL.x, MOON_VEIL.y, tm);
      float sb = -2.5 * log(max(cd, 1e-9) / 1.08e5) / log(10.0);      // mag per square arcsecond
      mLim = max(max(0.27 * sb + 0.8, 0.383 * sb - 1.44), 0.426 * sb - 2.365) - 0.753 - STAR_LOSS * uStarMoon;
      shift = uStarMoon * max(6.5 - mLim, 0.0);
      ext = uStarLift * exp(-0.921 * shift);
    }
    vec4 st[3];
    for (int k = 0; k < 3; k++) st[k] = vec4(0.0);
    ivec2 cell = starCell(c);
    for (int s = 0; s < SLOTS; s++) {
      vec4 t = texelFetch(uStars, ivec2(cell.x * SLOTS + s, cell.y), 0);
      if (t.w < 0.0) break;
      float lf = fract(t.w) * LN_FLUX_MAX;           // log of the brightness
      float fade = 1.0;
      if (uStarMoon > 0.0) {
        fade = mix(1.0, smoothstep(0.0, STAR_FADE, mLim - (6.5 - lf / STAR_LN_MAG)), uStarMoon);
        lf -= STAR_LN_MAG * shift;
      }
      float rad = pix * (0.7 + 0.04 * lf);           // a point; the brightest a touch wider
      vec3 e = c - t.xyz;
      float w = exp(lf - dot(e, e) / (rad * rad));
      vec3 sl = uSky * t.xyz;                        // the star in local axes
      float ahead = dot(sl, uCam[2]);
      if (lf > 2.5 && ahead > 0.0) {
        // Diffraction spikes, as a camera draws them: a thin cross fixed to
        // the screen, on the brightest stars only. Its reach grows with the
        // brightness; the core does not.
        vec2 a = abs(vec2(dot(d, uCam[0]), dot(d, uCam[1])) / dot(d, uCam[2])
                   - vec2(dot(sl, uCam[0]), dot(sl, uCam[1])) / ahead) / pix;   // offset in pixels
        float across = min(a.x, a.y), along = max(a.x, a.y);
        w += 0.25 * smoothstep(2.5, 4.0, lf) * exp(lf - across * across / 0.3 - along / 2.0);
      }
      if (w > 1e-3) {
        float tilt = floor(t.w) / 63.0 * 8.0 - 4.0;  // blue to red
        for (int k = 0; k < 3; k++) st[k] += fade * w * pow(uWL[k], vec4(tilt));
      }
    }
    // The stars: the core of a star of magnitude 6.5 is STAR_GAIN times the
    // airglow's radiance, each magnitude brighter STAR_LN_MAG brighter.
    float stars = uNight * STAR_GAIN * free * uStarLift;
    for (int k = 0; k < 3; k++) {
      G[k] += tk[k] * sun;
      L[k] += tk[k] * (sun + moon * moonMask + stars * st[k]) + wide[k] + ext * own[k];
    }
    starL = stars * dot(tk[1] * st[1], vec4(1.0));
  }
  // From above the airglow's layer, it lies in front of the planet too
  // (none from below it: a ray down never meets it there).
  if (ground && uAlt > AIRGLOW.x) {
    float glow = uNight * airglowDepth(o, d, tmax);
    for (int k = 0; k < 3; k++) L[k] += glow * pow(uWL[k], vec4(-3.0));
  }
  if (glowNear > 0.0) {
    for (int k = 0; k < 3; k++) L[k] += uNight * glowNear * pow(uWL[k], vec4(-3.0));
  }
  // Glare: light of the sun strayed inside the eye or the lens. Its shape is
  // the eye's, the CIE general disability glare function (CIE 146:2002;
  // Vos, 2003): a veiling luminance of 10 / t^3 + 5 / t^2 times the
  // illuminance at the eye (t in degrees from the light; a young eye, the
  // pigment's terms left out), steep near the sun, with a wider tail. t is
  // softened by the disc's radius, over which the light comes. Its strength
  // is GLARE of the eye's: at the eye's own, the veil runs into white some
  // 4 degrees round the sun on a screen exposed for the sky, where the eye
  // sees a small hard disc. Nor does it grow on the screen as the exposure
  // opens up past a clear day's at cruise (GLARE_EXPO): the eye looking at
  // the sun adapts to the sun's surroundings, not to the dark sky of the
  // stratosphere, where the exposure is 3.5 stops higher and the glow ran
  // into white for a degree round the sun. The air's own forward scattering
  // (the aureole) is in L already, and widens the glow in haze. Clouds
  // between the eye and the sun dim the glare.
  if (uSunI > 0.0 && mu > 0.9 && raySphere(o, uSun, RG).y < 0.0) {
    float deg = degrees(acos(min(mu, 1.0)));
    float t2 = deg * deg + pow(degrees(SUN_R), 2.0);
    float glare = GLARE * min(1.0, exp2(GLARE_EXPO) / uExposure)
                * SUN_L * PI * SUN_R * SUN_R * glareShape(t2);
//[ middle clouds
    if (dot(uLight, uSun) > 0.999) glare *= exp(-cloudShadow(o) - midShadow(o, 4, 0.5));   // the map is the sun's
//| without
    if (dot(uLight, uSun) > 0.999) glare *= exp(-cloudShadow(o));   // the map is the sun's
//]
    if (uCirrus > 0.0 && uAlt < CI_HI) {
      // The thin cloud towards the sun: read where that ray crosses it.
      // (ciGlare: read above.)
      float slant = (CI_HI - max(uAlt, CI_LO)) / (CI_HI - CI_LO) / max(dot(normalize(glarePc), uSun), 0.05);
      glare *= exp(-ciGlare * slant);
    }
    // (From above the air, from where the sun's ray enters it, none if it
    // misses it; from inside, from the eye.)
    vec2 sunAir = eyeSphere(o, uSun, RT - RG);
    vec3 ol = sunAir.y > 0.0 ? depthToTop(o + uSun * max(sunAir.x, 0.0), uSun) : vec3(0.0);
    for (int k = 0; k < 3; k++) {
      // Only the glare is new here: G already holds the sun's disc or its
      // glitter, and L has it.
      vec4 g = uSunI * glare * smoothstep(0.9, 0.93, mu) * exp(-(uBR[k] * ol.x + extM * uMA[k] * ol.y + uBO[k] * ol.z));
      G[k] += g;
      L[k] += g;
    }
  }

  vec3 col = ISUN * vec3(
    dot(uWR[0], L[0]) + dot(uWR[1], L[1]) + dot(uWR[2], L[2]),
    dot(uWG[0], L[0]) + dot(uWG[1], L[1]) + dot(uWG[2], L[2]),
    dot(uWB[0], L[0]) + dot(uWB[1], L[1]) + dot(uWB[2], L[2]));
  col = max(col, 0.0);                               // colours outside sRGB
  // The eye at night (after Krawczyk, Myszkowski and Seidel, 2005). Below
  // a few cd/m2 the rods take over from the cones, and colours fade into
  // the grey of what the rods see, which favours blue-green over red (the
  // Purkinje shift): moonlit clouds and the moon's glitter are grey to the
  // eye, and the moonlit sky a dark grey-blue, where a long exposure shows
  // them in the colours of sunlight. The rods' share falls from 1 to 0 as
  // the pixel's luminance goes from MESOPIC.x to MESOPIC.y cd/m2 (a
  // smoothstep in its log: the eye's mesopic range), as the night eye
  // comes in. So the full moon's clouds (about 0.07 cd/m2) are mostly
  // grey, not tan. Their grey is a little blue, as the night looks (the
  // "blue shift" of Jensen et al., 2001), but less: neutral grey read as a
  // black and white photograph.
  float rodShare = 0.0;
  if (uNightEye > 0.0) {
    float rods = ISUN * (dot(uWS[0], L[0]) + dot(uWS[1], L[1]) + dot(uWS[2], L[2]));
    float cd = CD * dot(col, vec3(0.2126, 0.7152, 0.0722));
    float wide = 1.0 - smoothstep(log(MESOPIC.x), log(MESOPIC.y), log(max(cd, 1e-12)));
    rodShare = uNightEye * mix(ROD_HALF / (ROD_HALF + cd), wide, uNightGrey);
    // A full moon's sky is dark but blue to the eye, where a quarter moon's
    // is grey: at the top of the rods' range the grey of blue light turns
    // blue (ROD_BLUE), as its luminance goes from SKY_BLUE.x to SKY_BLUE.y.
    // Only light bluer than the rods' grey: the sky, and the sea that
    // mirrors it; the moonlit clouds and the glitter stay grey.
    float bluer = col.r > 0.0 ? smoothstep(0.0, 0.3, col.b / col.r * (ROD_TINT.r / ROD_TINT.b) - 1.0) : 0.0;
    float blue = uNightGrey * bluer * smoothstep(log(SKY_BLUE.x), log(SKY_BLUE.y), log(max(cd, 1e-12)));
    vec3 tint = mix(ROD_TINT, ROD_BLUE, blue);
    col = mix(col, max(rods, 0.0) * tint, rodShare);
  }
  // The meter counts the sun's disc and glare and its glitter on the sea
  // (G) at METER_GLINT of their light: a camera lets the sun and its mirror
  // image run into white and exposes for the rest. Photographs from the air
  // keep the sky as light facing the sun as away from it, with the glitter
  // white; and as a low sun dims in the haze, the picture does not grow
  // brighter for it.
  float glintY = ISUN * dot(vec3(0.2126, 0.7152, 0.0722), vec3(
    dot(uWR[0], G[0]) + dot(uWR[1], G[1]) + dot(uWR[2], G[2]),
    dot(uWG[0], G[0]) + dot(uWG[1], G[1]) + dot(uWG[2], G[2]),
    dot(uWB[0], G[0]) + dot(uWB[1], G[1]) + dot(uWB[2], G[2])));
  float metered = dot(col, vec3(0.2126, 0.7152, 0.0722)) - (1.0 - METER_GLINT) * glintY;
  float level = (log2(max(metered, 1e-30)) - uLogRange.x) / (uLogRange.y - uLogRange.x);
  col *= uExposure;
  // No shoulder that keeps the hue: each channel meets the curve below on
  // its own, as on a camera's sensor. A bright orange band of twilight
  // then runs into white at its strongest channel first, and comes out
  // yellow at its core, orange at its edges and pale above, as in
  // photographs; pressed together as a whole, it stayed a thin saturated
  // red-orange line.
  // A camera's white balance: for daylight, sunlit cloud, a little yellow on
  // a screen whose white is D65, comes out white, and the sea a deeper blue;
  // in twilight it adapts in part to the light of the sky (balanceFor).
  col *= uBalance;
  // A camera's colour by day: deeper than the light's. The sky from the air
  // is a strong azure in photographs (in linear light, red a tenth of the
  // blue or less), where the light of the sky gives a quarter. Channels
  // pushed below zero are cut.
  float y0 = dot(col, vec3(0.2126, 0.7152, 0.0722));
#ifdef WEAK_LOOK
  vec3 plain = col;
#endif
  col = max(y0 + uSaturation * (col - y0), 0.0);
  // Light far too strong for the screen turns white, as on film, instead
  // of a flat saturated colour (the glitter of a low sun would be yellow).
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(col, vec3(lum), 0.85 * smoothstep(1.0, 6.0, lum));

  // A "look", not physics: a per-channel power deepens the colour, as film does.
  // What the rods see takes the power on its luminance alone: the look
  // deepens the tones but adds no colour that the eye does not see. And it
  // is steeper (NIGHT_LOOK, the same at LOOK_PIVOT, about the moonlit
  // clouds): the night eye's view has black in it, the dark sea and the
  // sky away from the moon, where the gentler curve left a grey veil.
  vec3 looked = pow(col, vec3(uLook));
#ifdef WEAK_LOOK
  // The weak-colour law (on by default; ?greys=0 turns it off): by day the camera's push of colour (the saturation
  // and the per-channel power) deepens strong colours only. A colour near
  // grey (a low deck under a low sun, cream in the sun and blue in its
  // shade by a few per cent) keeps the light's own colour; between, by
  // degrees of its spread in log after the saturation (over WEAK_LOOK.xy).
  // The saturation goes from none to all by that weight; the power is per
  // channel by the share of the day's push (DAY_SATURATION - 1, WEAK_LOOK.z)
  // the pixel keeps, and else on its luminance alone. Twilight and night,
  // with no saturation, keep the whole power for every colour: their weak
  // lavenders and pinks were set with it, against photographs.
  vec3 spread = log(max(col, 1e-9));
  spread -= (spread.r + spread.g + spread.b) / 3.0;
  float strong = smoothstep(WEAK_LOOK.x, WEAK_LOOK.y, length(spread));
  col = max(y0 + mix(1.0, uSaturation, strong) * (plain - y0), 0.0);
  lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(col, vec3(lum), 0.85 * smoothstep(1.0, 6.0, lum));
  looked = mix(col * pow(max(lum, 1e-30), uLook - 1.0), pow(col, vec3(uLook)), clamp(1.0 - (1.0 - strong) * (uSaturation - 1.0) / WEAK_LOOK.z, 0.0, 1.0));
#endif
  if (rodShare > 0.0) {
    float yl = max(dot(col, vec3(0.2126, 0.7152, 0.0722)), 1e-30);
    // As the eye adapts to a darker night it is steeper still, about a
    // lower level (DARK_LOOK, DARK_PIVOT): on a moonless night the Milky
    // Way, the zodiacal light and the stars stand out as the dark-adapted
    // eye sees them; under a moon, with the gentler curve, the moonlit sky
    // lies over them. One curve for everything, set by the adaptation.
    float dark = uNightDark;
    float n = mix(uLook, mix(NIGHT_LOOK, DARK_LOOK, dark), rodShare);
    float pivot = LOOK_PIVOT * pow(DARK_PIVOT / LOOK_PIVOT, dark);
    looked = mix(looked, col * pow(yl, n - 1.0) * pow(pivot, uLook - n), rodShare);
  }
  // Tone mapping: 1 - exp(-col) up to the knee (SHOULDER.x); above it the
  // shoulder falls off as a power (SHOULDER.y) instead of exponentially, so
  // that lit cloud keeps its gradation some two stops further up, and only
  // far brighter light (the sun's glow, glints) runs into white. The two
  // meet with the same value and slope.
  col = 1.0 - exp(-min(looked, SHOULDER.x)) * pow(1.0 + max(looked - SHOULDER.x, 0.0) / SHOULDER.y, vec3(-SHOULDER.y));
  col = pow(col, vec3(1.0 / 2.2));                   // display encoding
  // How far is what this pixel shows? As far as the clouds, if they hide
  // enough of what is behind or give enough of its light, or else as far
  // as the sea; the sky is infinitely far. A thin sheet counts when nothing
  // else is there, or when it hides the rest.
  float wCloud = tBar > 0.0 ? (1.0 - Tc) * (cloudsFirst ? 1.0 : Th) : 0.0;
  float wHigh = tHigh > 0.0 ? (1.0 - Th) * (cloudsFirst ? Tc : 1.0) : 0.0;
  // A wisp that hides little of the dark sea still gives much of the
  // light. Counted as sea, that light would stay on the sea while the
  // cloud flies past, and trail behind a near cloud in streaks.
  bool cloudLight = dot(C[1], vec4(1.0)) > 0.05 * dot(L[1], vec4(1.0));
  float tSeen = tBar > 0.0 && (wCloud > 0.1 || cloudLight) ? tBar : ground ? tmax : -1.0;
//[ middle clouds
  // The middle clouds, where they are the nearer: the pixel moves with them
  // by degrees, as far as they hide the rest (from 0.05 to 0.15) or give
  // twice that share of the light, one over its distance between theirs and
  // that of what is behind. Cloud near the eye passes the things behind it
  // by 5 to 20 pixels a frame, and the picture so far can follow one of the
  // two; such cloud is soft, and has less to lose:
  //  - before the sea or the low clouds, nearer than 4 km by what it hides
  //    alone, and within 1 km only from 0.4 to 0.9. Followed from 0.1 on
  //    (round 5), the haze of a cell about the eye drew the sea and the
  //    heaps under it out along the flight in ripples, and lay over all the
  //    view below;
  //  - before the sky, within 1 km (by degrees from 0.3 km) from 0.15 to
  //    0.5: a wisp 50 m from the eye that hid a twentieth still moved its
  //    pixel as a thing at 1 km, and left dots of the cirrus's light beside
  //    the cirrus; and less where cirrus behind gives more light than it
  //    does (a streak of cirrus was dragged along by a cell's rim, in a
  //    comb).
  // What shows through counts as astray, as the light behind the cirrus
  // (see below): there the past is held to this frame around the pixel.
  float midAstray = 0.0;
  if (tMid > 0.0 && (tSeen < 0.0 || tMid < tSeen)) {
    float lm = dot(M[1], vec4(1.0)), hid = 1.0 - Tm, lit = lm / max(dot(L[1], vec4(1.0)), 1e-30);
    float share = smoothstep(0.05, 0.15, max(hid, 2.0 * lit));
    if (tSeen < 0.0) {
      share = mix(share, smoothstep(0.15, 0.5, hid), 1.0 - smoothstep(0.3, 1.0, tMid));
      if (tHigh > 0.0) share *= smoothstep(0.3, 0.7, lm / max(lm + Tm * dot(H[1], vec4(1.0)), 1e-30));
      if (share > 0.0) midAstray = clamp(1.0 - lit, 0.0, 1.0);
    } else {
      share = mix(share, smoothstep(0.4, 0.9, hid), 1.0 - smoothstep(1.0, 4.0, tMid));
      if (share > 0.0) midAstray = Tm;
    }
    float inv = mix(tSeen > 0.0 ? 1.0 / tSeen : 0.0, 1.0 / tMid, share);
    tSeen = inv > 0.0 ? 1.0 / inv : -1.0;
  }
//]
  // Against the sky, a sheet too thin to hide much still gives much of the
  // light, and its streaks would smear if they stayed put: it counts by
  // its share of the light (the sun, the moon and stars behind it, by far
  // the brighter, stay put). By degrees: the pixel moves with the sheet by
  // that share, from 0.05 to 0.3 of the light, as if the sheet were that
  // much farther. (Moved with the sheet from a share of 0.1 on, next to
  // the sun, where the glare is most of the light and falls off steeply,
  // the pixels past that share took their past from where the sheet was,
  // with the glare of another angle from the sun: in flight, a dark or
  // bright band hugged the glow there, with an edge, issue #54.)
  // The rest of such a pixel's light, the sky, the glare and the sun
  // behind the sheet, stays put, yet moves with the pixel: `astray`, its
  // share, goes with the distance (in the fraction of the depth below the
  // code's step), and the mean holds the past of that light to this frame
  // around the pixel as far as it slips (see `mean`).
  float astray = 0.0;
  if (tSeen < 0.0 && tHigh > 0.0) {
    float lit = dot(H[1], vec4(1.0)) / max(dot(L[1], vec4(1.0)), 1e-30);
    float share = smoothstep(0.05, 0.3, max(wHigh, lit));
    if (share > 0.0) {
      tSeen = tHigh / share;
      astray = clamp(1.0 - lit, 0.0, 1.0);
    }
  } else if (wHigh > 0.5) tSeen = tHigh;
//[ middle clouds
  astray = max(astray, midAstray);
//]
  // A star stays put, and a pixel that its light fills stays with it, by
  // its share of the light from 0.05 to 0.25: the cloud in front, which
  // gives the rest, is soft. Moved with a sheet by what the sheet hides,
  // a star behind thin moonlit cloud lost half its light in flight, read
  // each frame from where the sheet had been, and was drawn out along the
  // sheet's way.
  float stay = smoothstep(0.05, 0.25, starL / max(dot(L[1], vec4(1.0)), 1e-30));
  if (tSeen > 0.0 && stay > 0.0) tSeen = stay < 1.0 ? tSeen / (1.0 - stay) : -1.0;
  gl_FragDepth = distanceCode(tSeen) + 0.75 / 65536.0 * astray;
  // The frame is kept in steps (of half floats, or of 8 bits). Rounded to
  // the nearest, a smooth sky would come out in bands; rounded down, it
  // would be too dark. So round up or down at random, anew each frame:
  // then the mean over the frames is right. The same for the level.
  outColor = floor(clamp(vec4(col, level), 0.0, 1.0) * uSteps + hash(gl_FragCoord.xy + 31.7 * uPass)) / uSteps;
}
#endif
#endif
