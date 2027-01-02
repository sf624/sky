import { RAD, MOON_AIR, LOG_RANGE, LOW_SHARE, KEY, EYE, NIGHT_LEVEL, HIGH_SHARE, WHITE, DAY_HIGH, DIM, SUNLIT_TOPS, TOPS_BELOW, TOPS_LIT, TOPS_KM, TOPS_DIM, BAND, HIGH_BAND, DEEP, MID_GAP, FLOOR_OVER, DUSK, DUSK_SHARE, DUSK_MID, DUSK_SHOWN, DUSK_POW, SKY_LIGHT, DUSK_HELD, DUSK_HOLD, ABOVE, ABOVE_SPAN, PEAK_SHARE, PEAK_ABOVE, DIM_BAND, DROP, GLOW_FREE, GLOW_HOLD, NIGHT_OPEN, NIGHT_SKY, NIGHT_RATE, DARK_CD, DARK_SPAN, NIGHT_DARKEST, NIGHT_KNEE, MOON_OPEN, MOON_LIT, NIGHT_LUX, STAR_MOON, STAR_EXPO, DAY_OPEN, DAY_KM, WORLD, WORLD_SHARE, MONO_RATE, MONO_STEP, MONO_DEEP } from './constants.js';
import { RG, RT, HR, BETA_M, MIE_EXT, phaseR, phaseM, phaseUp, boundaryLayer, mieUp, NW, BR, MA, BO, W, WY, sunDepth, NMU, NH, msMu, msColumn, msFall, msFallAt, msData, upData, msIndex, cloudIndex } from './atmosphere.js';
import { midUniform, state } from './state.js';
import { horizonDip } from './astronomy.js';

  // The moonless night sky (airglow), in units of the sun's irradiance:
  // about 4e-8 of the daytime sky.
  const NIGHT = 8.59e-10;

  // How far twilight's ways have taken over from the day's, 0 to 1, as the
  // sun goes from DUSK[0] to DUSK[1] degrees (a smoothstep): the exposure
  // (exposureFor) and the white balance.
  const smooth01 = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
  // The cirrus's own two lights (uCiLights), with
  // no hand-over: the sun, while it can reach any cirrus in view (its rays
  // reach the shell's top past the planet within CI_DIP of its height
  // under the horizon there; the eye sees the shell over CI_DIP plus the
  // dip of its own horizon), and the moon, faded in as the sun goes from 0
  // to 2 degrees under the horizon: while the sun is up, its light on the
  // cirrus is under a thousandth of the sky's.
  const CI_TOP = 12.8, CI_DIP = horizonDip(CI_TOP);   // CI_HI in the shader; 3.6 degrees
  const CI_REFR = 0.02;   // as in the shader: the most refraction lifts the sun seen from the cirrus, radians
  const ciLightsFor = alt => [state.elev > -(2 * CI_DIP + horizonDip(alt) + CI_REFR / RAD) ? 1 : 0,
                              state.moonI * smooth01(-state.elev / 2)];

  // The white balance (uBalance): a camera's for daylight (DAY_BALANCE),
  // moved from there towards the colour of the light that falls on what
  // the frame shows, relative to daylight's, as an automatic white balance
  // does and as the eye adapts. One rule by day, in twilight and at night,
  // at every height, under a middle sheet too (balanceFor), with no
  // window on the sun's height or the eye's: a frame lit by a low reddened
  // sun is cooled, one lit by the blue or purple light of twilight is
  // warmed, and as the light dims into what the rods see, the balance goes
  // back to daylight's. The light is estimated from the model's lights
  // (litBy, gathered by the meter), not from the colours of the picture: a
  // mean of the picture ("grey world") takes the blue of a clear sky for
  // the colour of its light, and greyed the day's sky from cruise. The air
  // is lit by the sun, whatever its own colour.
  // Before, it adapted half way to the light on the level sea, blended in
  // as the sun went from 2.5 to -0.5 degrees, out again from 4 to 9 down,
  // and out with height from 2 to 11 km but for the share of the light from
  // the Earth: the ground's twilight sky came out grey-mauve (red over green
  // 1.19 at -2 degrees, as shown in linear light, where photographs are
  // cooler), the clear sky with the sun from 5 to 0 degrees up lost its
  // blue (red over green 0.84 to 1.04 at the side, photographs 0.37 to
  // 0.46), and from 30 km the twilit Earth went from mauve-brown to navy
  // (blue over green 3.9) as the window let go.
  const DAY_BALANCE = [0.932, 1.013, 1.074];
  // Along the black body's line (BALANCE_LINE: the log of linear sRGB from
  // 4500 to 9000 K, its mean taken out, of length 1; blue against amber)
  // the balance goes BALANCE_ADAPT of the way: for a light warmer than
  // daylight's (a low sun's) the first, for a bluer one (twilight's, the
  // light under a sheet) the second; but for BALANCE_DAY about
  // daylight's, taken off smoothly (x - d tanh(x / d), so that the two
  // meet without a kink): as a camera keeps its daylight balance for lights
  // near daylight's. Across that line (green against magenta) it goes
  // BALANCE_TINT of the way. Photographs of a low sun keep much of its
  // warmth (the sky over the sea 2 degrees up, towards the sun: red over
  // green 0.87, blue over green 1.15, linear): followed the whole way, the
  // sky there came out 0.68 and 1.66, bluer than the photograph; 0.6 of the
  // way gives 0.71 and 1.39. Overcast and twilight's blue are taken out
  // further: under a sheet with the sun 8 degrees up, less than the whole
  // way left it blue (blue over green 1.14 as shown). A clear day's light
  // varies along the line by 0.05 to 0.15 with the sun's height and the
  // view (noon against 30 degrees, towards the sun or away); followed
  // whole, the day's sky from 11 km came out greyer (blue over green 4.4
  // to 4.0 as shown, linear). The light of twilight from high up is purple
  // (the sun's light through the ozone): followed only along the line, the
  // twilit Earth from 40 km stayed navy (2.8 against the photographs' 1.2
  // to 1.5); followed whole across it, the ground's sky in deep twilight
  // turned teal and the sky away from the sun from cruise lost its blue.
  const BALANCE_LINE = [-0.643, -0.115, 0.757];
  // Towards the blue it goes no further than BALANCE_BLUE along the line,
  // smoothly (d tanh(x / d)): about the light of a black body at 7500 K
  // against daylight's. Under an altostratus in deep twilight, the light
  // through the sheet (the twilight sky's) asked for 0.86 at -9 degrees:
  // followed, the sheet came out brown (red over green 1.5, blue over
  // green 0.77, as shown, linear), and with 0.55 grey (1.02, 1.11) where
  // main keeps it blue (0.79, 1.91); now 0.96 and 1.25.
  const BALANCE_ADAPT = [0.6, 1], BALANCE_DAY = 0.1, BALANCE_TINT = 0.7, BALANCE_BLUE = 0.35;
  // Across the line the balance follows the light only where the picture
  // shows the light's own colour: on the Earth (the rays that meet the
  // planet: the sea, the clouds below, the air before them), through a
  // layer over the eye, and in the haze's glow. In the open sky the air's
  // light counts across the line by the haze's share of what the air there
  // sends towards the eye from the lights' side (litBy's litHaze: the haze
  // scatters all colours nearly alike, and most of it forwards, so the
  // glow about a low or a set sun is the light's colour; the air's own
  // molecules scatter the blue), and along the line whole (alongLine).
  // Twilight's sky is purple, by the sun's light through the ozone and the
  // long way through the air, and a camera shows it purple; what it
  // balances is blue against amber. Followed across the line everywhere
  // (until #40's leftover), the balance took the sky's purple for the
  // light's and added green: away from the sun with the sun 2 degrees
  // down, from 0.3 km, the sky 20 degrees up came out blue-grey (red over
  // green 0.77, as shown, linear) and the Belt of Venus grey (1.02), where
  // the air's own light is 0.98 and 1.30 (the page's and the Monte Carlo
  // reference's, within 3 %) and sixteen photographs from the ground show
  // 1.00 (0.78 to 1.28) and 1.23.
  // (v: a light's colour against daylight's; into out, the same along the
  // line and `keep` of it across, of the same luminance.)
  const alongLine = (v, keep, out) => {
    const y = lumOf(v), lg = [Math.log(Math.max(v[0], 1e-9 * y)), Math.log(Math.max(v[1], 1e-9 * y)), Math.log(Math.max(v[2], 1e-9 * y))];
    const m = (lg[0] + lg[1] + lg[2]) / 3;
    const on = (lg[0] - m) * BALANCE_LINE[0] + (lg[1] - m) * BALANCE_LINE[1] + (lg[2] - m) * BALANCE_LINE[2];
    for (let c = 0; c < 3; c++) out[c] = Math.exp(on * BALANCE_LINE[c] + keep * (lg[c] - m - on * BALANCE_LINE[c]));
    const k = y / lumOf(out);
    for (let c = 0; c < 3; c++) out[c] *= k;
    return out;
  };
  // Along the line the balance also goes by the picture's own colour, as
  // the light falls. A camera's automatic balance reads the picture: in
  // twilight it takes out the blue the frame shows. The lights cannot tell
  // it: the reddened beam on the far air stands against twilight's blue in
  // their estimate (away from the sun with the sun 2 degrees down its place
  // on the line is +0.05, the picture's +0.38), and twilight's skies came
  // out too blue for their red, from the ground and from cruise (blue over
  // green 1.48 and 2.00 to 2.35 as shown, where photographs have 1.14 to
  // 1.29 and 0.9 to 1.6). The meter reads each block's colour before the
  // balance (the meter's program); the mean over the blocks, each by its
  // light as far as the picture shows it (no more than PICTURE_WHITE times
  // the exposure's: what clips counts as white) and less its rods' share
  // (what the rods see has no colour to read), is the picture's colour;
  // its place on the line, as daylight's balance would show it against
  // grey, is mixed with the lights' place, by the picture's share:
  // PICTURE_SHARE from the exposure's level PICTURE_LEVEL[1] on (log2, the
  // adaptation: about the ground's sky with the sun 3 degrees down), none
  // up to PICTURE_LEVEL[0] (the day's views stand at -1 to 2, sunset's at 2
  // to 3: there a camera holds its daylight balance, knowing from the
  // light's level that it is outdoors by day, and the balance is the
  // lights' alone, as before), smoothly between, and less the rods' share
  // of the frame's light. With 0.8 the mix warms the ground's view away
  // from the sun by 0.13 (log) at 2 degrees down and 0.32 at 4 down; the
  // photographs are warmer than the air's own colour by 0.14 and 0.28 to
  // 0.42 there. Across the line nothing is read from the picture.
  // The share goes out again over PICTURE_NIGHT, from the level where the
  // night eye is whole to the level where its grey begins (NIGHT_EYE[1],
  // NIGHT_GREY[0]): the photographs that show what cameras do end with the
  // sun 4.5 degrees down (level 8.7 from the ground), and deep twilight and
  // the night keep the balance they had (with the share held on, thick
  // cirrus with the sun 9 degrees down turned from blue-grey to mauve: red
  // over green of its brightest tenth 0.93 to 0.97).
  const PICTURE_SHARE = 0.8, PICTURE_LEVEL = [3, 6.5], PICTURE_NIGHT = [9, 12], PICTURE_WHITE = 2.2;
  const pictureShare = level => PICTURE_SHARE * smooth01((level - PICTURE_LEVEL[0]) / (PICTURE_LEVEL[1] - PICTURE_LEVEL[0]))
    * (1 - smooth01((level - PICTURE_NIGHT[0]) / (PICTURE_NIGHT[1] - PICTURE_NIGHT[0])));

  // In daylight a bright stretch of sand can look almost white. Estimate
  // how much of a block is warm ground from red less blue per unit of
  // luminance. Take out the colour expected from grey ground under the
  // same light and the air between it and the eye. Where the air supplies
  // most of the light the estimate of the ground's colour is unreliable.
  // A cloud in the beam can also look warm. Discount light too
  // bright for sand under the same sky. The apparent reflectance
  // includes attenuation on the way up and is only an estimate.
  function warmGround(seen, neutral, air, reflectance) {
    const excess = (seen - neutral) / Math.max(1 - air, 0.42);
    return smooth01((excess - 0.18) / 0.32) * smooth01((0.8 - air) / 0.3)
      * smooth01((0.75 - reflectance) / 0.375);
  }
  // Close by up to half a stop. At low sun even white clouds look warm.
  const landLimit = elev => 0.5 * smooth01((elev - 8) / 12);

  // The place on the line of a colour (linear sRGB of any brightness).
  const placeOn = v => {
    const lg = [Math.log(v[0]), Math.log(v[1]), Math.log(v[2])], m = (lg[0] + lg[1] + lg[2]) / 3;
    return (lg[0] - m) * BALANCE_LINE[0] + (lg[1] - m) * BALANCE_LINE[1] + (lg[2] - m) * BALANCE_LINE[2];
  };
  // The light the meter gathers is followed in time as the exposure is
  // (BALANCE_TIME, s, exponentially in log), from the first reading on.
  const BALANCE_TIME = 0.5;
  // (While it is more than BALANCE_STILL from the meter's, in log, the
  // frames go on.)
  const BALANCE_STILL = 0.002;
  // Points along each ray of the meter (litBy).
  const BALANCE_STEPS = 6;
  // The sun's light at height alt, with the sine of its elevation mus,
  // through the air, by wavelength (relative to the bare sun's), into out:
  // none where the planet hides it.
  const sunThrough = (alt, mus, out) => {
    const ds = [0, 0, 0], sun = sunDepth(RG + alt, mus, ds), bMe = BETA_M * MIE_EXT * state.haze;
    for (let w = 0; w < NW; w++) out[w] = sun ? Math.exp(-(BR[w] * ds[0] + bMe * MA[w] * ds[1] + BO[w] * ds[2])) : 0;
    return out;
  };
  // The light that falls on what a ray from the eye at height alt, along
  // the unit vector d, sees (litBy). Into out, the light of the air along
  // the ray (linear sRGB, a radiance as fs draws it before ISUN, but for
  // the colour of the air's own scattering): at BALANCE_STEPS points,
  // closer together near the eye, each by how much it sends towards the
  // eye (its air and aerosol, by their phase functions, less what the air
  // before it takes), lit by the sun's beam (through the air to that
  // point, none in the planet's shadow; its disc goes under over its
  // width) and by the sky's light there (the mean light, msData's, as fs
  // lights the air), and by the moon's the same way. And, where the ray
  // meets the planet, into level the light on the level sea there, lit
  // from above (upData and the beam): the meter takes what the air before
  // it does not give as the sea's and the clouds' (see levelsOf). The
  // night's own light (the airglow, the stars) lights nothing: it counts
  // at daylight's colour of each kind (day), at the airglow's radiance, so
  // that the night keeps daylight's balance. The clouds are known here by
  // their mean only: the air under the low clouds' tops has the beam and
  // the sky's light the deck leaves it (as fs takes them for the air),
  // and what is seen from under a layer is lit through it (balanceFor);
  // else a cloud counts as the air about it, lit by the same light. Before,
  // the rays from under a low deck were followed into the air above it,
  // lit by the reddened beam the deck in fact hides: the deck with the
  // sun 5 to 0 degrees up came out steel blue (blue over green 1.7 to
  // 2.1 as shown, linear), where photographs of a low deck at sunset give
  // 1.0 to 1.3 (and the middle sheet beside it stayed grey). So by day the air counts as sunlight, whatever its own blue; with a low
  // sun, as the reddened beam; in twilight, as the beam high up and the
  // twilight's light below it.
  const SUN_DISC = 0.0093;   // radians
  const litSpec = new Float64Array(NW), litDepth = [0, 0, 0];
  const upAt = (j, i, w) => (j * NMU + i) * NW + w;
  // Adds scale times a table over height and the light's cosine at alt and
  // mu into out, read between its columns over msFall (as the shader reads
  // msData): upData, which holds the light itself, or msData's mean light
  // (over: held over msFall already).
  const addTable = (data, at, alt, mu, scale, out, over = false) => {
    const x = msColumn(mu);
    const y = Math.sqrt(Math.min(1, Math.max(0, alt / (RT - RG)))) * (NH - 1);
    const i0 = Math.min(Math.floor(x), NMU - 2), j0 = Math.min(Math.floor(y), NH - 2), fx = x - i0, fy = y - j0;
    const fall = scale * msFall(msMu(x)), f0 = (1 - fx) * fall / (over ? 1 : msFallAt[i0]), f1 = fx * fall / (over ? 1 : msFallAt[i0 + 1]);
    const w00 = f0 * (1 - fy), w01 = f1 * (1 - fy), w10 = f0 * fy, w11 = f1 * fy;
    for (let w = 0; w < NW; w++) {
      out[w] += data[at(j0, i0, w)] * w00 + data[at(j0, i0 + 1, w)] * w01 + data[at(j0 + 1, i0, w)] * w10 + data[at(j0 + 1, i0 + 1, w)] * w11;
    }
  };
  // Adds scale / (4 pi) times a beam of light (the sun's, the moon's) at
  // height alt, with the sine of its height mu, into out: through the air,
  // and going under the planet's horizon there over SUN_DISC.
  const addBeam = (alt, mu, scale, out) => {
    const r = RG + alt, hz = -Math.sqrt(Math.max(0, 1 - (RG / r) ** 2));
    const f = smooth01((Math.asin(Math.max(-1, Math.min(1, mu))) - Math.asin(hz)) / SUN_DISC + 0.5);
    if (f <= 0 || scale <= 0) return;
    sunDepth(r, Math.max(mu, hz + 1e-5), litDepth);
    const bMe = BETA_M * MIE_EXT * state.haze, k = scale * f / (4 * Math.PI);
    for (let w = 0; w < NW; w++) out[w] += k * Math.exp(-(BR[w] * litDepth[0] + bMe * MA[w] * litDepth[1] + BO[w] * litDepth[2]));
  };
  // The light on a level surface at height alt (its irradiance over 4 pi),
  // from a light of strength scale with the sine of its height mu, into
  // out. slab: as a thick sheet lets it through, the sun's beam by 0.5 +
  // 0.75 times its cosine, as two streams do, times slab[0], and the sky's
  // light times slab[1] (SHEET_LIGHT, the middle sheet's: midThrough in the
  // shader; DECK_LIGHT, a low deck's: throughDeck). The share they both
  // lose is the same. cloudSky: the sky's light as fs lights a cloud by
  // the moon, SKY_UNIT of 2 cloudSky (its table, msData, against the
  // light over pi of a surface facing up, where this is over 4 pi): fs has
  // the drawn sky's light on a cloud (uSkyLight) for the sun only.
  const addLevel = (alt, mu, scale, out, slab = null, cloudSky = false) => {
    if (scale <= 0) return;
    if (cloudSky) addTable(msData, cloudIndex, alt, mu, scale * (slab ? slab[1] : 1) * 2 * SKY_UNIT / 4, out, true);
    else addTable(upData, upAt, alt, mu, scale * (slab ? slab[1] : 1), out);
    if (mu > 0) addBeam(alt, mu, scale * mu * (slab ? slab[0] * (0.5 + 0.75 * mu) : 1), out);
  };
  const toRgb = (spec, out) => {
    for (let c = 0; c < 3; c++) {
      let v = 0;
      for (let w = 0; w < NW; w++) v += W[c][w] * spec[w];
      out[c] = v;
    }
    return out;
  };
  const lumOf = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  // Daylight's lights, of luminance 1, what DAY_BALANCE is for (dayLights,
  // after litBy): the light of the clear sky's air seen from sea level with
  // the sun at DAY_SUN degrees, all round (litBy's over the sky, each ray
  // by its light), and the light on the level sea then. Each light litBy
  // finds is taken relative to daylight's of its kind. The air of a clear
  // day's sky is lit by the sun as it reaches it high up, less reddened,
  // and by the sky's blue light from all round: against the light on the
  // sea it is blue (blue over green 1.25 times, linear), and taken
  // against that, the balance greyed the day's sky (blue over green 4.4
  // to 3.6 as shown, from 11 km looking up). The sun at 40 degrees: a day's
  // middle height. Before, the balance's daylight was the light on the
  // sea with the sun at 30 degrees; at 45, the altostratus with the sun 8
  // degrees up stayed blue (1.13 as shown).
  const DAY_SUN = 40;
  // Returns whether the ray meets the planet; out: the air's light
  // (linear sRGB, a radiance: as fs draws it before ISUN, but for the
  // colour of the air's own scattering); level: the light on the level
  // sea where it meets it (of any brightness).
  // (lights: the sun's and the moon's directions and strengths, on the air
  // and on the sea; the page's own by default.)
  // The low clouds, by their mean, as fs takes them for the air (`direct`
  // and `under` in the table of the air's light): their cover (lowCover,
  // from the amount), how far a height lies under their tops (lowAbove:
  // from CB to CT, the shell that holds them), and what a whole deck leaves
  // the air below of the sun's beam (LOW_BEAM) and of the sky's light
  // (LOW_SKY, under LOW_SKY_H km).
  const LOW_SHELL = [0.6, 5], LOW_BEAM = 0.15, LOW_SKY = 0.3, LOW_SKY_H = [0.6, 2];   // CB, CT, 0.15, UNDER in fs
  // The light that comes down through a low deck, as fs draws its base
  // seen from below (throughDeck, which is compiled with these): the gain
  // of the sun's part, set against photographs, and of the sky's, the 6 %
  // the sea sends back up. The white balance takes the same for the light
  // under a deck (balanceFor). (The middle sheet's, SHEET_LIGHT, has none:
  // midThrough.) SKY_UNIT: the sky's light on a cloud by the moon and at
  // night, of what lights a white surface facing up (see fs).
  const DECK_LIGHT = [0.5, 1.06], SHEET_LIGHT = [1, 1], SKY_UNIT = 0.35;
  // The meter also returns the regional low layer over the aircraft.
  const eyeCloud = () => state.localLow ?? state.cloud;
  const lowCover = () => smooth01((eyeCloud() - 0.4) / 0.6);
  const lowAbove = h => 1 - smooth01((h - LOW_SHELL[0]) / (LOW_SHELL[1] - LOW_SHELL[0]));
  // How far the eye at alt is under the low layer: from its tops down to its
  // base (the base LOW_LAYER[0] km over the level and low.base, the deck
  // LOW_LAYER[1] km deep at low.depth 1, as fs makes a sheet on the mean).
  const LOW_LAYER = [0.75, 1.2];
  const lowOver = alt => {
    const base = LOW_LAYER[0] + state.low.base, top = base + LOW_LAYER[1] * state.low.depth;
    return smooth01((top - alt) / (top - base));
  };
  // Whether a ray from radius r0 that rises by dy (its unit vector's up)
  // meets the planet.
  const meets = (r0, dy) => dy < 0 && (r0 * dy) ** 2 - r0 * r0 + RG * RG >= 0;
  // (litHaze: after litBy, the haze's share of what the air along the ray
  // sends towards the eye from the lights' side, by the phase functions.)
  let litHaze = 0;
  const lightsNow = () => ({ sun: state.sun, sunOn: state.sunOn, moon: state.moon, moonAir: state.moonI * moonAirFor(), moonI: state.moonI, low: lowCover() });
  function litBy(alt, dx, dy, dz, day, out, level, lights = lightsNow()) {
    const r0 = RG + alt, b = r0 * dy, s = lights.sun, m = lights.moon;
    const sun = lights.sunOn, moon = lights.moonAir;
    const dg = b * b - r0 * r0 + RG * RG, hit = meets(r0, dy), top = Math.max(0, b * b - r0 * r0 + RT * RT);
    // From above the air, the points lie from where the ray enters it (tIn:
    // 0 inside it), and a ray that misses it has none.
    const tIn = Math.max(0, -b - Math.sqrt(top));
    const T = Math.max(tIn, hit ? -b - Math.sqrt(dg) : -b + Math.sqrt(top));
    const nuS = dx * s[0] + dy * s[1] + dz * s[2], nuM = dx * m[0] + dy * m[1] + dz * m[2];
    const pS = [phaseR(nuS), phaseM(nuS), phaseUp(nuS)], pM = [phaseR(nuM), phaseM(nuM), phaseUp(nuM)];
    litSpec.fill(0);
    let depth = 0, haze = 0, sent = 0;
    for (let k = 0; k < BALANCE_STEPS; k++) {
      const t0 = tIn + (T - tIn) * (k / BALANCE_STEPS) ** 2, t1 = tIn + (T - tIn) * ((k + 1) / BALANCE_STEPS) ** 2, t = (t0 + t1) / 2, dt = t1 - t0;
      const px = dx * t, py = r0 + dy * t, pz = dz * t, r = Math.hypot(px, py, pz), h = Math.max(0, r - RG);
      const ray = BR[6] * Math.exp(-h / HR), low = BETA_M * state.haze * MA[6] * boundaryLayer(h), up = BETA_M * state.haze * MA[6] * mieUp(h);
      const ext = (ray + MIE_EXT * (low + up)) * dt, g = dt * Math.exp(-(depth + ext / 2)), all = (ray + low + up) * g;
      depth += ext;
      haze += g * ((low * pS[1] + up * pS[2]) * sun + (low * pM[1] + up * pM[2]) * moon);
      sent += g * ((ray * pS[0] + low * pS[1] + up * pS[2]) * sun + (ray * pM[0] + low * pM[1] + up * pM[2]) * moon);
      // Under the low clouds' tops their deck takes the beam and the sky's
      // light, by their mean, as fs takes them for the air.
      const beam = 1 - (1 - LOW_BEAM) * lights.low * lowAbove(h), skyLeft = 1 - (1 - LOW_SKY) * lights.low * (1 - smooth01((h - LOW_SKY_H[0]) / (LOW_SKY_H[1] - LOW_SKY_H[0])));
      if (sun > 0) {
        const mu = (px * s[0] + py * s[1] + pz * s[2]) / r;
        addBeam(h, mu, 4 * Math.PI * (ray * pS[0] + low * pS[1] + up * pS[2]) * g * sun * beam, litSpec);
        addTable(msData, msIndex, h, mu, all * sun * skyLeft, litSpec, true);
      }
      if (moon > 0) {
        const mu = (px * m[0] + py * m[1] + pz * m[2]) / r;
        addBeam(h, mu, 4 * Math.PI * (ray * pM[0] + low * pM[1] + up * pM[2]) * g * moon * beam, litSpec);
        addTable(msData, msIndex, h, mu, all * moon * skyLeft, litSpec, true);
      }
    }
    toRgb(litSpec, out);
    for (let c = 0; c < 3; c++) out[c] += NIGHT * day.air[c];
    litHaze = sent > 0 ? haze / sent : 0;
    if (hit) {
      const px = dx * T, py = r0 + dy * T, pz = dz * T;
      litSpec.fill(0);
      addLevel(0, (px * s[0] + py * s[1] + pz * s[2]) / RG, sun, litSpec);
      addLevel(0, (px * m[0] + py * m[1] + pz * m[2]) / RG, lights.moonI, litSpec);
      toRgb(litSpec, level);
      for (let c = 0; c < 3; c++) level[c] += NIGHT * day.level[c] / 4;
    }
    return hit;
  }
  const dayLights = () => {
    const unit = c => {
      const y = lumOf(c);
      return c.map(v => v / y);
    };
    const none = { air: [0, 0, 0], level: [0, 0, 0] }, out = [0, 0, 0], level = [0, 0, 0], sum = [0, 0, 0];
    const sun = [0, Math.sin(DAY_SUN * RAD), Math.cos(DAY_SUN * RAD)];
    const lights = { sun, sunOn: 1, moon: sun, moonAir: 0, moonI: 0, low: 0 };
    for (let e = 1; e < 90; e += 4) {
      for (let a = 5; a < 360; a += 10) {
        const ce = Math.cos(e * RAD), dir = [ce * Math.sin(a * RAD), Math.sin(e * RAD), ce * Math.cos(a * RAD)];
        litBy(0, ...dir, none, out, level, lights);
        for (let c = 0; c < 3; c++) sum[c] += out[c] * ce;
      }
    }
    litSpec.fill(0);
    addLevel(0, sun[1], 1, litSpec);
    return { air: unit(sum), level: unit(toRgb(litSpec, [0, 0, 0])) };
  };
  // The white balance for est, the colour of the light the frame is lit
  // by relative to daylight's (linear sRGB, any brightness: the meter's
  // mean of litBy over its blocks, each by its light): from DAY_BALANCE,
  // part of the way towards est along BALANCE_LINE and across it (see
  // BALANCE_ADAPT), of luminance 1, so that it leaves the exposure as the
  // meter set it.
  // Under a cloud layer what the camera sees is lit by the light through
  // it, by day too: the sun's beam and the sky's light mixed as a slab lets
  // them through (addLevel's slab), by the layers' cover over the eye
  // (sheet: the middle sheet's, by the form, by the amount (whole from 0.7:
  // from 0.6 on, the altostratus weather's, the sheet hides the sky), and
  // from the layer's top down to its base; and the low clouds', by their
  // mean cover (lowCover) and from their tops down to their base
  // (lowOver)). With daylight's
  // balance, the sheet with the sun 8 degrees up was blue (saturation 0.19,
  // blue over green 1.17 as shown): the sky's light on its top, blue over
  // green 2.9 in linear light, is two fifths of the light through it.
  // Photographs of an altostratus by day are grey to blue-grey (0.05 to
  // 0.14, 1.04 to 1.12). Until #146 the sheet took the sun's light by a
  // cosine of no less than 0.2 instead, which at sunset made it salmon.
  // Under a low deck what the camera sees is the base, lit by the light
  // that came down through the deck as fs draws it (throughDeck, with
  // DECK_LIGHT, at the base's height): the balance for that light alone is
  // mixed with the one above, in log, by the deck's share over the eye
  // (lowCover, lowOver, lowDeck), as a camera under it balances its white
  // to the deck. With the sun 8.6 degrees up the base is blue over red
  // 1.26 in linear light, the light the balance takes 1.257; it comes out
  // 1.22 to 1.25 as shown, grey to faintly blue-grey (photographs of decks
  // at a low sun: 0.38 where the gap lights the base orange, to 4.1 in a
  // blue twilight). Before (#205), the slab above at sea level and without
  // the sun's gain stood for the deck: blue over red 0.93, and the margin
  // about daylight's kept the balance where it was: the base came out
  // steel blue, 1.78 to 1.89. Mixed into the light before the rule, the
  // deck's light kept the balance still up to a cover of 0.8, within the
  // margin, and then moved it by 0.1 (log) over 0.05 of cover.
  // The middle layer as a sheet, by its mean: by the form, and by the amount
  // (whole from 0.7: from 0.6 on, the altostratus weather's, the sheet hides
  // the sky).
  const midSheet = () => {
    const [mid, form] = midUniform();
    return mid > 0 ? (1 - form) * smooth01((mid - 0.3) / 0.4) : 0;
  };
  // The share of the sun's beam that the layers leave the sea, by their
  // mean: the low clouds' (LOW_BEAM under a whole deck, as in litBy) and a
  // middle sheet's (none under a whole one). For the exposure (exposureFor).
  const beamOnSea = () => (1 - (1 - LOW_BEAM) * lowCover()) * (1 - midSheet());
  // The share of the low layer's mean cover that is a deck, a sheet whose
  // base fs lights by the light through it (throughDeck, DECK_LIGHT): none
  // up to an amount of 0.5, where the layer is heaps, lit by the light fs
  // marches in them (which is the slab's light on the level sea, as the
  // middle sheet's), all of it at 1; the record's form moves it with the
  // amount, as it moves the layer's form in fs.
  const lowDeck = () => smooth01((eyeCloud() + state.low.form - 0.5) / 0.4);
  // The light through a layer on a level surface at height alt (addLevel's
  // slab, with the layer's gains), the sun's and the moon's and the
  // night's, against daylight's, of luminance 1. moonSky: the moon's sky
  // light as fs lights its clouds by it (addLevel's cloudSky): under a
  // deck, whose base fs draws. (By the sky's light of the sun's tables, as
  // above a deck, it was a quarter brighter than fs draws it there and
  // bluer, blue over red 2.7 against 1.8 with the moon 20 degrees up: the
  // balance under a closed deck by a full moon came out 0.96 blue over red
  // against 1.15 above it, the night under a deck warmer.)
  const lightThrough = (alt, gains, day, moonSky = false) => {
    litSpec.fill(0);
    addLevel(alt, state.sun[1], state.sunOn, litSpec, gains);
    addLevel(alt, state.moon[1], state.moonI, litSpec, gains, moonSky);
    const c = toRgb(litSpec, [0, 0, 0]).map((v, i) => (v + NIGHT * day.level[i] / 4) / day.level[i]), y = lumOf(c);
    return c.map(v => Math.max(v, 1e-6 * y) / y);
  };
  // Only the passenger camera in a wet, overcast sky. The usual daylight
  // reading covers the rest, including all seats at twilight and at night.
  const DECK_WARM = 0.15;
  function dayCloud() {
    const wet = state.seat ? state.low.wet * lowCover() * lowDeck() : 0;
    const sun = smooth01((state.elev - DUSK[1]) / (DUSK[0] - DUSK[1]));
    const reader = wet * sun;
    if (reader === 0) return { cover: 0, fog: 0, held: 0 };
    const overhead = lowOver(state.alt);
    const [amount, , base, depth] = midUniform();
    // Clear gaps admit direct light even below the upper deck. Give
    // the ordinary highlight meter more weight as that deck breaks up
    // and as we climb through it, reaching full weight at cloud top.
    const upper = smooth01((amount - 0.3) / 0.7)
                * smooth01((base + depth - state.alt) / Math.max(0.1, depth));
    const closed = smooth01((eyeCloud() - 0.8) / 0.2);
    const cover = reader * (overhead + (1 - overhead) * upper);
    const fog = wet * overhead * closed * smooth01((state.elev - DUSK[0]) / DUSK[0]);
    const held = overhead > 0 ? -reader * closed * Math.log2(1 - (1 - LOW_BEAM) * overhead) : 0;
    return { cover, fog, held };
  }
  // The balance and the light on the wing use the same cloud cover
  // above the eye. Both layers fade out on the way through their tops.
  function overheadCloud() {
    const [, , base, depth] = midUniform();
    const midOver = midSheet() * smooth01((base + depth - state.alt) / depth);
    const lowOn = lowCover() * lowOver(state.alt), deck = lowOn * lowDeck();
    return { base, depth, midOver, deck, sheet: 1 - (1 - midOver) * (1 - lowOn) };
  }
  // Daylight on a level white panel under a sheet. Estimate the light
  // over pi even when the whole sky is out of the picture. Use the
  // mean column in place of local gaps and leave the direct beam to
  // the wing shader. It has the sunlight from the current frame.
  function wingSky(stops) {
    const { base, depth, midOver, deck } = overheadCloud();
    const upper = midOver * (1 - deck), cover = deck + upper;
    if (!cover || state.sun[1] <= 0) return [0, 0];
    const level = (alt, gains) => {
      litSpec.fill(0);
      addLevel(alt, state.sun[1], state.sunOn, litSpec, gains);
      return 4 * ISUN * WY.reduce((sum, y, w) => sum + y * litSpec[w], 0);
    };
    // A column transmits 1 / (1 + COLUMN * optical depth).
    // Take the extinction of the middle sheet at MID_SIGMA.x times
    // MID_THICK_MEAN and of the low deck near its base (cloudExtinction).
    const high = 1 / (1 + 0.11 * 8 * 2 * depth);
    const low = 1 / (1 + 0.11 * 90 * 0.37 * LOW_LAYER[1] * state.low.depth);
    const top = upper ? upper * high * level(base, SHEET_LIGHT) : 0;
    const bottom = deck ? deck * low * level(LOW_LAYER[0] + state.low.base, DECK_LIGHT) : 0;
    const light = top + bottom * (1 - midOver * (1 - high));
    return [cover, light * 2 ** shownFor(stops) / cover];
  }
  // (picture: its place on the line, its share and its daylight cover, or null.)
  function balanceFor(est, day, picture = null) {
    const { deck, sheet } = overheadCloud();
    const y = lumOf(est);
    let now = est.map(v => Math.max(v, 1e-6 * y) / y);
    if (sheet > 0) {
      const slab = lightThrough(0, SHEET_LIGHT, day);
      now = now.map((v, c) => v ** (1 - sheet) * slab[c] ** sheet);
    }
    const bal = balanceOf(now, picture);
    if (deck <= 0) return bal;
    const under = balanceOf(lightThrough(LOW_LAYER[0] + state.low.base, DECK_LIGHT, day, true), picture);
    const out = bal.map((b, c) => b ** (1 - deck) * under[c] ** deck), yo = lumOf(out);
    return out.map(v => v / yo);
  }
  // The balance for a light now (against daylight's, of luminance 1).
  function balanceOf(now, picture) {
    const lg = now.map(Math.log), m = (lg[0] + lg[1] + lg[2]) / 3, v = lg.map(x => x - m);
    const on = v.reduce((sum, x, c) => sum + x * BALANCE_LINE[c], 0), mixed = picture ? on + picture.share * (picture.along - on) : on;
    const off = mixed - BALANCE_DAY * Math.tanh(mixed / BALANCE_DAY);
    // Among clouds a warm veil can colour the whole picture more than
    // the lights alone say. Take out only that excess warmth in daylight,
    // bounded by DECK_WARM. Leave the light's own warmth and a blue sky.
    const excess = picture?.cover ? Math.min(0, picture.along - Math.min(0, mixed)) : 0;
    const warm = excess < 0 ? picture.cover * DECK_WARM * Math.tanh(excess / DECK_WARM) : 0;
    const along = warm + (off < 0 ? BALANCE_ADAPT[0] * off : BALANCE_BLUE * Math.tanh(BALANCE_ADAPT[1] * off / BALANCE_BLUE));
    const bal = DAY_BALANCE.map((d, c) => d * Math.exp(-(BALANCE_TINT * (v[c] - on * BALANCE_LINE[c]) + along * BALANCE_LINE[c]))), yb = lumOf(bal);
    return bal.map(v => v / yb);
  }


  // A camera's saturation (uSaturation): DAY_SATURATION by day, none from
  // the start of twilight's exposure on (DUSK), nor at night: the colours of
  // twilight, the glow and the night were set without it.
  const DAY_SATURATION = 1.3;
  const saturationFor = () => 1 + (DAY_SATURATION - 1) * smooth01((state.elev - DUSK[1]) / (DUSK[0] - DUSK[1]));

  // The eye at night (uNightEye): the rods' grey, the night's tone curve and
  // the moon's glitter as sparkles (see main and addSea in fs) come in as the
  // eye adapts to the dark: as the exposure (log2, the eye's adaptation)
  // goes from NIGHT_EYE[0] to NIGHT_EYE[1]. They follow the light, not the
  // hour: in a view away from the sun that is with the sun from about 3 to
  // 6 degrees down, where the sky is still some 30 to 3 cd/m2, too bright
  // for the rods to matter much.
  const NIGHT_EYE = [5.5, 9];
  const nightEyeFor = e => smooth01((e - NIGHT_EYE[0]) / (NIGHT_EYE[1] - NIGHT_EYE[0]));
  // The eye's colours fade over a wider range of luminance (MESOPIC in fs)
  // once it is adapted further, as the exposure goes from NIGHT_GREY[0] to
  // NIGHT_GREY[1]: away from the sun, as it goes from about 9 to 13
  // degrees down.
  const NIGHT_GREY = [12, 15];
  const nightGreyFor = e => smooth01((e - NIGHT_GREY[0]) / (NIGHT_GREY[1] - NIGHT_GREY[0]));
  // The night's steeper curve (DARK_LOOK in fs) comes in as the exposure
  // goes from DARK_EYE[0] (about a full moon's) to DARK_EYE[1] (a moonless
  // night from cruise).
  const DARK_EYE = [15.5, 17.5];
  const nightDarkFor = e => smooth01((e - DARK_EYE[0]) / (DARK_EYE[1] - DARK_EYE[0]));
  // The night's key: the screen shows a moonlit night darker than the
  // eye's adaptation (the exposure, which sets the rods' grey and the
  // curves above) holds it. Lit by the moon the brightest clouds are some
  // 0.02 to 0.06 cd/m2, far below the cones' white, and the eye sees them
  // dim; shown at the meter's grey they read as dusk. Tone mapping for low
  // light maps such a scene into a reduced range (Kirk and O'Brien, 2011),
  // as film underexposes "day for night" by about two stops. The shown
  // exposure is the adaptation less NIGHT_DIM stops at NIGHT_KEY[1] (a full
  // moon's clouds from cruise), coming in from NIGHT_KEY[0] (the end of
  // nautical twilight) and going again by NIGHT_KEY[2] (a moonless night
  // from cruise), where the picture is the stars, the Milky Way and the
  // zodiacal light over a near-black sky, as before. It changes by at most
  // 0.6 stops for each stop of the adaptation, which itself opens by half a
  // stop for each stop the night darkens (NIGHT_RATE): a darker night is
  // still shown darker, and no light switches on or off.
  const NIGHT_KEY = [12, 14.5, 17.5], NIGHT_DIM = 1.0;
  const nightDimFor = e => NIGHT_DIM * (e < NIGHT_KEY[1] ? smooth01((e - NIGHT_KEY[0]) / (NIGHT_KEY[1] - NIGHT_KEY[0]))
                                                       : 1 - smooth01((e - NIGHT_KEY[1]) / (NIGHT_KEY[2] - NIGHT_KEY[1])));
  // The twilight's key above the cruise heights: there too the screen shows
  // the picture darker than the eye's adaptation holds it. From the
  // stratosphere the twilit Earth is seen by an eye that still has the sun
  // on it, or beside the sunlit limb: dim, where the meter alone shows it
  // as from the cruise heights (looking away from the sun from 40 km, a
  // mean luma of 90 of 255 with the sun 2 degrees down, where a photograph
  // of the terminator from orbit has its dark side at about 40). The shown
  // exposure is the adaptation less HIGH_DIM stops from DAY_KM[1] km up (none
  // up to DAY_KM[0], as the day's eye closes), coming in as the adaptation
  // goes from HIGH_KEY[0] (the day's, there) to HIGH_KEY[1] (about the sun 2
  // degrees down), and going again as the night's key comes in (NIGHT_KEY[0]
  // to NIGHT_KEY[1]). It follows the light, not the hour, and changes by at
  // most 0.4 stops for each stop of the adaptation.
  const HIGH_DIM = 0.75, HIGH_KEY = [0.5, 3.5];
  const highDimFor = e => HIGH_DIM * smooth01((state.alt - DAY_KM[0]) / (DAY_KM[1] - DAY_KM[0]))
                        * smooth01((e - HIGH_KEY[0]) / (HIGH_KEY[1] - HIGH_KEY[0])) * (1 - smooth01((e - NIGHT_KEY[0]) / (NIGHT_KEY[1] - NIGHT_KEY[0])));
  const shownFor = e => e - nightDimFor(e) - highDimFor(e);

  // The exposure (log2) that a picture asks for, from the levels v of its
  // blocks. As the eye's:
  // - key: it opens up as the view darkens, but not all the way (EYE stops
  //   for each stop of the darker quarter), and no further than for a
  //   moonless night sky: a night is darker than a day, dusk is in between,
  //   and black sea at night is not lifted into noise;
  //   but by day it stops down no further than to show at WHITE a level
  //   SUNLIT_TOPS stops below a white surface facing the sun: a view filled
  //   with sunlit cloud has the darker quarter near its highlights, and the
  //   key alone showed it as a grey card (sRGB 160 to 180, beige under a
  //   low sun) where photographs show white tops. That holds for cloud seen
  //   from above, in the sun's light, not for cloud seen from below, lit
  //   through: the limit counts for the share of the picture's light that
  //   comes from below the horizontal (st.below). A sheet overhead filled
  //   the frame near white (luma 212 under altostratus at noon, from 4 km),
  //   where photographs of such skies show it grey (150 to 190);
  // - white: it stops down so that the brightest HIGH_SHARE of the picture
  //   ends at WHITE in daylight, and DIM stops lower for each stop that
  //   they are dimmer: the brightest parts of a dim view (the moonlit
  //   clouds of a night) are not white either;
  // - it takes the lesser; but not less than a floor, which lets the
  //   median go only DEEP of the way from the key down to the night's
  //   level (MID_GAP: in a night sky the median stands about half a stop
  //   above the darker quarter), so that dusk darkens steadily into the
  //   night instead of reaching the night's level early and staying there.
  //   The median, not the darker quarter: after sunset the sea and the
  //   clouds below darken sooner than the sky, and a floor on them would
  //   brighten the sky again. The floor is for a dim view: it lifts
  //   daylight's highlights (lit at DAY_HIGH or more) no further than
  //   white, and FLOOR_OVER stops past it for each stop that they are
  //   dimmer. From the stratosphere the dark sky fills the median, and
  //   the floor ran a sunlit Earth below it into white;
  // - in twilight (the sun from DUSK[0] down to DUSK[1] degrees, and as
  //   long as it lights the air, sunOn) the exposure above gives way to
  //   one set by the sky: the level that the brighter third of the picture
  //   passes (DUSK_SHARE), not held down by the highlights. The sky is
  //   light and pastel and the band of glow its brightest part, standing
  //   up to ABOVE stops above white; that allowance grows
  //   over ABOVE_SPAN degrees, so that it does not let the exposure leap as
  //   the sun sets. Then the view darkens steadily into the night. The
  //   sky's level is shown at DUSK_SHOWN when it is at DUSK_MID (sunset:
  //   about the day's), and at the night's level when it is at the
  //   night's, along a power DUSK_POW of its distance from the night's:
  //   slowly at first, as the eye keeps its colours through civil and
  //   nautical twilight. The sky, not the median nor the darker quarter:
  //   after sunset the sea and the clouds below darken sooner than the sky,
  //   and an exposure that followed them brightened the sky for some
  //   minutes;
  // - but in twilight the brightest part of the view, the band of glow
  //   (the level that only PEAK_SHARE of the blocks pass), stands at most
  //   PEAK_ABOVE stops above white, and DIM_BAND stops lower for each stop
  //   that it is dimmer than daylight's highlights (DAY_HIGH), at most
  //   DROP stops lower: as in photographs, its strongest channel runs into
  //   white at its core and it comes out yellow and orange, the sky above
  //   it deep blue-grey and the ground near black; and as dusk deepens the
  //   band dims to a thin orange line rather than a white one. A view
  //   away from the glow holds no such peak, and keeps the exposure of its
  //   sky.
  //   In deep twilight that band gives way: it holds the sky down at most
  //   GLOW_HOLD stops for each stop that it stands more than GLOW_FREE
  //   stops above the sky (a thin line over a dark sky from cruise, A2a;
  //   from near the sea, where it is a wide glow, the sky and the sea keep
  //   a visible deep blue, r5).
  // - and as the sun goes down the picture never grows brighter: the
  //   exposure is at most what the same view would be given with the sun
  //   higher (up to the start of twilight, in steps of MONO_STEP degrees),
  //   opened up by MONO_RATE stops for each stop that the air's mean light
  //   (msData, at the eye's height) is darker now. Without it, the sky
  //   away from the sun rose by 70 levels of 255 from sunset to 2 degrees
  //   below, as the brighter twilight's exposure took over.
  // - and once the sun no longer lights the eye, the sky is the light of
  //   the picture, and through civil twilight it is held, not let fall
  //   with its light: photographs of dusk from the ground, away from the
  //   sun, have their sky at one level from sunset to 4.5 degrees down
  //   (an automatic camera sets each picture anew), where the rules above
  //   let it fall from 3 degrees down (the sky's upper quarter 156, 131 and
  //   95 of 255 with the sun 3, 4 and 5 degrees down; now 156, 140, 115:
  //   still under the photographs' 195, for the hold goes only as far as a
  //   turn towards the sun and the exposure's steps allow, see
  //   docs/design.md).
  //   How far the sky is that light (st.own, in exposureOf): not at all
  //   while the sun's light at the eye (a white surface in it, as the eye
  //   is adapted to it: adaptedLevel) stands less than SKY_LIGHT[0] stops
  //   under the sky's level, in full from SKY_LIGHT[1] stops under it. By
  //   that share, and while the sky's level stands in civil twilight's
  //   range (DUSK_HOLD), the twilight's rule shows the sky no lower than
  //   DUSK_HELD (about where the rule above leaves it at sunset near the
  //   sea, -0.82 to -0.95: a ceiling, seldom reached), and the envelope
  //   keeps its first rate (MONO_RATE[0]) where deep twilight's would
  //   come in. It is a hold, never a lift: in
  //   the envelope the same view with the sun higher has its sky as the
  //   light only as far as it was then, so the picture is never shown
  //   lighter than it was before the sky took over, and it still never
  //   grows brighter as the sun goes down. It follows the light, not the
  //   eye's height: near the sea the sun's light is under the sky's from
  //   sunset; from 11 km the sun shines on the eye until it is 3.4 degrees
  //   down and the eye's adaptation holds it some degrees more, the sky is
  //   under DUSK_HOLD by then, and dusk from cruise is as before.
  // - and at night the eye opens up no further than it can: the exposure
  //   is at most NIGHT_OPEN when the sky's level (DUSK_SHARE) is at
  //   NIGHT_SKY (a quarter moon's), and NIGHT_RATE stops more for each stop
  //   that it is darker. So a half-moon night stays clearly dark, a full
  //   moon is brighter, and a moonless night darker still. Without it the
  //   floor held the median at the same shown level from dusk down to a
  //   moonless night: a half moon's clouds came out nearly as light as by
  //   day, as in a long exposure, yet with the stars of a short one.
  // - and while the sun shines on the eye, the eye opens up no further
  //   than the sun's light lets it: the exposure (after all the above) is
  //   at most DAY_OPEN[0] stops past the one that shows a white surface
  //   facing the sun, in the sun's light at the eye (sunlitLevel), at
  //   WHITE (dayEye). It hangs on the light where the eye is, not on what
  //   the view shows, so a turn from the Earth to the sky has no step in
  //   it (only how far the view looks down counts, below); and on the sun as the
  //   eye sees it, not on its height over the ground's horizon: from 40 km
  //   the sun sets some 6 degrees below it, and until then its light
  //   barely dims (to a fifth at 4 degrees down, in the model's air). So
  //   the limit lifts by itself as the sun's light at the eye fades into
  //   the limb, and twilight's exposure then comes in as before. And
  //   looking at the world below, the eye is adapted to no more light than
  //   that world gets (WORLD, worldLevel): for a view with the Earth in it
  //   from above the cruise heights, the limit lifts as the Earth goes
  //   into twilight, not as the sun sets at the eye. Up to the
  //   cruise heights no view comes near it: the darkest, the deep blue
  //   zenith from 11 km, stays 0.26 stops below or more. From DAY_KM[0] km
  //   up it closes to DAY_OPEN[1] at DAY_KM[1] km, a little above where a
  //   view with the sunlit Earth in it stands: above the cruise heights
  //   the sky over the eye is near space, and the eye, adapted to the sun
  //   and the sunlit Earth round it, sees it near black. Without it a
  //   view of the sky alone opened up 4.4 to 5 stops further at 40 km and
  //   1.2 to 1.6 at 20 km, and came out a clear dark blue, where
  //   photographs from the stratosphere show it near black. It bounds the
  //   exposure of the sun as it is, not the envelope of the sun higher:
  //   there it held the night down by up to 6 stops at 40 km.
  // Of the picture only its levels at five shares and seenOf's are needed:
  // they are sorted once, and the same view a stop brighter is taken as the
  // same shares a stop higher (seenOf's too: its weights are read once, as
  // the view is).
  // The level (log2, as the meter reads it) of a white surface facing the
  // sun at height alt, the sun at elevation e (degrees), in the sun's light
  // alone (sunThrough): ISUN / pi times its luminance; -Infinity where the
  // planet hides the sun.
  const ISUN = 20;   // the bare sun's luminance, as in the shader (ISUN in fs)
  const sunlit = new Float64Array(NW);
  function sunlitLevel(alt, e) {
    sunThrough(alt, Math.sin(e * RAD), sunlit);
    return Math.log2(ISUN / Math.PI * WY.reduce((a, y, w) => a + y * sunlit[w], 0));
  }
  // The light the eye is adapted to, from a light at elevation e (degrees)
  // seen from height alt: the level of a white surface facing it, in its
  // light at the eye (sunlitLevel), or what that was with the light higher,
  // less EYE_FADE stops for each degree it has gone down since, whichever is
  // more. The eye adapts to the dark slowly, so its adaptation falls behind
  // a light that sets: from 40 km the sun's light at the eye falls by some
  // 11 stops between 5 and 6 degrees down, as it sets there (6.4 degrees
  // down), and the limit it sets (dayEye) rose with it by 2.4 stops between
  // stills a quarter of a degree apart (the view down from 3.9 to 8.8
  // between 5 and 6 degrees down). Now it rises at most EYE_FADE stops for
  // each degree. Where the light at the eye falls slower than that (by day,
  // and through sunset but its last degree or so before the eye's
  // horizon), it is that light.
  // The sun higher at every EYE_STEP degrees from the eye's horizon (below
  // which the planet hides it) or from e up, on a grid that does not move
  // with e: each term comes in equal to the light now, so the level is
  // continuous in e. Terms that cannot pass both the level found and floor
  // (below which the caller's limit does nothing) are not worked out.
  const EYE_FADE = 3, EYE_STEP = 0.05;
  const BARE = Math.log2(ISUN / Math.PI);   // sunlitLevel with no air in the way, its most
  function adaptedLevel(alt, e, floor) {
    let level = sunlitLevel(alt, e);
    const set = -horizonDip(alt);
    for (let k = Math.ceil(Math.max(e, set) / EYE_STEP); k * EYE_STEP <= 90; k++) {
      const up = k * EYE_STEP, fade = EYE_FADE * (up - e);
      if (BARE - fade <= Math.max(level, floor)) break;
      level = Math.max(level, sunlitLevel(alt, up) - fade);
    }
    return level;
  }
  // The day's eye (see DAY_OPEN): the most the exposure may be, from the
  // sun's light the eye is adapted to (adaptedLevel; none some time after
  // the sun has set where the eye is). It matters only where it is below
  // the exposure E that the view asks for.
  // But where the view holds the world below, the eye is adapted to no more
  // light than that world gets (worldLevel): from the stratosphere the sun
  // shines on the eye long after it has set on the ground (from 40 km until
  // it is 6.4 degrees down), and the Earth below is in twilight by then.
  // Held to the sun's light at the eye alone, a view of that Earth went near
  // black (from 40 km down and away from the sun, luma 12 to 16 of 255 with
  // the sun 5 degrees down, where the view asked for 2.3 to 3 stops more),
  // and grew brighter again as the sun set at the eye (45 at 7 down).
  // down: how far the view looks down (the mean of the meter's below, 0 to
  // 1). The world's light comes in as that goes from WORLD_SHARE[0] to
  // WORLD_SHARE[1]: from 40 km, from a view raised 25 degrees (the Earth
  // just out of the frame) down to one lowered 30 (the Earth all but
  // filling it), so that the exposure moves by at most some 0.13 stops for
  // each degree the view turns. A view of the sky alone keeps the
  // limit of the sun's light at the eye, and the sky above the cruise
  // heights stays near black while the sun shines there.
  function dayEye(E, down) {
    const open = DAY_OPEN[0] + (DAY_OPEN[1] - DAY_OPEN[0]) * smooth01((state.alt - DAY_KM[0]) / (DAY_KM[1] - DAY_KM[0]));
    const sun = adaptedLevel(state.alt, state.elev, WHITE + open - E);
    if (!Number.isFinite(sun)) return Infinity;
    return WHITE + open - sun + smooth01((down - WORLD_SHARE[0]) / (WORLD_SHARE[1] - WORLD_SHARE[0])) * Math.max(0, sun - worldLevel(state.elev));
  }
  // The light of the world below the eye, as the level of a white surface
  // in it, with the sun at elevation e (degrees) over the ground: WORLD
  // stops above the air's mean light at the ground (airLevel, which the
  // envelope of the sun higher takes for the sky's darkening too). By day
  // that lies above the sun's own light at the eye (by 1.1 stops with the
  // sun 60 degrees up, 0.1 at 10) and does nothing; from the sun some 9
  // degrees up it lies below it at 20 km and above, and falls with the
  // twilight on the ground: 2.5 stops below the bare sun's at 0 degrees, 9
  // at 6 down, 17 at 12 down. WORLD is set so that the limit stays a little
  // over where a view with the Earth in it stands, as DAY_OPEN[1] is by
  // day: from 40 km down and away from the sun, 0 to 0.4 stops over with
  // the sun from 8 to 3 degrees up, 0.9 at 0, 1.6 to 2.6 from 3 to 6 down.
  const worldLevel = e => airLevel(0, e) + WORLD;
  // The night's eye (see MOON_OPEN): the most the exposure may be, from the
  // moon's light the eye is adapted to: the eye under a moon is adapted to
  // the moonlit world round it, wherever it looks, as the day's eye is to
  // the sun's (dayEye). Without it a view turned up to a black sky with
  // stars opened up some 2.5 stops (from 40 km, a full moon high), and
  // the moonlit Earth along the foot of the frame came out bright. The
  // moon's light at the eye (moonI, its phase and the air, sunThrough along
  // it) falls through moonrise and moonset to nothing, and the limit rises
  // out of the way, no faster than the eye adapts (adaptedLevel). Under a
  // crescent or no moon it lies far above the exposure, which opens for the
  // stars.
  function moonEye(E) {
    if (state.moonI <= 0) return Infinity;
    const phase = Math.log2(state.moonI);
    const lit = phase + adaptedLevel(state.alt, Math.asin(state.moon[1]) / RAD, MOON_LIT - phase + (MOON_OPEN - E) / NIGHT_RATE);
    return Number.isFinite(lit) ? MOON_OPEN - NIGHT_RATE * (lit - MOON_LIT) : Infinity;
  }
  // The level of a white surface facing the moon, in its light at the eye
  // (as sunlitLevel for the sun); -Infinity without it.
  function moonlitLevel() {
    if (state.moonI <= 0) return -Infinity;
    return Math.log2(state.moonI) + sunlitLevel(state.alt, Math.asin(state.moon[1]) / RAD);
  }
  // The moon's illuminance at the eye, lux: pi times the luminance of that
  // white surface (CD cd/m2 a unit, as in the shader).
  const CD = 6650;
  // The rods' range, as in the shader (ROD_HALF, MESOPIC in fs: see main),
  // for the white balance.
  const ROD_HALF = 0.01, MESOPIC = [0.003, 3];
  const moonLux = () => Math.PI * CD * 2 ** moonlitLevel();
  // How far the moon sets what the eye sees of the stars (uStarMoon, see
  // main in fs): from none where its light at the eye is that of the
  // moonless sky (NIGHT_LUX, the airglow and the stars) to all of it
  // STAR_MOON stops above, and only where its light in the air is more
  // than the twilight's (by 0 to STAR_MOON stops, as in moonAirFor). So a
  // moonless night is shown as before, and a quarter moon or more at night
  // in full; the twilight has its own law (main in fs).
  function starMoonFor() {
    const lux = moonLux();
    if (!(lux > 0)) return 0;
    return smooth01(Math.log2(lux / NIGHT_LUX) / STAR_MOON) * smooth01(moonOverSun() / STAR_MOON);
  }
  // The exposures the stars are seen at where the eye's limit sets them
  // (see main in fs), as stops up from the exposure shown (uStarGap):
  // under a moon, a moonless night's from cruise (STAR_EXPO), not the
  // moonlit world's, which the moon's limit and the night's key hold down
  // (the eye sees a dim moonlit Earth and the stars at once; a screen has
  // one exposure, and at the Earth's the stars of a dark sky above 20 km
  // were all but gone); at dusk, the night eye's (NIGHT_OPEN), not the
  // dusk's, which shows the sky dark. What the eye loses of them, main in
  // fs takes off. Give those extra stops only as the whole eye adapts
  // to the dark. Space above the sunlit Earth is black even at noon.
  function starGapFor(e) {
    // The meter can open for the dark Earth while the sun still shines
    // above its limb. For stars use the sky's own daylight limit (down = 0).
    const eye = nightEyeFor(Math.min(e, dayEye(e, 0))), shown = shownFor(e);
    return [eye * Math.max(0, STAR_EXPO - shown), eye * (NIGHT_OPEN - shown)];
  }
  function exposureAt(st, elev, d) {
    const low = Math.max(st.low + d, NIGHT_LEVEL), high = st.high + d, mid = Math.max(st.mid + d, NIGHT_LEVEL);
    // By day the key holds the exposure down no further than to show at
    // WHITE what is SUNLIT_TOPS stops below a white surface facing the sun: a
    // view of sunlit cloud alone has its highlights at white, not its mean
    // at the key's grey (none where the sun is hidden: sunlitLevel is
    // -Infinity there). It lifts the key by the share of the light seen
    // from above (st.below): a sheet seen from below keeps the key's grey.
    // Through the cloud itself the bright billows are not sunlit tops.
    const sunlit = sunlitLevel(state.alt, elev), tops = WHITE + SUNLIT_TOPS - sunlit, grey = KEY - EYE * low;
    const from = st.below + (1 - st.below) * TOPS_BELOW;
    const key = grey + from * (1 - st.cover) * (Number.isFinite(tops) ? Math.max(0, tops - grey) : 0);
    // By day, the highlights near the sun count for less (st.lit), and
    // as twilight's exposure takes over, in full again.
    const day = 1 - smooth01((DUSK[0] - elev) / (DUSK[0] - DUSK[1]));
    const lit = high + day * (st.lit - st.high);
    // Seen from above in the sun's light, what is white is sunlit cloud, and
    // that stands no more than TOPS_LIT stops below a white surface facing
    // the sun, in the sun's light where the low clouds are (st.cloud, with
    // the sun as it is now). Highlights dimmer than that are haze over the
    // sea, or the sea: they stand TOPS_DIM stops lower for each stop dimmer,
    // by the share of the light seen from above (from, as for the key) and
    // of the sun's beam that the clouds leave the sea (st.beam: under a deck
    // the sea is dim for want of the sun, not for being haze), where that
    // is more than a dim view's own (DIM, from DAY_HIGH down).
    // Brought to WHITE, the horizon's haze over a sea with few clouds came
    // out near white, and the sea and the sky pale, 0.4 to 0.7 stops over
    // photographs from cruise. Where cloud is the highlight, and under a
    // sheet seen from below, nothing changes; a dark sea seen from near (its
    // highlights some three stops under the cloud's) keeps the dim view's
    // level; and as the sun's light on the clouds fades, the dim view's rule
    // is the stronger again, long before twilight.
    // Judge how dim the view is under a deck against the light there:
    // st.held stops less than in the open (dayCloud).
    const white = WHITE - lit - Math.max(DIM * Math.max(0, DAY_HIGH - lit - st.held), from * st.beam * TOPS_DIM * Math.max(0, st.cloud - lit));
    const floor = Math.min(key, KEY + MID_GAP - EYE * mid - DEEP * (1 - EYE) * (mid - NIGHT_LEVEL));
    const clear = Math.max(Math.min(key, white), Math.min(floor, white + FLOOR_OVER * Math.max(0, DAY_HIGH - lit)));
    // When a pale ceiling fills the view it has no white highlights.
    // Put its middle tone partway between middle grey and white.
    // The base can look almost uniform at noon too. Leave the
    // brightest views alone and lift the middle of a dim view.
    const fog = st.fog * smooth01((2.2 - (high - low)) / 1.2) * smooth01((DAY_HIGH - mid) / 1.5);
    const byDay = clear + fog * Math.max(0, (state.seat ? -0.48 : (KEY + WHITE) / 2) - mid - clear);
    // The eye's limit (see NIGHT_OPEN), on the sky's level as the eye sees
    // it (st.seen: what is black to the eye left out, see seenOf), but
    // never darker than the darkest night sky (darkestOf).
    const eye = NIGHT_OPEN - NIGHT_RATE * (darkestOf(st.seen + d) - NIGHT_SKY);
    const dusk = smooth01((DUSK[0] - elev) / (DUSK[0] - DUSK[1])) * state.sunOn;
    if (dusk === 0) return Math.min(byDay, eye);
    // Twilight's: the sky's level shown, from the night's (nightMid
    // shown at nightShown) up to DUSK_SHOWN at DUSK_MID.
    const sky = Math.max(st.sky + d, NIGHT_LEVEL), peak = st.peak + d;
    const nightMid = NIGHT_LEVEL + MID_GAP, nightShown = KEY - EYE * NIGHT_LEVEL + nightMid;
    const far = Math.max(0, (sky - nightMid) / (DUSK_MID - nightMid));
    // ...but no lower than DUSK_HELD through civil twilight (DUSK_HOLD),
    // where the sky is the light of the picture (st.own): held.
    const deep = nightShown + (DUSK_SHOWN - nightShown) * far ** DUSK_POW;
    const shown = deep + Math.max(0, DUSK_HELD - deep) * st.own * smooth01((sky - DUSK_HOLD[0]) / (DUSK_HOLD[1] - DUSK_HOLD[0]));
    const above = ABOVE * Math.min(1, Math.max(0, (DUSK[1] - elev) / ABOVE_SPAN));
    const byGlow = Math.max(WHITE + PEAK_ABOVE - peak - Math.min(DROP, DIM_BAND * Math.max(0, DAY_HIGH - peak)),
                            shown - sky - GLOW_HOLD * Math.max(0, peak - sky - GLOW_FREE));
    const byDusk = Math.min(shown - sky, WHITE - high + above, byGlow);
    return Math.min(byDay + (byDusk - byDay) * dusk, eye);
  }
  // log2 of the luminance of the air's mean light (msData) at height alt
  // with the sun at elevation e (degrees): how much darker the sky is.
  function airLevel(alt, e) {
    const x = msColumn(Math.sin(e * RAD));
    const y = Math.sqrt(Math.min(1, Math.max(0, alt / (RT - RG)))) * (NH - 1);
    const i0 = Math.min(Math.floor(x), NMU - 2), j0 = Math.min(Math.floor(y), NH - 2), fx = x - i0, fy = y - j0;
    let lum = 0;
    for (let w = 0; w < NW; w++) {
      lum += WY[w] * ((msData[msIndex(j0, i0, w)] * (1 - fx) + msData[msIndex(j0, i0 + 1, w)] * fx) * (1 - fy)
                    + (msData[msIndex(j0 + 1, i0, w)] * (1 - fx) + msData[msIndex(j0 + 1, i0 + 1, w)] * fx) * fy);
    }
    return Math.log2(Math.max(lum * msFall(msMu(x)), 1e-30));
  }
  // How much of the moon's light in the air (uMoonI) is drawn. By day the
  // air the moon lights is some 2e-6 of what the sun lights, far below one
  // step of the screen, and working it out costs a second light in every
  // march: it fades out as the moonlit air (the air's mean light, airLevel,
  // for each light) goes from MOON_AIR[1] to MOON_AIR[0] stops below the
  // sunlit air. That is 1/2000 to 1/16000 of the sky's light, a twentieth
  // of a step of the screen or less, so no switch shows. The moon itself,
  // its disc and its light on the clouds and the sea, is drawn at every hour.
  function moonAirFor() {
    if (state.moonI <= 0) return 0;
    return smooth01((moonOverSun() - MOON_AIR[0]) / (MOON_AIR[1] - MOON_AIR[0]));
  }
  // How much brighter the air the moon lights is than the air the sun
  // lights (stops, from airLevel for each light, at the eye's height).
  const moonOverSun = () => Math.log2(state.moonI) + airLevel(state.alt, Math.asin(state.moon[1]) / RAD)
                          - Math.log2(Math.max(state.sunOn, 1e-30)) - airLevel(state.alt, state.elev);
  // The level at share k of the sorted levels q, as a mean over the shares
  // k - b to k + b, weighed by a triangle: a block that crosses the band's
  // edge counts for nothing there, so the level moves smoothly as the view
  // does, where a single block decided before (from place to place in
  // flight, the exposure moved by up to 0.011 stops over 20 frames). For
  // the band of glow (PEAK_SHARE), a few blocks, b is 0.
  const bandOf = (q, k, b) => {
    const n = q.length - 1;
    if (b === 0) {
      const i = k * n, i0 = Math.floor(i);
      return q[i0] + (q[Math.min(i0 + 1, n)] - q[i0]) * (i - i0);
    }
    let s = 0, w = 0;
    for (let i = Math.max(0, Math.ceil((k - b) * n)); i <= Math.min(n, Math.floor((k + b) * n)); i++) {
      const t = 1 - Math.abs(i / n - k) / b;
      s += t * q[i]; w += t;
    }
    return s / w;
  };
  // The sky's level for the night's eye (NIGHT_OPEN): the level at
  // DUSK_SHARE, as bandOf reads it, but of the light the eye sees. A block
  // at DARK_CD cd/m2 or less counts for nothing, one DARK_SPAN stops over
  // it in full (a smoothstep): a background under about 1e-5 cd/m2 is
  // zero to the eye (Crumey 2014, MNRAS 442, 2600, from Blackwell's
  // thresholds). Black does not open the eye further than the light in
  // view asks: the night's sea from the cruise heights is darker than
  // that, and looking down at it, the sea filled the darker two thirds of
  // the picture, the sky's level read there fell to the meter's floor, and
  // the limit let the exposure rise 3.2 stops over that of the same sky
  // seen 25 degrees up: the band of sky over the horizon came out a
  // glowing white, the Milky Way and its stars with it (luma 57 against 8,
  // a few degrees over the horizon). Each block holds the shares of its
  // weight along the sorted levels, and the band's triangle is taken over
  // them, so the level moves smoothly as blocks grow dark; one block's
  // weight at the dark limit itself keeps it defined, and at that limit,
  // when nothing in view is seen (darkestOf then holds the eye).
  const DARK = Math.log2(DARK_CD / CD);
  const rampOf = (x, k, b) => {
    const u = Math.min(1, Math.max(-1, (x - k) / b));
    return u <= 0 ? (u + 1) * (u + 1) / 2 : 1 - (1 - u) * (1 - u) / 2;
  };
  function seenOf(q, k, b) {
    let all = 1;
    for (let i = 0; i < q.length; i++) all += smooth01((q[i] - DARK) / DARK_SPAN);
    let at = 1 / all, s = DARK * rampOf(at, k, b);
    for (let i = 0; i < q.length; i++) {
      const next = at + smooth01((q[i] - DARK) / DARK_SPAN) / all;
      s += q[i] * (rampOf(next, k, b) - rampOf(at, k, b));
      at = next;
    }
    return s;
  }
  // The night eye's sky level x (seenOf's), never under NIGHT_DARKEST: the
  // level of the darkest moonless sky, straight up (from 0.3 km -24.2, from
  // 11 km -24.0, from 40 km -23.9; 25 degrees up from 11 km -23.2). The
  // eye takes tens of minutes to adapt to the dark, and by night it is
  // adapted to the sky round it: a glance at something darker, the black
  // sea or a strip of sky beside it, does not open it further than the
  // darkest night sky asks. Read as seen, the view of the black sea alone (from 11 km at a
  // pitch of -34 and lower) still opened the eye to the dark limit (20.15,
  // log2, against 17.1 looking up), and turning back up, the sky over the
  // horizon flashed some eight times as bright for half a second; the
  // views between, where the sky is a strip at the top of the frame or the
  // near sea's dim reflections fill the picture, rose 0.5 to 1.5 stops.
  // A quadratic knee NIGHT_KNEE stops either side keeps it smooth.
  function darkestOf(x) {
    const u = Math.max(x, LOG_RANGE[0]) - NIGHT_DARKEST;
    return u >= NIGHT_KNEE ? NIGHT_DARKEST + u : u <= -NIGHT_KNEE ? NIGHT_DARKEST
      : NIGHT_DARKEST + (u + NIGHT_KNEE) * (u + NIGHT_KNEE) / (4 * NIGHT_KNEE);
  }
  // The exposure for the meter's statistics st, with the sun as it is and
  // under the envelope of the sun higher.
  function exposureOf(st) {
    // How far the sky is the light of the picture (0 to 1), its level sky
    // with the sun at e degrees: the sky's level against the sun's light at
    // the eye (a white surface in it, as the eye is adapted to it:
    // adaptedLevel; levels under the range of SKY_LIGHT are not worked out).
    const ownAt = (sky, e) => sky - sunlitLevel(state.alt, e) <= SKY_LIGHT[0] ? 0
      : smooth01((sky - adaptedLevel(state.alt, e, sky - SKY_LIGHT[1]) - SKY_LIGHT[0]) / (SKY_LIGHT[1] - SKY_LIGHT[0]));
    const own = st.own = ownAt(st.sky, state.elev);
    let E = exposureAt(st, state.elev, 0);
    if (state.elev < DUSK[0]) {
      const here = airLevel(state.alt, state.elev);
      // MONO_RATE: its first, its second in deep twilight, and its first
      // again while the sky is the light and stands in civil twilight's
      // range (DUSK_HOLD): the picture is held, not lowered.
      const deep = MONO_RATE[1] + (MONO_RATE[0] - MONO_RATE[1]) * smooth01((state.elev - MONO_DEEP[1]) / (MONO_DEEP[0] - MONO_DEEP[1]));
      const rate = deep + (MONO_RATE[0] - deep) * own * smooth01((st.sky - DUSK_HOLD[0]) / (DUSK_HOLD[1] - DUSK_HOLD[0]));
      for (let e = state.elev + MONO_STEP; e < DUSK[0] + MONO_STEP; e += MONO_STEP) {
        const d = rate * (airLevel(state.alt, e) - here);
        // The same view with the sun higher: its sky was the light only as
        // far as it was then, so the hold never lifts the picture over what
        // it was before the sky took over.
        st.own = ownAt(st.sky + d, e);
        E = Math.min(E, d + exposureAt(st, e, d));
      }
      st.own = own;
    }
    return E;
  }
  // below: for each block, how far it looks down (0 to 1, see TOPS_SPAN).
  function exposureFor(v, near, below) {
    const q = Float64Array.from(v).sort(), share = k => bandOf(q, k, BAND);
    const sky = dayCloud();
    if (!state.seat) {
      // Like mistFor, weight a wet sheet by the square of its cover. The
      // mean layer above the eye (lowOver) vanishes as we climb through it.
      const wet = state.low.wet * lowCover() ** 2 * lowDeck() * lowOver(state.alt);
      const day = smooth01((state.elev - DUSK[1]) / (DUSK[0] - DUSK[1]));
      const loss = -day * Math.log2(1 - (1 - LOW_BEAM) * wet);
      const mist = wet * smooth01((state.elev - DUSK[0]) / DUSK[0]);
      sky.fog = mist;
      sky.held = loss;
    }
    const sunlit = sky.cover > 0 ? sunlitLevel(state.alt, state.elev) : Infinity;
    const cloud = sunlitLevel(TOPS_KM, state.elev) - TOPS_LIT;
    // A gap near the sun can light up just enough blocks to set the
    // highlights and darken the whole view. Keep the usual weight up to
    // half a stop above sunlit cloud. Within 10 degrees (near = -1),
    // count x stops above that knee as x / (1 + x). The slope starts
    // at one. By 45 degrees the meter counts the full excess again.
    const knee = Math.max(DAY_HIGH, cloud + 0.5);
    const lit = Float64Array.from(v, (x, i) => {
      const y = x + near[i];
      const extra = Math.max(0, y - knee);
      const ordinary = y + Math.max(-1, near[i]) * extra * extra / (1 + extra);
      if (sky.cover === 0) return ordinary;
      // The wet passenger view has its own cap on bright breaks.
      // Blend the two readings, applying only one cap at full cover.
      const excess = Number.isFinite(sunlit) ? Math.max(0, x - sunlit) : 0;
      const rise = Math.min(excess, 0.4);
      const covered = x - (excess - rise * (1 - 1.25 * rise)) + near[i];
      return ordinary + sky.cover * (covered - ordinary);
    }).sort();
    // The share of the light seen from above keeps the angular weight
    // alone. The bright parts still decide where the light comes from.
    let sum = 0, from = 0;
    for (let i = 0; i < v.length; i++) {
      const w = 2 ** (v[i] + near[i]);
      sum += w;
      from += w * below[i];
    }
    const st = { ...sky, low: share(LOW_SHARE), high: bandOf(q, 1 - HIGH_SHARE, HIGH_BAND), mid: share(0.5), sky: share(DUSK_SHARE), seen: seenOf(q, DUSK_SHARE, BAND),
                 peak: bandOf(q, 1 - PEAK_SHARE, 0), lit: bandOf(lit, 1 - HIGH_SHARE, HIGH_BAND), below: sum > 0 ? from / sum : 1,
                 cloud, beam: beamOnSea() };
    const E = exposureOf(st);
    // How far the view looks down, block by block alike (for dayEye).
    const down = below.reduce((a, b) => a + b, 0) / below.length;
    // Apply the same loss to the sun the eye adapts to. Otherwise
    // the Sun in clear air caps the exposure even under a solid deck.
    return Math.min(E, dayEye(E - st.held, down) + st.held, moonEye(E));
  }
export { NIGHT, smooth01, ciLightsFor, DAY_BALANCE, alongLine, PICTURE_WHITE, pictureShare, dayCloud, wingSky, warmGround, landLimit, placeOn, BALANCE_TIME, BALANCE_STILL, lumOf, DECK_LIGHT, SKY_UNIT, meets, litHaze, litBy, dayLights, balanceFor, DAY_SATURATION, saturationFor, nightEyeFor, nightGreyFor, nightDarkFor, shownFor, ISUN, CD, ROD_HALF, MESOPIC, moonLux, starMoonFor, starGapFor, airLevel, moonAirFor, seenOf, DARK, darkestOf, exposureFor };
