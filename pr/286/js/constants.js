  const RAD = Math.PI / 180;
  const OBLIQUITY = 23.44 * RAD;     // tilt of the earth's axis
  const LIGHT_SWAP = [-3, -4.5, -6]; // sun's elevation: the clouds' light from the sun to the moon (see celestial)
  // From ORBIT_KM[0] up to ORBIT_KM[1] km of the eye's height, the page goes
  // over from the rules it was tuned with at cruise and in the stratosphere
  // to the geometry of a view from orbit (orbitShare; ORBIT_KM in fs): how
  // far the clouds' march reaches, the airglow's layer, and the sun's height
  // at which the clouds' light turns to the moon (farElev).
  // Up to ORBIT_KM[0] nothing of it changes the picture.
  const ORBIT_KM = [40, 100];
  // The weather at large (bigCloud in fs): it repeats after BIG_KM km (the
  // way flown on it, state.place, wraps there; BIG_KM in fs). It leaves the
  // slider's cloud whole within BIG_NEAR km of the place 0,0 (BIG_NEAR in
  // fs). The low clouds' march reaches BIG_REACH km at most below
  // ORBIT_KM[0], and as far as a ray can meet their tops from orbit
  // (marchReach in fs): bigOn says whether a place in view may be thinned.
  // From orbit the weather map is read turned and shifted by cell (mapCells
  // in fs), by programs of their own (cells, see cellsWanted), which are
  // compiled once the eye is over CELLS_KM, and whose share comes in over
  // CELLS_EASE ms once they are done.
  const BIG_KM = 8192, BIG_NEAR = 1250, BIG_REACH = 700, CELLS_KM = 30, CELLS_EASE = 1000;
  const MOON_AIR = [-14, -11];       // stops of the moonlit air below the sunlit: the moon's light in the air fades in (moonAirFor)
  const FOV = 62 * RAD;
  const AIR_LOOK = 1.4;    // from the air: as deep as photographs taken there
  // The hero's limit, chosen in the panel.
  const HERO_PIXELS = { fhd: 1920 * 1080, wqhd: 2560 * 1440, '4k': 3840 * 2160 };
  // The quality levels: this table sets everything a level changes (see
  // "Quality levels" in docs/design.md). max draws the picture as it was
  // before there were levels; the lower ones draw fewer pixels (pixels: at
  // most this many at the WQHD choice, scaled with the others: see drawnSize; dpr: at most this many per CSS pixel), bake smaller
  // textures (ice: the cirrus's ice; shadow, column: the clouds' depth
  // maps, texels a side) and take fewer samples in fs (fs: its defines, Q_ at its top). cost:
  // the GPU time of a frame of as many pixels, relative to low's (measured,
  // see docs/development.md), for the automatic choice. minScale: the
  // smallest drawing scale while the view moves (MIN_SCALE if not given;
  // 1: always the canvas's size). keys: the past is read through Keys'
  // six-point cubic, sharper in flight (see "mean"). airLut: the air read
  // from a table made ahead, of these directions round the eye (azimuth,
  // elevation) and distances along each (see Q_AIR_LUT in fs); none: the
  // scene marches the air in each pixel.
  const QUALITY = {
    low: { pixels: 0.3e6, dpr: 1, frame: 0.5, airLut: [64, 48, 16], meterMs: 200, stale: 1, pass: 1, ciPass: 2, ice: 1024, rolls: 512, shadow: 256, column: 128, cost: 1,
      fs: { Q_NV: 6, Q_NSHADE: 3, Q_NFAR: 6, Q_MARCH: '4.0', Q_SHAFTS: 1, Q_SHADOW_TAPS: 2, Q_CI_STEPS: 0, Q_SKY_NS: 3, Q_MIRROR: 1, Q_LITE: 1, Q_MICRO: 0, Q_FIBRES: 0, Q_SPARKLE: 0, Q_CI_SHADE: 0, Q_GOLD: 1, Q_GAP: 1, Q_LUT_SHADE: 4 } },
    mid: { pixels: 0.9e6, dpr: 1.5, frame: 0.5, pass: 1, ice: 2048, rolls: 512, shadow: 512, column: 256, cost: 1.4,
      fs: { Q_NV: 12, Q_NSHADE: 5, Q_NFAR: 10, Q_MARCH: '3.0', Q_SHAFTS: 6, Q_SHADOW_TAPS: 4, Q_CI_STEPS: 6, Q_SKY_NS: 5, Q_MIRROR: 1, Q_GOLD: 1 } },
    high: { pixels: HERO_PIXELS.fhd, dpr: 2, frame: 1, keys: true, enlarge: true, airLut: [128, 128, 64], pass: 1, ice: 4096, rolls: 1024, shadow: 1024, column: 512, cost: 7,
      fs: { Q_MARCH: '1.2', Q_SHAFTS: 12, Q_SHADOW_TAPS: 6, Q_CI_STEPS: 10, Q_GAP: 1 } },
    max: { pixels: Infinity, dpr: 2, frame: 1, minScale: 1, keys: true, enlarge: true, airLut: [128, 128, 64], pass: 1, ice: 4096, rolls: 1024, shadow: 1024, column: 512, cost: 7.3, fs: { Q_GAP: 1 } },
  };
  const LEVELS = Object.keys(QUALITY);
  const CRUISE = 11;       // km: 36,000 ft
  // The altitude's range, km. The slider is even in km in steps of ALT_STEP
  // up to ALT_LINEAR, then even in log(h) in ALT_LOG_STEPS steps up to
  // ALT_MAX (see the altitude's control, below).
  const ALT_MIN = 0.3, ALT_LINEAR = 13, ALT_MAX = 400, ALT_STEP = 0.02, ALT_LOG_STEPS = 600;
  const NOISE = 128, WEATHER = 1024;   // sizes of the cloud textures
  const FAR_MAP = 128;   // texels a side of far's map (uFar), over the weather map (as in fs)
  const TOWER = 96, TOWERS = 6, TOWER_TOP = 0.45;   // the towers' models: the side of one's box in texels, how many (TW_N
  // in fs), and the top's height in the box (TW_TOP in fs)
  // The towers' models (towering cumulus), each a list of lobes for the noise shader (x, y, z, radius, of the box's
  // side; y up from the base, the top at TW_TOP of fs): a mass about as wide as high at half its height, of piles of
  // lobes that overlap, narrowing upwards to the tower's own (young turrets beside and on older ones). Within 0.4 of
  // the box's middle axis: the heads stand out farther.
  function towerLobes() {
    const models = [];
    for (let v = 0, tries = 0; v < TOWERS; tries++) {
      let seed = 0x2545f491 + tries * 0x9e3779b9 >>> 0;
      const rnd = () => { seed = Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) >>> 0; seed = Math.imul(seed ^ seed >>> 12, 0x297a2d39) >>> 0; seed = (seed ^ seed >>> 15) >>> 0; return seed / 4294967296; };
      const R = (a, b) => a + (b - a) * rnd();
      const balls = [];
      // (The lobes along the axis are 0.62 of the pile's width: at 0.74 one stood bare between the side lobes here and
      // there, a smooth pale face with straight edges on the shaded side.)
      // A pile about an axis that bends as it rises (top: its height; w0: its half width at the foot, times `waist`
      // half-way up and `crown` at the top): lobes along the axis fill it, lobes of a third to a half of its width
      // stand out of its sides all the way up, in a spiral so that none stands over another, and a few domes of
      // unlike heights make its top. It swells and narrows a little on the way up (swell).
      const pile = (x0, z0, top, w0, waist, crown) => {
        const bend = [R(-0.2, 0.2) * w0, R(-0.2, 0.2) * w0, R(0, 6.28), R(0, 6.28)];
        const axis = y => [x0 + bend[0] * Math.sin(5 * y + bend[2]), z0 + bend[1] * Math.sin(4 * y + bend[3])];
        const swell = [R(0.08, 0.2), R(5, 9) / top, R(0, 6.28)];
        const width = y => { const t = Math.min(y / top, 1); return w0 * (t < 0.5 ? 1 + (waist - 1) * 2 * t : waist + (crown - waist) * (2 * t - 1)) * (1 + swell[0] * Math.sin(swell[1] * y + swell[2])); };
        const body = top - 0.6 * width(top);
        for (let y = 0.3 * w0; y < body; y += 0.4 * width(y)) balls.push([axis(y)[0], y, axis(y)[1], 0.62 * width(y)]);
        const n = Math.round(5 * body / w0);
        for (let i = 0, a = R(0, 6.28); i < n; i++, a += 2.4) {
          const y = 0.03 + (i + R(0, 1)) / n * (body - 0.03), w = width(y) * R(0.88, 1.12), r = w * R(0.3, 0.52), d = w - r * R(0.25, 0.8), c = axis(y), b = a + R(-0.5, 0.5);
          balls.push([c[0] + d * Math.cos(b), y, c[1] + d * Math.sin(b), r]);
        }
        const w = width(top), c = axis(top), m = Math.round(R(3, 5));
        for (let i = 0, a = R(0, 6.28); i < m; i++, a += 6.28 / m + R(-0.4, 0.4)) {
          const r = w * (i ? R(0.42, 0.62) : R(0.6, 0.75)), d = i ? w * R(0.35, 0.6) : w * R(0, 0.2);
          balls.push([c[0] + d * Math.cos(a), top - r - (i ? R(0.1, 0.8) * w : 0), c[1] + d * Math.sin(a), r]);
        }
      };
      // A broad mass that narrows upwards: the tower, three shoulders round it that reach half its height and more,
      // and lower piles round those, of a third to a half of its height, each pile narrower towards its top and with
      // its own lobes all the way up. (With two shoulders and a skirt of a third of its height, the mass was half as
      // wide as high: from 11 km a column among the heaps. With low shoulders and a top as wide as its foot, a stalk
      // with a head.)
      const w0 = R(0.26, 0.3), a = R(0, 6.28);
      pile(0, 0, 1, w0, R(0.85, 1), R(0.7, 0.85));
      // (Each pile overlaps the tower's or a shoulder's: set apart, they stood as a row of columns.)
      const ring = (n, ang, tops, wide, far) => {
        for (let i = 0; i < n; i++) {
          const b = ang + 6.2832 * i / n + R(-0.3, 0.3), w = w0 * R(wide[0], wide[1]), d = (far + 0.6 * w / w0) * w0 * R(0.9, 1.1);
          pile(d * Math.cos(b), d * Math.sin(b), R(tops[i % tops.length][0], tops[i % tops.length][1]), w, 1, R(0.7, 0.95));
        }
      };
      ring(3, a, [[0.7, 0.85], [0.6, 0.75], [0.55, 0.68]], [0.8, 0.95], 0.6);
      ring(Math.round(R(4, 5.99)), a + 0.6, [[0.3, 0.48], [0.22, 0.36]], [0.6, 0.8], 1.2);
      // (And one lobe that joins the feet: no gap through the mass between them.)
      balls.push([0, 0.6 * w0, 0, 1.2 * w0]);
      // A foot wider than the piles: low domes round them, unlike in size and height.
      for (let i = 0, n = Math.round(R(6, 9)), b = R(0, 6.28); i < n; i++, b += 6.28 / n + R(-0.3, 0.3)) {
        const r = R(0.4, 0.62) * w0, d = R(1.9, 2.3) * w0;
        balls.push([d * Math.cos(b), R(0.1, 0.9) * r, d * Math.sin(b), r]);
      }
      // Into the box: the top at TOWER_TOP of it, the widest reach at 0.4 of the middle axis at most.
      let top = 0, reach = 0, cx = 0, cz = 0;
      for (const b of balls) { cx += b[0] / balls.length; cz += b[2] / balls.length; }
      for (const b of balls) { top = Math.max(top, b[1] + b[3]); reach = Math.max(reach, Math.hypot(b[0] - cx, b[2] - cz) + b[3]); }
      // (One that reaches farther is drawn again: fitted into the box, it stood lower than the tower's height.)
      const k = TOWER_TOP / top;
      if (k * reach > 0.4) continue;
      models.push(Float32Array.from(balls.flatMap(b => [0.5 + k * (b[0] - cx), k * b[1], 0.5 + k * (b[2] - cz), k * b[3]])));
      v++;
    }
    return models;
  }
  // The cirrus's ice: texels a side (on a GPU, and on a software renderer),
  // and per draw; the way of its fibres is a quarter as wide.
  const ICE = 4096, ICE_SOFT = 1024, ICE_PIECE = 512;
  // The map of the middle clouds' rolls (see rollParts in makeSky): its size at the levels `high` and `max`, on a
  // renderer without a GPU, and its texel in km (an eighth of a roll of 1 km; fs has the size in km, ROLL_KM, from
  // these).
  const ROLLS = 1024, ROLLS_SOFT = 256, ROLL_TEXEL = 0.125;
  // The pattern's numbers (uRoll in the shader "rolls": how much the direction counts, eps on the mean, how far it
  // and the wavenumber swing), and its steps: ROLL_STEPS super-steps of ROLL_STAGES stages each (a model time of
  // 130, where 50 was not yet packed and 80 to 150 were alike; 240 times the right-hand side, where plain explicit
  // steps need 4900).
  const ROLL = [0.3, 0.25, 0.3, 0.3], ROLL_STAGES = 40, ROLL_STEPS = 6;
  // (The draws of the shader "rolls", a program each: see there.)
  const ROLL_DRAWS = ['FIELDS', 'SEED', 'LAP', 'STAGE', 'MAP'];
  const CI_MAP = 256;   // the cirrus's map: texels a side, over WEATHER_KM
  const WEATHER_KM = 256;  // the weather map repeats after this many km (as in the shader)
  // The view from the aircraft is a mean over frames: of about IN_MOTION
  // while it moves, of all of them at rest. When the light changes, RELIGHT
  // frames take half of each new one, so that the old light is soon gone.
  // SETTLE frames after that, a still picture is clean and the drawing stops.
  // A frame of flight that goes further than WAY_HELD km (3000 km/h for the
  // longest frame, 0.1 s: never up to 3000 km/h) holds frames in proportion
  // fewer, so that the way flown over the frames held stays at most
  // IN_MOTION times WAY_HELD: past that, things at depths that differ within
  // a pixel (a cloud's front and back) part by more than the reuse of the
  // past follows, and at 30 000 km/h the low clouds were drawn out in streaks.
  // Those depths part by the way flown over their distance squared: so the
  // way held grows as the square of the distance to the nearest clouds,
  // from WAY_NEAR km over the highest tops (13 km) on (wayHeld). (Held as at
  // cruise, from 400 km at 28 000 km/h each frame was some one frame of
  // noise: the clouds flickered by a mean of 7.7 levels from frame to frame
  // 100 ms apart.)
  const SETTLE = 32, IN_MOTION = 10, RELIGHT = 6, WAY_HELD = 3000 / 3600 * 0.1, WAY_NEAR = 27;
  const wayHeld = alt => WAY_HELD * Math.max(1, (alt - 13) / WAY_NEAR) ** 2;
  const MIN_SCALE = 0.35;  // the smallest picture a slow GPU may draw, relative to the canvas
  // Frames slower than this many ms shrink the picture by sqrt(SCALE_AIM / ms).
  const SCALE_AIM = 30;
  // Two measures in a row slower than SCALE_SLOW ms shrink it. A measure
  // grows it while frames that much larger would take at most SCALE_ROOM ms
  // (their time times the growth's square), by SCALE_GROW at most and by
  // 1 % at least; within SCALE_GROW of full size, to full size if frames
  // there would take under SCALE_FULL ms. If the second slow measure comes
  // within SCALE_SOON measures of a growth, that size was too large: the
  // picture goes back to SCALE_BELOW of it (or to its size before the
  // growth, if smaller), and grows no further for SCALE_HOLD ms; the next
  // time twice as long, up to SCALE_HOLD_MAX. The hold is SCALE_HOLD again
  // once a growth to the size that was too large holds, or frames at that
  // size would take at most SCALE_ROOM ms.
  const SCALE_SLOW = 40, SCALE_ROOM = 36, SCALE_FULL = 37, SCALE_GROW = 1.12, SCALE_SOON = 3, SCALE_BELOW = 0.92, SCALE_HOLD = 30000, SCALE_HOLD_MAX = 240000;
  // The exposure follows the picture (see exposureFor and the shader
  // "meter"). Levels are log2 of the luminance before exposure.
  const METER = [64, 36];        // blocks of the picture the meter reads
  const LOG_RANGE = [-34, 18];   // the levels the frames' alpha codes from 0 to 1
  const METER_MS = 100;          // the meter is read at most this often...
  const METER_LAG = 3;           // ...this many frames after its blocks are drawn
  const LOW_SHARE = 0.25;        // the darker quarter of the picture sets the key...
  const KEY = -1.3;              // ...the exposure is KEY - EYE * its level...
  const EYE = 0.85;              // ...opening EYE stops for each stop darker...
  const NIGHT_LEVEL = -25.5;     // ...down to a moonless night sky
  const HIGH_SHARE = 0.03;       // the brightest 3 % of the picture...
  const WHITE = 0.3;             // ...end at this level after exposure (just below white)...
  const DAY_HIGH = 0.5;          // ...when they are this bright or more (daylight),
  const DIM = 0.6;               // ...and DIM stops lower for each stop dimmer
  const SUNLIT_TOPS = 2;         // by day the key stops down no further than to show at WHITE a level SUNLIT_TOPS stops
                                 // below a white surface facing the sun (sunlitLevel): sunlit cloud tops are white,
  const TOPS_SPAN = 5;           // ...in full for the share of the light seen from above (blocks from TOPS_SPAN degrees
                                 // above the horizontal, none of it, to TOPS_SPAN below, all of it),
  const TOPS_BELOW = 0.2;        // ...and TOPS_BELOW of its lift for the light seen from below (a sheet overhead)
  const TOPS_LIT = 1.3, TOPS_KM = 2;   // ...and sunlit cloud seen from above stands at most TOPS_LIT stops below such a surface in
                                 // the sun's light where the low clouds are (TOPS_KM): highlights dimmer than that are not
  const TOPS_DIM = 0.5;          // cloud (haze over the sea), and stand TOPS_DIM stops lower for each stop dimmer (white in exposureAt)
  const BAND = 0.1;              // each share is read as a mean over shares this far on either side (HIGH_BAND for HIGH_SHARE)
  const HIGH_BAND = 0.025;
  const SUN_NEAR = [10, 45];     // by day, blocks this near the sun (degrees) count for less in the highlights...
  const SUN_SHARE = 0.5;         // ...down to this share of their light
  const DEEP = 0.8, MID_GAP = 0.5;        // how far highlights may stop down (exposureFor)...
  const FLOOR_OVER = 1;          // the floor lifts daylight's highlights no further than white, and FLOOR_OVER stops past it for each stop that they are dimmer
  const DUSK = [8, 1];           // twilight's exposure takes over as the sun goes from 8 to 1 degrees:
  const DUSK_SHARE = 0.65;       // ...set by the level that the brighter third of the picture passes (the sky):
  const DUSK_MID = -3, DUSK_SHOWN = -0.8;   // ...at DUSK_MID at sunset, it is shown at DUSK_SHOWN...
  const DUSK_POW = 0.7;          // ...falling to the night's along a power of its distance from the night's
  const SKY_LIGHT = [1.5, 10];   // once the sun's light at the eye stands this far under the sky's level (stops: none of it at the
                                 // first, all at the second, a smoothstep), the sky is the light of the picture, and its shown level
  const DUSK_HELD = -0.9, DUSK_HOLD = [-15, -8];   // is held at DUSK_HELD (about where sunset near the sea leaves it), not let fall with its
                                 // light, while its level is DUSK_HOLD[1] or more (civil twilight); by DUSK_HOLD[0] the power's
                                 // curve is back (a smoothstep; exposureAt, exposureOf),
  const ABOVE = 3.5, ABOVE_SPAN = 5;   // ...and the highlights may stand up to ABOVE stops above white,
                                       // reached ABOVE_SPAN degrees after twilight's exposure has taken over;
  const PEAK_SHARE = 0.002, PEAK_ABOVE = 1;   // ...but the brightest PEAK_SHARE (the band of glow) at most PEAK_ABOVE
  const DIM_BAND = 0.1, DROP = 1.5;           // stops above white, DIM_BAND lower per stop it is dimmer than
                                              // daylight's highlights, at most DROP lower...
  const GLOW_FREE = 3.5, GLOW_HOLD = 1;       // ...holding the sky down at most GLOW_HOLD stops for each stop the
                                              // band stands more than GLOW_FREE stops above the sky
  const NIGHT_OPEN = 16.75, NIGHT_SKY = -22.5, NIGHT_RATE = 0.5;   // at night the eye opens up at most to NIGHT_OPEN
                                       // when the sky's level is NIGHT_SKY, NIGHT_RATE stops more per stop darker
  const DARK_CD = 1e-5, DARK_SPAN = 2;   // ...counting, of the sky's level, only light the eye sees: a block at DARK_CD cd/m2 or
                                       // less (zero to the eye, Crumey 2014 from Blackwell 1946) not at all, one DARK_SPAN stops
                                       // over it in full (a smoothstep; seenOf in exposureFor)...
  const NIGHT_DARKEST = -24, NIGHT_KNEE = 0.3;   // ...and never darker than NIGHT_DARKEST, the darkest moonless sky's
                                       // (straight up), reached over NIGHT_KNEE stops either side (darkestOf)
  const MOON_OPEN = 14.8, MOON_LIT = -16;
  const NIGHT_LUX = 0.002, STAR_MOON = 3, STAR_EXPO = 17.4;   // the stars under a moon (starMoonFor, starGapFor)   // under the moon the eye opens up at most to MOON_OPEN when a white surface
                                       // facing it, in its light at the eye, is at MOON_LIT, NIGHT_RATE more per stop dimmer
  const DAY_OPEN = [3.5, 2.8], DAY_KM = [12, 20];   // in sunlight the eye opens up at most DAY_OPEN[0] stops past the exposure
                                       // that shows a white surface facing the sun, in the sun's light at the eye, at
                                       // WHITE; DAY_OPEN[1] from DAY_KM[1] km up (a smoothstep from DAY_KM[0])
  const WORLD = 9.25;            // ...and, looking at the world below, to no more light than it gets: a white surface in
                                       // it stands WORLD stops above the air's mean light at the ground (worldLevel)...
  const WORLD_SHARE = [0.1, 1];      // ...none of it where the view looks down by less than the first share (the mean
                                       // of below), all of it from the second (a smoothstep)
  const MONO_RATE = [1, 0.8], MONO_STEP = 0.25;  // as the sun goes down, the exposure opens up at most MONO_RATE
                                              // stops for each stop the sky darkens (in steps of MONO_STEP degrees):
  const MONO_DEEP = [-3, -6];                 // the first in civil twilight, the second from the sun MONO_DEEP[1] down;
  const ADAPT_FAST = 0.2, ADAPT_SLOW = 0.5;  // s: towards less exposure, towards more
  const ADAPT_STOP = 0.01, ADAPT_START = 0.03;   // stops
  const ADAPT_TRACK = 0.002;                      // stops, in flight
