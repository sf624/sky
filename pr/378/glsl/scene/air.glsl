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
const float STAR_GAIN = 20.0;   // reference peak for magnitude 6.5 in units of the airglow's radiance
const float STAR_ROWS = 900.0; // frame height that defines the reference angle of a star's spot (see main)
const float STAR_LN_MAG = 0.6447;   // a star's brightness as drawn, ln per magnitude (0.7 of the real 0.921: a "look")
const float EYE_GAIN = 6.0;     // the Milky Way and the zodiacal cone where they are faint, of their brightness (glowSeen)...
const float GLOW_SEEN = 2000.0; // ...and less, down to their own, as their brightness passes this (S10)
const float GLOW_AIR = 400.0;   // a glow this bright (S10) loses three quarters of what the air takes from a star (glowSeen)
const float STAR_LOSS = 0.4;    // under a moon: magnitudes the eye, adapted to the moonlit world, loses (see main)
const float STAR_FADE = 0.25;   // ...and a star this many magnitudes over the limit is shown in full
const vec2 MOON_VEIL = vec2(45.0, 25.0);   // the moon's glare in the eye (glareShape) fades out from MOON_VEIL.y to .x degrees (see main)
const vec2 ZODI_BAND = vec2(20.0, 2.0);   // the cone's half width as drawn, degrees, at 15 degrees from the sun and far from it (zodiacal)
const float EARTHSHINE = 4e-6;  // the moon's dark side lit by a full Earth (of sunlight per steradian; see main)
const float MOON_R = 0.00454;   // sine of the moon's angular radius (0.26 degrees)
const float DISC_SEEN = 16.0;   // a body's disc is shown at most about this, in its mean (discSeen; see main)
const float AUR_S10 = 300.0;    // S10 in 1 kR of the aurora's green line, about
const float AUR_METER = 0.2;    // the share of its light that the meter counts
const float AUR_SEEN = 40.0;    // kR of it at which its lift (AUR_GAIN for a faint one) has half gone
const vec2 AUR_GAIN = vec2(5.5, 1.8);   // how far the aurora is lifted (a look): a faint one, and a bright one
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
// What of a body's disc is shown, for x its mean light over the disc as
// shown (after the exposure): all of it where x is far under DISC_SEEN, and
// so that the mean is DISC_SEEN where x is far over it.
float discSeen(float x) { x /= DISC_SEEN; return inversesqrt(1.0 + x * x); }
// The luminance of light given over the page's wavelengths (as L), of
// sunlight's: the screen's sRGB weights of its three colours.
float lightY(vec4 l[3]) {
  return ISUN * (0.2126 * (dot(uWR[0], l[0]) + dot(uWR[1], l[1]) + dot(uWR[2], l[2]))
               + 0.7152 * (dot(uWG[0], l[0]) + dot(uWG[1], l[1]) + dot(uWG[2], l[2]))
               + 0.0722 * (dot(uWB[0], l[0]) + dot(uWB[1], l[1]) + dot(uWB[2], l[2])));
}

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