export { RAD, OBLIQUITY, LIGHT_SWAP, ORBIT_KM, BIG_KM, BIG_NEAR, BIG_REACH, CELLS_KM, CELLS_EASE, MOON_AIR, FOV, AIR_LOOK, HERO_PIXELS, QUALITY, LEVELS, CRUISE, ALT_MIN, ALT_LINEAR, ALT_MAX, ALT_STEP, ALT_LOG_STEPS, NOISE, WEATHER, FAR_MAP, TOWER, TOWERS, towerLobes, ICE, ICE_SOFT, ICE_PIECE, ROLLS, ROLLS_SOFT, ROLL_TEXEL, ROLL, ROLL_STAGES, ROLL_STEPS, ROLL_DRAWS, CI_MAP, WEATHER_KM, SETTLE, IN_MOTION, RELIGHT, wayHeld, MIN_SCALE, SCALE_AIM, SCALE_SLOW, SCALE_ROOM, SCALE_FULL, SCALE_GROW, SCALE_SOON, SCALE_BELOW, SCALE_HOLD, SCALE_HOLD_MAX, METER, LOG_RANGE, METER_MS, METER_LAG, LOW_SHARE, KEY, EYE, NIGHT_LEVEL, HIGH_SHARE, WHITE, DAY_HIGH, DIM, SUNLIT_TOPS, TOPS_SPAN, TOPS_BELOW, TOPS_LIT, TOPS_KM, TOPS_DIM, BAND, HIGH_BAND, SUN_NEAR, SUN_SHARE, DEEP, MID_GAP, FLOOR_OVER, DUSK, DUSK_SHARE, DUSK_MID, DUSK_SHOWN, DUSK_POW, SKY_LIGHT, DUSK_HELD, DUSK_HOLD, ABOVE, ABOVE_SPAN, PEAK_SHARE, PEAK_ABOVE, DIM_BAND, DROP, GLOW_FREE, GLOW_HOLD, NIGHT_OPEN, NIGHT_SKY, NIGHT_RATE, DARK_CD, DARK_SPAN, NIGHT_DARKEST, NIGHT_KNEE, MOON_OPEN, MOON_LIT, NIGHT_LUX, STAR_MOON, STAR_EXPO, DAY_OPEN, DAY_KM, WORLD, WORLD_SHARE, MONO_RATE, MONO_STEP, MONO_DEEP, ADAPT_FAST, ADAPT_SLOW, ADAPT_STOP, ADAPT_START, ADAPT_TRACK };
