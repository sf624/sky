(() => {
  'use strict';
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
  let heroPixels = HERO_PIXELS.wqhd;
  // The quality levels: this table sets everything a level changes (see
  // "Quality levels" in docs/design.md). max draws the picture as it was
  // before there were levels; the lower ones draw fewer pixels (pixels: at
  // most this many; dpr: at most this many per CSS pixel), bake smaller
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
      fs: { Q_MARCH: '1.2', Q_SHAFTS: 12, Q_SHADOW_TAPS: 6, Q_CI_STEPS: 10 } },
    max: { pixels: Infinity, dpr: 2, frame: 1, minScale: 1, keys: true, enlarge: true, airLut: [128, 128, 64], pass: 1, ice: 4096, rolls: 1024, shadow: 1024, column: 512, cost: 7.3, fs: {} },
  };
  const LEVELS = Object.keys(QUALITY);
  // The size in pixels the picture is drawn at, for a place of cw by ch CSS
  // pixels at the level Q: its device pixels, but at most Q.dpr per CSS
  // pixel, and no more than the drawing limit (heroPixels) or the level's
  // (Q.pixels) allow.
  const drawnSize = (cw, ch, Q) => {
    let scale = Math.min(window.devicePixelRatio || 1, Q.dpr);
    scale = Math.min(scale, Math.sqrt(Math.min(heroPixels, Q.pixels) / (cw * ch)));
    return [Math.max(1, Math.round(cw * scale)), Math.max(1, Math.round(ch * scale))];
  };
  // The canvas's own size for that place, where the level enlarges the
  // picture itself (`enlarge`, see the shader "enlarge"): the device pixels
  // it covers (device: as the browser counts them, else its CSS size times
  // the ratio), at most SHOWN_MAX of them, and never fewer than the
  // picture's (drawn). Elsewhere the picture's: the browser stretches the
  // canvas to the screen, with its plain filter.
  const SHOWN_MAX = 5120 * 2880;
  // The device pixels a canvas covers, as the browser last counted them
  // (size; null until it has, or where it does not count them): one
  // observer for each canvas, however many renderers it has.
  const observed = new WeakMap();
  const devicePixels = canvas => {
    if (observed.has(canvas)) return observed.get(canvas);
    const d = { size: null };
    observed.set(canvas, d);
    try {
      new ResizeObserver(es => {
        const s = es[es.length - 1].devicePixelContentBoxSize;
        if (s && s[0]) d.size = [s[0].inlineSize, s[0].blockSize];
      }).observe(canvas, { box: 'device-pixel-content-box' });
    } catch (err) {}   // (a browser without that box: the ratio serves)
    return d;
  };
  const shownSize = (cw, ch, Q, drawn, device) => {
    const r = window.devicePixelRatio || 1;
    let [w, h] = device && Math.abs(device[0] - cw * r) <= 2 && Math.abs(device[1] - ch * r) <= 2 ? device : [Math.round(cw * r), Math.round(ch * r)];
    if (!Q.enlarge || w * h <= drawn[0] * drawn[1]) return drawn;
    if (w * h > SHOWN_MAX) {
      const s = Math.sqrt(SHOWN_MAX / (w * h));
      [w, h] = [Math.round(w * s), Math.round(h * s)];
    }
    return [Math.max(w, drawn[0]), Math.max(h, drawn[1])];
  };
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
  const MOON_OPEN = 14.8, MOON_LIT = -16;
  const NIGHT_LUX = 0.002, STAR_MOON = 3, STAR_EXPO = 17.4;   // the stars under a moon (starMoonFor, starLiftFor)   // under the moon the eye opens up at most to MOON_OPEN when a white surface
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

  // ---------- The atmosphere (the same model as the shader) ----------
  // The parameters of the air follow Bruneton's demo (2017, BSD): see THIRD_PARTY_NOTICES.md.
  const RG = 6360, RT = 6460, HR = 8;
  const BETA_M = 0.044, MIE_EXT = 1.05, ALBEDO = 0.07;
  const BL = [1.5, 0.3];  // the boundary layer's top and edge, km (BL in the shader)
  // The aerosol's phase functions: the boundary layer's, two lobes, and the
  // higher aerosol's (MIE_PHASE, MIE_G_UP in the shader).
  const MIE_PHASE = [0.149, 0.932, 0.609], MIE_G_UP = 0.6;
  const ANGSTROM = 1.3;   // the aerosol scatters by the wavelength to the power -ANGSTROM (uMA in the shader)
  // Phase functions of the air and of the aerosol (phases in the shader).
  const phaseR = mu => 3 / (16 * Math.PI) * (1 + mu * mu);
  const cornetteShanks = (g, mu) => 3 / (8 * Math.PI) * (1 - g * g) * (1 + mu * mu) / ((2 + g * g) * (1 + g * g - 2 * g * mu) ** 1.5);
  const phaseM = mu => MIE_PHASE[0] * cornetteShanks(MIE_PHASE[1], mu) + (1 - MIE_PHASE[0]) * cornetteShanks(MIE_PHASE[2], mu);
  const phaseUp = mu => cornetteShanks(MIE_G_UP, mu);
  // The aerosol's density, relative to sea level's: the haze of the lowest
  // kilometres, and thin layers above it (density, height and half-width in
  // km), as in the shader (AERO_FREE, AERO_STRAT).
  const AERO_UP = [[0.048, 6.0, 5.0], [0.004, 20.0, 8.0]];
  const boundaryLayer = h => (1 + Math.exp(-BL[0] / BL[1])) / (1 + Math.exp(Math.min((h - BL[0]) / BL[1], 60)));
  const mieUp = h => AERO_UP.reduce((m, [k, c, w]) => m + k * Math.exp(-(((h - c) / w) ** 2)), 0);
  const mieDensity = h => boundaryLayer(h) + mieUp(h);
  const NW = 12;
  // Wavelengths in nm.
  const WL = [405, 430, 455, 480, 505, 530, 555, 580, 605, 630, 655, 680];
  // Solar irradiance outside the atmosphere, W/m2/nm: Bruneton's table (from
  // ASTM G-173), resampled; see THIRD_PARTY_NOTICES.md.
  const SOLAR = [1.729, 1.650, 2.028, 1.934, 1.873, 1.893, 1.842, 1.815, 1.725, 1.647, 1.539, 1.474];
  // Ozone absorption cross-section (Chappuis band), m2 per molecule: Bruneton's
  // table (from the measurements of the University of Bremen), resampled.
  const OZONE = [2.1e-27, 8.45e-27, 2.99e-26, 7.75e-26, 1.54e-25, 2.755e-25,
    3.88e-25, 4.40e-25, 4.66e-25, 3.215e-25, 2.05e-25, 1.21e-25];
  // CIE 1931 colour matching functions (the CIE's data set: see THIRD_PARTY_NOTICES.md).
  const CMF = [
    [0.0232, 0.0006, 0.1102], [0.2839, 0.0116, 1.3856], [0.3187, 0.0480, 1.7441],
    [0.0956, 0.1390, 0.8130], [0.0024, 0.4073, 0.2123], [0.1655, 0.8620, 0.0422],
    [0.5121, 1.0000, 0.0057], [0.9163, 0.8700, 0.0017], [1.0456, 0.5668, 0.0006],
    [0.6424, 0.2650, 0.0000], [0.2187, 0.0816, 0.0000], [0.0468, 0.0170, 0.0000]];
  const XYZ_TO_SRGB = [[3.2406, -1.5372, -0.4986], [-0.9689, 1.8758, 0.0415], [0.0557, -0.2040, 1.0570]];

  // Rayleigh scattering falls with the fourth power of the wavelength.
  const BR = WL.map(l => 13.558e-3 * (550 / l) ** 4);
  // The aerosol by wavelength, relative to 550 nm.
  const MA = WL.map(l => (550 / l) ** ANGSTROM);
  // 300 Dobson units of ozone in a layer centred at 25 km.
  const BO = OZONE.map(s => s * 5.374e21);
  // Weights from a spectrum (relative to the sun's) to linear sRGB and to
  // luminance. The bare sun has luminance 1.
  const yNorm = CMF.reduce((a, c, i) => a + c[1] * SOLAR[i], 0);
  const W = XYZ_TO_SRGB.map(m => CMF.map((c, i) => SOLAR[i] * (m[0] * c[0] + m[1] * c[1] + m[2] * c[2]) / yNorm));
  const WY = CMF.map((c, i) => SOLAR[i] * c[1] / yNorm);
  // What the rods see, the same way, scaled so that sunlight gives them its
  // luminance: the shape of the CIE's scotopic curve (peak at 507 nm), fitted
  // here as a Gaussian in wavenumber, steeper on the red side.
  const ROD = WL.map(l => Math.exp(-(l < 507 ? 12.6 : 36.7) * (1000 / l - 1000 / 507) ** 2));
  const rodNorm = ROD.reduce((a, r, i) => a + r * SOLAR[i], 0);
  const WS = ROD.map((r, i) => r * SOLAR[i] / rodNorm);

  // Optical depths (of the air, the aerosol and the ozone) from a point to
  // the top of the atmosphere: one table, for the JS (`sunDepth`: the sun's
  // light in the table of multiple scattering and in the exposure) and for
  // the shader (depthToTop there, which says why these axes).
  // An even sum along the ray is no good here: the aerosol of the lowest
  // kilometres ends within 0.3 km, and from the ground towards a sun 5
  // degrees up 16 even steps are 44 km long, the first one's middle already
  // above that haze (the aerosol's depth came out a quarter to a half of the
  // true one, issue #176). So the sum is split where the ray crosses the
  // heights SHELLS (km: closer where the haze ends, and at the corners of
  // the ozone's layer), and each piece, between two crossings, is summed
  // with three Gauss-Legendre points along the ray, where the densities are
  // smooth. They are read from a list by height (`densityRows`, DENS_KM to a
  // km, straight between): three million points, where an exp each for
  // every layer took a third of a second.
  const DENS_KM = 64, densityRows = new Float64Array(((RT - RG) * DENS_KM + 2) * 3);
  for (let k = 0; k * 3 < densityRows.length; k++) {
    const h = k / DENS_KM;
    densityRows.set([Math.exp(-h / HR), mieDensity(h), Math.max(0, 1 - Math.abs(h - 25) / 15)], k * 3);
  }
  const SHELLS = [0, 0.5, 0.9, 1.2, 1.5, 1.8, 2.1, 2.5, 3.2, 4.5, 6.5, 10, 14, 19, 25, 32, 40, 55, 75, RT - RG].map(h => (RG + h) ** 2);
  const GAUSS = [[0.5 - Math.sqrt(0.15), 5 / 18], [0.5, 4 / 9], [0.5 + Math.sqrt(0.15), 5 / 18]];
  // Adds to out `times` the depths between the radii r0 and r1 (r0 < r1)
  // along a line that passes the Earth's centre at the distance sqrt(b2).
  function addDepths(b2, r0, r1, times, out) {
    const q0 = r0 * r0, q1 = r1 * r1;
    let t0 = Math.sqrt(Math.max(0, q0 - b2)), a = 0, m = 0, o = 0;
    for (let k = 1; k < SHELLS.length; k++) {
      if (SHELLS[k] <= q0) continue;
      const t1 = Math.sqrt(Math.max(0, Math.min(SHELLS[k], q1) - b2));
      for (const [x, w] of GAUSS) {
        const t = t0 + (t1 - t0) * x, h = Math.min(Math.max(Math.sqrt(b2 + t * t) - RG, 0), RT - RG) * DENS_KM;
        const i = Math.floor(h), f = h - i, c = i * 3, dt = w * (t1 - t0);
        a += (densityRows[c] + (densityRows[c + 3] - densityRows[c]) * f) * dt;
        m += (densityRows[c + 1] + (densityRows[c + 4] - densityRows[c + 1]) * f) * dt;
        o += (densityRows[c + 2] + (densityRows[c + 5] - densityRows[c + 2]) * f) * dt;
      }
      if (SHELLS[k] >= q1) break;
      t0 = t1;
    }
    out[0] += times * a;
    out[1] += times * m;
    out[2] += times * o;
  }
  // The depths (air, aerosol, ozone) from the radius r to the top of the air,
  // along the cosine mu to the vertical (not into the ground): a ray that
  // looks down passes its lowest point first.
  function depthsToTop(r, mu, out) {
    const b2 = r * r * Math.max(0, 1 - mu * mu);
    out[0] = out[1] = out[2] = 0;
    addDepths(b2, r, RT, 1, out);
    if (mu < 0 && b2 < r * r) addDepths(b2, Math.max(Math.sqrt(b2), RG), r, 2, out);
    return out;
  }
  const DEPTH_MU = 512, DEPTH_R = 128, H_TOP = Math.sqrt(RT * RT - RG * RG);   // as in the shader
  const depths = new Float32Array(DEPTH_MU * DEPTH_R * 4);
  // The tables made at start are jobs: generators that yield every little
  // while, so that the loading (see Loading) can spread them over frames
  // (`slices`); so is the table of multiple scattering made again later
  // (see hazeJob).
  function* buildDepths() {
    const d = [0, 0, 0];
    for (let j = 0; j < DEPTH_R; j++) {
      const rho = H_TOP * j / (DEPTH_R - 1), r = Math.sqrt(rho * rho + RG * RG);
      for (let i = 0; i < DEPTH_MU; i++) {
        const t = (RT - r) + (rho + H_TOP - (RT - r)) * i / (DEPTH_MU - 1);
        depthsToTop(r, t > 0 ? Math.max(-1, Math.min(1, (H_TOP * H_TOP - rho * rho - t * t) / (2 * r * t))) : 1, d);
        depths.set(d, (j * DEPTH_MU + i) * 4);
      }
      yield;
    }
  }
  // Writes the depths into out, read as the shader reads them; returns false
  // when the planet hides the sun.
  function sunDepth(r, mu, out) {
    if (mu < 0 && r * r * (1 - mu * mu) < RG * RG) return false;
    // From above the air (the eye in orbit), the depth from where the ray
    // enters it (tIn: 0 inside, the same formula), none if it misses.
    const b0 = r * mu, top = b0 * b0 - r * r + RT * RT;
    if (top <= 0 || Math.sqrt(top) <= b0) { out[0] = out[1] = out[2] = 0; return true; }
    const tIn = Math.max(0, -b0 - Math.sqrt(top));
    if (tIn > 0) {
      const r1 = Math.sqrt(r * r + tIn * (2 * b0 + tIn));
      mu = (b0 + tIn) / r1;
      r = r1;
    }
    const rho = Math.sqrt(Math.max(0, r * r - RG * RG)), lo = RT - r, b = r * mu;
    const t = Math.sqrt(Math.max(0, b * b + H_TOP * H_TOP - rho * rho)) - b;
    const x = Math.min(1, Math.max(0, (t - lo) / (rho + H_TOP - lo))) * (DEPTH_MU - 1);
    const y = Math.min(1, rho / H_TOP) * (DEPTH_R - 1);
    const x0 = Math.min(Math.floor(x), DEPTH_MU - 2), y0 = Math.min(Math.floor(y), DEPTH_R - 2);
    const fx = x - x0, fy = y - y0, p = (y0 * DEPTH_MU + x0) * 4, q = p + DEPTH_MU * 4;
    for (let c = 0; c < 3; c++) {
      out[c] = (depths[p + c] * (1 - fx) + depths[p + 4 + c] * fx) * (1 - fy)
             + (depths[q + c] * (1 - fx) + depths[q + 4 + c] * fx) * fy;
    }
    return true;
  }

  // Multiple scattering, by orders (buildMultiScatter): the light scattered
  // once, twice and three times is gathered over the sphere, each order
  // scattered on by each phase function from its own spread (readShape),
  // and the ground giving back each order's light from above; the orders
  // after the third follow as a geometric series (see buildMultiScatter
  // and docs/design.md). One value per wavelength: the mean light that
  // reaches a point, to be times the scattering coefficient there; over
  // altitude and sun angle. Depends on the haze.
  // A second table, for the low clouds (cloudSky in the shader): the light
  // of the sky on them. As bright as the mean light, but coloured as the
  // sky above, the light falling on a level surface: the mean light holds
  // the glow on the horizon and the dark sea below, and in twilight the
  // clouds came out mauve and brown under a blue sky. By day, where the two
  // colours stand in a fixed ratio, it is the mean light itself.
  const NMU = 40, NH = 16, MS_MU_MIN = -0.35;
  // The sun's cosine of the table's column i, and the column (not whole) of a cosine.
  const msMu = i => MS_MU_MIN + (1 - MS_MU_MIN) * i / (NMU - 1);
  const msColumn = mus => Math.min(1, Math.max(0, (mus - MS_MU_MIN) / (1 - MS_MU_MIN))) * (NMU - 1);
  // In twilight the table's light falls e-fold with each degree of the sun's
  // (57 per unit of its cosine), and the columns stand 2 degrees apart. Read
  // straight between two of them, it came out 1.1 to 1.4 times too bright
  // with the sun 1 to 5 degrees down and up to 1.8 times further down,
  // most half way between columns: the light of the air in twilight rose
  // and fell by that much with every 2 degrees of the sun's. So the table
  // holds its light over msFall, a curve that falls as twilight does (MS_FALL[0]
  // per unit of the cosine well under the horizon, level well above it,
  // going over within MS_FALL[1] on either side), and every reader takes
  // what it reads between columns times the curve at the sun's own height
  // (msFall in the shader).
  const MS_FALL = [57, 0.04];
  const msFall = mus => (1 + Math.exp(-mus / MS_FALL[1])) ** (-MS_FALL[0] * MS_FALL[1]);
  const msFallAt = Float64Array.from({ length: NMU }, (_, i) => msFall(msMu(i)));
  // The sun's cosine at the cirrus where its sky's light starts to go over
  // from the mean light to the light through its faces, and where it has
  // (1.5 and 4.5 degrees under its horizon; see ciSky).
  const CI_SKY = [-0.026, -0.078];
  const MS_GROUPS = 18;   // groups of NH rows (MS_GROUPS in the shader)
  const msData = new Float32Array(NMU * NH * MS_GROUPS * 4);  // RGBA texels, NMU x (MS_GROUPS * NH): the air, the clouds, the lean, the cirrus, the shape
  // The light of the sky from above on a level surface (all orders, over 4
  // pi, as the table's), by height, sun angle and wavelength: for the white
  // balance (addLevel, litBy).
  const upData = new Float64Array(NMU * NH * NW);
  const msIndex = (j, i, w) => (((w >> 2) * NH + j) * NMU + i) * 4 + (w & 3);
  const cloudIndex = (j, i, w) => msIndex(j, i, w) + 3 * NH * NMU * 4;
  // The mean light's lean (msLean in the shader): the light times the
  // direction it comes from, towards the sun's side (side 0) and up (side 1).
  const leanIndex = (side, j, i, w) => msIndex(j, i, w) + (6 + 3 * side) * NH * NMU * 4;
  // The sky's light on the cirrus (ciSky in the shader).
  const ciSkyIndex = (j, i, w) => msIndex(j, i, w) + 12 * NH * NMU * 4;
  // The mean light's shape (msShape in the shader): how its second moments
  // differ from an even light's, over the mean light; along the sun's side
  // (part 0), up (1) and between the two (2). One texel each: the four
  // wavelengths SHAPE_W of the twelve (405, 505, 580, 680 nm).
  const SHAPE_W = [0, 4, 7, 11];
  const shapeIndex = (part, j, i, c) => (((15 + part) * NH + j) * NMU + i) * 4 + c;
  // What the aerosol scatters of that light towards a view (msHaze in the
  // shader), over the mean light: the light gathered times the aerosol's
  // phase function about the view, for HZ_NA x HZ_NE views (hazeView), at
  // the wavelengths SHAPE_W. The views: the azimuth from the sun's side,
  // even in the sine of its half (closer towards the sun's side, where the
  // glow is), and the height, even in the signed root of the cosine from
  // the vertical (closer near the horizon).
  const HZ_NA = 6, HZ_NE = 9, HZ_N = HZ_NA * HZ_NE;
  const hazeView = (a, e) => { const sh = a / (HZ_NA - 1), x = -1 + 2 * e / (HZ_NE - 1); return [1 - 2 * sh * sh, x * Math.abs(x)]; };   // the cosines of the azimuth and from the vertical
  // RGBA texels beside the table of multiple scattering: (HZ_NA * NMU) x (HZ_NE * NH), view (a, e) at (a * NMU, e * NH).
  const hazeData = new Float32Array(HZ_NA * NMU * HZ_NE * NH * 4).fill(1);
  const hazeIndex = (a, e, j, i, c) => (((e * NH + j) * HZ_NA + a) * NMU + i) * 4 + c;
  // The gathering's directions: NT bands of the sphere's height, narrower
  // near the horizon (x |x|), times NP azimuths over half the sphere.
  const NT = 16, NP = 8;
  // The most the series after the third order may take as its ratio (the fourth over the third).
  const MS_RATIO_MAX = 0.9;
  const band = k => { const x = -1 + 2 * k / NT; return x * Math.abs(x); };
  // For each view and each of the gathering's directions, the weight of that
  // direction's light in what the aerosol scatters towards the view, for the
  // boundary layer's phase function (hazeLow) and the higher aerosol's
  // (hazeUp): a sum over the sphere, band by band and azimuth by azimuth as
  // the gathering has them (narrow where the light of twilight is, low on
  // the horizon), each cut into HZ_CUT x HZ_CUT parts (HZ_NEAR where the
  // cell's middle is within 50 degrees of the view, where the phase functions peak), the light of a
  // part read between the gathering's directions. (Directions drawn from
  // the phase function about the view, 12 round each ring, passed over the
  // band of glow on the horizon: from 13 km with the sun 4 degrees down,
  // the aerosol's light came out 0.5 to 0.6 of the reference's.) Made once,
  // by the first table's job (it does not depend on the haze).
  const HZ_CUT = 4, HZ_NEAR = 16;
  let hazeLow = null, hazeUp = null;
  function* hazeWeights() {
    const low = new Float32Array(HZ_N * NT * NP), up = new Float32Array(HZ_N * NT * NP);
    // The two phase functions over the cosine, read between FINE steps of the
    // angle (the sharp lobe is a few degrees wide).
    const FINE = 2048, pLow = new Float64Array(FINE + 2), pUp = new Float64Array(FINE + 2);
    for (let k = 0; k <= FINE + 1; k++) { const mu = Math.cos(Math.PI * Math.min(k, FINE) / FINE); pLow[k] = phaseM(mu); pUp[k] = phaseUp(mu); }
    for (let e = 0; e < HZ_NE; e++) for (let az = 0; az < HZ_NA; az++) {
      const [ca, cv] = hazeView(az, e);
      const sv = Math.sqrt(1 - cv * cv), v = [sv * ca, cv, sv * Math.sqrt(1 - ca * ca)], n = (e * HZ_NA + az) * NT * NP;
      let sumLow = 0, sumUp = 0;
      for (let a = 0; a < NT; a++) for (let b = -NP; b < NP; b++) {     // both halves of the sphere
        const yc = band(a + 0.5), sc = Math.sqrt(1 - yc * yc), pc = Math.PI * (b + 0.5) / NP;
        const near = sc * Math.cos(pc) * v[0] + yc * v[1] + sc * Math.sin(pc) * v[2] > 0.766 - 2 / NT;
        const cut = near ? HZ_NEAR : HZ_CUT;
        for (let i = 0; i < cut; i++) {
          const x = -1 + 2 * (a + (i + 0.5) / cut) / NT, dy = x * Math.abs(x), st = Math.sqrt(1 - dy * dy);
          const share = 2 * Math.abs(x) / (cut * cut);     // the part's share of the sphere, but for a constant
          // Between the bands (their middles) and the azimuths (mirrored).
          const fa = Math.min(NT - 1, Math.max(0, (x + 1) * NT / 2 - 0.5)), a0 = Math.min(Math.floor(fa), NT - 2), wa = fa - a0;
          for (let k = 0; k < cut; k++) {
            const phi = Math.PI * (b + (k + 0.5) / cut) / NP;
            const at = Math.acos(Math.min(1, Math.max(-1, st * Math.cos(phi) * v[0] + dy * v[1] + st * Math.sin(phi) * v[2]))) * FINE / Math.PI;
            const k0 = Math.floor(at), f = at - k0;
            const wLow = share * (pLow[k0] + (pLow[k0 + 1] - pLow[k0]) * f), wUp = share * (pUp[k0] + (pUp[k0 + 1] - pUp[k0]) * f);
            sumLow += wLow; sumUp += wUp;
            const fb = Math.min(NP - 1, Math.max(0, Math.abs(phi) * NP / Math.PI - 0.5)), b0 = Math.min(Math.floor(fb), NP - 2), wb = fb - b0;
            const d = n + a0 * NP + b0, w00 = (1 - wa) * (1 - wb), w01 = (1 - wa) * wb, w10 = wa * (1 - wb), w11 = wa * wb;
            low[d] += wLow * w00; low[d + 1] += wLow * w01; low[d + NP] += wLow * w10; low[d + NP + 1] += wLow * w11;
            up[d] += wUp * w00; up[d + 1] += wUp * w01; up[d + NP] += wUp * w10; up[d + NP + 1] += wUp * w11;
          }
        }
      }
      for (let d = 0; d < NT * NP; d++) { low[n + d] /= sumLow; up[n + d] /= sumUp; }
      yield;
    }
    hazeLow = low; hazeUp = up;
  }
  // The phase functions of the air, the boundary layer's aerosol and the
  // higher aerosol (x, y, z) towards the sun, each the mean over a cell of
  // the gathering (band a, azimuth b of half the sphere) for the sun's cosine
  // of column i: (((i * NT + a) * NP + b) * 3). Taken at the cell's middle,
  // the aerosol's sharp lobe, a few degrees wide, fell between the
  // gathering's directions or on one: the light scattered once at a point
  // near the sea came out 1.06 to 1.08 times the reference's with the sun on
  // the horizon, 1.16 to 1.25 at haze 4, and 0.93 to 0.96 by day. Sampled
  // PH_NEAR x PH_NEAR where the cell's middle is within 59 degrees of the
  // sun, PH_CUT x PH_CUT elsewhere. Made once, with the aerosol's weights.
  const PH_CUT = 4, PH_NEAR = 48;
  let cellPhase = null;
  function* cellPhases() {
    const out = new Float32Array(NMU * NT * NP * 3);
    // The aerosol's two phase functions over the angle, read between PH_FINE steps (a hundredth of a degree;
    // the sharp lobe is a few degrees wide).
    const PH_FINE = 16384, tM = new Float64Array(PH_FINE + 2), tU = new Float64Array(PH_FINE + 2);
    for (let k = 0; k <= PH_FINE + 1; k++) { const mu = Math.cos(Math.PI * Math.min(k, PH_FINE) / PH_FINE); tM[k] = phaseM(mu); tU[k] = phaseUp(mu); }
    for (let i = 0; i < NMU; i++) {
      const mus = msMu(i), sx = Math.sqrt(1 - mus * mus);
      for (let a = 0; a < NT; a++) for (let b = 0; b < NP; b++) {
        const yc = band(a + 0.5), sc = Math.sqrt(1 - yc * yc), pc = Math.PI * (b + 0.5) / NP;
        const cut = sc * Math.cos(pc) * sx + yc * mus > 0.64 - 2 / NT ? PH_NEAR : PH_CUT;
        let r = 0, m = 0, u = 0;
        for (let p = 0; p < cut; p++) {
          const dy = band(a) + (band(a + 1) - band(a)) * (p + 0.5) / cut, st = Math.sqrt(1 - dy * dy);
          for (let q = 0; q < cut; q++) {
            const cg = st * Math.cos(Math.PI * (b + (q + 0.5) / cut) / NP) * sx + dy * mus;
            const at = Math.acos(Math.min(1, Math.max(-1, cg))) * PH_FINE / Math.PI, k0 = Math.floor(at), f = at - k0;
            r += phaseR(cg); m += tM[k0] + (tM[k0 + 1] - tM[k0]) * f; u += tU[k0] + (tU[k0 + 1] - tU[k0]) * f;
          }
        }
        const k = ((i * NT + a) * NP + b) * 3, nn = cut * cut;
        out[k] = r / nn; out[k + 1] = m / nn; out[k + 2] = u / nn;
      }
      yield;
    }
    cellPhase = out;
  }
  function* buildMultiScatter(haze) {
    if (!hazeLow) yield* hazeWeights();
    if (!cellPhase) yield* cellPhases();
    const bMw = MA.map(m => BETA_M * haze * m), bMew = bMw.map(b => b * MIE_EXT);
    // NT bands of the sphere's height, narrower near the horizon (x |x|):
    // in twilight the light comes from the lit air low on the horizon, and
    // 8 even bands, the nearest 3.6 degrees off, missed most of it (the sky
    // of nautical twilight came out 3 to 5 times too dark). Each band counts
    // by its share of the sphere (wa).
    // Three gatherings, each an order of scattering: the sun's light scattered
    // once (pass 0), that light scattered on (pass 1: the second order), and
    // that again (pass 2: the third). Each order is scattered on by each
    // phase function, from its own spread (its shape and its aerosol's views),
    // and the ground gives back each order's light from above. The orders
    // after the third follow as a geometric series whose ratio is, at each
    // height and wavelength, the third's over the second's under a high sun
    // (ratio, below). (A series from the first order alone, Hillaire's,
    // takes the light around a point as even: near the ground half of it,
    // from below, is dark, and the orders above it fed by brighter air; the
    // table's mean light at sea level was 0.85 to 0.92 of the reference's by
    // day, 0.74 to 0.83 at haze 4.)
    const NS = 14, n = NT * NP, NC = NMU * NH;
    const Ld = new Float64Array(n * NW);           // the light along each of the gathering's directions
    // Each order's light: the mean (L), from above times the cosine (U), the lean (XH, XV), the second moments
    // less an even light's (SH, SV, SC), and what the aerosol scatters towards each view at SHAPE_W (HZ).
    const ord = [0, 1, 2].map(() => ({ L: new Float64Array(NC * NW), U: new Float64Array(NC * NW), XH: new Float64Array(NC * NW),
      XV: new Float64Array(NC * NW), SH: new Float64Array(NC * NW), SV: new Float64Array(NC * NW), SC: new Float64Array(NC * NW),
      HZ: new Float64Array(NC * HZ_N * 4) }));
    // Of the order being scattered on, at SHAPE_W: what the aerosol scatters towards each view over its mean
    // light, and its shape (as hazeData and the shape's parts of msData are of all the light).
    const hazeSrc = new Float32Array(NC * HZ_N * 4), shapeSrc = new Float32Array(NC * 3 * 4);
    const hz = new Float64Array(NW), sh = new Float64Array(NW), q4 = new Float64Array(8);
    // Between the four wavelengths SHAPE_W, as the shader reads them (twelve from four).
    const SHAPE_AT = [[0, 0], [0, 0.25], [0, 0.5], [0, 0.75], [1, 0], [1, 1 / 3], [1, 2 / 3], [1, 1], [2, 0.25], [2, 0.5], [2, 0.75], [2, 1]];
    const SHAPE_C = SHAPE_AT.map(([c]) => c), SHAPE_F = SHAPE_AT.map(([, f]) => f);
    // What the aerosol (into hz) and the air (into sh: its phase function's part over an even light's) at
    // height h, the sun's cosine mus there, scatter towards a view (its cosines along the sun's side, ch,
    // and from the vertical, cv) of the order being scattered on, over its mean.
    const readShape = (h, mus, ch, cv) => {
      const x = msColumn(mus), y = Math.sqrt(Math.min(1, Math.max(0, h / (RT - RG)))) * (NH - 1);
      const i0 = Math.min(Math.floor(x), NMU - 2), j0 = Math.min(Math.floor(y), NH - 2), fx = x - i0, fy = y - j0;
      const sv = Math.sqrt(Math.max(1 - cv * cv, 1e-12)), cz2 = Math.max(1 - ch * ch - cv * cv, 0);
      const fa = Math.sqrt(Math.min(1, Math.max(0, 0.5 - 0.5 * ch / sv))) * (HZ_NA - 1), fe = (Math.sign(cv) * Math.sqrt(Math.abs(cv)) + 1) * 0.5 * (HZ_NE - 1);
      const a0 = Math.min(Math.floor(fa), HZ_NA - 2), e0 = Math.min(Math.floor(fe), HZ_NE - 2), wa = fa - a0, we = fe - e0;
      const n00 = (e0 * HZ_NA + a0) * 4, n01 = n00 + 4, n10 = n00 + HZ_NA * 4, n11 = n10 + 4;
      const w00 = (1 - we) * (1 - wa), w01 = (1 - we) * wa, w10 = we * (1 - wa), w11 = we * wa;
      const qh = ch * ch - cz2, qv = cv * cv - cz2, qc = 2 * ch * cv;
      q4.fill(0);
      for (let k = 0; k < 4; k++) {
        const cell = (j0 + (k >> 1)) * NMU + i0 + (k & 1), wc = ((k & 1) ? fx : 1 - fx) * ((k >> 1) ? fy : 1 - fy);
        const kh = cell * HZ_N * 4, ks = cell * 12;
        for (let c = 0; c < 4; c++) {
          q4[c] += wc * (hazeSrc[kh + n00 + c] * w00 + hazeSrc[kh + n01 + c] * w01 + hazeSrc[kh + n10 + c] * w10 + hazeSrc[kh + n11 + c] * w11);
          q4[4 + c] += wc * 0.75 * (shapeSrc[ks + c] * qh + shapeSrc[ks + 4 + c] * qv + shapeSrc[ks + 8 + c] * qc);
        }
      }
      for (let w = 0; w < NW; w++) {
        const c = SHAPE_C[w], f = SHAPE_F[w], c1 = Math.min(c + 1, 3);
        hz[w] = q4[c] + (q4[c1] - q4[c]) * f; sh[w] = q4[4 + c] + (q4[4 + c1] - q4[4 + c]) * f;
      }
    };
    // The points of the paths from one height (NT x NP x NS): where they are, their densities and depths, and
    // for the later orders the light's loss to them; and each path's end (pathHit, pathEnd, end*).
    const NQ = NT * NP * NS, ptX = new Float64Array(NQ), ptY = new Float64Array(NQ), ptR = new Float64Array(NQ),
      ptH = new Float64Array(NQ), ptB = new Float64Array(NQ), ptRay = new Float64Array(NQ), ptM = new Float64Array(NQ),
      ptO0 = new Float64Array(NQ), ptO1 = new Float64Array(NQ), ptO2 = new Float64Array(NQ), ptV = new Float64Array(NQ),
      ptT = new Float64Array(NQ * NW), pathHit = new Uint8Array(n), pathEnd = new Float64Array(n), endO0 = new Float64Array(n),
      endO1 = new Float64Array(n), endO2 = new Float64Array(n), endT = new Float64Array(n * NW), hazeHere = new Float64Array(HZ_N * n), LdS = new Float64Array(n * 4);
    const L2 = new Float64Array(NW), ds = [0, 0, 0];
    const U = new Float64Array(NW);                // the same, from above only, times the cosine
    const XH = new Float64Array(NW), XV = new Float64Array(NW);   // the same, times the direction (the lean)
    // The same, times the direction twice (the second moments: the sun's side, up, and the two together).
    const QH = new Float64Array(NW), QV = new Float64Array(NW), QC = new Float64Array(NW);
    // The order being scattered on at height h and sun cosine mus, read as the
    // shader reads the table: bilinear, clamped, between columns over msFall. Into here, by wavelength.
    const here = new Float64Array(NW);
    let src = null;
    const readPrev = (h, mus) => {
      const x = msColumn(mus);
      const y = Math.sqrt(Math.min(1, Math.max(0, h / (RT - RG)))) * (NH - 1);
      const i0 = Math.min(Math.floor(x), NMU - 2), j0 = Math.min(Math.floor(y), NH - 2), fx = x - i0, fy = y - j0;
      const k00 = (j0 * NMU + i0) * NW, k01 = k00 + NW, k10 = k00 + NMU * NW, k11 = k10 + NW;
      const fall = msFall(msMu(x)), f0 = (1 - fx) * fall / msFallAt[i0], f1 = fx * fall / msFallAt[i0 + 1];
      const w00 = f0 * (1 - fy), w01 = f1 * (1 - fy), w10 = f0 * fy, w11 = f1 * fy;
      for (let w = 0; w < NW; w++) here[w] = src[k00 + w] * w00 + src[k01 + w] * w01 + src[k10 + w] * w10 + src[k11 + w] * w11;
    };
    for (let pass = 0; pass < 3; pass++) {
      const O = ord[pass];
      if (pass > 0) {
        // The order before, to be scattered on: its light, and its own spread over its mean.
        const P = ord[pass - 1];
        src = P.L;
        for (let cell = 0; cell < NC; cell++) SHAPE_W.forEach((w, c) => {
          const k = cell * NW + w, l = P.L[k];
          shapeSrc[cell * 12 + c] = l > 0 ? P.SH[k] / l : 0; shapeSrc[cell * 12 + 4 + c] = l > 0 ? P.SV[k] / l : 0;
          shapeSrc[cell * 12 + 8 + c] = l > 0 ? P.SC[k] / l : 0;
          for (let v = 0; v < HZ_N; v++) hazeSrc[(cell * HZ_N + v) * 4 + c] = l > 0 ? P.HZ[(cell * HZ_N + v) * 4 + c] / l : 1;
        });
      }
      for (let j = 0; j < NH; j++) {
        const r = RG + Math.min(Math.max((RT - RG) * (j / (NH - 1)) ** 2, 0.01), RT - RG - 0.01);
        // The paths from this height do not depend on the sun: their points, the densities and the depths to
        // them, and for the later orders the light's loss to them, are made once a height for all the columns.
        const nb = pass > 0 ? 2 : 1;
        // The weights of the gathering's directions in what the aerosol at this height scatters towards each view.
        const lowShare = boundaryLayer(r - RG) / mieDensity(r - RG);
        for (let k = 0; k < HZ_N * n; k++) hazeHere[k] = lowShare * hazeLow[k] + (1 - lowShare) * hazeUp[k];
        for (let a = 0, q = 0; a < NT; a++) {
          const dy = band(a + 0.5), st = Math.sqrt(1 - dy * dy);
          for (let b = 0; b < NP; b += nb, q++) {
            const phi = Math.PI * (b + 0.5 * nb) / NP, dx = st * Math.cos(phi), dz = st * Math.sin(phi);
            const bq = r * dy, dg = bq * bq - (r * r - RG * RG);
            const hit = dy < 0 && dg >= 0;
            const tmax = hit ? -bq - Math.sqrt(dg) : -bq + Math.sqrt(bq * bq - (r * r - RT * RT));
            pathHit[q] = hit ? 1 : 0; pathEnd[q] = tmax;
            let o0 = 0, o1 = 0, o2 = 0, last = 0;
            for (let s = 0; s < NS; s++) {
              const f = (s + 1) / NS, t1 = tmax * f * f, dt = t1 - last, t = last + 0.5 * dt;
              last = t1;
              const px = dx * t, py = r + dy * t, pz = dz * t, rr = Math.hypot(px, py, pz);
              const h = Math.max(0, rr - RG);
              const dB = boundaryLayer(h) * dt, dR = Math.exp(-h / HR) * dt, dM = dB + mieUp(h) * dt;
              const dO = Math.max(0, 1 - Math.abs(h - 25) / 15) * dt;
              o0 += 0.5 * dR; o1 += 0.5 * dM; o2 += 0.5 * dO;
              const k = q * NS + s;
              ptX[k] = px; ptY[k] = py; ptR[k] = rr; ptH[k] = h; ptB[k] = dB; ptRay[k] = dR; ptM[k] = dM;
              ptO0[k] = o0; ptO1[k] = o1; ptO2[k] = o2; ptV[k] = (px * dx + py * dy + pz * dz) / rr;
              if (pass > 0) for (let w = 0; w < NW; w++) ptT[k * NW + w] = Math.exp(-(BR[w] * o0 + bMew[w] * o1 + BO[w] * o2));
              o0 += 0.5 * dR; o1 += 0.5 * dM; o2 += 0.5 * dO;
            }
            endO0[q] = o0; endO1[q] = o1; endO2[q] = o2;
            if (pass > 0) for (let w = 0; w < NW; w++) endT[q * NW + w] = Math.exp(-(BR[w] * o0 + bMew[w] * o1 + BO[w] * o2));
          }
        }
        for (let i = 0; i < NMU; i++) {
          const mus = msMu(i), sx = Math.sqrt(1 - mus * mus);
          L2.fill(0); U.fill(0); XH.fill(0); XV.fill(0); QH.fill(0); QV.fill(0); QC.fill(0); Ld.fill(0);
          for (let a = 0, q = 0; a < NT; a++) {
            // The later gatherings take every other azimuth, each for two: their light is spread wider.
            const dy = band(a + 0.5), st = Math.sqrt(1 - dy * dy), wa = (band(a + 1) - band(a)) * NT / 2 * nb;
            const up = Math.max(dy, 0);
            for (let b = 0; b < NP; b += nb, q++) {       // half the sphere; the rest mirrors it
              const phi = Math.PI * (b + 0.5 * nb) / NP, dx = st * Math.cos(phi);
              // The sun's light scattered once towards the point, with the
              // phase functions of the air and the aerosol: in twilight it
              // comes from the lit air towards the sun, scattered forwards.
              const cg = dx * sx + dy * mus, kp = ((i * NT + a) * NP + b) * 3;
              const pR = cellPhase[kp], pM = cellPhase[kp + 1], pU = cellPhase[kp + 2];
              const hit = pathHit[q] === 1, tmax = pathEnd[q];
              for (let s = 0; s < NS; s++) {
                const k = q * NS + s, rr = ptR[k], h = ptH[k], cs = (ptX[k] * sx + ptY[k] * mus) / rr;
                const dB = ptB[k], dR = ptRay[k], dM = ptM[k];
                const lit = pass === 0 && sunDepth(rr, cs, ds);
                if (pass > 0) {
                  // The order before is scattered on towards the point by each phase function, not evenly.
                  const cv = ptV[k], ss = Math.sqrt(Math.max(1 - cs * cs, 1e-12));
                  readPrev(h, cs);
                  readShape(h, cs, (cg - cs * cv) / ss, cv);
                }
                for (let w = 0; w < NW; w++) {
                  let v = 0;
                  if (pass === 0) {
                    if (lit) v = wa * Math.exp(-(BR[w] * (ptO0[k] + ds[0]) + bMew[w] * (ptO1[k] + ds[1]) + BO[w] * (ptO2[k] + ds[2])))
                              * (BR[w] * dR * pR + bMw[w] * (dB * pM + (dM - dB) * pU));
                  } else {
                    v = wa * ptT[k * NW + w] * here[w] * (BR[w] * dR * (1 + sh[w]) + bMw[w] * dM * hz[w]);
                  }
                  if (v > 0) {
                    L2[w] += v;
                    Ld[(a * NP + b) * NW + w] += v / wa;
                    U[w] += v * up;
                    XH[w] += v * dx;
                    XV[w] += v * dy;
                    QH[w] += v * dx * dx;
                    QV[w] += v * dy * dy;
                    QC[w] += v * dx * dy;
                  }
                }
              }
              if (hit) {
                // The ground's light: the sun's (pass 0), or the order before's light from above on it (over 4
                // pi), read between its columns over msFall; Lambert, ALBEDO.
                const c = (dx * tmax * sx + (r + dy * tmax) * mus) / RG;
                let ok = pass > 0 || (c > 0 && sunDepth(RG, c, ds));
                const x = msColumn(c), i0 = Math.min(Math.floor(x), NMU - 2), fx = x - i0;
                const fall = msFall(msMu(x)), f0 = (1 - fx) * fall / msFallAt[i0], f1 = fx * fall / msFallAt[i0 + 1];
                if (ok) for (let w = 0; w < NW; w++) {
                  const v = pass === 0
                    ? wa * Math.exp(-(BR[w] * (endO0[q] + ds[0]) + bMew[w] * (endO1[q] + ds[1]) + BO[w] * (endO2[q] + ds[2]))) * c * ALBEDO / Math.PI
                    : wa * endT[q * NW + w] * 4 * ALBEDO * (ord[pass - 1].U[i0 * NW + w] * f0 + ord[pass - 1].U[(i0 + 1) * NW + w] * f1);
                  L2[w] += v;
                  Ld[(a * NP + b) * NW + w] += v / wa;
                  XH[w] += v * dx;
                  XV[w] += v * dy;
                  QH[w] += v * dx * dx;
                  QV[w] += v * dy * dy;
                  QC[w] += v * dx * dy;
                }
              }
              if (pass > 0) for (let w = 0; w < NW; w++) Ld[(a * NP + b + 1) * NW + w] = Ld[(a * NP + b) * NW + w];
            }
          }
          const cell = j * NMU + i;
          {
            // What the aerosol at this height scatters of it towards each view.
            for (let d = 0; d < n; d++) for (let c = 0; c < 4; c++) LdS[d * 4 + c] = Ld[d * NW + SHAPE_W[c]];
            for (let v = 0; v < HZ_N; v++) {
              let h0 = 0, h1 = 0, h2 = 0, h3 = 0;
              for (let d = 0, kw = v * n; d < n; d++, kw++) {
                const wgt = hazeHere[kw];
                if (wgt > 0) { const kd = d * 4; h0 += wgt * LdS[kd]; h1 += wgt * LdS[kd + 1]; h2 += wgt * LdS[kd + 2]; h3 += wgt * LdS[kd + 3]; }
              }
              const kv = (cell * HZ_N + v) * 4;
              O.HZ[kv] += h0; O.HZ[kv + 1] += h1; O.HZ[kv + 2] += h2; O.HZ[kv + 3] += h3;
            }
          }
          for (let w = 0; w < NW; w++) {
            const k = cell * NW + w;
            O.L[k] = L2[w] / n; O.U[k] = U[w] / n; O.XH[k] = XH[w] / n; O.XV[k] = XV[w] / n;
            O.SH[k] = (QH[w] - L2[w] / 3) / n; O.SV[k] = (QV[w] - L2[w] / 3) / n; O.SC[k] = QC[w] / n;
          }
          yield;
        }
      }
    }
    // The three orders, and the rest as a series of the third's ratio over the second's.
    const all = new Float64Array(NC * NW), upAll = new Float64Array(NC * NW), leanH = new Float64Array(NC * NW), leanV = new Float64Array(NC * NW);
    const shapeH = new Float64Array(NC * NW), shapeV = new Float64Array(NC * NW), shapeC = new Float64Array(NC * NW);
    const tail = new Float64Array(NC * NW), hazeAll = new Float64Array(NC * HZ_N * 4);
    const [o1, o2, o3] = ord;
    // The series' ratio at each height and wavelength: the third order's over the second's under a high sun (the
    // sun's cosine 0.5 to 1). Far along the orders the ratio depends less on the source (it tends to the largest
    // eigenvalue of scattering in this air): in the reference the fourth order over the third near the sea with
    // the sun on the horizon is 0.42 in the blue, as under a high sun, where the third over the second is 0.47.
    // Deeper in twilight the later orders grow (the page's fourth over third near the sea 0.45 to 0.47 in the blue
    // at 8 to 12 degrees down) and the tail falls 3 to 6 % short there; the views at 8 and 10 down are at or above
    // the reference all the same (docs/design.md).
    // The third over the second at the point itself took the tail 1.2 to 1.6 times too bright there.
    const ratio = new Float64Array(NH * NW);
    for (let j = 0; j < NH; j++) for (let w = 0; w < NW; w++) {
      let a = 0, b = 0;
      for (let i = 0; i < NMU; i++) if (msMu(i) >= 0.5) { a += o3.L[(j * NMU + i) * NW + w]; b += o2.L[(j * NMU + i) * NW + w]; }
      ratio[j * NW + w] = b > 0 ? Math.min(a / b, MS_RATIO_MAX) : 0;
    }
    for (let k = 0; k < NC * NW; k++) {
      const t = tail[k] = 1 / (1 - ratio[Math.floor(k / (NMU * NW)) * NW + k % NW]);
      all[k] = o1.L[k] + o2.L[k] + o3.L[k] * t;
      upAll[k] = o1.U[k] + o2.U[k] + o3.U[k] * t;
      leanH[k] = o1.XH[k] + o2.XH[k] + o3.XH[k] * t;
      leanV[k] = o1.XV[k] + o2.XV[k] + o3.XV[k] * t;
      shapeH[k] = o1.SH[k] + o2.SH[k] + o3.SH[k] * t;
      shapeV[k] = o1.SV[k] + o2.SV[k] + o3.SV[k] * t;
      shapeC[k] = o1.SC[k] + o2.SC[k] + o3.SC[k] * t;
    }
    for (let cell = 0; cell < NC; cell++) for (let v = 0; v < HZ_N; v++) SHAPE_W.forEach((w, c) => {
      const kv = (cell * HZ_N + v) * 4 + c;
      hazeAll[kv] = o1.HZ[kv] + o2.HZ[kv] + o3.HZ[kv] * tail[cell * NW + w];
    });
    upData.set(upAll);
    // The clouds' table: by day the mean light; from 6 degrees down to -3
    // the light from above, in its own colour, as bright as the mean light.
    // By day the mean light stands for what lights a cloud besides the sun:
    // the sky, and the sunlit cloud and sea around it. Once the sun is down
    // only the sky is left. The colour was taken relative to the mean light
    // at a high sun, which kept that day's share of warm light into the
    // twilight: a deck under the blue sky after sunset came out grey-brown,
    // where photographs show it blue-grey.
    // The cirrus's table (ciSky): by day the mean light; as the sun goes
    // under the sheet's horizon (CI_SKY, the cosine of its height there),
    // the light that enters the sheet through its two faces, as bright as
    // the same light from all round would be: the light from above and from
    // below on a level surface (upAll, and upAll less the lean up), over
    // 2 pi. In twilight most of the mean light at the cirrus's height comes
    // from the glow on its own horizon, which reaches a sheet edgewise, over
    // tens of km of its ice, and is spent on the way. Lit by the mean light,
    // the cirrus in the Earth's shadow stood pale against the glow behind it
    // and lavender overhead (the glow's red with the sky's blue), where
    // photographs show it dark against the glow and blue-grey overhead.
    const lum = (a, k) => { let y = 0; for (let w = 0; w < NW; w++) y += WY[w] * a[k + w]; return y; };
    const c = new Float64Array(NW);
    for (let j = 0; j < NH; j++) {
      for (let i = 0; i < NMU; i++) {
        const mus = msMu(i), k = (j * NMU + i) * NW, fall = msFallAt[i];
        const cw = Math.min(1, Math.max(0, (0.1 - mus) / 0.15));
        const ci = Math.min(1, Math.max(0, (CI_SKY[0] - mus) / (CI_SKY[0] - CI_SKY[1])));
        for (let w = 0; w < NW; w++) c[w] = upAll[k + w];
        const y = lum(c, 0), scale = y > 0 ? lum(all, k) / y : 0;
        for (let w = 0; w < NW; w++) {
          msData[msIndex(j, i, w)] = all[k + w] / fall;
          msData[cloudIndex(j, i, w)] = (all[k + w] + cw * (c[w] * scale - all[k + w])) / fall;
          msData[leanIndex(0, j, i, w)] = leanH[k + w] / fall;
          msData[leanIndex(1, j, i, w)] = leanV[k + w] / fall;
          msData[ciSkyIndex(j, i, w)] = (all[k + w] + ci * (4 * upAll[k + w] - 2 * leanV[k + w] - all[k + w])) / fall;
        }
        for (let v = 0; v < HZ_N; v++) SHAPE_W.forEach((w, c) => {
          const kv = ((j * NMU + i) * HZ_N + v) * 4 + c;
          hazeData[hazeIndex(v % HZ_NA, Math.floor(v / HZ_NA), j, i, c)] = all[k + w] > 0 ? hazeAll[kv] / all[k + w] : 1;
        });
        SHAPE_W.forEach((w, c) => {
          const a = all[k + w];
          msData[shapeIndex(0, j, i, c)] = a > 0 ? shapeH[k + w] / a : 0;
          msData[shapeIndex(1, j, i, c)] = a > 0 ? shapeV[k + w] / a : 0;
          msData[shapeIndex(2, j, i, c)] = a > 0 ? shapeC[k + w] / a : 0;
        });
      }
    }
  }
  // Axes: x west, y up, z south. The view starts towards the south-west.
  // The low layer's record within its bounds (setLow; LOW_RANGE: the least and the most of each field). The shell
  // of the low clouds ends at CT = 5 km in fs, and what stands higher is cut off flat: so a lifted base takes from
  // the depth (the highest heap's dome and its heads, 1.8 km times the depth and 0.28 km over a base 0.3 km above
  // the level), and it has no towers (2.1 to 3.7 km over the base, whose height is not a field yet).
  const LOW_RANGE = { base: [0, 2.25], depth: [0.4, 1.5], form: [-1, 1], smooth: [0, 1], towers: [0, 1] };
  const LOW_TOP = 5 - 0.6 - 0.3 - 0.28 - 0.02, LOW_TOWER_BASE = 0.1;
  const setLow = low => {
    for (const k in LOW_RANGE) if (k in low) state.low[k] = Math.min(LOW_RANGE[k][1], Math.max(LOW_RANGE[k][0], low[k]));
    state.low.depth = Math.min(state.low.depth, (LOW_TOP - state.low.base) / 1.8);
    if (state.low.base > LOW_TOWER_BASE) state.low.towers = 0;
  };
  // The record as fs takes it (uLow), and as a key for what is built from the layer (the map of the tops, the
  // depth maps, the look of the frame).
  const lowUniform = () => [state.low.base, state.low.depth, state.low.form, state.low.smooth];
  const lowKey = () => [...lowUniform(), state.low.towers].join();
  // The middle layer's record within its bounds (setMid), as the low layer's. Its base is at least the low shell's
  // top (CT in fs), so that the two never share a place.
  const MID_RANGE = { form: [0, 1], base: [5, 9], depth: [0.1, 2.5], rolls: [0, 1] };
  const setMid = mid => {
    for (const k in MID_RANGE) if (k in mid) state.midLayer[k] = Math.min(MID_RANGE[k][1], Math.max(MID_RANGE[k][0], mid[k]));
  };
  // The record as fs takes it (uMid, with the amount), and as a key for what is built from the layer.
  // (A depth not given goes with the form: a sheet's 1.2 km, the cells' 0.4.)
  const midUniform = () => [state.mid, state.midLayer.form, state.midLayer.base, state.midLayer.depth ?? 1.2 - 0.8 * state.midLayer.form];
  const midKey = () => [...midUniform(), state.midLayer.rolls].join();
  const state = {
    time: 15, day: 80, moonAge: 13, haze: 1, yaw: 45 * RAD, pitch: -8 * RAD,
    elev: 0, sun: [0, 1, 0], sunOn: 1, moon: [0, 1, 0], moonI: 0, sky: new Float32Array(9),
    alt: CRUISE, cloud: 0.5, wind: 6, light: [0, 1, 0], lightI: 1, lightShare: 1,
    // Flight: speed in km/h, heading like yaw, and the way made (km, wrapped to the weather map).
    // The aircraft's climb (the nose up) and bank (the right wing down), radians (see fly);
    // climbed: the height the flight itself has climbed (km, a running sum), which
    // tells the picture a climb from a jump of the altitude.
    speed: 900, heading: 0, climb: 0, bank: 0, drift: [0, 0], place: [0, 0], climbed: 0, cirrus: 0.4,
    // (With ?land=1: the turn of the page's axes by the way flown from the start, and the turn the sky was last
    // placed by for the tables, and the lights as placed then: see landStep, landSky, placed.)
    placed: null,
    landTurn: new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]), landSkyTurn: new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]),
    // The low layer's record, beside its amount (cloud): what cloudLayer in fs makes a layer of (uLow, uLowTowers).
    // base: km added to the level of the bases; depth: a factor on the depth; form: a bias on the amount that turns
    // heaps into a sheet (-1: heaps at every amount, 1: a sheet); smooth: how even a sheet is; towers: the share of
    // the towers that grow. These values are the page's: with them the picture is as it was before the record.
    low: { base: 0, depth: 1, form: 0, smooth: 0, towers: 1 },
    // The middle clouds: their amount (the panel's slider; 0: none, and nothing of them is built until it is raised),
    // and the layer's record beside it, what midDensity in fs makes the layer of (uMid, uMidRolls). form: 0 a sheet
    // (altostratus) to 1 cells (altocumulus); base, km; depth, km (null: by the form, see midUniform); rolls: how
    // many of the map's regions stand in rolls (0 none, 0.5 about half, 1 all; see MID_ROLL_IN in fs).
    mid: 0, midLayer: { form: 1, base: 5.2, depth: null, rolls: 0.5 },
    // Days the sun has moved on beyond state.day while the time ran (see
    // tick): playing past midnight then turns the sky on smoothly. 0 once the
    // date or the time is set.
    dayShift: 0,
    // The place, in degrees (north and east), and the clock the date and the
    // time are read on: 'solar' (local solar time; the longitude does not
    // matter) or 'utc' (see celestial).
    lat: 35, lon: 135, clock: 'solar',
  };
  let builtHaze = null;

  // Local direction of a point at declination dec and hour angle H, seen
  // from latitude lat (radians).
  const onSky = (dec, H, lat) => [
    Math.cos(dec) * Math.sin(H),
    Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H),
    Math.sin(lat) * Math.cos(dec) * Math.cos(H) - Math.cos(lat) * Math.sin(dec)];
  // Right ascension and declination of a point at ecliptic longitude lon
  // and latitude lat (0 at first: on the ecliptic).
  const fromEcliptic = (lon, lat = 0) => [
    Math.atan2(Math.cos(OBLIQUITY) * Math.sin(lon) - Math.tan(lat) * Math.sin(OBLIQUITY), Math.cos(lon)),
    Math.asin(Math.sin(lat) * Math.cos(OBLIQUITY) + Math.cos(lat) * Math.sin(OBLIQUITY) * Math.sin(lon))];
  // The sun's ecliptic longitude and the local sidereal time (radians) at a
  // moment in UTC: day (of the year, from 1) and hours, at longitude lonDeg.
  // The low-precision formulas of the Astronomical Almanac (section C, "Sun":
  // good to 0.01 degree; the sidereal time from Greenwich mean sidereal time),
  // n days from J2000.0. 69 s between TT and UTC are left out.
  const j2000Days = (year, day, hours) => (Date.UTC(year, 0, day) - Date.UTC(2000, 0, 1, 12)) / 864e5 + hours / 24;
  function sunAndSidereal(year, day, hours, lonDeg) {
    const n = j2000Days(year, day, hours);
    const g = (357.528 + 0.9856003 * n) * RAD;            // mean anomaly
    const L = 280.460 + 0.9856474 * n;                    // mean longitude, degrees
    const sunLon = (L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD;
    const sidereal = (280.46061837 + 360.98564736629 * n + lonDeg) * RAD;
    return [sunLon, sidereal];
  }
  // The local apparent solar time (hours, 0 to 24) at that moment and place.
  function solarHours(year, day, hours, lonDeg) {
    const [sunLon, sidereal] = sunAndSidereal(year, day, hours, lonDeg);
    const H = sidereal - fromEcliptic(sunLon)[0];
    return ((H / (15 * RAD) + 12) % 24 + 24) % 24;
  }
  // The same moment on the other clock: the year, the day of the year and
  // the hours on clock to ('utc' or 'solar') of the moment that is day and
  // hours of year on the other one, at longitude lonDeg. To UTC: the mean
  // time, then the equation of time, twice over; to solar time: the
  // apparent solar time of that moment. Hours past the day's ends move the
  // day, and past the year's ends the year (with its own count of days).
  const wrap12 = h => h - 24 * Math.round(h / 24);
  function onClock(to, year, day, hours, lonDeg) {
    let h;
    if (to === 'utc') {
      h = hours - lonDeg / 15;
      for (let i = 0; i < 2; i++) h += wrap12(hours - solarHours(year, day, h, lonDeg));
    } else {
      const mean = hours + lonDeg / 15;
      h = mean + wrap12(solarHours(year, day, hours, lonDeg) - mean);
    }
    // (A hair before midnight is midnight: the round trip lands there.)
    const k = Math.floor(h / 24 + 1e-9), at = new Date(Date.UTC(year, 0, day + k)), y = at.getUTCFullYear();
    return [y, Math.round((at - Date.UTC(y, 0, 1)) / 864e5) + 1, Math.max(0, h - 24 * k)];
  }
  // The moon's geocentric place at T Julian centuries (of TT) from J2000.0:
  // ecliptic longitude and latitude (radians, of the mean equinox of the
  // date) and distance (km). The largest terms of the series in Meeus,
  // "Astronomical Algorithms" (2nd ed., 1998), chapter 47, abridged there
  // from the ELP-2000/82 lunar theory (Chapront-Touze and Chapront, 1983;
  // see THIRD_PARTY_NOTICES.md): the first 32 of the 60 rows of its table of
  // longitude and distance, 29 of the 60 of latitude, and its additive
  // terms, typed in; within 0.01 degree of JPL Horizons
  // (tools/test/moon.test.mjs). Each row: the
  // multiples of D (the moon's elongation), M (the sun's anomaly), M' (the
  // moon's anomaly) and F (its argument of latitude), then longitude (1e-6
  // degree) and distance (m).
  const MOON_LR = [
    [0, 0, 1, 0, 6288774, -20905355], [2, 0, -1, 0, 1274027, -3699111], [2, 0, 0, 0, 658314, -2955968],
    [0, 0, 2, 0, 213618, -569925], [0, 1, 0, 0, -185116, 48888], [0, 0, 0, 2, -114332, -3149],
    [2, 0, -2, 0, 58793, 246158], [2, -1, -1, 0, 57066, -152138], [2, 0, 1, 0, 53322, -170733],
    [2, -1, 0, 0, 45758, -204586], [0, 1, -1, 0, -40923, -129620], [1, 0, 0, 0, -34720, 108743],
    [0, 1, 1, 0, -30383, 104755], [2, 0, 0, -2, 15327, 10321], [0, 0, 1, 2, -12528, 0],
    [0, 0, 1, -2, 10980, 79661], [4, 0, -1, 0, 10675, -34782], [0, 0, 3, 0, 10034, -23210],
    [4, 0, -2, 0, 8548, -21636], [2, 1, -1, 0, -7888, 24208], [2, 1, 0, 0, -6766, 30824],
    [1, 0, -1, 0, -5163, -8379], [1, 1, 0, 0, 4987, -16675], [2, -1, 1, 0, 4036, -12831],
    [2, 0, 2, 0, 3994, -10445], [4, 0, 0, 0, 3861, -11650], [2, 0, -3, 0, 3665, 14403],
    [0, 1, -2, 0, -2689, -7003], [2, 0, -1, 2, -2602, 0], [2, -1, -2, 0, 2390, 10056],
    [1, 0, 1, 0, -2348, 6322], [2, -2, 0, 0, 2236, -9884],
  ];
  // Latitude: the multiples, then 1e-6 degree.
  const MOON_B = [
    [0, 0, 0, 1, 5128122], [0, 0, 1, 1, 280602], [0, 0, 1, -1, 277693], [2, 0, 0, -1, 173237],
    [2, 0, -1, 1, 55413], [2, 0, -1, -1, 46271], [2, 0, 0, 1, 32573], [0, 0, 2, 1, 17198],
    [2, 0, 1, -1, 9266], [0, 0, 2, -1, 8822], [2, -1, 0, -1, 8216], [2, 0, -2, -1, 4324],
    [2, 0, 1, 1, 4200], [2, 1, 0, -1, -3359], [2, -1, -1, 1, 2463], [2, -1, 0, 1, 2211],
    [2, -1, -1, -1, 2065], [0, 1, -1, -1, -1870], [4, 0, -1, -1, 1828], [0, 1, 0, 1, -1794],
    [0, 0, 0, 3, -1749], [0, 1, -1, 1, -1565], [1, 0, 0, 1, -1491], [0, 1, 1, 1, -1475],
    [0, 1, 1, -1, -1410], [0, 1, 0, -1, -1344], [1, 0, 0, -1, -1335], [0, 0, 3, 1, 1107],
    [4, 0, 0, -1, 1021],
  ];
  function moonPlace(T) {
    const deg = (a, b, c = 0, d = 0, e = 0) => (a + b * T + c * T * T + d * T ** 3 + e * T ** 4) * RAD;
    const Lp = deg(218.3164477, 481267.88123421, -0.0015786, 1 / 538841, -1 / 65194000);
    const D = deg(297.8501921, 445267.1114034, -0.0018819, 1 / 545868, -1 / 113065000);
    const M = deg(357.5291092, 35999.0502909, -0.0001536, 1 / 24490000);
    const Mp = deg(134.9633964, 477198.8675055, 0.0087414, 1 / 69699, -1 / 14712000);
    const F = deg(93.2720950, 483202.0175233, -0.0036539, -1 / 3526000, 1 / 863310000);
    const A1 = deg(119.75, 131.849), A2 = deg(53.09, 479264.290), A3 = deg(313.45, 481266.484);
    // The terms with the sun's anomaly shrink as the earth's orbit grows rounder.
    const E = 1 - 0.002516 * T - 0.0000074 * T * T;
    let l = 0, r = 0, b = 0;
    for (const [d, m, mp, f, sl, sr] of MOON_LR) {
      const x = d * D + m * M + mp * Mp + f * F, e = E ** Math.abs(m);
      l += sl * e * Math.sin(x);
      r += sr * e * Math.cos(x);
    }
    for (const [d, m, mp, f, sb] of MOON_B) b += sb * E ** Math.abs(m) * Math.sin(d * D + m * M + mp * Mp + f * F);
    // Venus, Jupiter and the earth's flattening.
    l += 3958 * Math.sin(A1) + 1962 * Math.sin(Lp - F) + 318 * Math.sin(A2);
    b += -2235 * Math.sin(Lp) + 382 * Math.sin(A3) + 175 * Math.sin(A1 - F) + 175 * Math.sin(A1 + F)
      + 127 * Math.sin(Lp - Mp) - 115 * Math.sin(Lp + Mp);
    return [Lp + l * 1e-6 * RAD, b * 1e-6 * RAD, 385000.56 + r / 1000];
  }
  // The moon on the UTC clock, at a moment in UTC (as sunAndSidereal) seen
  // from latitude lat (radians) at the local sidereal time: its geocentric
  // place (moonPlace; TT is UTC plus some 69 s, DELTA_T), its direction in
  // the local sky from the earth's surface, and its age, the days its
  // longitude has run ahead of the sun's (sunLon) at the mean month's pace
  // (LUNATION, days).
  // The parallax takes the earth as a sphere (EARTH_KM) and the eye at the
  // surface: from the eye's 13 km the moon moves 0.002 degree more.
  const DELTA_T = 69, EARTH_KM = 6378.14, LUNATION = 29.530588;
  function moonOnSky(year, day, hours, lat, sidereal, sunLon) {
    const T = (j2000Days(year, day, hours) + DELTA_T / 86400) / 36525;
    const [lon, eclLat, km] = moonPlace(T);
    const [ra, dec] = fromEcliptic(lon, eclLat);
    const g = onSky(dec, sidereal - ra, lat), d = km / EARTH_KM;
    const v = [g[0] * d, g[1] * d - 1, g[2] * d], len = Math.hypot(...v);
    const ahead = ((lon - sunLon) / (2 * Math.PI) % 1 + 1) % 1;
    // The angle between the sun and the moon seen from the earth's centre.
    const elong = Math.acos(Math.cos(eclLat) * Math.cos(lon - sunLon)) / RAD;
    return { dir: v.map(x => x / len), lon, lat: eclLat, km, age: ahead * LUNATION, elong };
  }
  // Where the sun, the moon and the stars are on state.day (and dayShift) at
  // state.time, seen from state.lat. On the solar clock (at first) the time
  // is local solar time, the sun due north or south at 12:00, and the sun
  // runs evenly along the ecliptic, at longitude 0 on day 80: the longitude
  // does not matter. On the UTC clock the date and the time are UTC (of
  // YEAR, the date slider's): the sun and the sidereal time come from the
  // moment (sunAndSidereal), and state.lon places the observer; the moon is
  // the moon of the moment, and state.moonAge is set from it.
  // How far the horizon of an eye at height alt (km) lies under the level,
  // in degrees: 0 on the ground, 3.4 at 11 km, 10.1 at 100, 19.8 at 400.
  const horizonDip = alt => Math.acos(RG / (RG + Math.max(alt, 0))) / RAD;
  // How far the eye's height alt has gone over to the geometry of a view
  // from orbit (see ORBIT_KM): 0 up to ORBIT_KM[0], 1 from ORBIT_KM[1].
  const orbitShare = alt => {
    const f = Math.min(1, Math.max(0, (alt - ORBIT_KM[0]) / (ORBIT_KM[1] - ORBIT_KM[0])));
    return f * f * (3 - 2 * f);
  };
  // The place on the weather at large wrapped to -BIG_KM / 2 to BIG_KM / 2,
  // and whether the weather at large thins a place in view (1) or leaves
  // every one whole (0).
  const bigWrap = x => x - BIG_KM * Math.floor(x / BIG_KM + 0.5);
  // ?land=1: where the eye is on the Earth, and the page's axes there (x
  // west, y up, z south) on the Earth's (x to 0 N 0 E, z to the north pole),
  // column by column, for uLandFrame in fs. The start is at lat and lon, the
  // page's -z north; the way flown since turns the page's axes round the
  // Earth's centre (state.landTurn, the start's axes to the eye's, column by
  // column in the start's), a step at a time along the way the step points
  // in the eye's own axes (landStep): a flight follows a great circle, over
  // the poles and across 180 degrees as anywhere, and the ground under the
  // eye moves as the eye does in the page. Flown far, the page's -z is no
  // longer north: the sun, the moon and the stars turn with the page's axes
  // (celestial, landSky), so that they stand where they stand over that
  // place at that moment, and the land's north stays the stars'. (The way
  // as a flat map of degrees, the probe's first mapping, slid the ground
  // sideways: 15 km flown north after 2000 km east at 60 N went 8 km east.)
  const landStep = (west, south) => {
    const d = Math.hypot(west, south);
    if (!d) return;
    // The step's turn in the eye's axes: up goes over to the step's way by
    // d / RG round the axis up x way (Rodrigues); W := W R, kept orthonormal.
    const c = Math.cos(d / RG), s = Math.sin(d / RG), x = west / d, z = south / d, u = 1 - c;
    const R = [c + z * z * u, -x * s, -x * z * u, x * s, c, z * s, -x * z * u, -z * s, c + x * x * u];
    const W = state.landTurn, M = new Float64Array(9);
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) M[3 * j + i] = W[i] * R[3 * j] + W[3 + i] * R[3 * j + 1] + W[6 + i] * R[3 * j + 2];
    const col = j => M.subarray(3 * j, 3 * j + 3), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const unit = a => { const l = Math.hypot(a[0], a[1], a[2]); a[0] /= l; a[1] /= l; a[2] /= l; };
    const a = col(0), b = col(1);
    unit(b);
    const ab = dot(a, b);
    for (let i = 0; i < 3; i++) a[i] -= ab * b[i];
    unit(a);
    M.set([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], 6);
    W.set(M);
  };
  // A direction in the start's axes (as celestial makes it) in the eye's.
  // In flight the sun, the moon, the stars and the lights' heights follow
  // the axes every frame (celestial); the tables made from them (the air's,
  // the sky's light on the clouds, the light's depth map, the meter's
  // weights) follow the sky as it was last placed (state.placed, see
  // placed), placed again once the axes have turned by LAND_SKY_STEP
  // radians (landSkyDue): 0.02 degrees, a third of a pixel at 1080 rows of
  // 60 degrees, every 2 km or so. And the air's table, the dearest, is then
  // made again a part a frame over LUT_SPREAD frames (see render), the
  // light's depth map a layer a frame. (Each table made again every frame
  // cost 5.4 ms a frame more on Direct3D 11, 16.2 against 10.8; made again
  // at once each 0.02 degrees, the frames that did took as long, some four
  // a second at 30 000 km/h, and the sun and the stars moved in steps of up
  // to 0.02 degrees.)
  const LAND_SKY_STEP = 0.02 * RAD;
  const landSkyDue = () => state.landTurn.some((w, i) => Math.abs(w - state.landSkyTurn[i]) > LAND_SKY_STEP);
  const landSky = v => {
    const W = state.landTurn;
    return [0, 1, 2].map(j => W[3 * j] * v[0] + W[3 * j + 1] * v[1] + W[3 * j + 2] * v[2]);
  };
  // f() with the sky as last placed in state (the lights and their
  // heights: PLACED), for the tables that follow it; without ?land=1 the
  // sky is always as placed.
  const PLACED = ['sun', 'elev', 'sunOn', 'moon', 'moonI', 'light', 'lightI', 'lightShare'];
  const placed = f => {
    if (!LAND_ON) return f();
    const now = {};
    for (const k of PLACED) [now[k], state[k]] = [state[k], state.placed[k]];
    try {
      return f();
    } finally {
      Object.assign(state, now);
    }
  };
  // The page's axes at the eye on the Earth's (column by column), and the
  // eye's latitude and longitude (radians).
  const landAxes = () => {
    const lat = state.lat * RAD, lon = state.lon * RAD, W = state.landTurn;
    const E = [Math.sin(lon), -Math.cos(lon), 0, Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat),
      Math.sin(lat) * Math.cos(lon), Math.sin(lat) * Math.sin(lon), -Math.cos(lat)];
    const F = new Float64Array(9);
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) F[3 * j + i] = E[i] * W[3 * j] + E[3 + i] * W[3 * j + 1] + E[6 + i] * W[3 * j + 2];
    return F;
  };
  const landPlace = () => {
    const F = landAxes();
    return [Math.asin(Math.min(1, Math.max(-1, F[5]))), Math.atan2(F[4], F[3])];
  };
  // The compass bearing (degrees, 0 north, 90 east) of a heading h (as
  // yaw, radians: 0 towards the page's south, 90 degrees its west) at the
  // place under the eye: flown far, the page's north is no longer north
  // there. (At a pole every way is south or north: 0.)
  const landBearing = h => {
    const F = landAxes(), s = Math.sin(h), c = Math.cos(h);
    const d = [0, 1, 2].map(i => F[i] * s + F[6 + i] * c), g = [F[3], F[4], F[5]];
    const east = [-g[1], g[0], 0], north = [-g[2] * g[0], -g[2] * g[1], g[0] * g[0] + g[1] * g[1]];
    const b = Math.atan2(d[0] * east[0] + d[1] * east[1], d[0] * north[0] + d[1] * north[1] + d[2] * north[2]) / RAD;
    return (b + 360) % 360;
  };
  // ?land=1: the window of 4 x 4 tiles of a level round x, y (the eye in
  // the level's tiles, x east from 180 W, y south from the north pole; cols
  // and rows: the level's), as [ix, iy, slot], and its corner (at: x0, y0):
  // a tile's slot is (ix mod 4) + 4 (iy mod 4), so that the window moves a
  // column or a row at a time and the others keep theirs (4 divides cols:
  // no clash across 180 degrees). A new window has the eye in its middle
  // tile's width (1.5 to 2.5 tiles from its edges); the window before
  // (was) is kept while the eye is 1.25 tiles or more from its edges, so
  // that an eye going back and forth over a tile's middle does not fetch
  // and put on the same tiles again (between 1.25 and 1.5 tiles the level
  // fades out towards the tiles past the window's edge, which are not
  // there: see landHas in fs). A tile leaving is 1.75 tiles from the eye or
  // more, past the level's fade (1 to 1.5 tiles): it is not drawn.
  const landWindow = (x, y, cols, rows, was) => {
    const keep = (e, a, n) => {
      const d = n ? e - a - n * Math.floor((e - a) / n + 0.5) : e - a;
      return d >= 1.25 && d <= 2.75;
    };
    let x0 = Math.floor(x - 1.5), y0 = Math.min(Math.max(Math.floor(y - 1.5), 0), rows - 4);
    if (was && keep(x, was[0], cols)) x0 = was[0];
    if (was && keep(y, was[1], 0)) y0 = was[1];
    const out = [];
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      const ix = ((x0 + i) % cols + cols) % cols, iy = y0 + j;
      out.push([ix, iy, (ix % 4) + 4 * (iy % 4)]);
    }
    out.at = [x0, y0];
    return out;
  };
  const landFrame = () => new Float32Array(landAxes());
  const bigOn = alt => {
    const r = Math.hypot(bigWrap(state.place[0]), bigWrap(state.place[1]));
    // (The low clouds' march reaches BIG_REACH km; from orbit as far as a ray meets their tops, less far than it
    // meets a top of 13 km: the middle and thin clouds follow the weather at large too.)
    const eye = Math.sqrt(alt * (2 * RG + alt));
    return r + Math.max(BIG_REACH, eye + Math.sqrt(13 * (2 * RG + 13))) > BIG_NEAR ? 1 : 0;
  };
  // A light's height e (degrees) as the clouds' hand-over from the sun to
  // the moon counts it (LIGHT_SWAP): up to ORBIT_KM[0] the height at the
  // eye, as tuned; from orbit, over the horizon of the farthest place in
  // view, the limb towards the light, horizonDip(alt) higher (19.8 degrees
  // from 400 km). From there the Earth below goes through its dusk across
  // the view, from under the eye at the eye's own height of the light to the
  // limb at that one, and the limb is what the light still lights last.
  // (The exposure's twilight, DUSK, still counts at the eye: counted so, it
  // darkened a view straight down at sunset by a stop and opened a view of
  // the limb towards the set sun by 2.7, its band burnt white, both further
  // from photographs from the station.)
  const farElev = (e, alt) => e + orbitShare(alt) * horizonDip(alt);
  // (With ?land=1 the sky is placed for the tables (state.placed) when what
  // makes it but the way flown has changed, or the axes have turned by
  // LAND_SKY_STEP since (flown: the flight's placing, see LUT_SPREAD).)
  let landBase = null;
  function celestial() {
    const lat = state.lat * RAD;
    // (With ?land=1, as seen from the place the way flown has reached: landSky.)
    const turn = v => LAND_ON ? landSky(v) : v;
    let lon, H, siderealTime, sunRA, sunDec;
    if (state.clock === 'utc') {
      [lon, siderealTime] = sunAndSidereal(YEAR, state.day, state.time, state.lon);
      [sunRA, sunDec] = fromEcliptic(lon);
      H = siderealTime - sunRA;
    } else {
      lon = (state.day + state.dayShift - 80) / 365.25 * 2 * Math.PI;   // the sun on the ecliptic; 0 in March
      [sunRA, sunDec] = fromEcliptic(lon);
      H = (state.time - 12) * 15 * RAD;                // hour angle of the sun
      siderealTime = H + sunRA;
    }
    state.sun = turn(onSky(sunDec, H, lat));
    state.elev = Math.asin(state.sun[1]) / RAD;
    // A light below the horizon still lights air in view: seen from the
    // ground, until it is some 18 degrees down. From a height, all in view
    // (the ground and the air up to its top) lies up to horizonDip(alt)
    // further round the planet towards the light, and there the light
    // stands that much higher: air at height z beyond the limb, at
    // horizonDip(alt) + horizonDip(z) from under the eye, is lit while
    // e + horizonDip(alt) > -2 horizonDip(z), the ground's rule for e at
    // every z. So the light's height is counted from the eye's horizon,
    // e + horizonDip(alt): on the ground the light's own height, from
    // 400 km 19.8 degrees more (with the sun 21 degrees down there, the
    // limb towards it is in daylight). It fades out between 18 and 21
    // degrees under that horizon, where nothing in view is lit by more
    // than the airglow, rather than stopping at once: no step shows. The
    // fade only saves work (the shader skips the light's march where
    // uSunI is 0), where its light cannot be seen. The same for the sun
    // and the moon. (state.alt moves in a climb: each fresh frame comes
    // here, a frame after the altitude moved.)
    const lit = e => { const f = Math.min(1, Math.max(0, (e + horizonDip(state.alt) + 21) / 3)); return f * f * (3 - 2 * f); };
    state.sunOn = lit(state.elev);
    // On the solar clock the moon runs ahead of the sun along the ecliptic
    // by its age (the slider's). On the UTC clock it is the moon of the
    // moment (moonOnSky), and its age is what the panel shows.
    let alpha;
    if (state.clock === 'utc') {
      const m = moonOnSky(YEAR, state.day, state.time, lat, siderealTime, lon);
      state.moon = turn(m.dir);
      state.moonAge = m.age;
      alpha = 180 - m.elong;
    } else {
      const elong = state.moonAge / 29.53 * 360;
      const [moonRA, moonDec] = fromEcliptic(lon + elong * RAD);
      state.moon = turn(onSky(moonDec, siderealTime - moonRA, lat));
      alpha = Math.abs(180 - elong);
    }
    // Moonlight: 2.5e-6 of sunlight at full moon, falling off steeply with the phase
    // angle alpha, 180 degrees less the moon's elongation (the phase law in
    // Krisciunas and Schaefer, 1991).
    const moonI = 2.5e-6 * 10 ** (-0.4 * (0.026 * alpha + 4e-9 * alpha ** 4));
    // It is there at every hour, by day too: the day's sky hides it.
    state.moonI = moonI * lit(Math.asin(state.moon[1]) / RAD);
    // One light for the clouds and the sea (one shadow map, one march
    // towards it): the sun, then the moon. Neither steps: the sun's share
    // fades out as it goes from LIGHT_SWAP[0] to LIGHT_SWAP[1] degrees, the
    // light turns to the moon there, and the moon's share comes in by
    // LIGHT_SWAP[2], and so do the shadows the clouds cast (uLightShare).
    // In between both are faint beside the light of the twilight's sky: the
    // sun lights only the farthest clouds towards it, and the moon's light
    // is weak beside the sky's (a full moon's 0.25 lux against some 10 to
    // 30 lux at -4.5 degrees).
    // (By the sun's height over the farthest place in view, farElev: from
    // orbit the clouds towards the sun are in its light long after it has
    // set under the eye, and the light turned to the moon with the sun 4.5
    // degrees down at the eye took the sun off the clouds along the limb.)
    const far = farElev(state.elev, state.alt), swap = far > LIGHT_SWAP[1];
    const share = swap ? (far - LIGHT_SWAP[1]) / (LIGHT_SWAP[0] - LIGHT_SWAP[1])
                       : (LIGHT_SWAP[1] - far) / (LIGHT_SWAP[1] - LIGHT_SWAP[2]);
    const f = Math.min(1, Math.max(0, share));
    state.light = swap ? state.sun : state.moon;
    state.lightShare = f * f * (3 - 2 * f);
    state.lightI = state.lightShare * (swap ? 1 : state.moonI);
    // Equatorial (J2000) to local axes, column-major: where the three
    // equatorial axes point now.
    state.sky.set(turn(onSky(0, siderealTime, lat)), 0);
    state.sky.set(turn(onSky(0, siderealTime - Math.PI / 2, lat)), 3);
    state.sky.set(turn([0, Math.sin(lat), -Math.cos(lat)]), 6);
    const base = LAND_ON && [state.clock, YEAR, state.day, state.time, state.dayShift, state.moonAge, state.lat, state.lon, state.alt].join();
    if (LAND_ON && (base !== landBase || landSkyDue())) {
      state.placed = Object.fromEntries(PLACED.map(k => [k, state[k]]));
      state.placed.flown = base === landBase;
      state.landSkyTurn.set(state.landTurn);
      landBase = base;
    }
  }

  // The star catalogue as a texture: a GRID x GRID map of the sphere, with
  // up to SLOTS stars per cell. A star is also entered in the neighbouring
  // cells its disc can reach, so the shader reads one cell per pixel.
  const GRID = 128, SLOTS = 8, LN_FLUX_MAX = Math.log(400);
  const starData = new Float32Array(GRID * SLOTS * GRID * 4).fill(-1);
  const starCell = v => {
    const n = Math.abs(v[0]) + Math.abs(v[1]) + Math.abs(v[2]), px = v[0] / n, py = v[1] / n;
    const ux = v[2] >= 0 ? px : (1 - Math.abs(py)) * (px >= 0 ? 1 : -1);
    const uy = v[2] >= 0 ? py : (1 - Math.abs(px)) * (py >= 0 ? 1 : -1);
    const q = u => Math.min(GRID - 1, Math.max(0, Math.floor((u * 0.5 + 0.5) * GRID)));
    return q(uy) * GRID + q(ux);
  };
  function* buildStars() {
    const bin = atob(document.getElementById('stars').textContent.trim());
    const fill = new Uint8Array(GRID * GRID);
    const u16 = i => bin.charCodeAt(i) | bin.charCodeAt(i + 1) << 8;
    for (let i = 0; i + 6 <= bin.length; i += 6) {
      const ra = u16(i) / 65536 * 2 * Math.PI, dec = (u16(i + 2) / 65535 * 180 - 90) * RAD;
      const mag = bin.charCodeAt(i + 4) / 255 * 8 - 1.5, bv = bin.charCodeAt(i + 5) / 255 * 2.5 - 0.5;
      const v = [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
      // Brightness as drawn: a compressed scale (a "look"), 1 at magnitude 6.5.
      const lf = Math.min(0.999, Math.max(0, 0.4 * 0.7 * (6.5 - mag) * Math.LN10 / LN_FLUX_MAX));
      // Colour: temperature from B-V (Ballesteros), then the slope of the
      // spectrum relative to the sun's.
      const T = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62)), x = 26160 / T;
      const tilt = Math.min(4, Math.max(-4, x / (1 - Math.exp(-x)) - 4.56));
      const texel = [v[0], v[1], v[2], Math.round((tilt + 4) / 8 * 63) + lf];
      // Two tangents, and the cells within reach of the star's disc.
      const a = Math.abs(v[2]) < 0.9 ? [-v[1], v[0], 0] : [0, -v[2], v[1]], al = Math.hypot(...a);
      const t1 = a.map(c => c / al);
      const t2 = [v[1] * t1[2] - v[2] * t1[1], v[2] * t1[0] - v[0] * t1[2], v[0] * t1[1] - v[1] * t1[0]];
      const ln = lf * LN_FLUX_MAX;
      // The disc reaches 3 radii; the spikes of a bright star reach further
      // (the shader's falloff, down to the level of the sky), up to 16 pixels.
      const reach = ln > 2.5 ? Math.min(16, 3 * Math.log(0.5 * Math.exp(ln)) + 2) * 3.5e-3
        : 3 * (0.7 + 0.04 * ln) * 2.5e-3;
      const cells = new Set([starCell(v)]);
      for (let ring = 1; ring * 0.012 < reach + 0.012; ring++) {
        const r = Math.min(ring * 0.012, reach);          // rings closer than a cell is wide
        for (let k = 0; k < 12; k++) {
          const c = Math.cos(k * Math.PI / 6) * r, sn = Math.sin(k * Math.PI / 6) * r;
          cells.add(starCell(v.map((q, j) => q + c * t1[j] + sn * t2[j])));
        }
      }
      for (const cell of cells) {
        if (fill[cell] < SLOTS) {                 // brightest first; a full cell drops the faintest
          starData.set(texel, ((cell - cell % GRID) * SLOTS + (cell % GRID) * SLOTS + fill[cell]++) * 4);
        }
      }
      if (i % 600 === 594) yield;               // every 100 stars
    }
  }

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
  const lowCover = () => smooth01((state.cloud - 0.4) / 0.6);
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
  const lowDeck = () => smooth01((state.cloud + state.low.form - 0.5) / 0.4);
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
  // (picture: the picture's place on the line and its share, or null.)
  function balanceFor(est, day, picture = null) {
    const [, , base, depth] = midUniform();
    const midOver = midSheet() * smooth01((base + depth - state.alt) / depth);
    const lowOn = lowCover() * lowOver(state.alt), deck = lowOn * lowDeck();
    const sheet = 1 - (1 - midOver) * (1 - lowOn);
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
    const along = off < 0 ? BALANCE_ADAPT[0] * off : BALANCE_BLUE * Math.tanh(BALANCE_ADAPT[1] * off / BALANCE_BLUE);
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
  // Of the picture only its levels at five shares are needed: they are
  // sorted once, and the same view a stop brighter is the same shares a
  // stop higher.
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
  // moonless night and the twilight are shown as before, and a quarter moon
  // or more at night in full.
  function starMoonFor() {
    const lux = moonLux();
    if (!(lux > 0)) return 0;
    return smooth01(Math.log2(lux / NIGHT_LUX) / STAR_MOON) * smooth01(moonOverSun() / STAR_MOON);
  }
  // The exposure the stars are seen at under a moon (uStarLift): a
  // moonless night's from cruise (STAR_EXPO), not the moonlit world's,
  // which the moon's limit and the night's key hold down. The eye sees a
  // dim moonlit Earth and the stars at once; a screen has one exposure,
  // and at the Earth's the stars of a dark sky above 20 km were all but
  // gone. What the eye loses of them under the moon, main in fs takes off.
  const starLiftFor = e => 2 ** (starMoonFor() * Math.max(0, STAR_EXPO - shownFor(e)));
  function exposureAt(st, elev, d) {
    const low = Math.max(st.low + d, NIGHT_LEVEL), high = st.high + d, mid = Math.max(st.mid + d, NIGHT_LEVEL);
    // By day the key holds the exposure down no further than to show at
    // WHITE what is SUNLIT_TOPS stops below a white surface facing the sun: a
    // view of sunlit cloud alone has its highlights at white, not its mean
    // at the key's grey (none where the sun is hidden: sunlitLevel is
    // -Infinity there). It lifts the key by the share of the light seen
    // from above (st.below): a sheet seen from below keeps the key's grey.
    const tops = WHITE + SUNLIT_TOPS - sunlitLevel(state.alt, elev), grey = KEY - EYE * low;
    const from = st.below + (1 - st.below) * TOPS_BELOW;
    const key = grey + from * (Number.isFinite(tops) ? Math.max(0, tops - grey) : 0);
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
    const white = WHITE - lit - Math.max(DIM * Math.max(0, DAY_HIGH - lit), from * st.beam * TOPS_DIM * Math.max(0, st.cloud - lit));
    const floor = Math.min(key, KEY + MID_GAP - EYE * mid - DEEP * (1 - EYE) * (mid - NIGHT_LEVEL));
    const byDay = Math.max(Math.min(key, white), Math.min(floor, white + FLOOR_OVER * Math.max(0, DAY_HIGH - lit)));
    // The eye's limit (see NIGHT_OPEN), on the sky's level.
    const eye = NIGHT_OPEN - NIGHT_RATE * (Math.max(st.sky + d, LOG_RANGE[0]) - NIGHT_SKY);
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
    const lit = Float64Array.from(v, (x, i) => x + near[i]).sort();
    // The share of the light seen from above, each block weighed by its
    // light as the highlights count it (lit): the bright parts decide.
    let sum = 0, from = 0;
    for (let i = 0; i < v.length; i++) {
      const w = 2 ** (v[i] + near[i]);
      sum += w;
      from += w * below[i];
    }
    const st = { low: share(LOW_SHARE), high: bandOf(q, 1 - HIGH_SHARE, HIGH_BAND), mid: share(0.5), sky: share(DUSK_SHARE),
                 peak: bandOf(q, 1 - PEAK_SHARE, 0), lit: bandOf(lit, 1 - HIGH_SHARE, HIGH_BAND), below: sum > 0 ? from / sum : 1,
                 cloud: sunlitLevel(TOPS_KM, state.elev) - TOPS_LIT, beam: beamOnSea() };
    const E = exposureOf(st);
    // How far the view looks down, block by block alike (for dayEye).
    const down = below.reduce((a, b) => a + b, 0) / below.length;
    return Math.min(E, dayEye(E, down), moonEye(E));
  }

  // ---------- Drawing ----------
  // Camera basis as a column-major mat3: right, up, forward.
  const basis = (yaw, pitch) => {
    const f = [Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw)];
    const r = [Math.cos(yaw), 0, -Math.sin(yaw)];
    const u = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]];
    return [...r, ...u, ...f];
  };
  const camera = (yaw, pitch) => new Float32Array(basis(yaw, pitch));
  // The camera of a view from the aircraft (see view() below): the eye's
  // direction within the aircraft (yaw - heading, pitch), turned by the
  // aircraft's attitude: its heading, its climb (the nose up) and then its
  // bank (the right wing down, about the nose). Level, it is
  // camera(yaw, pitch) itself, to the last bit.
  // The aircraft's own axes: right (the right wing), up and forward (the
  // nose), for its heading, climb and bank.
  const airframe = v => {
    const a = basis(v.heading, v.climb);
    const cb = Math.cos(v.bank), sb = Math.sin(v.bank);
    const R = [0, 1, 2].map(i => a[i] * cb - a[3 + i] * sb), U = [0, 1, 2].map(i => a[3 + i] * cb + a[i] * sb);
    return [R, U, a.slice(6, 9)];
  };
  const cameraOf = v => {
    if (!v.bank && !v.climb) return camera(v.yaw, v.pitch);
    const [R, U, N] = airframe(v), e = basis(v.yaw - v.heading, v.pitch);
    const m = new Float32Array(9);
    for (let c = 0; c < 3; c++) {
      for (let i = 0; i < 3; i++) m[3 * c + i] = R[i] * e[3 * c] + U[i] * e[3 * c + 1] + N[i] * e[3 * c + 2];
    }
    return m;
  };

  // ?res=0.5 in the address fixes the size of the aircraft's picture while it
  // moves, relative to the canvas (for tests). Without it, the frame time sets it.
  const fixedScale = Math.min(1, Math.max(0, +new URLSearchParams(location.search).get('res') || 0));
  // ?enlarge=0: the canvas stays as large as the picture at every level, and
  // the browser stretches it to the screen, as before the shader "enlarge"
  // (to compare).
  const NO_ENLARGE = new URLSearchParams(location.search).get('enlarge') === '0';
  // ?land=1: a probe of land (see LAND in fs): the ground's colour and the
  // coasts from tiles beside the page (land/), fetched and put on the GPU
  // after the first picture. Without it the page
  // compiles, draws and loads what it did before.
  const LAND_ON = new URLSearchParams(location.search).get('land') === '1';
  // The camera's weak-colour law, on by default (?greys=0 gives the page as it was; see WEAK_LOOK in fs): by day the
  // saturation and the look's per-channel power act by the pixel's own
  // colourfulness, none for colours near grey, in full for strong ones, by
  // degrees between: a low deck under a low sun stays grey-white, as in
  // photographs, instead of cream on its crests and blue in its troughs.
  // Twilight and night, with no saturation, are left as they were.
  // WEAK_CHROMA: the colour's spread in log (the length of its log-RGB less
  // their mean, after the saturation) over which the weight goes from 0 to
  // 1. With ?greys=0 the page compiles and draws what it did before.
  const GREYS_ON = new URLSearchParams(location.search).get('greys') !== '0';
  const WEAK_CHROMA = [0.3, 0.8];
  // Three smooth reflectance spectra (blue, green and red bands that sum to
  // 1), mixed so that each, in the sun, has the linear sRGB of one channel
  // of a white surface: a colour c of the map is the spectrum
  // c.r R + c.g G + c.b B, white is flat, and the colour seen in the sun is
  // c (uLandRGB in fs, three vec4 a spectrum, red's first).
  const landBasis = () => {
    const blue = [1, 1, 1, 0.9, 0.5, 0.15, 0, 0, 0, 0, 0, 0], red = [0, 0, 0, 0, 0, 0, 0.1, 0.4, 0.8, 1, 1, 1];
    const bands = [red, blue.map((b, i) => 1 - b - red[i]), blue];
    const white = W.map(w => w.reduce((a, x) => a + x, 0));
    const P = W.map((w, i) => bands.map(b => b.reduce((a, x, l) => a + x * w[l], 0) / white[i]));
    // (N = P^-1: the three bands' weights for a colour.)
    const det = P[0][0] * (P[1][1] * P[2][2] - P[1][2] * P[2][1]) - P[0][1] * (P[1][0] * P[2][2] - P[1][2] * P[2][0]) + P[0][2] * (P[1][0] * P[2][1] - P[1][1] * P[2][0]);
    const cof = (r, c) => {
      const m = P.filter((_, i) => i !== r).map(row => row.filter((_, j) => j !== c));
      return ((r + c) % 2 ? -1 : 1) * (m[0][0] * m[1][1] - m[0][1] * m[1][0]);
    };
    const N = [0, 1, 2].map(j => [0, 1, 2].map(i => cof(i, j) / det));
    return new Float32Array([0, 1, 2].flatMap(i => WL.map((_, l) => bands.reduce((a, b, j) => a + N[j][i] * b[l], 0))));
  };

  // Counts the bytes of the textures that gl makes, into memory.bytes (for
  // ?stats, which shows them): it wraps the calls that allocate and free
  // them on this context alone. The canvas's own buffers count 12 bytes a
  // pixel (colour, depth, and the one shown).
  function countMemory(gl, memory) {
    const per = { [gl.RGBA8]: 4, [gl.RGBA16F]: 8, [gl.RGBA32F]: 16, [gl.RGBA32UI]: 16, [gl.RG8]: 2, [gl.R8]: 1,
      [gl.RG16F]: 4, [gl.R16F]: 2, [gl.R32F]: 4, [gl.DEPTH_COMPONENT32F]: 4, [gl.RGB10_A2]: 4, [gl.R11F_G11F_B10F]: 4 };
    const held = new Map();
    const binding = { [gl.TEXTURE_2D]: gl.TEXTURE_BINDING_2D, [gl.TEXTURE_3D]: gl.TEXTURE_BINDING_3D, [gl.TEXTURE_2D_ARRAY]: gl.TEXTURE_BINDING_2D_ARRAY };
    // (Each texture's bytes by level; `fixed`: made with its levels, by texStorage.)
    const add = (target, bytes, level, fixed = false) => {
      const t = gl.getParameter(binding[target]);
      if (!t) return;
      const was = held.get(t) || [];
      was[level] = bytes;
      was.fixed = was.fixed || fixed;
      held.set(t, was);
    };
    const sum = () => {
      let b = 0;
      for (const levels of held.values()) for (const x of levels) b += x || 0;
      memory.bytes = b + 12 * gl.drawingBufferWidth * gl.drawingBufferHeight;
    };
    const { texStorage2D, texStorage3D, texImage2D, texImage3D, deleteTexture, generateMipmap } = gl;
    gl.generateMipmap = function (target) {
      const was = held.get(gl.getParameter(binding[target]));
      if (was && !was.fixed && was[0]) was[1] = was[0] / (target === gl.TEXTURE_3D ? 7 : 3);
      sum();
      return generateMipmap.apply(gl, arguments);
    };
    gl.texStorage2D = function (target, levels, format, w, h) {
      let b = 0;
      for (let l = 0; l < levels; l++) b += Math.max(1, w >> l) * Math.max(1, h >> l) * (per[format] || 4);
      add(target, b, 0, true);
      sum();
      return texStorage2D.apply(gl, arguments);
    };
    gl.texStorage3D = function (target, levels, format, w, h, d) {
      let b = 0;
      for (let l = 0; l < levels; l++) b += Math.max(1, w >> l) * Math.max(1, h >> l) * (target === gl.TEXTURE_3D ? Math.max(1, d >> l) : d) * (per[format] || 4);
      add(target, b, 0, true);
      sum();
      return texStorage3D.apply(gl, arguments);
    };
    gl.texImage2D = function (target, level, format, w, h) {
      if (arguments.length >= 8) add(target, w * h * (per[format] || 4), level);
      sum();
      return texImage2D.apply(gl, arguments);
    };
    gl.texImage3D = function (target, level, format, w, h, d) {
      add(target, w * h * d * (per[format] || 4), level);
      sum();
      return texImage3D.apply(gl, arguments);
    };
    gl.deleteTexture = function (t) {
      held.delete(t);
      sum();
      return deleteTexture.apply(gl, arguments);
    };
    memory.update = sum;
  }

  // Counts the draws a frame and the pixels they shade (the viewport's,
  // or the scissor's where it is on), into parts.draws and parts.pixels,
  // for ?stats: it wraps drawArrays, viewport and scissor on this context.
  function countDraws(gl, parts) {
    const { drawArrays, viewport, scissor, enable, disable } = gl;
    let vw = 0, vh = 0, sw = 0, sh = 0, cut = false;
    parts.draws = 0;
    parts.pixels = 0;
    gl.viewport = function (x, y, w, h) { vw = w; vh = h; return viewport.apply(gl, arguments); };
    gl.scissor = function (x, y, w, h) { sw = w; sh = h; return scissor.apply(gl, arguments); };
    gl.enable = function (cap) { if (cap === gl.SCISSOR_TEST) cut = true; return enable.apply(gl, arguments); };
    gl.disable = function (cap) { if (cap === gl.SCISSOR_TEST) cut = false; return disable.apply(gl, arguments); };
    gl.drawArrays = function () {
      parts.draws++;
      parts.pixels += cut ? Math.min(sw, vw) * Math.min(sh, vh) : vw * vh;
      return drawArrays.apply(gl, arguments);
    };
  }

  // Makes the renderer, a step at a time (see Loading below). Resolves to a
  // function that draws, render(fresh, now), or to null without WebGL2.
  // fresh: something has changed; now: the time of the frame, ms.
  // done(share) tells the loading state how far it has come (0 to 1);
  // shown() is called once, when the first picture has gone to the canvas.
  // level(gl): the quality level to draw at (a name of QUALITY), asked once
  // there is a context. timed(ms, scale): each frame that followed another,
  // its wall-clock time and its drawing scale (see the automatic choice).
  // pictured(now): each picture that has gone to the canvas.
  // parts: for ?stats, an object this renderer fills each frame: the
  // script's time in each part of a frame (lap), and the draws and the
  // pixels they shade (see countDraws).
  // gpuTimed(ms): the GPU's time for each frame drawn, where the GPU can
  // tell it (EXT_disjoint_timer_query_webgl2); asked only if given.
  // memory: an object whose `bytes` this renderer keeps up to date (its
  // textures, and the canvas's own buffers as 12 bytes a pixel), for ?stats.
  // fs with the lines of the middle clouds (on) or without them: between a
  // line "//[ middle clouds" and a line "//]", the lines before a line
  // "//| without" (or all of them) are theirs, and those after it stand in
  // their place in a program that has none. Without them the text is what
  // it was before there were middle clouds, so a page that never shows any
  // compiles the same programs as then (see `mid` in makeSky).
  const midLines = (src, on) => src.replace(/^\/\/\[ middle clouds\n([^]*?)(?:^\/\/\| without\n([^]*?))?^\/\/\]\n/gm, (all, mid, plain) => on ? mid : plain || '');
  async function makeSky(canvas, view, { done, shown, level, timed, gpuTimed, memory, pictured, parts, marks, wake }) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true });
    if (!gl) return null;
    if (memory) countMemory(gl, memory);
    if (parts) countDraws(gl, parts);
    const levelName = level(gl), Q = QUALITY[levelName];
    // A context lost while the page loads (the GPU process restarted, or a
    // driver gave up on a program) ends the loading with an error: a fence
    // or a program would otherwise be waited for for ever.
    let lost = false;
    canvas.addEventListener('webglcontextlost', () => { lost = true; });
    // (What the loading was doing, for the message.)
    let doing = 'starting';
    const alive = () => {
      if (lost) throw new Error(`The WebGL context was lost (while ${doing}).`);
    };
    // ?timing in the address prints the parts of the loading to the
    // console as each ends (seconds since the page was opened), and every
    // 5 s what it still waits for: where the time goes on a stack that
    // compiles slowly (ANGLE on Direct3D 11, the usual one on Windows).
    const timing = new URLSearchParams(location.search).has('timing');
    // (With ?stats, the parts are kept for its overlay too: marks.)
    const mark = what => {
      if (timing) console.info(`Sky: ${what}, ${(performance.now() / 1000).toFixed(2)} s`);
      if (marks) marks.push([what, performance.now() / 1000]);
    };
    mark('WebGL2 context made');
    // The extensions first: asking for one waits for the GPU process, which
    // is soon busy compiling.
    const parallel = gl.getExtension('KHR_parallel_shader_compile');
    // Seen aslant, a pixel covers a long strip of sea: where the GPU can,
    // it averages along the strip instead of blurring across it.
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    const anisotropy = aniso && Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT));
    // ?land=1: once the first picture is shown, land/tiles.json is fetched
    // (the tiles there are of each level), the array on unit 31 is made
    // (LAND_LAYERS layers of the tiles' size, all mips: see LAND in fs), and
    // level 0's eight tiles are asked for; then, every frame, the windows of
    // levels 1 and 2 round the eye (landTick). A tile is fetched and decoded
    // off the main thread, put on in one task of its own (its layer, then the
    // array's mipmaps), and fades in over LAND_FADE ms of the page's time.
    // The nearest wanted tile goes first, LAND_FETCHES at a time. Until level
    // 0 is there, and if it fails, the sea is drawn. (One global image,
    // fetched and decoded while the programs compiled, held the first picture
    // back by some 1.5 s on Direct3D 11; put on in one go, it took 57 to 88 ms
    // of the main thread.)
    // (state: off, waiting, loading, ready or failed; ms: the uploads' time on
    // the main thread, all tiles; strip: the longest tile's; tiles: how many
    // are on; version: counts them, seen: the version the last frame drew; slots: per layer,
    // the tile's ix and iy, its fade and its kind, uLandSlot in fs; since:
    // per layer, the page's time it came, null until a frame sees it; want:
    // per layer, the tile its window wants there.)
    // (LAND_WAIT: the time limit of a tile's fetch, ms; LAND_RETRY, LAND_TRIES: see landMiss.)
    const LAND_LAYERS = 40, LAND_FADE = 500, LAND_FETCHES = 2, LAND_DIR = 'land/', LAND_WAIT = 20000, LAND_RETRY = 2000, LAND_TRIES = 4;
    const land = { state: LAND_ON ? 'waiting' : 'off', ms: 0, strip: 0, bytes: 0, tiles: 0, version: 0, seen: 0, fading: 0,
      slots: new Float32Array(4 * LAND_LAYERS).fill(-1), since: new Array(LAND_LAYERS).fill(-1), want: new Array(LAND_LAYERS).fill(''),
      queue: [], fetching: 0, putting: 0, failed: new Set(), tries: new Map(), gone: new Set(), hosts: new Map(), at: [],
      eye: new Float32Array(4), levels: null };
    window.__land = () => ({ state: land.state, ms: land.ms, strip: land.strip, bytes: land.bytes, tiles: land.tiles,
      waiting: land.queue.length + land.fetching, fading: land.fading, place: landPlace().map(x => x / RAD), sun: state.sun,
      placed: state.placed && state.placed.sun, heading: landBearing(state.heading), failed: [...land.failed], tries: [...land.tries] });
    // A tile of level k, (ix, iy), for a layer: wanted there (want), and its
    // kind until it comes (-1: to be fetched, or not known; 0: neither land
    // nor water of its own colour).
    const landWant = (k, ix, iy, layer) => {
      const key = `${k}/${ix}_${iy}`;
      if (land.want[layer] === key) return;
      const L = land.levels[k], host = land.hosts.get(L.url), xy = `${ix}_${iy}`, has = L.land.has(xy);
      // (A tile of land that the index's only leaves out is not known: see landFetch.)
      const known = !(host && host.down) && !land.gone.has(key) && !(has && L.only && !L.only.has(xy));
      land.want[layer] = key;
      land.slots.set([ix, iy, 0, known && !has ? 0 : -1], 4 * layer);
      land.since[layer] = land.slots[4 * layer + 3] === 0 ? null : -1;
      if (known && has && !land.failed.has(key) && !land.tries.has(key)) land.queue.push({ k, ix, iy, layer, key });
    };
    // A tile that did not come (t; net: no answer, the host not reached, or
    // not allowed by CORS): tried again after LAND_RETRY ms, four times as
    // long each time, up to LAND_TRIES tries in all, if a layer still wants
    // it; then given up: a tile beside the page as a failure (land.failed:
    // data-land says so), one of a level fetched from elsewhere (its base,
    // L.url) as a tile not there (land.gone), its place left to the level
    // under it without a word. A host not reached is asked through one tile
    // alone (its probe) until it answers; if it never does, it is down, and
    // its level stays the coarser one's for the session.
    const landMiss = (t, err, net) => {
      const host = land.hosts.get(land.levels[t.k].url);
      if (host && net) {
        if (host.probe && host.probe !== t.key) { land.queue.push(t); return; }
        host.probe = t.key;
      }
      const n = (land.tries.get(t.key) || 0) + 1;
      if (timing) console.info(`Sky: land tile ${t.key} did not come (try ${n}): ${err}`);
      if (n >= LAND_TRIES) {
        land.tries.delete(t.key);
        if (host) {
          land.gone.add(t.key);
          if (host.probe === t.key) {
            host.probe = null;
            host.down = true;
            land.queue = land.queue.filter(q => land.levels[q.k].url !== land.levels[t.k].url);
          }
        } else {
          land.failed.add(t.key);
          console.warn(`Sky: land tile ${t.key} given up after ${n} tries: ${err}`);
        }
        if (wake) wake();
        return;
      }
      land.tries.set(t.key, n);
      setTimeout(() => {
        if (lost || land.want[t.layer] !== t.key) {
          land.tries.delete(t.key);
          if (host && host.probe === t.key) host.probe = null;
          landPump();
          return;
        }
        land.queue.push(t);
        landPump();
      }, LAND_RETRY * 4 ** (n - 1));
    };
    // (With ?timing, the GPU's time of each tile's upload and mips too, where the GPU tells it.)
    const landTimer = timing && LAND_ON ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null;
    const landGpu = (q, key) => {
      if (lost) return;
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) { setTimeout(() => landGpu(q, key), 50); return; }
      const ns = gl.getQueryParameter(q, gl.QUERY_RESULT);
      gl.deleteQuery(q);
      if (!gl.getParameter(landTimer.GPU_DISJOINT_EXT)) console.info(`Sky: land tile ${key}, GPU ${(ns / 1e6).toFixed(2)} ms`);
    };
    const landPut = (t, bitmap) => {
      if (lost || land.want[t.layer] !== t.key) { bitmap.close(); return; }
      const t0 = performance.now();
      const q = landTimer && gl.createQuery();
      if (q) gl.beginQuery(landTimer.TIME_ELAPSED_EXT, q);
      // The tile and its mips are made in a texture of one layer (land.one),
      // and copied into its layer of the array, level by level: the array's
      // own generateMipmap made the mips of all 40 layers for each tile
      // (264 MB, up to 40 times at the start and at each move of a window).
      gl.activeTexture(gl.TEXTURE31);
      gl.bindTexture(gl.TEXTURE_2D, land.one);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
      gl.generateMipmap(gl.TEXTURE_2D);
      const read = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, land.frame);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, land.texture);
      for (let i = 0, n = land.size; i < land.mips; i++, n = Math.max(1, n >> 1)) {
        gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, land.one, i);
        gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, i, 0, 0, t.layer, 0, 0, n, n);
      }
      gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0);
      if (q) { gl.endQuery(landTimer.TIME_ELAPSED_EXT); landGpu(q, t.key); }
      bitmap.close();
      const ms = performance.now() - t0;
      land.ms += ms;
      land.strip = Math.max(land.strip, ms);
      land.slots[4 * t.layer + 3] = 1;
      land.since[t.layer] = null;
      land.tiles++;
      land.version++;
      // (With ?timing, each tile's time too.)
      if (timing) console.info(`Sky: land tile ${t.key} on, ${ms.toFixed(1)} ms`);
      if (land.tiles === 8 && t.k === 0) mark(`land level 0 on the GPU (${land.ms.toFixed(0)} ms of the main thread, the longest tile ${land.strip.toFixed(0)} ms)`);
      if (wake) wake();
    };
    // The next tiles, the nearest to the eye first (in its level's tiles; level 0 before all).
    const landPump = () => {
      while (land.fetching < LAND_FETCHES && land.queue.length) {
        land.queue = land.queue.filter(t => land.want[t.layer] === t.key);
        // (Not to a host being asked through its probe: they wait.)
        const free = t => { const h = land.hosts.get(land.levels[t.k].url); return !h || !h.probe || h.probe === t.key; };
        if (!land.queue.some(free)) break;
        const far = t => {
          if (t.k === 0) return -1;
          const e = t.k === 1 ? land.eye.subarray(0, 2) : land.eye.subarray(2, 4), cols = land.levels[t.k].cols;
          const dx = Math.abs(t.ix + 0.5 - e[0]);
          return Math.max(Math.min(dx, cols - dx), Math.abs(t.iy + 0.5 - e[1])) + 0.5 * t.k;
        };
        let best = -1;
        for (let i = 0; i < land.queue.length; i++) if (free(land.queue[i]) && (best < 0 || far(land.queue[i]) < far(land.queue[best]))) best = i;
        const t = land.queue.splice(best, 1)[0];
        land.fetching++;
        const stop = new AbortController(), limit = setTimeout(() => stop.abort(), LAND_WAIT);
        fetch(`${land.levels[t.k].url}${t.key}.webp`, { signal: stop.signal }).then(r => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.blob();
        }).then(b => {
          land.bytes += b.size;
          return createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
        }).then(bitmap => {
          land.tries.delete(t.key);
          const host = land.hosts.get(land.levels[t.k].url);
          if (host && host.probe === t.key) host.probe = null;
          land.putting++;
          setTimeout(() => { land.putting--; landPut(t, bitmap); }, 0);
        }).catch(err => landMiss(t, stop.signal.aborted ? `no answer in ${LAND_WAIT} ms` : err, stop.signal.aborted || err instanceof TypeError)).finally(() => {
          clearTimeout(limit);
          land.fetching--;
          landPump();
        });
      }
    };
    // Each frame: the eye's place in the levels' tiles, the windows of
    // levels 1 and 2 (the 4 x 4 tiles nearest the eye: it has 1.5 tiles of
    // its window round it, where its level fades out; a tile leaving it is
    // further than that, and its layer is taken at once), and the fades.
    const landTick = now => {
      if (!land.levels) return;
      const [lat, lon] = landPlace();
      const px = ((lon / RAD + 180) % 360 + 360) % 360, py = 90 - lat / RAD;
      for (const k of [1, 2]) {
        const L = land.levels[k], x = px / L.deg, y = py / L.deg;
        land.eye[2 * k - 2] = x;
        land.eye[2 * k - 1] = y;
        const w = landWindow(x, y, L.cols, L.rows, land.at[k]);
        land.at[k] = w.at;
        for (const [ix, iy, slot] of w) landWant(k, ix, iy, 8 + 16 * (k - 1) + slot);
      }
      land.fading = 0;
      for (let l = 0; l < LAND_LAYERS; l++) {
        if (land.since[l] === null) land.since[l] = now;
        if (land.since[l] < 0) continue;
        const f = Math.min(1, Math.max(0, (now - land.since[l]) / LAND_FADE));
        land.slots[4 * l + 2] = f;
        if (f < 1) land.fading += 1 - f;
      }
      landPump();
    };
    // data-land on the hero tells the test tools when the tiles the view
    // wants are on and drawn at their full fade ("ready"), or that one
    // failed ("failed"); "loading" meanwhile, and again when the view wants
    // others, or while a tile waits to be tried again. (Not there without ?land=1.) eased: whether this frame is
    // still easing to the tiles (landEasing).
    const landHero = document.querySelector('.hero');
    if (LAND_ON && landHero) landHero.dataset.land = 'loading';
    const landSay = eased => {
      const busy = land.state !== 'ready' || land.queue.length || land.fetching || land.putting || land.tries.size || land.fading > 0 || eased;
      const v = land.state === 'failed' || land.failed.size ? 'failed' : busy ? 'loading' : 'ready';
      if (landHero && landHero.dataset.land !== v) landHero.dataset.land = v;
    };
    const landFetch = () => {
      land.state = 'loading';
      fetch(`${LAND_DIR}tiles.json`).then(r => {
        if (!r.ok) throw new Error(`${LAND_DIR}tiles.json: HTTP ${r.status}`);
        return r.json();
      }).then(m => {
        if (lost) return;
        if (m.size !== 1112 || m.border !== 16 || m.levels.length !== 3) throw new Error('land/tiles.json: not the tiles fs reads');
        // (A level's base: where its tiles are, beside the page if empty; on another host, fetched with CORS. only, if
        // there: the tiles of land that are there, the others left to the coarser level; the test tools' index has
        // it, the page's never.)
        land.levels = m.levels.map(L => ({ ...L, land: new Set(L.land), only: L.only && new Set(L.only), url: new URL(L.base || LAND_DIR, location.href).href }));
        for (const L of land.levels) if (L.base) land.hosts.set(L.url, { probe: null, down: false });
        gl.activeTexture(gl.TEXTURE31);
        land.texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, land.texture);
        land.size = m.size;
        land.mips = Math.floor(Math.log2(m.size)) + 1;
        gl.texStorage3D(gl.TEXTURE_2D_ARRAY, land.mips, gl.SRGB8_ALPHA8, m.size, m.size, LAND_LAYERS);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        if (anisotropy) gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, anisotropy);
        // (A tile's mips are made in land.one and read from land.frame: see landPut.)
        land.one = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, land.one);
        gl.texStorage2D(gl.TEXTURE_2D, land.mips, gl.SRGB8_ALPHA8, m.size, m.size);
        gl.bindTexture(gl.TEXTURE_2D, null);
        land.frame = gl.createFramebuffer();
        gl.activeTexture(gl.TEXTURE0);
        // (Out of memory for the array, some 280 MB: the land stays off, the page goes on.)
        if (gl.getError() === gl.OUT_OF_MEMORY) {
          gl.deleteTexture(land.texture);
          gl.deleteTexture(land.one);
          gl.deleteFramebuffer(land.frame);
          throw new Error('out of memory for the tiles');
        }
        for (let iy = 0; iy < 2; iy++) for (let ix = 0; ix < 4; ix++) landWant(0, ix, iy, ix + 4 * iy);
        land.state = 'ready';
        mark('land tiles.json');
        landPump();
        if (wake) wake();
      }).catch(err => {
        land.state = 'failed';
        console.error('Sky: no land:', err);
      });
    };
    // A renderer without a GPU (SwiftShader, llvmpipe, Microsoft's Basic
    // Render Driver) would build the cirrus's ice for minutes: it builds it
    // a quarter as wide (40 m a texel), and the fibres drawn in the
    // scene make up for most of it. The name, not a timing, decides, so
    // that one renderer always draws the same.
    const info = gl.getExtension('WEBGL_debug_renderer_info'), renderer = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    const software = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer);
    const iceSize = Math.min(Q.ice, software ? ICE_SOFT : ICE, gl.getParameter(gl.MAX_TEXTURE_SIZE));
    // The aircraft's view reads its tables through the GPU's filter: full
    // floats where it can filter them, else half floats (rounded to within 5e-4).
    const fullFloat = !!gl.getExtension('OES_texture_float_linear');
    // The frames and the pictures: half floats where the GPU can draw to those (see picture).
    let fine = !!(gl.getExtension('EXT_color_buffer_half_float') || gl.getExtension('EXT_color_buffer_float'));
    // The targets one draw of the air's table writes (see Q_LUT_MRT in fs):
    // all seven parts where the GPU draws into seven at once, else four and three.
    const LUT_MRT = Math.min(gl.getParameter(gl.MAX_DRAW_BUFFERS), gl.getParameter(gl.MAX_COLOR_ATTACHMENTS)) >= 7 ? 7 : 4;
    // The map of the middle clouds' rolls (uRolls in fs, see midCells there; the shader "rolls" draws it): rollSize
    // texels square, eight to a roll, 125 m each. Without a GPU a quarter as wide, as the cirrus's ice. (Every
    // WebGL2 has textures of 2048 texels: the GPU's limit is not asked, and a page without middle clouds asks the
    // GPU nothing for them.)
    const rollSize = software ? ROLLS_SOFT : Q.rolls;
    // Whether the GPU draws into the half floats the map is grown in and kept as (asked once, when middle clouds
    // are first wanted: see midLink). Where it does not, there are no rolls: the layer is cells alone.
    let rollable = null;
    const canRoll = () => {
      if (rollable !== null) return rollable;
      rollable = fine;
      if (!rollable) return false;
      const frame = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.activeTexture(gl.TEXTURE25);
      for (const format of [gl.R16F, gl.RG16F, gl.RGBA16F]) {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texStorage2D(gl.TEXTURE_2D, 1, format, 1, 1);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
        rollable = rollable && gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
        gl.deleteTexture(t);
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(frame);
      return rollable;
    };
    // (Asked before the programs are given to the compilers: later the GPU process is busy with them.)
    if (state.mid > 0) canRoll();

    // Every program is compiled and linked at once, and nothing asks how
    // one went until the GPU says it is done: with
    // KHR_parallel_shader_compile, the GPU process compiles them on threads
    // of its own while the page goes on (a large shader can take seconds).
    const programs = [];
    const names = new Map();
    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    // The vertex shader of every program, and the text of a fragment
    // shader: `defs`, lines put after the #version line; `mid`, fs with the
    // middle clouds' lines (see midLines).
    // A number as a GLSL ES 3.00 float literal that holds the script's value
    // exactly (as near as a float can): the shortest decimal that reads back
    // as the same number, with a decimal point always (1 is 1.0, 1e-7 is
    // 1.0e-7). (toFixed(2) would round 0.125 to 0.13 without a word.)
    const glslFloat = x => {
      if (!Number.isFinite(x)) throw new Error(`no float literal for ${x}`);
      const [m, e] = String(x).split('e');
      return (m.includes('.') ? m : m + '.0') + (e ? 'e' + e : '');
    };
    const weakLook = `vec3(${[...WEAK_CHROMA, DAY_SATURATION - 1].map(glslFloat).join(', ')})`;
    const VS = '#version 300 es\nlayout(location = 0) in vec2 p;\nvoid main() { gl_Position = vec4(p, 0.0, 1.0); }';
    const fragment = (id, defs, mid) => {
      // (A last newline: the last line, an #endif, is a directive.)
      let fsrc = document.getElementById(id).textContent.trim() + '\n';
      if (id === 'fs') fsrc = midLines(fsrc, mid);
      if (id === 'fs') defs = Object.entries({ ...Q.fs, ORBIT_KM: `vec2(${ORBIT_KM.map(k => k.toFixed(1))})`, DECK_LIGHT: `vec2(${DECK_LIGHT.map(glslFloat)})`, SKY_UNIT: glslFloat(SKY_UNIT), ...(Q.pass > 1 ? { Q_PASS: Q.pass.toFixed(1) } : {}), ...(Q.ciPass > Q.pass ? { Q_CI_PASS: Q.ciPass.toFixed(1) } : {}), ...(Q.ciPass > 1 ? { Q_CI_JITTER: 1 } : {}), ...(Q.frame < 1 ? { Q_FRAME: Q.frame.toFixed(2) } : {}), ...(Q.airLut && fine ? { Q_AIR_LUT: 1, Q_LUT_AZ: Q.airLut[0], Q_LUT_EL: Q.airLut[1], Q_LUT_S: Q.airLut[2], Q_LUT_MRT: LUT_MRT } : {}), ...(mid && rollSize !== ROLLS ? { Q_ROLL_KM: (rollSize * ROLL_TEXEL).toFixed(1) } : {}), ...(LAND_ON ? { LAND: 1 } : {}), ...(GREYS_ON ? { WEAK_LOOK: weakLook } : {}) }).map(([k, v]) => `#define ${k} ${v}\n`).join('') + (defs || '');
      if (defs) fsrc = fsrc.replace('#version 300 es', '#version 300 es\n' + defs);
      return fsrc;
    };
    const link = (id, defs, mid = false) => {
      const prog = gl.createProgram(), shaders = [];
      names.set(prog, id + (defs ? ' (' + defs.replace(/#define /g, '').replace(/\n/g, ', ') + ')' : '') + (mid ? ' with middle clouds' : ''));
      for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fragment(id, defs, mid)]]) {
        shaders.push(compile(type, src));
        gl.attachShader(prog, shaders[shaders.length - 1]);
      }
      gl.linkProgram(prog);
      programs.push([prog, shaders]);
      return prog;
    };
    // For the tools: each program linked so far, by its name, with the
    // text of its fragment shader as compiled (`node tools/sky.mjs d3d
    // programs` compiles them alone).
    window.__programs = () => programs.map(([prog, shaders]) => ({ name: names.get(prog), source: gl.getShaderSource(shaders[1]) }));
    // Throws the compiler's message, or the linker's, if a program failed.
    const check = ([prog, shaders]) => {
      alive();
      const linked = gl.getProgramParameter(prog, gl.LINK_STATUS);
      if (linked) return;
      // (null: the context was lost before its event came.)
      if (linked === null) throw new Error(`The WebGL context was lost (while compiling ${names.get(prog)}).`);
      // (The message names the program, and says what the driver said, or that it said nothing.)
      const said = what => new Error(`${names.get(prog)} did not ${what}: ${(what === 'link' ? gl.getProgramInfoLog(prog) : gl.getShaderInfoLog(shaders[1])) || '(no log)'}`);
      if (!gl.getShaderParameter(shaders[0], gl.COMPILE_STATUS)) throw new Error(`${names.get(prog)}: the vertex shader did not compile: ${gl.getShaderInfoLog(shaders[0])}`);
      if (!gl.getShaderParameter(shaders[1], gl.COMPILE_STATUS)) throw said('compile');
      throw said('link');
    };
    // The programs that take longest to compile first (on Direct3D 11, in
    // s: the cirrus's pass 8.6, the scene 8.2, the low clouds' pass 4.7, ice
    // 3.5; the GPU process compiles several at once). The cirrus's pass (see CIRRUS_PASS in fs)
    // and the ice program only if the page starts with cirrus (see
    // buildIce): a sky without cirrus does not wait for their compiler.
    let ciProg = state.cirrus > 0 ? link('fs', '#define CIRRUS_PASS') : null;
    // (With the middle clouds' lines if the page starts with middle clouds: see `mid`.)
    const midFirst = state.mid > 0;
    const prog = link('fs', '', midFirst);
    // fs as the low clouds' pass (see CLOUD_PASS).
    const cloudProg = link('fs', '#define CLOUD_PASS');
    // The middle clouds' programs, all of fs with their lines: the scene
    // that joins them in, their pass (see MID_PASS) and the map of their
    // depth straight up (see MID_MAP). On a page that starts with middle
    // clouds they are compiled with the others, and the scene is theirs. On
    // any other page nothing of them is made until the slider is first
    // raised (see midWanted): such a page compiles and draws what it did
    // before there were middle clouds, call for call.
    // (ready: compiled and set up, see midSetup; for, at: what the map was drawn for, and where.)
    let mid = null;
    // (air: the table of the air's light under them, in place of airProg while there are any; see midUnder in fs.)
    const midLink = () => ({ scene: midFirst ? prog : link('fs', '', true), pass: link('fs', '#define MID_PASS', true), map: link('fs', '#define MID_MAP', true),
      air: !airProg ? null : midFirst ? airProg : link('fs', '#define AIR_LUT', true), ready: false, U: {}, for: '', at: [0, 0] });
    // The map of their rolls is made with them, by programs of its own (see rollParts). progs: those programs (null
    // where the GPU cannot draw the map: no rolls); more: the batches of its draws still to run (see midWanted),
    // null until they start.
    // (midFailed: a program of theirs or of the rolls did not compile, see midWanted.)
    let roll = null, midFailed = false;
    const rollLink = () => ({ progs: canRoll() ? Object.fromEntries(ROLL_DRAWS.map(k => [k, link('rolls', '#define ROLL_' + k)])) : null, more: null });
    const iceProgram = state.cirrus > 0 ? link('ice') : null;
    const noiseProgram = link('noise'), wavesProgram = link('waves'), farProgram = link('far');
    const mean = link('mean', [Q.frame < 1 ? '#define UPSCALE' : '', Q.keys ? '#define KEYS' : ''].filter(Boolean).join('\n')), show = link('show'), meter = link('meter', GREYS_ON ? `#define WEAK_LOOK ${weakLook}` : '');
    // fs again, as the map of the clouds' shadow (see cloudShadow).
    const shadowProg = link('fs', '#define SHADOW_MAP');
    // And as the map of the tops (see uTops), and as the sky's light on the
    // clouds (see uSkyLight).
    const topsProg = link('fs', '#define TOPS_MAP'), skyProg = link('fs', '#define SKY_LIGHT');
    // And as the table of the air's light (see Q_AIR_LUT), where the level
    // reads it (`airLut`) and the GPU can draw half floats.
    const airProg = Q.airLut && fine ? link('fs', '#define AIR_LUT', midFirst) : null;
    if (midFirst) {
      mid = midLink();
      roll = rollLink();
    }
    // The programs that read the weather map turned and shifted by cell
    // from orbit (CELLS in fs, see mapCells there): fs again as the scene,
    // the low clouds' pass and the light's maps, and as the middle clouds'
    // scene, pass and map while the page has those (mid). Below ORBIT_KM[0]
    // the page draws with the others, which have none of their code: on
    // Direct3D 11 that code alone, never run, made every frame up to a
    // seventh longer. They are linked once the eye is over CELLS_KM (see
    // cellsWanted), never before: a page that stays below compiles and draws
    // what it did without them, call for call. On a page that starts over
    // CELLS_KM they are linked with the others, and the start waits for them;
    // if one of them fails, the page starts without them (cells.failed).
    // (ready: compiled and set up; since: when, ms, for their share's ease; of: the program of each of the others;
    // S, U: the uniforms of the light's map and of the middle clouds' map, as S and mid.U; failed: one did not
    // compile, and the page stays without them.)
    let cells = null;
    // (Their programs, those of the middle clouds with them.)
    const cellsMidList = () => [cells.mid.scene, cells.mid.pass, cells.mid.map];
    const cellsList = () => [cells.scene, cells.cloud, cells.shadow, ...(cells.mid ? cellsMidList() : [])];
    // (The middle clouds draw, and their programs with CELLS are not yet set up.)
    const cellsMidWait = () => !!(cells.mid && !cells.mid.ready && mid && mid.ready);
    // (One of them that did not compile leaves the page without them; a lost context is thrown on.)
    const cellsFailed = err => {
      if (gl.isContextLost()) throw err;
      cells.failed = true;
      console.error(err);
    };
    const cellsMidLink = () => ({ scene: midFirst ? cells.scene : link('fs', '#define CELLS', true), pass: link('fs', '#define MID_PASS\n#define CELLS', true),
      map: link('fs', '#define MID_MAP\n#define CELLS', true), ready: false });
    const cellsLink = () => {
      cells = { scene: link('fs', '#define CELLS', midFirst), cloud: link('fs', '#define CLOUD_PASS\n#define CELLS'), shadow: link('fs', '#define SHADOW_MAP\n#define CELLS'),
        mid: null, ready: false, since: 0, ease: 0, of: new Map(), S: {}, U: {}, failed: false };
      if (mid) cells.mid = cellsMidLink();
    };
    if (state.alt > CELLS_KM) cellsLink();
    // The two passes of the enlargement, where the level has it (see the
    // shader "enlarge" and shownSize).
    const enlarge = Q.enlarge && !NO_ENLARGE ? [link('enlarge'), link('enlarge', '#define SHARPEN')] : null;
    gl.flush();

    // On ANGLE's Direct3D 11 (Chrome and Edge on Windows) the middle
    // clouds' scene takes some 11 s to compile, and the first draw of their
    // air's table into its seven targets compiles it again, while the GPU
    // process (which draws the whole browser) waits 0.6 s. Both are done
    // ahead, on a page that does not start with middle clouds, in a WebGL
    // context of a worker of its own: Chromium's GPU process keeps the
    // programs it has compiled, and their variants, for every context of
    // the page, so that when the slider is first raised, this context's
    // own programs (see midWanted) come from that store in some 0.1 s.
    // This context makes the same calls as without it, call for call. The
    // three small programs, and the table's draw, while the page loads
    // (the GPU process waits for the draw while the long programs still
    // compile); the scene once the first picture is shown (compiled while
    // the page loads, it held the first picture back by 3 s). Elsewhere a
    // program compiles in a second or two (or not into a store that the
    // contexts share), and nothing is done ahead.
    // (ahead: the worker, and whether it is done; see midWanted.)
    let ahead = null;
    if (!midFirst && !software && parallel && /Direct3D ?11|D3D11/i.test(renderer) && navigator.userAgentData && self.OffscreenCanvas && self.Worker) {
      const code = `let gl = null, par = null, busy = false;
        const queue = [];
        // Draws a program into a pixel of n targets, on a unit that holds nothing (see warm in the page).
        const draw = (p, n) => {
          gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
          for (let i = 0; i < n; i++) {
            gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
            gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, gl.getParameter(gl.TEXTURE_BINDING_2D), 0);
          }
          gl.bindTexture(gl.TEXTURE_2D, null);
          gl.drawBuffers([...Array(n).keys()].map(i => gl.COLOR_ATTACHMENT0 + i));
          gl.viewport(0, 0, 1, 1);
          gl.useProgram(p);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        };
        const next = () => {
          const job = queue.shift();
          if (!job) return void (busy = false);
          busy = true;
          if (!gl) {
            gl = new OffscreenCanvas(1, 1).getContext('webgl2');
            par = gl && gl.getExtension('KHR_parallel_shader_compile');
            if (!gl || !par) return postMessage('done');
            gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
            gl.enableVertexAttribArray(0);
            gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
          }
          const made = job.list.map(([fs, n]) => {
            const p = gl.createProgram();
            for (const [type, src] of [[gl.VERTEX_SHADER, job.vs], [gl.FRAGMENT_SHADER, fs]]) {
              const s = gl.createShader(type);
              gl.shaderSource(s, src);
              gl.compileShader(s);
              gl.attachShader(p, s);
            }
            gl.linkProgram(p);
            return [p, n];
          });
          gl.flush();
          const poll = () => {
            if (gl.isContextLost()) return postMessage('done');
            if (made.some(([p]) => !gl.getProgramParameter(p, par.COMPLETION_STATUS_KHR))) return setTimeout(poll, 100);
            for (const [p, n] of made) if (n > 1 && gl.getProgramParameter(p, gl.LINK_STATUS)) draw(p, n);
            // (Asked, so that the draws are done before the page is told.)
            gl.getError();
            if (job.last) {
              const lose = gl.getExtension('WEBGL_lose_context');
              if (lose) lose.loseContext();
              return postMessage('done');
            }
            postMessage(job.list.length);
            next();
          };
          poll();
        };
        onmessage = e => {
          queue.push(e.data);
          if (!busy) next();
        };`;
      const worker = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
      ahead = { worker, done: false, at: 0 };
      const end = () => {
        if (ahead.done) return;
        ahead.done = true;
        worker.terminate();
        mark('middle clouds compiled ahead');
      };
      worker.onmessage = e => (e.data === 'done' ? end() : mark(`${e.data} programs of the middle clouds compiled ahead`));
      worker.onerror = end;
      worker.postMessage({ vs: VS, list: [[fragment('fs', '#define MID_PASS', true), 1], [fragment('fs', '#define MID_MAP', true), 1],
        ...(fine ? ROLL_DRAWS.map(k => [fragment('rolls', '#define ROLL_' + k), 1]) : []),
        ...(airProg ? [[fragment('fs', '#define AIR_LUT', true), LUT_MRT]] : [])] });
      // The scene, once the first picture is shown (see drawFrame).
      ahead.scene = () => {
        ahead.at = performance.now();
        worker.postMessage({ vs: VS, list: [[fragment('fs', '', true), 1]], last: true });
        ahead.scene = null;
      };
    }

    // Waits, a frame at a time, until the GPU has done all that it was
    // given (at least a frame: a fence is seen to be passed only in a later task).
    const settle = async () => {
      alive();
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      while (gl.getSyncParameter(sync, gl.SYNC_STATUS) !== gl.SIGNALED) {
        await nextFrame();
        alive();
      }
      gl.deleteSync(sync);
    };
    // Runs parts of the GPU's work, [weight, fn], in batches, and waits for
    // the GPU after each: a batch doubles while the GPU gets through it in
    // under 100 ms, and halves when it takes over 250 ms. So a slow GPU is
    // never given seconds of work at once (the GPU process, which draws the
    // whole browser, would stand still that long).
    // (batcher: a call a frame. Each runs the next batch once the GPU is through the last, and says whether any is
    // left, or still with the GPU.)
    // (drawing: between frames that draw the picture (see midWanted), where the time from a batch to its fence is
    // the frames' own. There a batch is 8 to 64: it doubles while its fence has passed by the second frame after it
    // (it is seen a frame late), and halves when it takes more than six.)
    const batcher = (parts, report, drawing = false) => {
      let i = 0, batch = drawing ? 8 : 4, sync = null, start = 0, calls = 0;
      return () => {
        alive();
        if (sync) {
          calls++;
          if (gl.getSyncParameter(sync, gl.SYNC_STATUS) !== gl.SIGNALED) return true;
          gl.deleteSync(sync);
          sync = null;
          const ms = performance.now() - start;
          if (drawing) batch = calls <= 2 ? Math.min(batch * 2, 64) : calls > 6 ? Math.max(8, batch / 2) : batch;
          else batch = ms < 100 ? Math.min(batch * 2, 1024) : ms > 250 ? Math.max(1, batch / 2) : batch;
          report(i / parts.length);
        }
        if (i >= parts.length) return false;
        start = performance.now();
        calls = 0;
        for (let w = 0; i < parts.length && w < batch; i++) {
          w += parts[i][0];
          parts[i][1]();
        }
        sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        return true;
      };
    };
    const batches = async (parts, report) => {
      for (const more = batcher(parts, report); more();) await nextFrame();
    };

    // Meanwhile the tables of the CPU, in slices. The table of the depths
    // (`depths`) goes into the air's tables on unit 0 below too.
    done(0.05);
    const forHaze = state.haze;
    // The slices are paced by timers (`soon`), not by frames: a frame comes
    // only every 50 ms or so while the page starts and the GPU is busy, and
    // a slice a frame made the tables take 1.8 s.
    await slices([buildDepths()], share => done(0.05 + 0.08 * share), soon);
    // The table of multiple scattering, the longest (some 1.1 to 1.5 s in node),
    // reads the first table (`sunDepth`). It goes on beside the others, and
    // while the GPU compiles the programs and draws the textures below; the
    // first frame waits for it. Run after the others, in slices a frame, it
    // held the first picture back by 0.4 s.
    const scattered = slices([buildMultiScatter(forHaze)], () => {}, soon);
    await slices([buildStars()], share => done(0.13 + 0.17 * share), soon);
    mark('tables built');

    // The triangle that covers the view, for every program.
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    // ANGLE on Direct3D 11 compiles a program again at its first draw into
    // more than one target, and the GPU process waits for it (the whole
    // browser stands still): the air's table's program (airProg) took 0.3 to
    // 0.7 s there when first measured, 1.2 s alone on a busy machine (d3d
    // programs, 2026-11-30; see docs/development.md). (The ice program, which took 4.5 to 8 s, draws into one
    // target a draw.) Drawn into a pixel of as many targets (n) as soon as it
    // is done, it is compiled again while the scene's program still
    // compiles, instead of after it.
    const warm = (p, n) => {
      const frame = gl.createFramebuffer(), pixels = [];
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      for (let i = 0; i < n; i++) {
        pixels.push(gl.createTexture());
        gl.bindTexture(gl.TEXTURE_2D, pixels[i]);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, pixels[i], 0);
      }
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.drawBuffers(pixels.map((t, i) => gl.COLOR_ATTACHMENT0 + i));
      gl.viewport(0, 0, 1, 1);
      gl.useProgram(p);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.useProgram(null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(frame);
      for (const t of pixels) gl.deleteTexture(t);
      gl.flush();
    };

    // The programs. Without the extension, asking waits until a program is
    // done: one a frame.
    doing = 'compiling the programs';
    for (let left = programs, told = performance.now(); left.length;) {
      alive();
      left = left.filter(([p]) => {
        if (!parallel) return false;
        if (!gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR)) return true;
        mark(`program ${names.get(p)} compiled`);
        if (p === airProg && gl.getProgramParameter(p, gl.LINK_STATUS)) warm(p, LUT_MRT);
        return false;
      });
      done(0.3 + 0.3 * (1 - left.length / programs.length));
      if (timing && left.length && performance.now() - told > 5000) {
        told = performance.now();
        mark(`still compiling ${left.map(([p]) => names.get(p)).join(', ')}`);
      }
      if (left.length) await nextFrame();
    }
    const startCells = cells ? cellsList() : [];
    for (const p of programs) {
      if (!startCells.includes(p[0])) check(p);
      else if (!cells.failed) {
        try {
          check(p);
        } catch (err) {
          cellsFailed(err);
        }
      }
      if (!parallel) {
        mark(`program ${names.get(p[0])} compiled`);
        await nextFrame();
      }
    }

    // Builds a texture's mipmaps, and reads it through them.
    const smooth = target => {
      gl.generateMipmap(target);
      gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    };

    // The cirrus's textures, drawn by the ice program (see Cirrus in
    // docs/design.md): its map on unit 13; its ice on unit 10, seen from
    // afar through the mipmaps and aslant through the GPU's anisotropic
    // filter; the way of the ice's fibres and its age on unit 11. The ice
    // is drawn in pieces (ICE_PIECE square), so
    // that no single draw keeps the GPU long: during the loading, in
    // batches after the noise, if the page starts with cirrus; else when
    // cirrus is first shown, all at once, so that a sky without cirrus never
    // pays for them.
    let buildIce, iceParts;
    {
      let draw, uZ, uSize;
      const locate = program => {
        draw = program;
        uZ = gl.getUniformLocation(draw, 'uZ');
        uSize = gl.getUniformLocation(draw, 'uSize');
      };
      const parts = () => {
        let frame, age;
        // A texture to draw into, bound to its unit.
        const target = (unit, format, size) => {
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
          gl.texStorage2D(gl.TEXTURE_2D, Math.log2(size) + 1, format, size, size);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, gl.getParameter(gl.TEXTURE_BINDING_2D), 0);
          gl.viewport(0, 0, size, size);
          gl.uniform2f(uSize, size, size);
        };
        const sharp = () => {
          smooth(gl.TEXTURE_2D);
          if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(16, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
        };
        const pieces = (z, size) => {
          const parts = [[0, () => {
            gl.uniform1f(uZ, z);
            gl.enable(gl.SCISSOR_TEST);
          }]];
          for (let y = 0; y < size; y += ICE_PIECE) {
            for (let x = 0; x < size; x += ICE_PIECE) {
              parts.push([ICE_PIECE * ICE_PIECE / (NOISE * NOISE), () => {      // weighed as slices of the noise of as many texels
                gl.scissor(x, y, ICE_PIECE, ICE_PIECE);
                gl.drawArrays(gl.TRIANGLES, 0, 3);
              }]);
            }
          }
          parts.push([0, () => gl.disable(gl.SCISSOR_TEST)]);
          return parts;
        };
        return [
          [0, () => {
            gl.useProgram(draw);
            frame = gl.createFramebuffer();
            gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
            target(13, gl.RGBA8, CI_MAP);
            gl.uniform1f(uZ, -2);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            smooth(gl.TEXTURE_2D);
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          }],
          [0, () => {
            gl.useProgram(draw);
            gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
            target(10, gl.RGBA8, iceSize);
          }],
          ...pieces(-3, iceSize),
          [0, () => {
            sharp();
            // The ice's age, from the same field in a draw of its own (unit
            // 15, for a while): it folds into uIceWay.
            target(15, gl.RG8, iceSize);
            age = gl.getParameter(gl.TEXTURE_BINDING_2D);
          }],
          ...pieces(-5, iceSize),
          [0, () => {
            gl.activeTexture(gl.TEXTURE15);
            smooth(gl.TEXTURE_2D);
            target(11, gl.RGBA8, iceSize / 4);
            gl.uniform1i(gl.getUniformLocation(draw, 'uIceIn'), 10);
            gl.uniform1i(gl.getUniformLocation(draw, 'uAgeIn'), 15);
            gl.uniform1f(uZ, -4);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            gl.deleteTexture(age);
            smooth(gl.TEXTURE_2D);
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.deleteFramebuffer(frame);
            gl.deleteProgram(draw);
            gl.activeTexture(gl.TEXTURE0);
            gl.useProgram(prog);
          }],
        ];
      };
      if (state.cirrus > 0) {
        // The map at once: some drivers finish a program only at its first
        // draw (see prime), and the ice program is large. Its driver works
        // on it while the noise is built; the rest follows the noise.
        locate(iceProgram);
        iceParts = parts();
        iceParts.shift()[1]();
        buildIce = () => {};
      } else {
        buildIce = () => {
          buildIce = () => {};
          // Compiled now, and waited for: the first move of the slider
          // takes that long once.
          locate(link('ice'));
          check(programs[programs.length - 1]);
          for (const [, part] of parts()) part();
          ciProg = link('fs', '#define CIRRUS_PASS');
          check(programs[programs.length - 1]);
          fixedFor(ciProg);
        };
      }
    }

    // Cloud textures: the 3D noise on unit 2, the weather map on unit 3. The
    // noise program draws them, slice by slice, and the weather map in
    // strips of 64 rows (the scissor), in batches.
    {
      const n = NOISE, m = WEATHER, STRIP = 64;
      gl.activeTexture(gl.TEXTURE2);
      const noise = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_3D, noise);
      gl.texStorage3D(gl.TEXTURE_3D, Math.log2(n) + 1, gl.RGBA8, n, n, n);
      gl.activeTexture(gl.TEXTURE22);
      const heads = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_3D, heads);
      gl.texStorage3D(gl.TEXTURE_3D, Math.log2(n) + 1, gl.RGBA8, n, n, n);
      // The towers' models on unit 30: TOWERS boxes of TOWER texels a side, side by side along x; a slice is a height.
      gl.activeTexture(gl.TEXTURE30);
      const tower = gl.createTexture(), lobes = towerLobes();
      gl.bindTexture(gl.TEXTURE_3D, tower);
      gl.texStorage3D(gl.TEXTURE_3D, 3, gl.R8, TOWER * TOWERS, TOWER, TOWER);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, k, gl.CLAMP_TO_EDGE);
      gl.activeTexture(gl.TEXTURE3);
      const weather = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, weather);
      gl.texStorage2D(gl.TEXTURE_2D, Math.log2(m) + 1, gl.RGBA8, m, m);
      {
        const draw = noiseProgram;
        gl.useProgram(draw);
        const uZ = gl.getUniformLocation(draw, 'uZ'), uSize = gl.getUniformLocation(draw, 'uSize');
        const uLobes = gl.getUniformLocation(draw, 'uLobes'), uTower = gl.getUniformLocation(draw, 'uTower');
        const target = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, target);
        gl.viewport(0, 0, n, n);
        gl.uniform1f(uSize, n);
        const parts = [];
        for (let z = 0; z < n; z++) {
          parts.push([1, () => {
            gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, noise, 0, z);
            gl.uniform1f(uZ, (z + 0.5) / n);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            // (The heads' slice with it: a part of its own made the batches as many again, and each waits a frame.)
            gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, heads, 0, z);
            gl.uniform1f(uZ, 2 + (z + 0.5) / n);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            // (And a slice of each tower.)
            if (z < TOWER) {
              gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tower, 0, z);
              gl.uniform1f(uZ, 3 + (z + 0.5) / TOWER);
              gl.uniform1f(uSize, TOWER);
              // (128 lobes to a draw, the length of uLobes; the draws after the first keep the larger value: the union.)
              lobes.forEach((l, v) => {
                gl.viewport(v * TOWER, 0, TOWER, TOWER);
                for (let i = 0; i < l.length; i += 512) {
                  if (i) { gl.enable(gl.BLEND); gl.blendEquation(gl.MAX); }
                  gl.uniform4fv(uLobes, l.subarray(i, i + 512));
                  gl.uniform2f(uTower, Math.min(l.length - i, 512) / 4, v * TOWER);
                  gl.drawArrays(gl.TRIANGLES, 0, 3);
                }
                gl.disable(gl.BLEND);
                gl.blendEquation(gl.FUNC_ADD);
              });
              gl.viewport(0, 0, n, n);
              gl.uniform1f(uSize, n);
            }
          }]);
        }
        parts.push([0, () => {
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, weather, 0);
          gl.viewport(0, 0, m, m);
          gl.uniform1f(uSize, m);
          gl.uniform1f(uZ, -1);
          gl.enable(gl.SCISSOR_TEST);
        }]);
        for (let y = 0; y < m; y += STRIP) {
          parts.push([STRIP * m / (n * n), () => {      // weighed as slices of as many texels
            gl.scissor(0, y, m, STRIP);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
          }]);
        }
        parts.push([0, () => {
          gl.disable(gl.SCISSOR_TEST);
        }]);
        doing = 'building the noise and the weather map';
        await batches(parts, share => done(0.6 + 0.15 * share));
        mark('noise and weather built');
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.deleteFramebuffer(target);
        gl.deleteProgram(draw);
      }
      smooth(gl.TEXTURE_2D);
      // far's map on unit 12 (uFar in fs, see there; the shader "far" draws it from the weather map's levels 5 and
      // 6): full floats where the GPU can draw and filter them, else half floats, else 8 bits. (Half floats come
      // out of the GPU's filter as half floats, in steps of 1 / 2048: the noise moves by up to 10 m at each.)
      {
        const draw = farProgram, target = gl.createFramebuffer();
        gl.activeTexture(gl.TEXTURE12);
        gl.bindFramebuffer(gl.FRAMEBUFFER, target);
        const floats = fullFloat && gl.getExtension('EXT_color_buffer_float');
        for (const format of [...(floats ? [gl.RGBA32F] : []), ...(fine ? [gl.RGBA16F] : []), gl.RGBA8]) {
          const far = gl.createTexture();
          gl.bindTexture(gl.TEXTURE_2D, far);
          gl.texStorage2D(gl.TEXTURE_2D, 1, format, FAR_MAP, FAR_MAP);
          for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, far, 0);
          if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) break;
          gl.deleteTexture(far);
        }
        gl.useProgram(draw);
        gl.uniform1i(gl.getUniformLocation(draw, 'uWeather'), 3);
        gl.uniform1f(gl.getUniformLocation(draw, 'uSize'), FAR_MAP);
        gl.viewport(0, 0, FAR_MAP, FAR_MAP);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.deleteFramebuffer(target);
        gl.deleteProgram(draw);
      }
      gl.activeTexture(gl.TEXTURE2);
      smooth(gl.TEXTURE_3D);
      gl.activeTexture(gl.TEXTURE22);
      smooth(gl.TEXTURE_3D);
      gl.activeTexture(gl.TEXTURE30);
      smooth(gl.TEXTURE_3D);
      gl.activeTexture(gl.TEXTURE0);
    }

    // The map of the rolls, on unit 25 (RG16F with its mipmaps, repeating; see the shader "rolls" for what it holds
    // and how it is grown): the fields and the noise, then ROLL_STEPS * ROLL_STAGES stages of two draws each, then
    // the map itself. Three textures take turns as the last stage, the one before and the next (R16F: with half
    // floats the pattern is the one of full floats, their correlation 0.99985), each on a unit of its own (19, 21,
    // 26), the Laplacian on 28 and the fields on 5 (RGBA16F), while the map is grown: a stage only says which unit is
    // which. All of it takes the GPU some 15 ms at 1024 texels square (482 draws; measured on an RTX 3090, on GL and
    // on Direct3D 11, with the prototype of #144).
    // P: its programs (roll.progs). The parts are for batches or a batcher: a part leaves unit 0 active, and sets
    // the viewport and the program it needs itself, so the frames may draw between two of them (see midWanted).
    const rollParts = P => {
      const n = rollSize, h2 = (Math.PI / 4) ** 2, s = ROLL_STAGES;
      // The longest explicit step: 2 over the largest factor of the right-hand side's linear part, that of the
      // wave of two texels along both axes where rolls are narrowest and eps lowest (9-point Laplacian -16 / 3 h^2,
      // the direction's term 4 / h^2); 0.9 of it for safety. A super-step is (s^2 + s) / 2 of those.
      const top = (16 / (3 * h2) - (1 - ROLL[3]) ** 2) ** 2 - ROLL[1] * (1 - ROLL[2]) + ROLL[0] * 4 / h2;
      const dt = 0.9 * 2 / top * (s * s + s) / 2, w1 = 2 / (s * s + s);
      const U = {}, made = [];
      let cur = 0, prev = 0;
      // (A texture on its unit, and the framebuffer that draws into it.)
      const target = (unit, format, levels = 1) => {
        const t = { unit, texture: gl.createTexture(), target: gl.createFramebuffer() };
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, t.texture);
        gl.texStorage2D(gl.TEXTURE_2D, levels, format, n, n);
        for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
        gl.bindFramebuffer(gl.FRAMEBUFFER, t.target);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.texture, 0);
        made.push(t);
        return t;
      };
      const draw = (name, into, uniforms) => {
        gl.useProgram(P[name]);
        for (const [u, ...v] of uniforms) gl['uniform' + (v.length === 1 ? '1i' : v.length + 'f')](U[name][u], ...v);
        gl.bindFramebuffer(gl.FRAMEBUFFER, into.target);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      let fields, lap, par, map;
      const parts = [[0, () => {
        for (const name in P) {
          U[name] = Object.fromEntries(['uMask', 'uRoll', 'uY', 'uY2', 'uL', 'uP', 'uStage'].map(u => [u, gl.getUniformLocation(P[name], u)]));
          gl.useProgram(P[name]);
          gl.uniform1i(U[name].uMask, n - 1);
          gl.uniform4fv(U[name].uRoll, ROLL);
        }
        fields = [19, 21, 26].map(unit => target(unit, gl.R16F));
        lap = target(28, gl.R16F);
        par = target(5, gl.RGBA16F);
        map = target(25, gl.RG16F, Math.log2(n) + 1);
        gl.activeTexture(gl.TEXTURE0);
        gl.viewport(0, 0, n, n);
        draw('FIELDS', par, []);
        draw('SEED', fields[0], []);
      }]];
      for (let k = 0; k < ROLL_STEPS; k++) {
        for (let st = 1; st <= s; st++) {
          // (The first stage of a step reads the step's start alone; a later one the last two.)
          const mu = st === 1 ? 1 : (2 * st - 1) / st, nu = st === 1 ? 0 : -(st - 1) / st;
          parts.push([1, () => {
            const before = st === 1 ? cur : prev, next = [0, 1, 2].find(i => i !== cur && i !== before);
            gl.viewport(0, 0, n, n);
            draw('LAP', lap, [['uY', fields[cur].unit]]);
            draw('STAGE', fields[next], [['uY', fields[cur].unit], ['uY2', fields[before].unit], ['uL', lap.unit], ['uP', par.unit], ['uStage', mu, nu, mu * w1 * dt]]);
            prev = cur;
            cur = next;
          }]);
        }
      }
      parts.push([0, () => {
        gl.viewport(0, 0, n, n);
        draw('MAP', map, [['uY', fields[cur].unit], ['uP', par.unit]]);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.useProgram(null);
        for (const t of made) {
          gl.deleteFramebuffer(t.target);
          if (t !== map) gl.deleteTexture(t.texture);
        }
        for (const name in P) gl.deleteProgram(P[name]);
        gl.activeTexture(gl.TEXTURE25);
        smooth(gl.TEXTURE_2D);
        gl.activeTexture(gl.TEXTURE0);
      }]);
      return parts;
    };
    // (Without them: a texel of nought, which fs reads as no rolls.)
    const noRolls = () => {
      gl.activeTexture(gl.TEXTURE25);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG8, 1, 1);
      gl.activeTexture(gl.TEXTURE0);
    };
    if (roll) {
      if (roll.progs) {
        doing = 'growing the rolls';
        await batches(rollParts(roll.progs), () => {});
        mark('rolls grown');
      } else noRolls();
      roll.more = () => false;
    }

    if (iceParts) {
      doing = 'building the cirrus';
      await batches(iceParts, share => done(0.75 + 0.1 * share));
      mark('cirrus built');
    }

    // The maps of the waves on the sea, on unit 4, drawn by their own
    // program: layer 0 the waves, layer 1 the fields of roughness and foam.
    {
      const n = 512, T = gl.TEXTURE_2D_ARRAY;
      gl.activeTexture(gl.TEXTURE4);
      const waves = gl.createTexture();
      gl.bindTexture(T, waves);
      gl.texStorage3D(T, Math.log2(n) + 1, gl.RGBA8, n, n, 2);
      const draw = wavesProgram;
      gl.useProgram(draw);
      gl.uniform1f(gl.getUniformLocation(draw, 'uSize'), n);
      const target = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.viewport(0, 0, n, n);
      for (let layer = 0; layer < 2; layer++) {
        gl.uniform1i(gl.getUniformLocation(draw, 'uLayer'), layer);
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, waves, 0, layer);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(target);
      gl.deleteProgram(draw);
      gl.generateMipmap(T);
      gl.texParameteri(T, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      if (aniso) gl.texParameterf(T, aniso.TEXTURE_MAX_ANISOTROPY_EXT, anisotropy);
      gl.activeTexture(gl.TEXTURE0);
    }
    await settle();
    await scattered;
    builtHaze = forHaze;
    mark('waves built');
    done(0.88);

    gl.useProgram(prog);
    const U = n => gl.getUniformLocation(prog, n);
    // The uniforms that stay, set on the scene's program and kept to set
    // on the cirrus's pass (fixedFor), which is built from the same shader.
    const fixed = [];
    const C = (method, name, ...args) => {
      fixed.push([method, name, args]);
      gl[method](U(name), ...args);
    };
    const fixedFor = p => {
      gl.useProgram(p);
      for (const [method, name, args] of fixed) gl[method](gl.getUniformLocation(p, name), ...args);
      gl.useProgram(prog);
    };
    C('uniform1i', 'uNoise', 2);
    C('uniform1i', 'uHeads', 22);
    C('uniform1i', 'uTower', 30);
    C('uniform1i', 'uWeather', 3);
    C('uniform1i', 'uFar', 12);
    C('uniform1i', 'uWaves', 4);
    C('uniform1i', 'uIce', 10);
    C('uniform1i', 'uIceWay', 11);
    C('uniform1i', 'uCiMap', 13);
    if (LAND_ON) {
      C('uniform1i', 'uLand', 31);
      C('uniform4fv', 'uLandRGB', landBasis());
    }
    C('uniform4fv', 'uBR', new Float32Array(BR));
    C('uniform4fv', 'uBO', new Float32Array(BO));
    C('uniform4fv', 'uWL', new Float32Array(WL.map(l => l / 550)));
    C('uniform4fv', 'uMA', new Float32Array(MA));
    C('uniform1f', 'uNight', NIGHT);
    C('uniform3f', 'uEcliptic', 0, -Math.sin(OBLIQUITY), Math.cos(OBLIQUITY));
    C('uniform4fv', 'uWR', new Float32Array(W[0]));
    C('uniform4fv', 'uWG', new Float32Array(W[1]));
    C('uniform4fv', 'uWB', new Float32Array(W[2]));
    C('uniform4fv', 'uWS', new Float32Array(WS));
    // The air's tables (uMS), on unit 0: the multiple scattering from y = 0,
    // drawn in at each haze (see draw), and the depths of depthToTop from
    // y = MS_GROUPS NH, DEPTH_MU x DEPTH_R.
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) {
      gl.texParameteri(gl.TEXTURE_2D, k, v);
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, fullFloat ? gl.RGBA32F : gl.RGBA16F, DEPTH_MU, MS_GROUPS * NH + DEPTH_R, 0, gl.RGBA, gl.FLOAT, null);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, MS_GROUPS * NH, DEPTH_MU, DEPTH_R, gl.RGBA, gl.FLOAT, depths);
    C('uniform1i', 'uMS', 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, GRID * SLOTS, GRID, 0, gl.RGBA, gl.FLOAT, starData);
    C('uniform1i', 'uStars', 1);
    gl.activeTexture(gl.TEXTURE0);
    // Unit 18: what the first stage of the clouds' light keeps.
    C('uniform1i', 'uLightMap', 18);
    C('uniform2fv', 'uLogRange', LOG_RANGE);
    let tableHaze = null;
    // The exposure, log2 (null until the first picture has been metered),
    // and what the first picture is drawn at to meter it (see prime).
    let logE = null, firstE = 0;
    // The white balance (see balanceFor): the one the meter last asked for,
    // and the one shown, which follows it (null until the first picture
    // has been metered). window.__balance reads the one of the last frame.
    let balTarget = DAY_BALANCE, bal = null;
    // What the last picture was drawn with (the meter's program undoes it to
    // read the picture's colour before the balance): the exposure shown
    // (log2), the look's power, the balance, the saturation.
    const shownWith = { shown: 0, look: AIR_LOOK, balance: DAY_BALANCE, saturation: 1 };
    Object.defineProperty(window, '__balance', { configurable: true, get: () => bal });
    // ?expo=L in the address pins it at L (log2, for tests: the tools compare
    // a flight with a still at the exposure the flight ended with). Without
    // it, expo is null and the meter sets the exposure. window.__exposure
    // reads the exposure of the last frame (log2), pinned or not.
    const pinned = new URLSearchParams(location.search).get('expo');
    const pin = pinned !== null && pinned !== '' && isFinite(pinned) ? +pinned : null;
    Object.defineProperty(window, '__exposure', { configurable: true, get: () => logE });
    // The uniforms of fs's programs (the scene's, the cirrus's pass), by name.
    const places = new Map();
    const place = (p, name) => {
      let m = places.get(p);
      if (!m) places.set(p, m = new Map());
      if (!m.has(name)) m.set(name, gl.getUniformLocation(p, name));
      return m.get(name);
    };
    const set = (p, list) => {
      for (const [method, name, ...args] of list) gl[method](place(p, name), ...args);
    };
    // Draws the view at the stage `stage` (see uStage in fs), w by h pixels,
    // into vw by vh of the bound framebuffer (the first stage draws a quarter
    // of the pixels), with the uniforms of the frame `each` (its jitter and
    // number, the depth maps' shifts) besides the view's. For the frame
    // (stage 1), the passes first, the cirrus's and the low clouds' (see
    // passTarget), then the frame into shot (see render).
    const draw = (v, cam, w, h, each, stage, vw = w, vh = h) => {
      const turned = cellsShare(v.alt);
      if (tableHaze !== builtHaze) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, NMU, MS_GROUPS * NH, gl.RGBA, gl.FLOAT, msData);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, NMU, 0, HZ_NA * NMU, HZ_NE * NH, gl.RGBA, gl.FLOAT, hazeData);
        tableHaze = builtHaze;
      }
      gl.viewport(0, 0, vw, vh);
      const view = [
        ['uniform2f', 'uRes', w, h],
        ['uniformMatrix3fv', 'uCam', false, cam],
        ['uniform1f', 'uTan', Math.tan(v.fov / 2)],
        ['uniform3fv', 'uSun', state.sun],
        ['uniform1f', 'uSunI', state.sunOn],
        ['uniform3fv', 'uMoon', state.moon],
        ['uniform1f', 'uMoonI', state.moonI * moonAirFor()],
        ['uniformMatrix3fv', 'uSky', false, state.sky],
        ['uniform1f', 'uHaze', state.haze],
        ['uniform1f', 'uExposure', 2 ** (shownWith.shown = shownFor(logE ?? firstE))],
        ['uniform1f', 'uLook', shownWith.look = v.look],
        ['uniform3fv', 'uBalance', shownWith.balance = bal ?? DAY_BALANCE],
        ['uniform1f', 'uSaturation', shownWith.saturation = saturationFor()],
        ['uniform1f', 'uNightEye', nightEyeFor(logE ?? firstE)],
        ['uniform1f', 'uNightGrey', nightGreyFor(logE ?? firstE)],
        ['uniform1f', 'uNightDark', nightDarkFor(logE ?? firstE)],
        ['uniform1f', 'uStarMoon', starMoonFor()],
        ['uniform1f', 'uStarLift', starLiftFor(logE ?? firstE)],
        ['uniform1f', 'uMoonLux', state.moonI > 0 ? moonLux() : 0],
        ['uniform1f', 'uAlt', v.alt],
        ['uniform1f', 'uCloud', v.cloud],
        ['uniform4fv', 'uLow', lowUniform()],
        ['uniform1f', 'uLowTowers', state.low.towers],
        ['uniform1f', 'uWind', state.wind],
        ['uniform2fv', 'uDrift', state.drift],
        ['uniform2fv', 'uPlace', state.place],
        ['uniform2f', 'uBigOn', bigOn(v.alt), turned],
        ['uniform1f', 'uCirrus', state.cirrus],
        ['uniform3fv', 'uLight', state.light],
        ['uniform1f', 'uLightI', state.lightI],
        ['uniform1f', 'uLightShare', state.lightShare],
        ['uniform2fv', 'uCiLights', ciLightsFor(v.alt)],
        ['uniform1f', 'uStage', stage],
        ...(LAND_ON ? [['uniformMatrix3fv', 'uLandFrame', false, landFrame()], ['uniform1f', 'uLandOn', land.state === 'ready' ? 1 : 0], ['uniform4fv', 'uLandSlot', land.slots], ['uniform4fv', 'uLandEye', land.eye]] : []),
        ...each,
      ];
      // The depth test lets the shaders' depth be written (Th, Tc, the distance).
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.ALWAYS);
      const pass = (p, layer) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, passes.targets[layer]);
        gl.useProgram(p);
        set(p, view);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      const midOn = !!mid && mid.ready && state.mid > 0;
      if (stage === 1 && ((state.cirrus > 0 && ciProg) || v.cloud > 0 || midOn)) {
        // (A pixel of the passes for Q.pass by Q.pass of the frame's: see Q_PASS in fs.)
        passes = passTarget(passes, Math.ceil(full[0] / Q.pass), Math.ceil(full[1] / Q.pass), mid && mid.ready ? 3 : 2);
        // (The cirrus's may be coarser still: ciPass, Q_CI_PASS in fs.)
        const ciPass = Q.ciPass || Q.pass;
        if (ciPass > 1) gl.viewport(0, 0, Math.ceil(w / ciPass), Math.ceil(h / ciPass));
        if (state.cirrus > 0 && ciProg) pass(ciUse || ciProg, 0);
        if (ciPass !== Q.pass) gl.viewport(0, 0, Math.ceil(w / Q.pass), Math.ceil(h / Q.pass));
        if (v.cloud > 0) pass(variant(cloudUse, turned), 1);
        if (midOn) pass(variant(mid.pass, turned), 2);
        if (ciPass > 1) gl.viewport(0, 0, vw, vh);
        gl.bindFramebuffer(gl.FRAMEBUFFER, shot.target);
      }
      // The first stage of the clouds' light is the clouds' pass's, the
      // sky's light on the clouds skyProg's (into the bound framebuffer).
      // (The scene with the middle clouds only while there are any.)
      const p = variant(stage === 0 ? cloudUse : stage === 2 ? skyProg : stage === 3 ? (midOn ? mid.air : airProg) : sceneUse !== prog ? sceneUse : midOn ? mid.scene : prog, turned);
      gl.useProgram(p);
      set(p, view);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.useProgram(prog);
      gl.disable(gl.DEPTH_TEST);
    };
    // The passes before the scene for a frame of w by h pixels (see
    // uPasses in fs): `old` if it has that size, else a new one in its
    // place. Two layers, the cirrus's and the low clouds' (and a third, the
    // middle clouds', once the page has those): their numbers on unit 16,
    // their depths (Th, Tc, Tm) on unit 17, where the scene reads them; a
    // framebuffer for each layer.
    // Throws if the bound framebuffer cannot be drawn into: else every draw
    // into it would fail, and the page would show nothing, or black.
    const complete = what => {
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      if (status !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) throw new Error(`The GPU cannot draw into ${what}: framebuffer status 0x${status.toString(16)}.`);
    };
    let passes = null;
    const passTarget = (old, w, h, layers) => {
      if (old && old.w === w && old.h === h && old.targets.length === layers) return old;
      if (old) {
        old.targets.forEach(t => gl.deleteFramebuffer(t));
        gl.deleteTexture(old.bits);
        gl.deleteTexture(old.depth);
      }
      const c = { w, h, targets: Array.from({ length: layers }, () => gl.createFramebuffer()), bits: gl.createTexture(), depth: gl.createTexture() };
      for (const [unit, texture, format] of [[16, c.bits, gl.RGBA32UI], [17, c.depth, gl.DEPTH_COMPONENT32F]]) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
        gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, format, w, h, layers);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      }
      gl.activeTexture(gl.TEXTURE0);
      c.targets.forEach((t, layer) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, t);
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, c.bits, 0, layer);
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, c.depth, 0, layer);
        complete('the passes before the scene (RGBA32UI and DEPTH_COMPONENT32F layers)');
      });
      return c;
    };
    // Fits the canvas and the picture (drawSize) to their place on the
    // page. Returns 0 when it has no place, 2 when a size has changed, else 1.
    let drawSize = [0, 0];
    const device = Q.enlarge && !NO_ENLARGE ? devicePixels(canvas) : null;
    const fit = () => {
      const cw = canvas.clientWidth, ch = canvas.clientHeight;
      if (!cw || !ch) return 0;
      const d = drawnSize(cw, ch, Q), [w, h] = NO_ENLARGE ? d : shownSize(cw, ch, Q, d, device && device.size);
      if (canvas.width === w && canvas.height === h && drawSize[0] === d[0] && drawSize[1] === d[1]) return 1;
      drawSize = d;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      return 2;
    };

    // The aircraft's view. Each frame is drawn into a texture, joins the
    // picture so far in a second one (the shader "mean"), and that picture
    // is copied to the canvas (the shader "show"). The textures hold half
    // floats where the GPU can draw to those (eight times finer steps than
    // 8 bits, so the mean of many frames stays smooth); else 8 bits. Each
    // has a second texture of 8 bits for the distances and the counts.
    const uSteps = U('uSteps');
    const M = {};
    gl.useProgram(mean);
    for (const n of ['uRes', 'uCam', 'uTan', 'uAlt', 'uCamPast', 'uResPast', 'uWay', 'uTrust', 'uSteps', 'uPass', ...(Q.frame < 1 ? ['uJitter', 'uFrameRes'] : [])]) {
      M[n] = gl.getUniformLocation(mean, n);
    }
    // Texture units 6 to 9: the new frame and the picture so far.
    ['uFrame', 'uFrameAux', 'uPast', 'uPastAux'].forEach((n, i) => gl.uniform1i(gl.getUniformLocation(mean, n), 6 + i));
    gl.useProgram(show);
    gl.uniform1i(gl.getUniformLocation(show, 'uPicture'), 6);
    const uSize = gl.getUniformLocation(show, 'uSize'), uDither = gl.getUniformLocation(show, 'uDither');
    // The enlargement's: its programs' uniforms, and the texture of the
    // canvas's size its first pass draws into (made when first needed).
    const E = enlarge && { size: enlarge.map(p => gl.getUniformLocation(p, 'uSize')), sharp: gl.getUniformLocation(enlarge[1], 'uSharp'),
      dither: gl.getUniformLocation(enlarge[1], 'uDither'), big: null };
    if (E) for (const p of enlarge) {
      gl.useProgram(p);
      gl.uniform1i(gl.getUniformLocation(p, 'uPicture'), 6);
    }
    // How much it sharpens a still picture: half a stop less than the most
    // (uSharp). While the view moves it does not, and after it stops it
    // comes in as the picture settles, over settleFrames (still: frames
    // since the view moved): the noise of a picture in flight, sharpened,
    // crossed it in fine hatching that moved from frame to frame. (A change
    // of the light alone keeps it: the picture stays as sharp.)
    const SHARP = 2 ** -0.5;
    const enlarged = (w, h) => {
      if (E.big && E.big.w === w && E.big.h === h) return E.big;
      if (E.big) {
        gl.deleteFramebuffer(E.big.target);
        gl.deleteTexture(E.big.texture);
      }
      const b = E.big = { w, h, target: gl.createFramebuffer(), texture: gl.createTexture() };
      gl.activeTexture(gl.TEXTURE6);
      gl.bindTexture(gl.TEXTURE_2D, b.texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, fine ? gl.RGBA16F : gl.RGBA8, w, h);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, b.target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, b.texture, 0);
      complete('the enlarged picture');
      return b;
    };
    gl.useProgram(prog);
    // The meter: METER blocks of the picture, drawn into a small target, and
    // read back METER_LAG frames later, by which time the GPU has long drawn
    // them: the read does not wait for the GPU's work, only for a round trip
    // to the GPU process (about 2 ms here), so the meter is read at most every
    // METER_MS of the page's time. Counting frames rather than polling a fence
    // keeps the page's frames the same from run to run under a stepped clock.
    gl.useProgram(meter);
    gl.uniform1i(gl.getUniformLocation(meter, 'uPicture'), 6);
    gl.uniform2fv(gl.getUniformLocation(meter, 'uBlocks'), METER);
    const meterDrawn = ['uBalance', 'uLook', 'uSaturation'].map(name => gl.getUniformLocation(meter, name));
    gl.useProgram(prog);
    const blocks = { target: gl.createFramebuffer(), texture: gl.createTexture() };
    gl.activeTexture(gl.TEXTURE6);
    gl.bindTexture(gl.TEXTURE_2D, blocks.texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, METER[0], METER[1]);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, blocks.target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, blocks.texture, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const meterBytes = new Uint8Array(METER[0] * METER[1] * 4);
    const levels = new Float64Array(METER[0] * METER[1]);
    // The exposure the meter last asked for (log2); the frames since the
    // blocks were drawn (null: none waiting).
    let target = null, waiting = null;
    // The exposure the metered picture was drawn at (log2: see shownWith).
    let metered = 0;
    const readMeter = () => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, blocks.target);
      gl.readPixels(0, 0, METER[0], METER[1], gl.RGBA, gl.UNSIGNED_BYTE, meterBytes);
      levelsOf();
    };
    const levelsOf = () => {
      for (let i = 0; i < levels.length; i++) {
        levels[i] = LOG_RANGE[0] + (LOG_RANGE[1] - LOG_RANGE[0]) * (meterBytes[4 * i] * 256 + meterBytes[4 * i + 1]) / 65535;
      }
      target = exposureFor(levels, near, below);
      // The colour of the light the frame is lit by, relative to
      // daylight's: the mean of each block's (litBy's), weighed by the
      // block's light, as a camera's mean of the picture.
      // Where the ray meets the planet, what the air before it does not
      // give is the sea's and the clouds', lit from above. What the rods
      // see has no colour: their share of a block (as main in fs takes it,
      // from its luminance and the night eye) counts as daylight's colour.
      // The picture's own colour (see PICTURE_SHARE): the mean of the
      // blocks' colours before the balance, as the meter's program read
      // them, each by its light as far as the picture shows it and less
      // its rods' share.
      const est = [0, 0, 0], eye = nightEyeFor(logE ?? firstE), grey = nightGreyFor(logE ?? firstE);
      const seen = [0, 0, 0], white = PICTURE_WHITE / 2 ** metered;
      let light = 0, dim = 0;
      for (let i = 0; i < levels.length; i++) {
        const l = 2 ** levels[i], y = lumOf(litAir.subarray(3 * i, 3 * i + 3)), cd = CD * l;
        const rods = eye * (ROD_HALF / (ROD_HALF + cd) * (1 - grey) + grey * (1 - smooth01(Math.log(cd / MESOPIC[0]) / Math.log(MESOPIC[1] / MESOPIC[0]))));
        const air = litHit[i] ? Math.min(1, ISUN * y / l) : 1, yl = litHit[i] ? lumOf(litLevel.subarray(3 * i, 3 * i + 3)) : 0;
        const red = meterBytes[4 * i + 2] / 255, blue = meterBytes[4 * i + 3] / 255, green = Math.max(0, 1 - red - blue);
        const ys = 0.2126 * red + 0.7152 * green + 0.0722 * blue, shown = Math.min(l, white);
        light += shown;
        dim += shown * rods;
        if (ys > 0) {
          const k = shown * (1 - rods) / ys;
          seen[0] += k * red;
          seen[1] += k * green;
          seen[2] += k * blue;
        }
        for (let c = 0; c < 3; c++) {
          const lit = litHit[i] ? air * litAir[3 * i + c] / (y * litDay.air[c]) + (yl > 0 ? (1 - air) * litLevel[3 * i + c] / (yl * litDay.level[c]) : 0) : litSky[3 * i + c];
          est[c] += l * ((1 - rods) * lit + rods);
        }
      }
      const share = light > 0 ? pictureShare(logE ?? target) * (1 - dim / light) : 0;
      const picture = share > 0 && Math.min(...seen) > 0 ? { along: placeOn(seen.map((v, c) => v * DAY_BALANCE[c])), share } : null;
      balTarget = lumOf(est) > 0 ? balanceFor(est, litDay, picture) : DAY_BALANCE;
      window.__picture = picture;
    };
    // How much less each block counts for being near the sun (log2, for
    // the highlights by day: see exposureFor), from the view it was metered
    // in: SUN_SHARE of its light within SUN_NEAR[0] degrees of the sun, all
    // of it from SUN_NEAR[1] degrees, at the block's middle. A camera lets
    // the sun's surroundings run into white, the bright edges of the clouds
    // before it among them, and exposes for the rest; held below white, they
    // kept the sky round them dark, sRGB about (48, 64, 96) beside thin
    // cirrus, where photographs show a lighter blue.
    const near = new Float64Array(METER[0] * METER[1]);
    // How far each block looks down: 0 from TOPS_SPAN degrees above the
    // horizontal, 1 from TOPS_SPAN below (sunlit tops: see exposureFor).
    const below = new Float64Array(METER[0] * METER[1]);
    // For the white balance: the light that falls on what each block
    // shows (litBy: the air's, and where its ray meets the planet the light
    // on the sea there), and daylight's lights (dayLights, made again with
    // the table of multiple scattering). litSky: for a block of the open
    // sky, its air's light against daylight's, along the line and, by the
    // haze's share, across it (alongLine).
    const litAir = new Float64Array(METER[0] * METER[1] * 3), litOut = [0, 0, 0];
    const litLevel = new Float64Array(METER[0] * METER[1] * 3), levelOut = [0, 0, 0];
    const litHit = new Uint8Array(METER[0] * METER[1]);
    const litSky = new Float64Array(METER[0] * METER[1] * 3), skyOut = [0, 0, 0];
    let litDay = null, litDayHaze = null, weighed = null;
    const weigh = p => {
      const v = view(), c = cameraOf(v), t = Math.tan(v.fov / 2), a = p.w / p.h, s = state.sun;
      if (litDayHaze !== builtHaze) {
        litDay = dayLights();
        litDayHaze = builtHaze;
      }
      // All of it hangs on the view, the lights and the eye's height only:
      // the same in straight flight and at rest, where it is not done again.
      const key = [...c, t, a, ...s, state.sunOn, ...state.moon, state.moonI, state.alt, state.cloud, state.haze, builtHaze].join();
      if (key === weighed) return;
      weighed = key;
      const r0 = RG + state.alt;
      for (let j = 0, i = 0; j < METER[1]; j++) {
        for (let k = 0; k < METER[0]; k++, i++) {
          const x = ((k + 0.5) / METER[0] * 2 - 1) * a * t, y = ((j + 0.5) / METER[1] * 2 - 1) * t;
          const dx = c[0] * x + c[3] * y + c[6], dy = c[1] * x + c[4] * y + c[7], dz = c[2] * x + c[5] * y + c[8];
          const deg = Math.acos(Math.min(1, (dx * s[0] + dy * s[1] + dz * s[2]) / Math.hypot(dx, dy, dz))) / RAD;
          near[i] = Math.log2(SUN_SHARE + (1 - SUN_SHARE) * smooth01((deg - SUN_NEAR[0]) / (SUN_NEAR[1] - SUN_NEAR[0])));
          below[i] = smooth01((TOPS_SPAN - Math.asin(dy / Math.hypot(dx, dy, dz)) / RAD) / (2 * TOPS_SPAN));
          // The light is followed for one block of each two by two, and
          // taken for the other three from it, but where the horizon runs
          // between them: some 4 ms a reading on the test machine, where
          // every block took 8.
          const n = Math.hypot(dx, dy, dz), up = dy / n, from = (j & ~1) * METER[0] + (k & ~1);
          const hit = meets(r0, up) ? 1 : 0;
          if (from !== i && litHit[from] === hit) {
            litHit[i] = hit;
            litAir.copyWithin(3 * i, 3 * from, 3 * from + 3);
            litLevel.copyWithin(3 * i, 3 * from, 3 * from + 3);
            litSky.copyWithin(3 * i, 3 * from, 3 * from + 3);
            continue;
          }
          litHit[i] = litBy(state.alt, dx / n, up, dz / n, litDay, litOut, levelOut) ? 1 : 0;
          litAir.set(litOut, 3 * i);
          if (litHit[i]) litLevel.set(levelOut, 3 * i);
          else {
            const y = lumOf(litOut);
            for (let c = 0; c < 3; c++) skyOut[c] = litOut[c] / (y * litDay.air[c]);
            litSky.set(alongLine(skyOut, litHaze, skyOut), 3 * i);
          }
        }
      }
    };
    // Meters the picture p. The meter is read at once (when: 'now'),
    // METER_LAG frames later ('later': poll), or by prime.
    const meterPicture = (p, when) => {
      // (With ?land=1, weighed for the sky as last placed: for the sky of each frame in flight, weighed again at each
      // reading, some 4 ms.)
      placed(() => weigh(p));
      gl.bindFramebuffer(gl.FRAMEBUFFER, blocks.target);
      gl.viewport(0, 0, METER[0], METER[1]);
      gl.useProgram(meter);
      gl.uniform3fv(meterDrawn[0], shownWith.balance);
      gl.uniform1f(meterDrawn[1], shownWith.look);
      gl.uniform1f(meterDrawn[2], shownWith.saturation);
      metered = shownWith.shown;
      bind(6, p.colour);
      gl.activeTexture(gl.TEXTURE0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.useProgram(prog);
      if (when === 'now') readMeter();
      else if (when === 'later') waiting = 0;
    };
    // The read in flight goes into a buffer of the GPU's (PIXEL_PACK_BUFFER)
    // and is taken once a fence says it is there: a plain read makes the
    // browser wait until the GPU has done everything asked of it so far,
    // and the GPU then stands idle while the next frame is made (a phone's,
    // busy for tens of ms a frame; and at max on Direct3D 11, where the plain
    // read cost some 6 % of the frames: see "The quality levels" in
    // docs/design.md).
    // Taking it still waits for the GPU process: Chrome 156 keeps no copy
    // ahead of the read (it warns that it dropped one), and the read held
    // the script 4 to 5 ms here, up to 110 ms, even with the fence passed
    // and with a new buffer for each read (measured November 2026). On a
    // phone those waits were most of the script's time ("start" in ?stats,
    // 8 ms a frame with a read every 200 ms), and a frame that waited
    // missed its turn. So the meter is read less often where its reads are
    // slow: they may hold the script for METER_SHARE of the time at most,
    // up to a read every METER_SLOW ms (readMs: how long the last one took).
    const pack = { buffer: gl.createBuffer(), fence: null, frames: 0 }, METER_WAIT = 12;
    const METER_SHARE = 0.05, METER_SLOW = 1000;
    let readMs = 0;
    const meterEvery = () => {
      const ms = Q.meterMs || METER_MS;
      return Math.min(Math.max(ms, readMs / METER_SHARE), Math.max(ms, METER_SLOW));
    };
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pack.buffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, meterBytes.length, gl.STREAM_READ);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const poll = () => {
      if (pack.fence) {
        // (After METER_WAIT frames it is taken anyway: some browsers tell
        // a fence has passed only on a later task, which a page stepped
        // frame by frame, as the tools step it, may not give.)
        if (gl.getSyncParameter(pack.fence, gl.SYNC_STATUS) !== gl.SIGNALED && ++pack.frames < METER_WAIT) return;
        gl.deleteSync(pack.fence);
        pack.fence = null;
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pack.buffer);
        const t0 = performance.now();
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, meterBytes);
        readMs = performance.now() - t0;
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        levelsOf();
        waiting = null;
        return;
      }
      if (waiting === null || ++waiting < METER_LAG) return;
      gl.bindFramebuffer(gl.FRAMEBUFFER, blocks.target);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pack.buffer);
      gl.readPixels(0, 0, METER[0], METER[1], gl.RGBA, gl.UNSIGNED_BYTE, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      pack.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      pack.frames = 0;
      gl.flush();
    };

    // The clouds' depth maps (see cloudShadow and columnDepth in fs): along
    // the light, on unit 14, SHADOW texels square, and straight up, on unit
    // 20, COLUMN texels square; each four layers of four heights. fs itself
    // draws them (shadowProg), a layer a draw: all of a map before a frame
    // whose light, altitude or clouds have changed (the column: whose
    // clouds have), and one layer a frame once the aircraft has flown
    // SHADOW_STALE km since it was drawn; until then the frames read each
    // layer where things were (uShadowShift, uColumnShift). Half floats
    // where the GPU can draw to them, else 8 bits.
    const SHADOW = Q.shadow, COLUMN = Q.column, SHADOW_STALE = Q.stale || 0.5;
    const S = {};
    // (Of the map's program p, into L: its uniforms, and its textures' units. Also for its program with CELLS.)
    const shadowUniforms = (p, L) => {
      gl.useProgram(p);
      for (const n of ['uRes', 'uAlt', 'uDir', 'uColumnMap', 'uLayer', 'uDrift', 'uPlace', 'uBigOn', 'uCloud', 'uLow', 'uLowTowers']) L[n] = gl.getUniformLocation(p, n);
      gl.uniform1i(gl.getUniformLocation(p, 'uNoise'), 2);
      gl.uniform1i(gl.getUniformLocation(p, 'uHeads'), 22);
      gl.uniform1i(gl.getUniformLocation(p, 'uTower'), 30);
      gl.uniform1i(gl.getUniformLocation(p, 'uWeather'), 3);
      gl.uniform1i(gl.getUniformLocation(p, 'uFar'), 12);
    };
    shadowUniforms(shadowProg, S);
    // (layered: a map's texture, of n layers, on its unit.)
    const layered = (m, n) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, m.target);
      gl.activeTexture(gl.TEXTURE0 + m.unit);
      for (const format of fine ? [gl.RGBA16F, gl.RGBA8] : [gl.RGBA8]) {
        m.texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, m.texture);
        gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, format, m.size, m.size, n);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
          [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) {
          gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);
        }
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, m.texture, 0, 0);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) break;
        gl.deleteTexture(m.texture);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.activeTexture(gl.TEXTURE0);
    };
    const depthMap = (unit, size, column) => {
      const m = { size, column, unit, target: gl.createFramebuffer(), texture: null, for: '', at: [[0, 0], [0, 0], [0, 0], [0, 0]] };
      layered(m, 4);
      gl.useProgram(prog);
      C('uniform1i', column ? 'uColumn' : 'uShadow', unit);
      gl.useProgram(shadowProg);
      return m;
    };
    const shadowMap = depthMap(14, SHADOW, false), columnMap = depthMap(20, COLUMN, true);
    gl.useProgram(prog);
    // The sky's light on the clouds (see uSkyLight in fs), on unit 27, 16 by
    // 3 texels: fs draws it (skyProg, stage 2) before a frame whose sun or haze has
    // changed. Half floats where the GPU can draw to them, else 8 bits (a
    // quarter of it).
    const skyLightTarget = gl.createFramebuffer();
    let skyLightFor = '', skyLightMap = null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, skyLightTarget);
    gl.activeTexture(gl.TEXTURE27);
    for (const format of fine ? [gl.RGBA16F, gl.RGBA8] : [gl.RGBA8]) {
      const map = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, map);
      gl.texStorage2D(gl.TEXTURE_2D, 1, format, 16, 3);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) {
        gl.texParameteri(gl.TEXTURE_2D, k, v);
      }
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, map, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) {
        C('uniform1f', 'uSkyEnc', format === gl.RGBA8 ? 4 : 1);
        skyLightMap = map;
        break;
      }
      gl.deleteTexture(map);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
    C('uniform1i', 'uSkyLight', 27);
    // The table of the air's light (see Q_AIR_LUT in fs), on unit 29: one 3D
    // texture of RGBA16F, LUT_AZ by LUT_EL by 13 LUT_N + 2 (LUT_N = LUT_S +
    // 6 slices in each of thirteen parts of its depth, and two spare layers:
    // the light in three, the depth in the fourth, the light
    // scattered once in the next three, the light of the sharp lobe from the
    // sun and from the moon in three each), filtered. airProg draws each
    // slice straight into its layers, seven parts and six in two draws
    // (LUT_MRT 7), or 4, 3, 4 and 2 in four (uLutPart 0 to 3), when the sun,
    // the moon, the haze, the height or the clouds have changed.
    const [LUT_AZ, LUT_EL, LUT_S] = Q.airLut || [0, 0, 0];
    // (Each draw into LUT_MRT targets: a part, or -1 and -2, the two spare
    // layers at the end of the texture, which nothing reads. ANGLE on Direct3D 11 compiles
    // the program again for each count of targets it draws into, 0.3 to 0.7
    // s each before the first picture.)
    const LUT_N = LUT_S + 6, LUT_PARTS = 13, LUT_DRAWS = LUT_MRT === 7 ? [[0, 1, 2, 3, 4, 5, 6], [7, 8, 9, 10, 11, 12, -1]] : [[0, 1, 2, 3], [4, 5, 6, -1], [7, 8, 9, 10], [11, 12, -1, -2]];
    // (With ?land=1, the frames over which a placing of the sky in flight
    // makes the table again, a part a frame (lut.job, from lut.next on): see
    // render.)
    const LUT_SPREAD = 16;
    let lut = null;
    if (airProg) {
      // (A framebuffer for each slice and draw, made once: its targets the
      // layers of that slice in the parts the draw writes.)
      lut = { targets: [], texture: gl.createTexture(), for: '', rest: '', job: null, next: 0 };
      gl.activeTexture(gl.TEXTURE29);
      gl.bindTexture(gl.TEXTURE_3D, lut.texture);
      gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RGBA16F, LUT_AZ, LUT_EL, LUT_PARTS * LUT_N + 2);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_3D, k, v);
      for (let sl = 0; sl < LUT_N; sl++) {
        for (const parts of LUT_DRAWS) {
          const t = gl.createFramebuffer();
          gl.bindFramebuffer(gl.FRAMEBUFFER, t);
          parts.forEach((k, i) => gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, lut.texture, 0, k < 0 ? LUT_PARTS * LUT_N - 1 - k : k * LUT_N + sl));
          gl.drawBuffers(parts.map((k, i) => gl.COLOR_ATTACHMENT0 + i));
          if (sl === 0) complete(`the table of the air (${parts.length} layers of an RGBA16F 3D texture)`);
          lut.targets.push(t);
        }
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.activeTexture(gl.TEXTURE0);
      C('uniform1i', 'uAirLut', 29);
    }
    // The light of the air that the sun and the moon make at a height of alt
    // km: the light's strength times the air's mean light there with it at
    // its elevation (airLevel). The table is kept in units of the stronger
    // (see uLutScale), and its azimuth is the stronger's. (In units of the
    // sun's strength alone, at the end of twilight, the sun 18 degrees down
    // and still counted at 0.97, the air's light was some 1e-8 of it, below
    // what half floats hold: it came out brighter and in steps, a bright
    // block at the horizon under a crescent moon.)
    const lutLights = alt => [state.sunOn * 2 ** airLevel(alt, state.elev),
      state.moonI * moonAirFor() * 2 ** airLevel(alt, Math.asin(state.moon[1]) / RAD)];
    const lutScale = alt => Math.max(...lutLights(alt), 1e-30);
    const lutLight = alt => { const [sun, moon] = lutLights(alt); return moon > sun ? state.moon : state.sun; };
    // The map of the tops (see uTops in fs), on unit 23, one texel for each
    // of the weather map's: fs draws it (topsProg) in two draws, the tops
    // over each texel into a first texture (on unit 24), then the highest of
    // them round each, for each amount of cloud. 8 bits, rounded up.
    const TOPS = 1024;
    gl.useProgram(topsProg);
    const uCloudTops = gl.getUniformLocation(topsProg, 'uCloud'), uTopsPass = gl.getUniformLocation(topsProg, 'uTopsPass');
    const uLowTops = gl.getUniformLocation(topsProg, 'uLow'), uLowTowersTops = gl.getUniformLocation(topsProg, 'uLowTowers');
    // (Its textures' units, the weather map's and the noise's, are the fixed
    // uniforms, set below as on the other programs of fs. Set here by hand,
    // the noise's was left out from #113 on: the map read the heaps' discs
    // from unit 0, which holds no 3D texture, and stood at the smallest
    // domes' height. The march strode through every heap above it, and a
    // heap or a tower beyond the eye's height was cut off flat, see-through
    // above the cut, with blocks along it.)
    gl.uniform1i(gl.getUniformLocation(topsProg, 'uTopsIn'), 24);
    const tops = [24, 23].map(unit => {
      const t = { texture: gl.createTexture(), target: gl.createFramebuffer() };
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t.texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, TOPS, TOPS);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.texture, 0);
      return t;
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.useProgram(prog);
    C('uniform1i', 'uTops', 23);
    let topsFor = null;
    const uResTops = gl.getUniformLocation(topsProg, 'uRes');
    const drawTops = (cloud, key) => {
      gl.useProgram(topsProg);
      gl.uniform1f(uCloudTops, cloud);
      gl.uniform4fv(uLowTops, lowUniform());
      gl.uniform1f(uLowTowersTops, state.low.towers);
      gl.viewport(0, 0, TOPS, TOPS);
      gl.uniform2f(uResTops, TOPS, TOPS);
      // (The first texture is on its unit only while the second draw reads it.)
      tops.forEach((t, pass) => {
        gl.activeTexture(gl.TEXTURE24);
        gl.bindTexture(gl.TEXTURE_2D, pass ? tops[0].texture : null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, t.target);
        gl.uniform1f(uTopsPass, pass);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      });
      gl.activeTexture(gl.TEXTURE0);
      gl.useProgram(prog);
      topsFor = key;
    };
    C('uniform1i', 'uPasses', 16);
    C('uniform1i', 'uPassDepth', 17);
    for (const p of [ciProg, cloudProg, skyProg, airProg, topsProg]) if (p) fixedFor(p);
    // The middle clouds, once their programs are compiled: the fixed
    // uniforms, the map's own, and a fifth layer in the light's map for
    // their depth straight up (the map is made anew, and drawn again).
    const midSetup = () => {
      // (The table's program drawn once into as many targets as the table has: see warm. On a unit that holds
      // nothing: warm binds its pixels there, and leaves none bound.)
      if (mid.air && mid.air !== airProg) {
        gl.activeTexture(gl.TEXTURE31);
        warm(mid.air, LUT_MRT);
        gl.activeTexture(gl.TEXTURE0);
      }
      for (const p of [mid.scene, mid.pass, mid.air]) if (p && p !== prog && p !== airProg) fixedFor(p);
      midUniforms(mid.map, mid.pass, mid.U);
      gl.deleteTexture(shadowMap.texture);
      layered(shadowMap, 5);
      shadowMap.for = '';
      if (cells && cells.ready) cellsSetup();
      mid.ready = true;
    };
    // (Of their map's program and their pass's: the map's uniforms into U, and the textures' units. Also for their
    // programs with CELLS.)
    const midUniforms = (map, pass, U) => {
      gl.useProgram(map);
      for (const n of ['uRes', 'uAlt', 'uDrift', 'uPlace', 'uBigOn', 'uMid', 'uMidRolls']) U[n] = gl.getUniformLocation(map, n);
      for (const [n, unit] of [['uNoise', 2], ['uHeads', 22], ['uWeather', 3], ['uFar', 12], ['uRolls', 25]]) gl.uniform1i(gl.getUniformLocation(map, n), unit);
      // (The pass reads the rolls too; the scene and the air's table do not.)
      gl.useProgram(pass);
      gl.uniform1i(gl.getUniformLocation(pass, 'uRolls'), 25);
      gl.useProgram(prog);
    };
    // Whether all of the programs in `list` are compiled (asked without waiting), and the compiler's message, thrown,
    // if one of them failed.
    const through = list => !parallel || list.every(p => gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR));
    const checked = list => {
      for (const entry of programs) if (list.includes(entry[0])) check(entry);
    };
    // The programs with CELLS, once compiled (see cells): set up as the others, the middle clouds' once those are.
    const cellsSetup = () => {
      if (!cells.ready) {
        fixedFor(cells.scene);
        fixedFor(cells.cloud);
        shadowUniforms(cells.shadow, cells.S);
        gl.useProgram(prog);
        cells.of.set(prog, cells.scene).set(cloudProg, cells.cloud).set(shadowProg, cells.shadow);
        cells.ready = true;
      }
      if (cells.mid && !cells.mid.ready && mid && through(cellsMidList())) {
        try {
          checked(cellsMidList());
        } catch (err) {
          cellsFailed(err);
          return;
        }
        if (cells.mid.scene !== cells.scene) fixedFor(cells.mid.scene);
        fixedFor(cells.mid.pass);
        midUniforms(cells.mid.map, cells.mid.pass, cells.U);
        cells.of.set(mid.scene, cells.mid.scene).set(mid.pass, cells.mid.pass).set(mid.map, cells.mid.map);
        cells.mid.ready = true;
      }
    };
    // (On a page that starts over CELLS_KM: ready from the first picture, with no ease.)
    if (cells && !cells.failed) {
      cellsSetup();
      cells.since = -Infinity;
      cells.ease = 1;
    }
    if (mid) midSetup();
    // The share of the weather map read turned by cell at the height alt (uBigOn.y in fs, see mapCells there):
    // orbitShare, once the programs with CELLS are done, from 0 over CELLS_EASE ms after (ease, set a frame at a
    // time); 0 while they are not, or failed.
    // (Held at 0 too while the middle clouds draw and their programs with CELLS are still compiling, and while
    // ?stats=bench3 draws its variants of the scene and the low clouds' pass, which have none with CELLS.)
    const cellsShare = alt => (cells && cells.ready && !cells.failed && !cellsMidWait() && sceneUse === prog && cloudUse === cloudProg ? orbitShare(alt) * cells.ease * cells.ease * (3 - 2 * cells.ease) : 0);
    // The program with CELLS in place of p where the share t is over 0 (p itself where there is none).
    const variant = (p, t) => (t > 0 && cells.of.get(p)) || p;
    // The eye over CELLS_KM: the programs with CELLS are linked, and asked a frame at a time whether they are done
    // (as the middle clouds', see midWanted), and the frames go on with the others meanwhile. If one fails, the page
    // stays without them. Returns true while they are waited for.
    // (Also those of the middle clouds, linked once their slider is raised, where the middle clouds draw before
    // these are done: see midWanted. Their share comes in again once they are.)
    const cellsWanted = now => {
      if (cells && (cells.failed || (cells.ready && !cellsMidWait()))) return false;
      try {
        if (!cells) {
          cellsLink();
          gl.flush();
        }
        const list = cellsList();
        if (!through(list)) return true;
        checked(list);
        cellsSetup();
        if (cells.failed) return false;
        cells.since = now;
        mark('programs with cells built');
      } catch (err) {
        cellsFailed(err);
      }
      return false;
    };
    // The slider raised from 0 on a page that began without middle clouds:
    // their programs are compiled now, and the frames go on without the
    // layer until all of them are done (asked a frame at a time, as while the
    // page loads: with KHR_parallel_shader_compile nothing waits for the
    // compiler; without it the first frame after waits, once, as for the
    // cirrus). If one fails, the page stays without middle clouds.
    // Returns true while they are waited for.
    const midWanted = () => {
      if (midFailed || (mid && mid.ready)) return false;
      try {
        // The map of the rolls first, from the frame the slider is raised in: its small programs (on Direct3D 11
        // from the store, see `ahead`), then a batch of its draws a frame (see rollParts), while the worker and
        // the compilers are at the layer's long programs. (Started with those programs' links, once the worker was
        // done, its frames came after the wait: the layer some half a second later on Direct3D 11.)
        // (canRoll, in rollLink: asked in this frame, not with the links below. Its answer waits for the GPU to be
        // through the last frame, and that made the links' frame, the longest of the wait, a fifth longer.)
        if (!roll) {
          roll = rollLink();
          gl.flush();
        }
        if (!roll.more && (!roll.progs || through(Object.values(roll.progs)))) {
          if (roll.progs) checked(Object.values(roll.progs));
          else noRolls();
          roll.more = roll.progs ? batcher(rollParts(roll.progs), () => {}, true) : () => false;
        }
        const growing = !roll.more || roll.more();
        gl.useProgram(prog);
        if (!mid) {
          // (While the worker compiles them, this context waits for it; for a
          // minute at most.)
          if (ahead && !ahead.done && (!ahead.at || performance.now() - ahead.at < 60000)) return true;
          mid = midLink();
          // (With theirs with CELLS, where the page has those: see cells.)
          if (cells && !cells.failed) cells.mid = cellsMidLink();
          gl.flush();
        }
        const progs = [mid.scene, mid.pass, mid.map, mid.air].filter(Boolean);
        // (Waits for theirs with CELLS only where the share of those is drawn: under ORBIT_KM[0] the layer comes in
        // with the plain programs, and those with CELLS are set up once done, see cellsWanted.)
        const withCells = cells && cells.mid && !cells.failed && cells.ready && orbitShare(state.alt) > 0 ? cellsMidList() : [];
        if (growing || !through(progs) || !through(withCells)) return true;
        checked(progs);
        try {
          checked(withCells);
        } catch (err) {
          cellsFailed(err);
        }
        midSetup();
        mark('middle clouds built');
      } catch (err) {
        midFailed = true;
        console.error(err);
      }
      return false;
    };
    // (The scene's and the low clouds' programs that draw uses: other
    // variants only for ?stats=bench3.)
    let sceneUse = prog, cloudUse = cloudProg, ciUse = null, benchRepeat = 1, benchSkip = {};
    // A picture of w by h pixels: `old` if it has that size, else a new one
    // in its place. The frame (`depth`) keeps its distances as its depth
    // (see distanceCode), the pictures as a second target.
    const picture = (old, w, h, depth = false) => {
      if (old && old.w === w && old.h === h) return old;
      if (old) {
        gl.deleteFramebuffer(old.target);
        gl.deleteTexture(old.colour);
        gl.deleteTexture(old.aux);
      }
      const p = { w, h, target: gl.createFramebuffer(), colour: gl.createTexture(), aux: gl.createTexture() };
      gl.activeTexture(gl.TEXTURE6);
      for (const [texture, format, filter] of [[p.colour, fine ? gl.RGBA16F : gl.RGBA8, gl.LINEAR], [p.aux, depth ? gl.DEPTH_COMPONENT32F : gl.RGBA8, gl.NEAREST]]) {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      }
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, p.target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, p.colour, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, depth ? gl.DEPTH_ATTACHMENT : gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, p.aux, 0);
      gl.drawBuffers(depth ? [gl.COLOR_ATTACHMENT0] : [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      if (fine && gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        fine = false;                                  // the extension did not keep its word
        p.w = 0;
        return picture(p, w, h, depth);
      }
      complete(depth ? 'the frame (and its depth, DEPTH_COMPONENT32F)' : 'a picture');
      return p;
    };
    // The first stage of the clouds' light, for a frame of w by h pixels:
    // its last four maps (see uLightMap in fs), the layers of a texture half
    // as wide and high, of four 32-bit integers a texel, each two half
    // floats, on unit 18; and for each layer, how it was drawn (`drawn`,
    // null where it may not be read) and the layer drawn last (`newest`).
    const lightMap = (old, w, h) => {
      const hw = Math.ceil(w / (2 * Q.pass)), hh = Math.ceil(h / (2 * Q.pass));
      if (old && old.w === hw && old.h === hh) return old;
      if (old) {
        old.targets.forEach(t => gl.deleteFramebuffer(t));
        gl.deleteTexture(old.texture);
      }
      const m = { w: hw, h: hh, targets: [], texture: gl.createTexture(), drawn: [null, null, null, null], newest: 0 };
      gl.activeTexture(gl.TEXTURE18);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, m.texture);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA32UI, hw, hh, 4);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
      gl.activeTexture(gl.TEXTURE0);
      for (let l = 0; l < 4; l++) {
        m.targets.push(gl.createFramebuffer());
        gl.bindFramebuffer(gl.FRAMEBUFFER, m.targets[l]);
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, m.texture, 0, l);
      }
      complete('the first stage of the clouds\' light (RGBA32UI)');
      return m;
    };
    // The uniforms of the four maps (see uMapCam in fs), for the view v.
    const lightMapUniforms = (m, v) => {
      const cams = new Float32Array(36), ways = new Float32Array(16), views = new Float32Array(12);
      // (The pixel of each 2 by 2 whose ray each layer draws: all four in turn: see `layer` in drawFrame.)
      const shift = l => [(l ^ l >> 1) & 1, l >> 1 & 1];
      m.drawn.forEach((d, l) => {
        // (A layer not drawn since the view or the light changed (its w 0):
        // a camera and a frame that the shader can work with all the same.
        // With zeros there it divided 0 by 0, and only Direct3D's
        // max(NaN, 0) is sure to give 0.)
        if (!d) {
          cams.set([1, 0, 0, 0, 1, 0, 0, 0, 1], 9 * l);
          views.set([1, 1, 1], 3 * l);
          return;
        }
        cams.set(d.cam, 9 * l);
        ways.set([wrapped(state.drift[0] - d.drift[0]), v.alt - d.alt, wrapped(state.drift[1] - d.drift[1]), 1], 4 * l);
        views.set([d.w, d.h, d.tan], 3 * l);
      });
      return [['uniform1i', 'uMapNew', m.newest], ['uniform2fv', 'uMapNewShift', shift(m.newest)], ['uniformMatrix3fv', 'uMapCam', false, cams],
        ['uniform4fv', 'uMapWay', ways], ['uniform3fv', 'uMapView', views], ['uniform2fv', 'uMapShift', [0, 1, 2, 3].flatMap(shift)]];
    };
    let light = null;
    // The new frame, and two pictures that take turns: the one so far is
    // read while the next is drawn.
    let shot = null, turn = 0, drawn = 0;
    const pictures = [null, null];
    // What the first frame was drawn from when prime drew it (see there).
    let primed = null;
    const bind = (unit, texture) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
    };
    // What the last frame showed, to tell what has changed since.
    let camPast = null, driftPast = [0, 0], altPast = 0, lookPast = '';
    // The altitude the picture is of: in flight a climb moves the eye
    // (way[1]), and the past is moved along with it as over the sea; a jump
    // of the altitude in flight of more than CLIMB_STEP besides the flight's
    // own climb (state.climbed), any change at rest, and a new start of the
    // picture (reset) are a new scene, as a change of the light. A step of
    // the altitude slider is 20 m up to 13 km (ALT_STEP) and 37 to 112 m
    // above: in flight a step under 50 m is moved along as a climb of that
    // much, which the past follows (a climb of 15 degrees at 900 km/h makes
    // 20 m in 0.3 s), and only the larger ones relight. (Before, any change
    // over CLIMB_STEP was a jump: a climb of 15 degrees passes 50 m a frame
    // from 6955 km/h on in frames of 0.1 s, and each frame of it was drawn
    // anew.)
    const CLIMB_STEP = 0.05;
    let altSeen = 0, climbedPast = 0;
    // Frames drawn since anything moved or changed, and since the light changed.
    let calm = 0, relit = RELIGHT + 1, lastStir = -1e9, still = 0, mapSoft = 0;
    // The exposure moves towards the meter's target (adapting) in the page's
    // time (then, ms), and the white balance (tinting); restart: the next
    // frame begins the picture again.
    let adapting = false, tinting = false, then = null, restart = false, meteredAt = -1e9;
    // While the view moves or changes, the picture is drawn smaller than
    // the canvas if frames take long (scale, down to the level's minScale:
    // at max never, the picture comes first); at rest it is drawn in full.
    // The wall clock tells how long frames take, while one follows another.
    // (At max it shrank, as at the other levels: a few slow frames, while a
    // slider moved, took it down, and in flight at 30 frames a second, too
    // slow to grow back, it stayed down, stretched to the screen and soft.)
    let scale = fixedScale || 1, clock = 0, span = 0, count = 0, slow = 0, chained = false, pinnedScale = 0;
    // The size a growth made too slow (ceiling, until ceilingUntil; 0: none;
    // tooLarge: the last such size), how long the next one holds, the
    // measures since the last growth and the size before it.
    let ceiling = 0, ceilingUntil = 0, tooLarge = Infinity, hold = SCALE_HOLD, sinceGrow = Infinity, grownFrom = 1;
    // A frame smaller than the picture gives each of its pixels less (see
    // UPSCALE in "mean"): a still takes more frames to settle, by the ratio
    // of their pixels, and in motion the past counts for as many frames'
    // worth of time as at full size.
    const settleFrames = Math.round(SETTLE / (Q.frame * Q.frame)), motionTrust = (IN_MOTION - 1) * Q.frame;
    // Low-discrepancy offsets within the pixel.
    const halton = (i, b) => { let f = 1, r = 0; for (; i > 0; i = Math.floor(i / b)) { f /= b; r += f * (i % b); } return r; };
    const wrapped = x => ((x + 1.5 * WEATHER_KM) % WEATHER_KM) - 0.5 * WEATHER_KM;

    // Draws a frame, if the picture can still gain from one. Returns true
    // while more frames are needed. probe: see prime.
    // (What the last frame drew, for ?stats; drew: a frame was drawn.)
    let sizes = null, drew = false, full = [1, 1];
    // (For ?stats: the script's time since the last lap, by part.)
    let lapAt = 0;
    const lap = name => {
      if (!parts) return;
      const t = performance.now();
      if (name) parts.lap(name, t - lapAt);
      lapAt = t;
    };
    const drawFrame = (fresh, now, probe) => {
      lap('');
      const fitted = fit();
      if (!fitted) return false;
      const v = view(), cam = cameraOf(v);
      lap('start');
      poll();
      lap('read');
      const dt = then === null ? 0 : Math.min(Math.max(now - then, 0), 100) / 1000;
      then = now;
      if (target !== null && logE !== null && pin === null) {
        // Fast towards less light (a brighter view), slower towards more. It
        // stops within ADAPT_STOP stops and starts again beyond ADAPT_START,
        // so that the noise of the picture does not keep the drawing going
        // at rest. In flight, which draws anyway, it keeps within
        // ADAPT_TRACK: it then neither lags the place by up to ADAPT_START
        // nor stops ADAPT_STOP short of the meter, which left the flown
        // picture 0.01 to 0.02 stops darker than a still at the place
        // reached (the flight check).
        const d = target - logE;
        adapting = Math.abs(d) > (state.speed > 0 ? ADAPT_TRACK : adapting ? ADAPT_STOP : ADAPT_START);
        if (adapting) logE += d * (1 - Math.exp(-dt / (d < 0 ? ADAPT_FAST : ADAPT_SLOW)));
      }
      // The white balance follows the meter's in the same way (in log),
      // and keeps the frames drawing while it moves.
      if (bal !== null) {
        const f = 1 - Math.exp(-dt / BALANCE_TIME);
        const step = bal.map((b, c) => Math.log(balTarget[c] / b));
        tinting = step.some(v => Math.abs(v) > BALANCE_STILL);
        if (tinting) bal = bal.map((b, c) => b * Math.exp(f * step[c]));
      }
      const way = [wrapped(state.drift[0] - driftPast[0]), v.alt - altPast, wrapped(state.drift[1] - driftPast[1])];
      // Start again without a past: at first, when the canvas has changed,
      // and when the place jumps (a weather chosen in the panel moves it;
      // a frame of flight goes at most 0.83 km: 30 000 km/h for 0.1 s).
      const reset = restart || !camPast || fitted === 2 || Math.hypot(way[0], way[2]) > 1;
      restart = false;
      const flying = state.speed > 0;
      if (reset || !flying || Math.abs(way[1] - (state.climbed - climbedPast)) > CLIMB_STEP) altSeen = v.alt;
      // (The middle clouds: none until they are built, see midWanted.)
      const midWait = state.mid > 0 && midWanted(), midOn = !!mid && mid.ready && state.mid > 0;
      // (The programs with CELLS: from CELLS_KM up, see cellsWanted; their share's ease goes on a frame at a time.)
      const cellsWait = v.alt > CELLS_KM && cellsWanted(now);
      if (cells && cells.ready) cells.ease = Math.min(1, (now - cells.since) / CELLS_EASE);
      const turned = cellsShare(v.alt), easing = turned > 0 && cells.ease < 1;
      // (The land's tiles as they come and fade in: like the exposure moving, the picture follows them within a few
      // frames, without starting its mean again: counted in the look, every tile restarted it, and a flight showed
      // the clouds' grain for half a second.)
      if (LAND_ON) landTick(now);
      const landEasing = LAND_ON && (land.fading > 0 || land.version !== land.seen);
      if (LAND_ON) land.seen = land.version;
      if (LAND_ON) landSay(landEasing);
      if (LAND_ON) landSayPlace(now);
      const look = [state.time, state.day, state.moonAge, state.lat, state.lon, state.clock, state.haze, builtHaze, state.wind, state.cirrus, altSeen, v.cloud, lowKey(), midOn ? midKey() : '', turned, ...(LAND_ON ? [land.state] : [])].join();
      const moved = flying || (!reset && cam.some((c, i) => c !== camPast[i]));
      const lit = !reset && look !== lookPast;
      if (!reset && !moved && !lit && !adapting && !tinting && !landEasing && calm >= settleFrames + RELIGHT) return midWait || cellsWait || easing;   // settled (the frames go on, undrawn, while the middle clouds' programs compile)
      if (moved || lit) lastStir = now;
      const small = now - lastStir < 150 ? scale : 1;
      // The picture (pw by ph), and the frame (w by h): smaller by the
      // level's `frame` (see UPSCALE in the shader "mean").
      // (A frame smaller than the picture: the picture stays at the
      // drawn size, and only the frame shrinks with the scale; drawn
      // smaller, the picture was stretched to the screen, and blurred.)
      const [dw, dh] = drawSize;
      const pw = Q.frame < 1 ? dw : Math.max(1, Math.round(dw * small)), ph = Q.frame < 1 ? dh : Math.max(1, Math.round(dh * small));
      const w = Q.frame < 1 ? Math.max(1, Math.round(dw * small * Q.frame)) : pw, h = Q.frame < 1 ? Math.max(1, Math.round(dh * small * Q.frame)) : ph;
      // (A frame smaller than the picture is drawn into the lower left of
      // targets as large as at full scale, `full`: a change of the scale
      // then makes no new targets. Made anew at each step, as before, their
      // checks of the framebuffers waited for the GPU, some 100 ms on a
      // phone.)
      full = Q.frame < 1 ? [Math.max(1, Math.round(dw * Q.frame)), Math.max(1, Math.round(dh * Q.frame))] : [w, h];
      shot = picture(shot, full[0], full[1], true);
      drew = true;
      const cur = pictures[turn] = picture(pictures[turn], pw, ph);
      const past = pictures[1 - turn] || (pictures[1 - turn] = picture(null, pw, ph));
      // A sharper picture than the past one, at rest: the past counts as one frame.
      const grown = !reset && !moved && cur.w > past.w;
      still = reset || moved ? 0 : still + 1;
      // (The first stage's soft read in motion: see uMapSoft in fs.)
      mapSoft = reset ? 0 : moved ? Math.min(1, mapSoft + 0.5) : Math.max(0, mapSoft - 0.125);
      if (reset) {
        calm = 0;
        relit = RELIGHT + 1;
      } else if (lit) {
        calm = relit = 0;
      } else if (grown) {
        calm = 0;
        relit = Math.min(relit + 1, RELIGHT);
      } else {
        relit++;
        calm = moved || adapting || tinting || landEasing ? 0 : calm + 1;
      }
      // How many frames the past may count for (the shader keeps count, up to
      // 64). While the exposure moves, as while the view does: the picture
      // then follows it within a few frames.
      const trust = reset ? 0 : relit <= RELIGHT ? 1 : moved || adapting || tinting || landEasing ? motionTrust * Math.min(1, wayHeld(v.alt) / Math.hypot(...way)) : 63;
      const steps = fine ? 2048 : 255;                 // every half float up to 1 is a multiple of 1/2048
      const pass = drawn % 64;

      lap('targets');
      if (state.cirrus > 0) buildIce();
      // The frame. New noise for each: where the ray crosses the pixel, and
      // where its samples lie.
      const k = drawn++ % 1024 + 1;
      const jitter = [halton(k, 2) - 0.5, halton(k, 3) - 0.5];
      // The layer that the first stage of the clouds' light draws (see
      // uLightMap in fs): its rays go through one pixel of each 2 by 2, all
      // four in turn, one a frame. They cross their pixels at a jitter of
      // the layer's own, by its own count (k >> 2), so that over its frames
      // they cover them evenly: halton(k, 2)'s first two digits are k's two
      // lowest bits, and with the frame's jitter each layer's rays fell in
      // one quarter of their pixels across.
      const layer = k % 4, own = (k >> 2) + 1;
      const each = [['uniform2f', 'uJitter', ...jitter], ['uniform1f', 'uPass', pass],
        ['uniform2f', 'uMapJitter', halton(own, 2) - 0.5, halton(own, 3) - 0.5], ['uniform1f', 'uMapSoft', mapSoft],
        ...(Q.ciPass > 1 ? [['uniform2f', 'uPassJitter', halton(k, 5) - 0.5, halton(k, 7) - 0.5]] : []),
        // (The middle clouds' record, once they are built, an amount of 0 too: the scene of a page that began with
        // them reads it. uSteps: the scene's own program has it set below.)
        ...(mid && mid.ready ? [['uniform4fv', 'uMid', midUniform()], ['uniform1f', 'uMidRolls', state.midLayer.rolls], ['uniform1f', 'uSteps', steps]] : []),
        // (The scene with CELLS has no uSteps of its own set either.)
        ...(turned > 0 ? [['uniform1f', 'uSteps', steps]] : [])];
      gl.uniform1f(uSteps, steps);
      // The map of the tops, for this frame's clouds.
      const topsKey = [v.cloud, lowKey()].join();
      if (v.cloud > 0 && topsKey !== topsFor) drawTops(v.cloud, topsKey);
      // The table of the air's light, for this frame's light, air and height.
      // (And where the weather at large thins a place in view, the place to 20 km: the table's mean shade of the
      // clouds follows it, see shadeMean in fs.)
      // (With ?land=1, for the sky as last placed: see placed. A placing in flight, where nothing else has changed,
      // has the table made again a part a frame, LUT_SPREAD frames for the whole, each part for the lights of its
      // frame: the table is the same for the lights turned round the vertical, as the scene reads it from the
      // stronger light's azimuth (uLutLight, this frame's), and the parts made a frame apart differ by what the
      // lights' heights change in a frame. Made at once, the frame that made it took 5.4 ms more on Direct3D 11.)
      const lutSky = lut ? placed(() => [...state.sun, state.sunOn, ...state.moon, state.moonI * moonAirFor(), ...state.light, state.lightShare]).join() : '';
      const lutRest = lut ? [state.haze, builtHaze, v.alt, v.cloud, midOn ? midKey() : '', ...(bigOn(v.alt) ? state.place.map(c => Math.round(c / 20)) : [])].join() : '';
      const lutKey = `${lutSky}|${lutRest}`;
      // (Draws count of the table's lut.targets from the from-th, round.)
      const drawLut = (from, count) => {
        // (Not read while drawn into.)
        gl.activeTexture(gl.TEXTURE29);
        gl.bindTexture(gl.TEXTURE_3D, null);
        gl.activeTexture(gl.TEXTURE0);
        // (The view's uniforms once, with the first draw; then only the slice.)
        const air = midOn ? mid.air : airProg, draws = LUT_DRAWS.length, uSlice = place(air, 'uLutSlice'), uPart = place(air, 'uLutPart');
        for (let j = 0; j < count; j++) {
          const i = (from + j) % lut.targets.length, sl = Math.floor(i / draws), part = i % draws;
          gl.bindFramebuffer(gl.FRAMEBUFFER, lut.targets[i]);
          if (!j) draw(v, cam, LUT_AZ, LUT_EL, [...each, ['uniform1f', 'uLutScale', lutScale(v.alt)], ['uniform3fv', 'uLutLight', lutLight(v.alt)], ['uniform1f', 'uLutSlice', sl], ['uniform1f', 'uLutPart', part]], 3);
          else {
            gl.useProgram(air);
            gl.uniform1f(uSlice, sl);
            gl.uniform1f(uPart, part);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
          }
        }
        gl.useProgram(prog);
        gl.activeTexture(gl.TEXTURE29);
        gl.bindTexture(gl.TEXTURE_3D, lut.texture);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindFramebuffer(gl.FRAMEBUFFER, shot.target);
      };
      if (lut && lutKey !== lut.for) {
        if (LAND_ON && state.placed.flown && lut.for && lutRest === lut.rest) {
          if (!lut.job || lut.job.key !== lutKey) lut.job = { key: lutKey, left: lut.targets.length };
        } else {
          drawLut(0, lut.targets.length);
          lut.for = lutKey;
          lut.job = null;
        }
        lut.rest = lutRest;
      }
      if (lut && lut.job) {
        const n = Math.min(lut.job.left, Math.ceil(lut.targets.length / LUT_SPREAD));
        drawLut(lut.next, n);
        lut.next = (lut.next + n) % lut.targets.length;
        if (!(lut.job.left -= n)) {
          lut.for = lut.job.key;
          lut.job = null;
        }
      }
      // The sky's light on the clouds, for this frame's sun and haze (with ?land=1, as last placed).
      const skyKey = v.cloud > 0 || midOn ? placed(() => [...state.sun, state.sunOn, state.haze, builtHaze]).join() : '';
      if (skyKey && skyKey !== skyLightFor) {
        // (Its unit is free while the draw writes it; draw expects unit 0.)
        bind(27, null);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindFramebuffer(gl.FRAMEBUFFER, skyLightTarget);
        draw(v, cam, 16, 3, each, 2);
        gl.bindFramebuffer(gl.FRAMEBUFFER, shot.target);
        bind(27, skyLightMap);
        gl.activeTexture(gl.TEXTURE0);
        skyLightFor = skyKey;
      }
      // The depth maps, for this frame's light and clouds, and a place near
      // enough: all of a map whose light or clouds have changed, else the
      // first layer that is stale (flown too far), one a frame. (With
      // ?land=1, for the light as last placed; a placing in flight, where
      // only the light's way has changed (rest: the rest), leaves the light's
      // layers stale (m.old), each drawn again in its turn, a layer a frame,
      // for this frame's light: drawn at once, the frame took some 2 ms more.)
      const [shade, shadeRest] = placed(() => v.cloud > 0 && state.lightI > 0
        ? [[v.alt, v.cloud, lowKey(), ...state.light, turned].join(), [v.alt, v.cloud, lowKey(), turned, state.light === state.sun].join()] : ['', '']);
      const columnKey = v.cloud > 0 ? [v.cloud, lowKey(), turned].join() : '';
      const maps = [[shadowMap, shade, state.light, shadeRest], [columnMap, columnKey, [0, 1, 0], columnKey]];
      const shiftOf = at => [wrapped(state.drift[0] - at[0]), wrapped(state.drift[1] - at[1])];
      const drawLayer = (m, dir, layer) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, m.target);
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, m.texture, 0, layer);
        gl.viewport(0, 0, m.size, m.size);
        const sp = variant(shadowProg, turned), L = sp === shadowProg ? S : cells.S;
        gl.useProgram(sp);
        gl.uniform2f(L.uRes, m.size, m.size);
        gl.uniform1f(L.uAlt, v.alt);
        gl.uniform3fv(L.uDir, dir);
        gl.uniform1f(L.uColumnMap, m.column ? 1 : 0);
        gl.uniform1f(L.uLayer, layer);
        gl.uniform2fv(L.uDrift, state.drift);
        gl.uniform2fv(L.uPlace, state.place);
        gl.uniform2f(L.uBigOn, bigOn(v.alt), turned);
        gl.uniform1f(L.uCloud, v.cloud);
        gl.uniform4fv(L.uLow, lowUniform());
        gl.uniform1f(L.uLowTowers, state.low.towers);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.useProgram(prog);
        gl.bindFramebuffer(gl.FRAMEBUFFER, shot.target);
        m.at[layer] = [state.drift[0], state.drift[1]];
        if (m.old) m.old[layer] = false;
      };
      // The middle clouds' depth straight up, layer 4 of the light's map
      // (see MID_MAP in fs): for this frame's layer, and when flown too far,
      // as any layer.
      const drawMid = () => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, shadowMap.target);
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, shadowMap.texture, 0, 4);
        gl.viewport(0, 0, shadowMap.size, shadowMap.size);
        const mp = variant(mid.map, turned), L = mp === mid.map ? mid.U : cells.U;
        gl.useProgram(mp);
        gl.uniform2f(L.uRes, shadowMap.size, shadowMap.size);
        gl.uniform1f(L.uAlt, v.alt);
        gl.uniform2fv(L.uDrift, state.drift);
        gl.uniform2fv(L.uPlace, state.place);
        gl.uniform2f(L.uBigOn, bigOn(v.alt), turned);
        gl.uniform4fv(L.uMid, midUniform());
        gl.uniform1f(L.uMidRolls, state.midLayer.rolls);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.useProgram(prog);
        gl.bindFramebuffer(gl.FRAMEBUFFER, shot.target);
        mid.at = [state.drift[0], state.drift[1]];
      };
      const midFor = midOn ? [midKey(), altSeen, turned].join() : '';
      if (midOn && midFor !== mid.for) {
        drawMid();
        mid.for = midFor;
      }
      // A layer more than three times SHADOW_STALE out of date (late) goes
      // first, the most out of date. The first stale one alone starves the
      // last in the order when a frame flies far: the light's layers grow
      // stale again before the column's and the middle clouds' map get
      // their turn, and those were never drawn again (at 30 000 km/h in
      // frames of 16 ms; at 3000 km/h in frames over 76 ms, 13 a second,
      // with the middle clouds, over 86 ms without). Where the first stale
      // one keeps every layer within 1.5 km (900 km/h at any frame time,
      // 3000 km/h at 13 frames a second or more), the order is as before.
      let stale = null, late = null, lateBy = 3 * SHADOW_STALE;
      for (const [m, key, dir, rest] of maps) {
        if (!key) continue;
        if (key !== m.for) {
          if (LAND_ON && state.placed.flown && m.for && rest === m.rest) m.old = [true, true, true, true];
          else for (let layer = 0; layer < 4; layer++) drawLayer(m, dir, layer);
          m.for = key;
          m.rest = rest;
        }
        for (let layer = 0; layer < 4; layer++) {
          // (A layer of an old light counts as stale, not late.)
          const by = Math.max(Math.hypot(...shiftOf(m.at[layer])), m.old && m.old[layer] ? 2 * SHADOW_STALE : 0);
          if (!stale && by > SHADOW_STALE) stale = [m, dir, layer];
          if (by > lateBy) [late, lateBy] = [[m, dir, layer], by];
        }
      }
      const midBy = midOn ? Math.hypot(...shiftOf(mid.at)) : 0;
      if (midBy > lateBy) late = 'mid';
      if (!benchSkip.maps) {
        if (late === 'mid') drawMid();
        else if (late) drawLayer(...late);
        else if (stale) drawLayer(...stale);
        else if (midBy > SHADOW_STALE) drawMid();
      }
      // (Where things were when each layer was drawn, for every program
      // that reads the maps.)
      const frame = [...each, ...(lut ? [['uniform1f', 'uLutScale', lutScale(v.alt)], ['uniform3fv', 'uLutLight', lutLight(v.alt)]] : []), ...maps.map(([m]) => ['uniform2fv', m.column ? 'uColumnShift' : 'uShadowShift', m.at.flatMap(shiftOf)]),
        ...(mid && mid.ready ? [['uniform2fv', 'uMidShift', shiftOf(mid.at)]] : [])];
      lap('maps');
      // The first stage of the clouds' light, then the frame, which reads it.
      // (benchRepeat, benchSkip: ?stats=bench3 only.)
      for (let r = 0; r < benchRepeat; r++) {
        if (v.cloud > 0 && !benchSkip.light && !(benchSkip.lightOdd && drawn % 2)) {
          light = lightMap(light, full[0], full[1]);
          // (The maps drawn before the view jumped or the light changed are
          // not read.)
          if (reset || lit) light.drawn.fill(null);
          light.newest = layer;
          light.drawn[layer] = { cam, drift: [state.drift[0], state.drift[1]], alt: v.alt, w, h, tan: Math.tan(v.fov / 2) };
          gl.bindFramebuffer(gl.FRAMEBUFFER, light.targets[layer]);
          gl.activeTexture(gl.TEXTURE18);
          gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
          gl.activeTexture(gl.TEXTURE0);
          draw(v, cam, w, h, [...frame, ...lightMapUniforms(light, v)], 0, Math.ceil(w / (2 * Q.pass)), Math.ceil(h / (2 * Q.pass)));
          gl.activeTexture(gl.TEXTURE18);
          gl.bindTexture(gl.TEXTURE_2D_ARRAY, light.texture);
          gl.activeTexture(gl.TEXTURE0);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, shot.target);
        draw(v, cam, w, h, light ? [...frame, ...lightMapUniforms(light, v)] : frame, 1);
      }

      lap('frame');
      // The picture: the mean so far, and this frame.
      gl.bindFramebuffer(gl.FRAMEBUFFER, cur.target);
      if (pw !== w || ph !== h) gl.viewport(0, 0, pw, ph);
      gl.useProgram(mean);
      bind(6, shot.colour);
      bind(7, shot.aux);
      bind(8, past.colour);
      bind(9, past.aux);
      gl.uniform2f(M.uRes, pw, ph);
      if (M.uJitter) {
        gl.uniform2f(M.uJitter, ...jitter);
        gl.uniform2f(M.uFrameRes, w, h);
      }
      gl.uniformMatrix3fv(M.uCam, false, cam);
      gl.uniform1f(M.uTan, Math.tan(v.fov / 2));
      gl.uniform1f(M.uAlt, v.alt);
      gl.uniformMatrix3fv(M.uCamPast, false, camPast || cam);
      gl.uniform2f(M.uResPast, past.w, past.h);
      gl.uniform3fv(M.uWay, reset ? [0, 0, 0] : way);
      gl.uniform1f(M.uTrust, trust);
      gl.uniform1f(M.uSteps, steps);
      gl.uniform1f(M.uPass, pass);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      camPast = cam;
      driftPast = [state.drift[0], state.drift[1]];
      altPast = v.alt;
      climbedPast = state.climbed;
      lookPast = look;

      // The first picture is metered, and begun again at that exposure: it is
      // not shown. Prime has drawn it before and read its meter; if what it
      // is drawn from has not changed since, that reading stands. Else the
      // meter is read at once: the only frame that waits for the GPU.
      if (logE === null) {
        const from = [pw, ph, w, h, cam, v.fov, v.alt, v.cloud, v.look, state.sun, state.sunOn, state.moon, state.moonI,
          state.sky, state.haze, state.wind, state.drift, state.place, state.cirrus, state.light, state.lightI, state.lightShare, builtHaze, fine, midOn ? midKey() : ''].join();
        if (!probe) meterPicture(cur, from === primed ? null : 'now');
        if (probe) {
          primed = from;
          return true;
        }
        primed = null;
        logE = pin ?? target;
        bal = balTarget;
        restart = true;
        turn = 1 - turn;
        return true;
      }
      lap('mean');
      if (waiting === null && now - meteredAt >= meterEvery()) {
        meterPicture(cur, 'later');
        meteredAt = now;
      }

      lap('meter');
      // To the canvas: enlarged where it has more pixels than the drawn
      // size (see the shader "enlarge"), else copied (and a picture drawn
      // smaller while the view moves stretched).
      const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
      if (E && (W > dw || H > dh)) {
        const b = enlarged(W, H);
        gl.bindFramebuffer(gl.FRAMEBUFFER, b.target);
        gl.viewport(0, 0, W, H);
        gl.useProgram(enlarge[0]);
        bind(6, cur.colour);
        gl.uniform2f(E.size[0], W, H);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.useProgram(enlarge[1]);
        bind(6, b.texture);
        gl.activeTexture(gl.TEXTURE0);
        gl.uniform2f(E.size[1], W, H);
        gl.uniform1f(E.sharp, SHARP * Math.min(1, still / settleFrames));
        gl.uniform1f(E.dither, fine ? 1 : 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      } else {
        if (E && E.big) {     // (a canvas no larger than the picture any more)
          gl.deleteFramebuffer(E.big.target);
          gl.deleteTexture(E.big.texture);
          E.big = null;
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.useProgram(show);
        bind(6, cur.colour);
        gl.activeTexture(gl.TEXTURE0);
        gl.uniform2f(uSize, canvas.width, canvas.height);
        gl.uniform1f(uDither, fine ? 1 : 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.useProgram(prog);
      turn = 1 - turn;
      if (pictured) pictured(now);
      if (shown) {
        mark('first picture shown');
        shown();
        shown = null;
        if (LAND_ON) landFetch();
        if (ahead && ahead.scene) setTimeout(ahead.scene, 0);
      }

      lap('show');
      // Too slow for 25 frames a second, twice in a row (the first frames
      // of a page are slow on any GPU): draw fewer pixels. Fast again: try
      // more. Gaps longer than a quarter of a second are not frames (the
      // page was hidden).
      const wall = Date.now();
      if (chained && small === scale && wall - clock < 250) {
        span += wall - clock;
        count++;
        timed(wall - clock, small);
      }
      clock = wall;
      if (!fixedScale && !pinnedScale && count >= 4 && span >= 400) {
        const ms = span / count;
        slow = ms > SCALE_SLOW ? slow + 1 : 0;
        if (wall > ceilingUntil) ceiling = 0;
        // (Until issue #80 it grew only under 24 ms a frame, and frames of
        // 24 to 40 ms, as at 30 frames a second, kept a picture shrunk by a
        // few slow ones small for good. Grown whenever the larger frames
        // were expected under SCALE_SLOW, with no room and no ceiling, it
        // went up and down every few seconds where frames took about that
        // long, and where frames wait for the screen's refresh, which hides
        // the room left, at each try. Shrunk from a size too large as from
        // any slow one, by sqrt(SCALE_AIM / ms), the picture fell further
        // than the ceiling asked, to 0.76 of the canvas's width from 0.98
        // with frames of 50 ms, and grew back over 2 s at each try.)
        if (slow >= 2) {
          if (sinceGrow < SCALE_SOON) {
            ceiling = tooLarge = scale;
            ceilingUntil = wall + hold;
            hold = Math.min(2 * hold, SCALE_HOLD_MAX);
            scale = Math.max(Q.minScale || MIN_SCALE, Math.min(SCALE_BELOW * ceiling, grownFrom));
          } else scale = Math.max(Q.minScale || MIN_SCALE, scale * Math.sqrt(SCALE_AIM / ms));
          sinceGrow = Infinity;
        } else {
          sinceGrow++;
          if (sinceGrow === SCALE_SOON && scale >= tooLarge) hold = SCALE_HOLD;
          if (ceiling && ms * (ceiling / scale) ** 2 <= SCALE_ROOM) {
            ceiling = 0;
            hold = SCALE_HOLD;
          }
          let next = Math.min(ceiling ? SCALE_BELOW * ceiling : 1, scale * Math.min(SCALE_GROW, Math.sqrt(SCALE_ROOM / ms)));
          if (!ceiling && SCALE_GROW * scale >= 1 && ms / (scale * scale) < SCALE_FULL) next = 1;
          if (next > scale && next >= Math.min(1, 1.01 * scale)) {
            grownFrom = scale;
            scale = next;
            sinceGrow = 0;
          }
        }
        span = count = 0;
      }
      chained = flying || adapting || tinting || calm < settleFrames + RELIGHT || midWait;
      sizes = { shown: [W, H], picture: [pw, ph], frame: [w, h], passes: [Math.ceil(w / Q.pass), Math.ceil(h / Q.pass)], light: [Math.ceil(w / (2 * Q.pass)), Math.ceil(h / (2 * Q.pass))],
        scale: small, level: levelName };
      return chained;
    };
    // The GPU's time for each frame (gpuTimed), read a few frames later,
    // when the GPU has it: the read does not wait.
    const timer = gpuTimed ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null;
    const queries = [];
    const render = (fresh, now, probe = false) => {
      if (!timer || probe) return drawFrame(fresh, now, probe);
      while (queries.length && gl.getQueryParameter(queries[0], gl.QUERY_RESULT_AVAILABLE)) {
        const q = queries.shift(), ns = gl.getQueryParameter(q, gl.QUERY_RESULT);
        gl.deleteQuery(q);
        if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) gpuTimed(ns / 1e6);
      }
      const q = queries.length < 4 ? gl.createQuery() : null;
      if (q) gl.beginQuery(timer.TIME_ELAPSED_EXT, q);
      drew = false;
      const more = drawFrame(fresh, now, probe);
      if (q) {
        gl.endQuery(timer.TIME_ELAPSED_EXT);
        if (drew) queries.push(q);
        else gl.deleteQuery(q);
      }
      return more;
    };
    render.sizes = () => sizes;
    // (?stats=bench3: variants of the scene's and of the low clouds'
    // programs, compiled on demand, defs by name; a variant that does not
    // compile is left out. use() swaps them in; bench() sets how many times
    // a frame draws its passes and its scene, and which it skips.)
    render.variants = async list => {
      const made = {};
      for (const [name, pass, defs] of list) made[name] = link('fs', (pass ? `#define ${pass}\n` : '') + defs, midFirst);
      const progs = programs.slice(-list.length);
      for (let i = 0; i < 900 && parallel && progs.some(([p]) => !gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR)); i++) await new Promise(r => setTimeout(r, 100));
      for (const [name] of list) {
        const p = made[name], entry = progs.find(([q]) => q === p);
        try {
          check(entry);
          fixedFor(p);
        } catch (err) {
          delete made[name];
        }
      }
      return made;
    };
    render.bench = (repeat, skip) => {
      benchRepeat = repeat || 1;
      benchSkip = skip || {};
    };
    render.use = (scene, cloud, cirrus) => {
      sceneUse = scene || prog;
      cloudUse = cloud || cloudProg;
      ciUse = cirrus || null;
    };
    // (?stats=bench: the drawing scale held at s, or let go with 0.)
    render.pin = s => {
      pinnedScale = s;
      if (s) scale = s;
    };

    // The first frame, drawn before it is asked for, as it will be drawn
    // (render as a probe, which then leaves its state as it was), and its
    // meter read once the GPU has drawn it: so the first frame need not
    // wait for the GPU. On drivers that finish a program at its first draw,
    // this also gets that out of the way before the first frame.
    // The meter reads the light before the exposure, so one reading gives
    // the exposure the picture asks for, whatever exposure it was drawn at;
    // but for what the night eye sees (the rods, uNightEye and uNightGrey),
    // which hangs on the exposure. Where that differs between the exposure
    // drawn at and the one read, the picture is drawn and metered again at
    // the one read, until a reading lies within ADAPT_START of the exposure
    // it was drawn at (a fixed point: the next reading moves by less still),
    // so that the page does not fade at its start. (Before, the light the
    // cirrus scatters forward was metered as it rolls off on the screen,
    // after the exposure, and with cirrus every first picture was drawn up
    // to six times: four in the default view.)
    const probe = () => {
      const kept = [then, restart, lastStir, calm, relit, drawn, camPast, driftPast, altPast, climbedPast, altSeen, lookPast, turn];
      const more = render(true, performance.now(), true);
      [then, restart, lastStir, calm, relit, drawn, camPast, driftPast, altPast, climbedPast, altSeen, lookPast, turn] = kept;
      return more;
    };
    const PRIME_DRAWS = 6;                   // at most
    const prime = async () => {
      if (!probe()) return;                  // the canvas has no place on the page yet
      // Its meter, once the GPU has drawn it: metered at once after its
      // draws (the first of each program), the meter sometimes read the
      // picture before it was drawn (WSL's Direct3D 12 driver under ANGLE,
      // about one load in fifteen with the 256^3 body): it read black, the
      // first frame began some 17 stops too bright, and the still after 46
      // frames was another picture.
      await settle();
      meterPicture(pictures[turn], null);
      // And show, which only the second frame draws: into the meter's
      // blocks (8 bits, as the canvas), without a pixel (the scissor).
      // (And the enlargement's two passes, where the level has them.)
      gl.bindFramebuffer(gl.FRAMEBUFFER, blocks.target);
      gl.useProgram(show);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, 0, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      for (const p of enlarge || []) {
        gl.useProgram(p);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.disable(gl.SCISSOR_TEST);
      gl.useProgram(prog);
      await settle();
      readMeter();
      const eyed = (a, b) => nightEyeFor(a) !== nightEyeFor(b) || nightGreyFor(a) !== nightGreyFor(b);
      if (pin !== null) return;
      for (let n = 1; n < PRIME_DRAWS && target !== null && Math.abs(target - firstE) > ADAPT_START && eyed(target, firstE); n++) {
        firstE = target;
        probe();
        await settle();
        meterPicture(pictures[turn], null);
        await settle();
        readMeter();
      }
    };
    // (On Direct3D 11 the first draw of a program into two or more targets
    // compiles it again, while the GPU process waits: the scene's first
    // frame here.)
    doing = 'drawing the first frame';
    await prime();
    mark('first frame drawn');
    done(1);
    return render;
  }

  // ---------- Wiring ----------
  // The way made stays within the weather map (the shader computes in single precision).
  const wrap = x => ((x % WEATHER_KM) + WEATHER_KM) % WEATHER_KM;
  const heroCanvas = document.getElementById('sky');
  // The view from the aircraft, once it is made (see Loading). Without
  // WebGL2 the canvas keeps its CSS gradient.
  let render = null, loaded = false;

  // A change draws everything afresh. Frames follow one another while the
  // view needs them: the aircraft flies, or its picture is not yet clean.
  // Then the drawing stops; and nothing is drawn in a hidden tab, nor
  // before the loading has ended.
  let queued = false, changed = false, running = false, lastFrame = 0;
  // ?debug=1: the smoothed time between frames (ms) while they run, and when it was last updated.
  const debug = { on: false, ms: 0, at: 0 };
  // The table of multiple scattering takes some 1.05 to 1.25 s of script to build again (node).
  // While the haze slider moves it waits; HAZE_WAIT ms after the last move
  // (on the first frame, at once) it is built as a job, run by `slices`
  // between the frames (hazeJob), and the frames draw the old table until
  // it is done: built in one go, in a frame, it held the picture for 0.32
  // to 0.47 s on Direct3D 11 at each change of the weather. The job writes
  // the tables (msData, upData) only in its last slice; then builtHaze
  // takes its haze, which draws the picture, the air's table and the sky's
  // light on the clouds again (see `look` in render). A change of the haze
  // while it runs ends it (return), and the wait begins again.
  const HAZE_WAIT = 250;
  let seenHaze = null, hazeAt = -Infinity, hazeJob = null;
  const buildHaze = haze => {
    const job = hazeJob = buildMultiScatter(haze);
    job.haze = haze;
    slices([job], () => {}, soon).then(() => {
      if (hazeJob !== job) return;
      hazeJob = null;
      builtHaze = haze;
      update();
    });
  };
  const dropHaze = () => {
    if (hazeJob) hazeJob.return();
    hazeJob = null;
  };
  function frame(now) {
    queued = false;
    if (document.hidden) {
      running = false;
      return;
    }
    const fresh = changed;
    changed = false;
    if (fresh) {
      if (state.haze !== seenHaze) {
        if (seenHaze !== null) hazeAt = now;
        seenHaze = state.haze;
      }
      if (render && builtHaze !== state.haze) {
        if (now - hazeAt >= HAZE_WAIT) {
          if (!hazeJob || hazeJob.haze !== state.haze) {
            dropHaze();
            buildHaze(state.haze);
          }
        } else {
          dropHaze();
          setTimeout(update, HAZE_WAIT - (now - hazeAt));
        }
      } else dropHaze();
      celestial();
      showLabels();
    }
    // The aircraft flies on, in real time: the clouds and the sea come
    // towards it. After a pause it does not jump.
    const dt = running ? Math.min(Math.max(now - lastFrame, 0) / 1000, 0.1) : 0;
    if (debug.on && running && now > lastFrame) {
      debug.ms = debug.at && now - debug.at < 1000 ? debug.ms + (now - lastFrame - debug.ms) * 0.1 : now - lastFrame;
      debug.at = now;
    }
    lastFrame = now;
    const steering = fly(dt);
    // (With ?land=1, the sun, the moon and the stars over the place reached: see landStep and landSky.)
    if (LAND_ON && dt && state.speed) celestial();
    let more = false;
    const began = stats ? performance.now() : 0;
    if (stats) stats.parts.draws = stats.parts.pixels = 0;
    try {
      more = !!render && render(fresh, now);
      if (stats && render && stats.parts.draws) {
        stats.js.push([began, performance.now() - began]);
        stats.drawn = [stats.parts.draws, stats.parts.pixels];
      }
    } catch (err) {
      // (A level that fails while it draws: see fall.)
      fall(err);
    }
    // (While a control is held the frames go on, even at rest, where the
    // picture may have settled before the view begins to turn.)
    running = more || steering && !!render;
    drawHud();
    if (running) kick();
  }
  function kick() {
    if (queued || !loaded) return;
    queued = true;
    requestAnimationFrame(frame);
  }
  function update() {
    changed = true;
    kick();
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });

  const time = document.getElementById('time'), moon = document.getElementById('moon');
  const date = document.getElementById('date'), dateOut = document.getElementById('dateOut');
  const haze = document.getElementById('haze'), play = document.getElementById('play');
  const timeOut = document.getElementById('timeOut'), moonOut = document.getElementById('moonOut');
  const hazeOut = document.getElementById('hazeOut');
  const alt = document.getElementById('alt'), altOut = document.getElementById('altOut');
  const cloud = document.getElementById('cloud'), cloudOut = document.getElementById('cloudOut');
  const wind = document.getElementById('wind'), windOut = document.getElementById('windOut');
  const speed = document.getElementById('speed'), speedOut = document.getElementById('speedOut');
  const cirrus = document.getElementById('cirrus'), cirrusOut = document.getElementById('cirrusOut');
  const midOut = document.getElementById('midOut');
  const lat = document.getElementById('lat'), latOut = document.getElementById('latOut');
  const lon = document.getElementById('lon'), lonOut = document.getElementById('lonOut');
  const clockSelect = document.getElementById('clock');
  // ?land=1: one read-only line under the longitude says where the eye is and the local solar time there: the
  // place the land code holds (landPlace), and the hour angle of the sun that the picture draws (state.sun, in the
  // eye's axes, to the Earth's by landAxes) at that place. The sliders stay the start's. Written when it changes.
  let landLine = null, landLineText = '', landLineAt = -1e9;
  if (LAND_ON) {
    landLine = document.createElement('div');
    landLine.id = 'landOut';
    landLine.className = 'land-line';
    lon.closest('label').after(landLine);
  }
  const landSayPlace = (now, force) => {
    if (!landLine || (!force && now - landLineAt < 250)) return;
    landLineAt = now;
    const F = landAxes(), s = state.sun, [la, lo] = landPlace();
    const sx = F[0] * s[0] + F[3] * s[1] + F[6] * s[2], sy = F[1] * s[0] + F[4] * s[1] + F[7] * s[2];
    const hours = 12 + (lo - Math.atan2(sy, sx)) / (15 * RAD);
    const m = ((Math.floor(((hours % 24 + 24) % 24) * 60 + 1e-6) % 1440) + 1440) % 1440;
    const r = x => Math.round(x * 10) / 10;
    let lon180 = (lo / RAD + 180) % 360;
    lon180 = (lon180 < 0 ? lon180 + 360 : lon180) - 180;
    if (lon180 === -180) lon180 = 180;
    const text = TEXT[LANG].landLine(r(la / RAD), r(lon180), String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'));
    if (text !== landLineText) landLine.textContent = landLineText = text;
  };
  function showLabels() {
    const T = TEXT[LANG];
    landSayPlace(0, true);
    // Hours and minutes, as a clock shows them (the minute that has begun).
    const e = state.elev, t = state.time % 24, m = Math.floor(t * 60 + 1e-6);
    const clock = String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
    // (Morning: the sun in the east, before it is highest.)
    timeOut.textContent = clock + (state.clock === 'utc' ? ' UTC ' : ' ') + (e < -18 ? T.night : e < -12 ? T.astronomical
      : e < -6 ? T.nautical : e < -0.4 ? T.civil : e < 6 ? (state.sun[0] < 0 ? T.morning : T.evening) : T.day);
    latOut.textContent = T.latText(state.lat);
    lonOut.textContent = T.lonText(state.lon);
    // On the solar clock the longitude changes nothing: it waits for the UTC clock.
    lon.disabled = state.clock !== 'utc';
    lon.parentNode.title = lon.disabled ? T.lonSolar : '';
    // On the UTC clock the moon is the moon of the moment: its age is shown, not set.
    moon.disabled = state.clock === 'utc';
    moon.parentNode.title = moon.disabled ? T.moonUTC : '';
    if (moon.disabled) moon.value = state.moonAge;
    const cal = new Date(YEAR, 0, state.day);
    dateOut.textContent = T.dateText(cal.getMonth() + 1, cal.getDate());
    const a = state.moonAge;
    moonOut.textContent = a < 1.5 || a > 28 ? T.newMoon : Math.abs(a - 7.4) < 1 ? T.firstQuarter
      : Math.abs(a - 14.8) < 1 ? T.fullMoon : Math.abs(a - 22.1) < 1 ? T.lastQuarter : T.moonAge(a.toFixed(0));
    hazeOut.textContent = T.hazes[state.haze < 0.5 ? 0 : state.haze < 1.5 ? 1 : state.haze < 3 ? 2 : 3];
    if (document.activeElement !== altOut) altOut.value = altText(state.alt);
    alt.setAttribute('aria-valuetext', altText(state.alt));      // (a screen reader reads the height, not the slider's place)
    cloudOut.textContent = T.clouds[state.cloud < 0.02 ? 0 : state.cloud < 0.35 ? 1 : state.cloud < 0.65 ? 2 : state.cloud < 0.9 ? 3 : 4];
    windOut.textContent = state.wind.toFixed(0) + ' m/s';
    speedOut.textContent = speedText(state.speed).join(' ');
    speed.setAttribute('aria-valuetext', speedOut.textContent);
    cirrusOut.textContent = T.cirri[state.cirrus < 0.02 ? 0 : state.cirrus < 0.35 ? 1 : state.cirrus < 0.7 ? 2 : 3];
    midOut.textContent = T.cirri[state.mid < 0.02 ? 0 : state.mid < 0.35 ? 1 : state.mid < 0.7 ? 2 : 3];
  }
  // The date slider covers a year: ?year= (a whole number from YEAR_MIN to
  // YEAR_MAX), else this one. On the UTC clock it is the year of the moment.
  // The moon's age follows the date (mean lunation, counted from the new
  // moon of 6 January 2000), until it is moved.
  const YEAR_MIN = 1900, YEAR_MAX = 2100;
  const yearAsked = +(new URLSearchParams(location.search).get('year') || NaN);
  const yearGiven = Number.isInteger(yearAsked) && yearAsked >= YEAR_MIN && yearAsked <= YEAR_MAX;
  let YEAR = yearGiven ? yearAsked : new Date().getFullYear();
  const moonAgeOn = day => {
    const jd = Date.UTC(YEAR, 0, day, 3) / 864e5 + 2440587.5;       // noon in Japan
    return ((jd - 2451550.26) % LUNATION + LUNATION) % LUNATION;
  };
  // A leap year has 366 days. The sun's declination takes the day number as it is.
  const setYear = y => {
    YEAR = Math.min(YEAR_MAX, Math.max(YEAR_MIN, y));
    date.max = Math.round((new Date(YEAR + 1, 0, 1) - new Date(YEAR, 0, 1)) / 864e5);
  };
  setYear(YEAR);
  // The day of the year of a moment, in local time, whatever the hour. Local
  // midnights are a whole number of days apart only up to a clock change: round.
  const dayOf = d => Math.min(+date.max,
    Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(d.getFullYear(), 0, 0)) / 864e5));
  if (!date.hasAttribute('value')) date.value = dayOf(new Date());
  if (!moon.hasAttribute('value')) moon.value = moonAgeOn(+date.value);
  date.addEventListener('input', () => { moon.value = moonAgeOn(+date.value); });
  // Each slider sets its own part of the state: moving one does not round
  // the others (while playing, the time and the moon's age run unrounded).
  const sliders = { time: 'time', date: 'day', moon: 'moonAge', haze: 'haze',
    cloud: 'cloud', wind: 'wind', cirrus: 'cirrus', mid: 'mid', lat: 'lat', lon: 'lon' };
  const read = id => {
    state[sliders[id]] = +document.getElementById(id).value;
    if (id === 'time' || id === 'date') state.dayShift = 0;
  };
  function readInputs() {
    for (const id in sliders) read(id);
    update();
  }
  for (const id in sliders) {
    document.getElementById(id).addEventListener('input', () => {
      read(id);
      if (id === 'date') read('moon');      // set from the date, above
      update();
    });
  }
  // A view can be given in the address: ?time=17.5&cloud=0.7&yaw=120&pitch=-10
  const params = new URLSearchParams(location.search);
  // ---------- Weather ----------
  // A weather of WEATHERS sets the sliders of WEATHER_SLIDERS, the middle
  // layer's record and the place: chosen from the list, its usual values;
  // drawn by the die, a weather by weight and values within its ranges, from
  // a seed. The list shows the weather while the sliders and the record hold
  // what it set, and "custom" once one is moved. Nothing changes by itself: a
  // time-lapse keeps the weather. In the address, ?weather=NAME or
  // ?weather=random&seed=N; the sliders' own parameters, the middle layer's
  // (midform, ...) and at= win over it.
  const WEATHER_SLIDERS = ['cloud', 'mid', 'cirrus', 'haze', 'wind'];
  // (Not named in a weather: no cloud of that layer, the haze and the wind as at first, the record as at first.)
  const WEATHER_FIRST = { cloud: 0, mid: 0, cirrus: 0, haze: +haze.defaultValue, wind: +wind.defaultValue }, MID_FIRST = { ...state.midLayer };
  const weatherList = document.getElementById('weather'), weatherOut = document.getElementById('weatherOut');
  // chosen: { w, values: the sliders after their rounding, mid: the record, random } or null.
  let chosen = null;
  // A seed's numbers, 0 to 1: lowbias32 (Wellons' hash, as in the noise
  // shader) spreads the seed, xorshift32 (Marsaglia) goes on from it.
  const numbers = seed => {
    let s = (seed ^ 0x9e3779b9) >>> 0;
    s = Math.imul(s ^ (s >>> 16), 0x7feb352d);
    s = Math.imul(s ^ (s >>> 15), 0x846ca68b);
    s = ((s ^ (s >>> 16)) >>> 0) || 1;
    return () => {
      s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
      return (s >>> 0) / 4294967296;
    };
  };
  const usual = x => Array.isArray(x) ? x[1] : x;
  // A weather's values, each its usual one, or (with next, a seed's numbers)
  // one drawn between its low and its high. The record's fields are those of
  // MID_RANGE, named mid + field as in the address.
  const weatherValues = (w, next) => {
    const pick = (x, first) => x === undefined ? first : !Array.isArray(x) ? x : next ? x[0] + next() * (x[2] - x[0]) : x[1];
    const values = {}, mid = {};
    for (const id of WEATHER_SLIDERS) values[id] = pick(w[id], WEATHER_FIRST[id]);
    for (const k in MID_RANGE) mid[k] = pick(w['mid' + k], MID_FIRST[k]);
    return { values, mid };
  };
  // A weather drawn from a seed: which one, its values and its place.
  function drawWeather(seed) {
    const next = numbers(seed);
    let k = next() * WEATHERS.reduce((sum, w) => sum + w.weight, 0), w = WEATHERS[0];
    for (w of WEATHERS) if ((k -= w.weight) < 0) break;
    return { w, ...weatherValues(w, next), at: [Math.floor(next() * WEATHER_KM), Math.floor(next() * WEATHER_KM)] };
  }
  const sliderValues = () => Object.fromEntries(WEATHER_SLIDERS.map(id => [id, +document.getElementById(id).value]));
  // Sets the sliders and the middle layer's record, and keeps what they hold.
  // (A depth not given goes with the form: null, as at first.)
  function setWeather(w, values, mid, random) {
    for (const id of WEATHER_SLIDERS) document.getElementById(id).value = values[id];
    Object.assign(state.midLayer, MID_FIRST);
    setMid(Object.fromEntries(Object.entries(mid).filter(([, x]) => x !== null)));
    chosen = { w, values: sliderValues(), mid: { ...state.midLayer }, random };
  }
  function showWeather() {
    const now = sliderValues();
    const same = chosen && WEATHER_SLIDERS.every(id => now[id] === chosen.values[id])
      && Object.keys(MID_RANGE).every(k => state.midLayer[k] === chosen.mid[k]);
    weatherList.value = same ? chosen.w.id : 'custom';
    weatherList.lastChild.hidden = same;
    weatherOut.textContent = same && chosen.random ? TEXT[LANG].weatherRandom : '';
  }
  // The address follows a choice in the panel, so that it can be shared:
  // the weather (and the seed of a draw) replace the values it sets. At
  // load, a draw without a seed only adds its seed.
  function weatherAddress(name, seed, atLoad) {
    const q = new URLSearchParams(location.search);
    if (!atLoad) for (const id of [...WEATHER_SLIDERS, ...Object.keys(MID_RANGE).map(k => 'mid' + k), 'at', 'seed']) q.delete(id);
    q.set('weather', name);
    if (seed !== undefined) q.set('seed', seed);
    try { history.replaceState(history.state, '', '?' + q.toString().replace(/%2C/g, ',') + location.hash); } catch (err) {}
  }
  const newSeed = () => 1 + Math.floor(Math.random() * 99999);
  // From the address, before the sliders' own parameters.
  let weatherAt = null;
  {
    const name = params.get('weather'), w = WEATHERS.find(w => w.id === name);
    if (name === 'random') {
      const asked = params.get('seed'), seed = asked !== null && asked !== '' && isFinite(asked) ? Math.floor(+asked) >>> 0 : newSeed();
      const d = drawWeather(seed);
      setWeather(d.w, d.values, d.mid, true);
      weatherAt = d.at;
      if (asked !== String(seed)) weatherAddress('random', seed, true);
    } else if (w) {
      const v = weatherValues(w);
      setWeather(w, v.values, v.mid, false);
      weatherAt = w.at || [0, 0];
    }
  }
  for (const id in sliders) if (params.has(id)) document.getElementById(id).value = params.get(id);
  // The low layer's record, for tests (low.base, low.depth, low.form, low.smooth, low.towers): no control sets it yet.
  {
    const low = {};
    for (const k in state.low) if (params.has('low.' + k) && isFinite(parseFloat(params.get('low.' + k)))) low[k] = parseFloat(params.get('low.' + k));
    setLow(low);
  }
  // And the middle layer's (midform, midbase, middepth, midrolls): its amount has a slider, the rest does not yet.
  {
    const mid = {};
    for (const k in MID_RANGE) if (params.has('mid' + k) && isFinite(parseFloat(params.get('mid' + k)))) mid[k] = parseFloat(params.get('mid' + k));
    setMid(mid);
  }
  // Without a weather in the address, the list shows one whose usual values
  // the sliders and the record hold (the page's first values are one), else
  // "custom".
  if (!chosen) {
    const now = sliderValues(), w = WEATHERS.find(w => {
      const v = weatherValues(w);
      return WEATHER_SLIDERS.every(id => v.values[id] === now[id]) && Object.keys(MID_RANGE).every(k => v.mid[k] === state.midLayer[k]);
    });
    if (w) chosen = { w, values: now, mid: { ...state.midLayer }, random: false };
  }
  // A weather chosen in the panel: the sliders, the record, and the place (a
  // jump: the picture starts again without its past). Middle clouds raised
  // from 0 are built as when their slider is raised (midWanted).
  function toWeather(w, values, mid, at, random, seed) {
    setWeather(w, values, mid, random);
    for (const id of WEATHER_SLIDERS) read(id);
    state.drift = [wrap(at[0]), wrap(at[1])];
    state.place = [bigWrap(at[0]), bigWrap(at[1])];
    weatherAddress(random ? 'random' : w.id, random ? seed : undefined);
    showWeather();
    showLabels();
    update();
  }
  weatherList.addEventListener('change', () => {
    const w = WEATHERS.find(w => w.id === weatherList.value);
    if (!w) return;
    const v = weatherValues(w);
    toWeather(w, v.values, v.mid, w.at || [0, 0], false);
  });
  document.getElementById('roll').addEventListener('click', () => {
    const seed = newSeed(), d = drawWeather(seed);
    toWeather(d.w, d.values, d.mid, d.at, true, seed);
  });
  for (const id of WEATHER_SLIDERS) document.getElementById(id).addEventListener('input', showWeather);
  // The drawing limit of the hero: the address, else the last choice, else WQHD.
  const pixels = document.getElementById('pixels');
  let storedPixels = null;
  try { storedPixels = localStorage.getItem('sky.pixels'); } catch (err) {}
  const pixelsKey = [params.get('pixels'), storedPixels].find(k => typeof HERO_PIXELS[k] === 'number') || 'wqhd';
  pixels.value = pixelsKey;
  heroPixels = HERO_PIXELS[pixelsKey];
  // The next frame fits the canvas again, as after a resize.
  pixels.addEventListener('change', () => {
    heroPixels = HERO_PIXELS[pixels.value];
    try { localStorage.setItem('sky.pixels', pixels.value); } catch (err) {}
    update();
  });
  if (params.has('date') && !params.has('moon')) moon.value = moonAgeOn(+date.value);

  // The altitude: a slider on a row of its own, as long as the panel. Up to
  // ALT_LINEAR it is even in km, a step (of the arrow keys too) ALT_STEP, 20 m:
  // a pixel of it is some 32 m on the desktop's panel and 75 m on a phone
  // 411 px wide (27 and 63 m while the range ended at 40 km; before that,
  // even from 0.3 to 13 km over a quarter of the panel: 77 m and 86 m).
  // Above, even in log(h) up to ALT_MAX, the station's height: 0.57 % of the
  // height a step, 74 m at 13 km, 2.3 km at 400 km. The heights of
  // ALT_TICKS are written under it. altPlace and altAt turn a height (km)
  // into the slider's place and back; the state holds the height itself, so
  // that ?alt=11 (km, as before) draws at 11 km exactly. Beside it, the value
  // is a field: a number typed there is read in km below 300 and in metres
  // from 300 on (the heights in km below 300, those in metres from there, as
  // before the range reached 300 km: "400" is still 400 m); "m" or "km"
  // after it says so, and 300 to 400 km are typed with it ("400 km"). From
  // 100 km the field shows whole km.
  const ALT_TICKS = [1, 5, 11, 20, 40, 100, 400];
  const ALT_PLACES = Math.round((ALT_LINEAR - ALT_MIN) / ALT_STEP), altLog = Math.log(ALT_MAX / ALT_LINEAR);
  const altPlace = h => Math.round(h <= ALT_LINEAR ? (h - ALT_MIN) / ALT_STEP
    : ALT_PLACES + ALT_LOG_STEPS * Math.log(h / ALT_LINEAR) / altLog);
  const altAt = u => Math.round(100 * (u <= ALT_PLACES ? ALT_MIN + u * ALT_STEP
    : ALT_LINEAR * Math.exp((u - ALT_PLACES) / ALT_LOG_STEPS * altLog))) / 100;
  const altText = h => h < 20 ? Math.round(h * 100) * 10 + ' m' : h < 100 ? h.toFixed(1) + ' km' : Math.round(h) + ' km';
  alt.max = ALT_PLACES + ALT_LOG_STEPS;
  for (const h of ALT_TICKS) {
    const tick = document.createElement('span');
    tick.style.left = 100 * altPlace(h) / alt.max + '%';
    tick.textContent = h === ALT_MAX ? h + ' km' : h;
    alt.parentNode.querySelector('.ticks').append(tick);
  }
  function setAltitude(h) {
    state.alt = Math.min(ALT_MAX, Math.max(ALT_MIN, h));
    alt.value = altPlace(state.alt);
    altOut.value = altText(state.alt);
    update();
  }
  alt.addEventListener('input', () => {
    state.alt = Math.min(ALT_MAX, Math.max(ALT_MIN, altAt(+alt.value)));
    update();
  });
  // A number typed in the field, in km (see above).
  const altTyped = text => {
    const m = /^\s*(\d+(?:[.,]\d*)?|[.,]\d+)\s*(k?m)?\s*$/i.exec(text);
    if (!m) return NaN;
    const x = +m[1].replace(',', '.'), unit = (m[2] || '').toLowerCase();
    return unit === 'km' ? x : unit === 'm' || x >= 300 ? x / 1000 : x;
  };
  altOut.addEventListener('focus', () => altOut.select());
  altOut.addEventListener('change', () => {
    const h = altTyped(altOut.value);
    if (Number.isFinite(h) && h > 0) setAltitude(h);
    else altOut.value = altText(state.alt);
  });
  altOut.addEventListener('keydown', e => {
    if (e.key === 'Enter') altOut.blur();
    if (e.key === 'Escape') { altOut.value = altText(state.alt); altOut.blur(); }
  });
  {
    const a = +params.get('alt');
    state.alt = params.has('alt') && Number.isFinite(a) ? Math.min(ALT_MAX, Math.max(ALT_MIN, a)) : CRUISE;
    alt.value = altPlace(state.alt);
  }

  // The speed: a slider like the altitude's, fine at an aircraft's speeds and
  // coarse above. Up to SPEED_LINEAR it is even, a step SPEED_STEP (50 km/h,
  // as when it ended at SPEED_OLD); above, even in log(v) in SPEED_LOG_STEPS
  // steps up to SPEED_MAX (a step of 9 %), each rounded to two digits (1100,
  // 1200, ... 2800, 3000, 3300, ... 25000, 28000, 30000 km/h; the space
  // station flies at 27 600). speedPlace and speedAt turn a speed (km/h) into
  // the slider's place and back; the state holds the speed itself.
  // ?speed= up to SPEED_OLD is read by a range input like the old slider (0
  // to SPEED_OLD, step SPEED_STEP: the nearest step, and the browser's own
  // reading of the number), so that every address of before flies as it
  // did; a number above is taken as it is, up to SPEED_MAX.
  // The readout (the panel's and the HUD's, whose box holds four digits):
  // km/h up to 9999, km/s from 10 000 km/h on (speedText). (Both units at
  // once took two lines in the panel.)
  const SPEED_LINEAR = 1000, SPEED_STEP = 50, SPEED_OLD = 3000, SPEED_MAX = 30000, SPEED_LOG_STEPS = 40;
  const SPEED_PLACES = SPEED_LINEAR / SPEED_STEP, speedLog = Math.log(SPEED_MAX / SPEED_LINEAR);
  const speedAt = u => u <= SPEED_PLACES ? u * SPEED_STEP
    : +(SPEED_LINEAR * Math.exp((u - SPEED_PLACES) / SPEED_LOG_STEPS * speedLog)).toPrecision(2);
  const speedPlace = v => Math.round(v <= SPEED_LINEAR ? v / SPEED_STEP
    : SPEED_PLACES + SPEED_LOG_STEPS * Math.log(v / SPEED_LINEAR) / speedLog);
  const speedText = v => Math.round(v) < 10000 ? [v.toFixed(0), 'km/h'] : [(v / 3600).toFixed(2), 'km/s'];
  speed.max = SPEED_PLACES + SPEED_LOG_STEPS;
  speed.addEventListener('input', () => {
    state.speed = speedAt(+speed.value);
    update();
  });
  if (params.has('speed')) {
    const asked = params.get('speed'), old = Object.assign(document.createElement('input'), { type: 'range', max: SPEED_OLD, step: SPEED_STEP });
    const typed = Object.assign(document.createElement('input'), { type: 'number' });
    old.value = typed.value = asked;
    state.speed = typed.value !== '' && +typed.value > SPEED_OLD ? Math.min(SPEED_MAX, +typed.value) : +old.value;
  }
  speed.value = speedPlace(state.speed);

  // Play: the time runs at a rate, a factor of real time (960, the first
  // choice: a day in a minute and a half). It moves by the time elapsed
  // since the last tick. Past midnight the date moves on (after the last day
  // of the year, to the first). The moon's age runs with the time (a day of
  // age a day), and so does the sun on the ecliptic (state.dayShift, which
  // takes back the day the date adds): the moon and the stars do not jump
  // at midnight.
  const rate = document.getElementById('rate'), nowButton = document.getElementById('now');
  // At real time the sky changes too slowly to see from frame to frame. The
  // sky is drawn again every REAL_STEP seconds (at the default limit, WQHD,
  // 1440 rows over 62 degrees, the sun moves less than a pixel in 10 s);
  // in between, the picture settles and the drawing stops. The ticks then
  // come from a timer, once a second, not with every frame.
  const REAL_STEP = 10;
  const atStep = t => Math.floor(t * 3600 / REAL_STEP + 1e-6) * REAL_STEP / 3600;
  let playing = false, pace = +rate.value, last = 0, clock = 0, moonClock = 0, shiftClock = 0, shown = null, ticks = 0;
  // The time, the date, the moon's age and the day's shift, in the state and on the sliders.
  function setTime(t, day, age, shift) {
    state.time = t;
    state.day = day;
    state.moonAge = age;
    state.dayShift = shift;
    time.value = t;
    date.value = day;
    moon.value = age;
    shown = [t, age, shift];
    update();
  }
  function tick() {
    const now = performance.now();
    // A longer gap than a quarter of a second is not a frame (the tab was
    // hidden): real time catches up, a time-lapse does not leap.
    const dt = Math.max(0, pace === 1 ? now - last : Math.min(now - last, 250)) / 1000;
    last = now;
    // A slider moved since the last tick (or before the first) sets the clock.
    if (!shown || state.time !== shown[0]) clock = state.time;
    if (!shown || state.moonAge !== shown[1]) moonClock = state.moonAge;
    if (!shown || state.dayShift !== shown[2]) shiftClock = state.dayShift;
    clock += dt * pace / 3600;
    moonClock = (moonClock + dt * pace / 86400) % LUNATION;
    shiftClock += dt * pace / 86400;
    let day = state.day;
    for (; clock >= 24; clock -= 24) {
      // (On the UTC clock the year moves on with it: the moment runs on, and
      // stops at the end of YEAR_MAX.)
      if (state.clock === 'utc' && day === +date.max) {
        if (YEAR >= YEAR_MAX) {
          clock = 24 - 1 / 3600;
          setPlaying(false);
          break;
        }
        setYear(YEAR + 1);
        day = 1;
      } else day = day % +date.max + 1;
      shiftClock -= 1;
    }
    const t = pace === 1 ? atStep(clock) : clock;
    if (t !== state.time || day !== state.day) setTime(t, day, moonClock, shiftClock);
    else shown = [state.time, state.moonAge, state.dayShift];
  }
  // Only the latest schedule goes on ticking; and none before the loading
  // has ended (see Loading): the time starts with the picture.
  function schedule() {
    if (!loaded) return;
    const id = ++ticks;
    const next = () => { if (playing && id === ticks) { tick(); schedule(); } };
    if (pace === 1) setTimeout(next, 1000);
    else requestAnimationFrame(next);
  }
  function setPlaying(on) {
    playing = on;
    play.textContent = on ? '⏸' : '▶';
    if (on) {
      last = performance.now();
      schedule();
    }
  }
  play.addEventListener('click', () => setPlaying(!playing));
  // A new rate takes over from now: the time so far runs at the old one.
  rate.addEventListener('change', () => {
    if (playing) tick();
    pace = +rate.value;
    if (playing) schedule();
  });
  // Back in the tab, real time is the present again at once.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && playing && pace === 1) tick(); });
  // Now: today's date, the time of the clock, the moon's age of the date (as
  // moving the date sets it), and real time, playing.
  // On the UTC clock: the date and the time in UTC.
  function toNow() {
    const d = new Date(), utc = state.clock === 'utc';
    setYear(utc ? d.getUTCFullYear() : d.getFullYear());
    const day = utc ? Math.min(+date.max, Math.round((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
      - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5)) : dayOf(d);
    clock = utc ? d.getUTCHours() + d.getUTCMinutes() / 60 + (d.getUTCSeconds() + d.getUTCMilliseconds() / 1000) / 3600
      : d.getHours() + d.getMinutes() / 60 + (d.getSeconds() + d.getMilliseconds() / 1000) / 3600;
    moonClock = moonAgeOn(day);
    shiftClock = 0;
    setTime(atStep(clock), day, moonClock, 0);
    rate.value = pace = 1;
    last = performance.now();
    if (playing) schedule();
    else setPlaying(true);
  }
  nowButton.addEventListener('click', toNow);

  // The clock: ?clock=utc, else local solar time. A new clock keeps the
  // moment: the time, the date and the year are read again on it (onClock),
  // and the sun stays where it is (but for the solar clock's even sun, a
  // degree or two).
  function setClock(to) {
    if (to === state.clock) return;
    const [year, day, t] = onClock(to, YEAR, state.day, state.time, state.lon);
    // The moon's age is kept: from the UTC clock, the age of the real moon
    // (celestial sets it), which then goes back onto the ecliptic.
    if (state.clock === 'utc') celestial();
    setYear(year);
    state.clock = clockSelect.value = to;
    setTime(t, day, state.moonAge, 0);
  }
  clockSelect.addEventListener('change', () => setClock(clockSelect.value));
  if (params.get('clock') === 'utc') { clockSelect.value = 'utc'; state.clock = 'utc'; }
  else clockSelect.value = 'solar';

  // The sky here and now: the place from the browser, asked for only by
  // this button (the browser asks the reader first) and kept in the page
  // alone, to a tenth of a degree; then the UTC clock and now.
  const hereButton = document.getElementById('here');
  hereButton.hidden = !navigator.geolocation;
  hereButton.addEventListener('click', () => {
    navigator.geolocation.getCurrentPosition(p => {
      const round = x => Math.round(x * 10) / 10;
      lat.value = state.lat = round(p.coords.latitude);
      lon.value = state.lon = round(p.coords.longitude);
      clockSelect.value = state.clock = 'utc';
      hereButton.title = TEXT[LANG].here;
      toNow();
    }, () => { hereButton.title = TEXT[LANG].hereFailed; }, { timeout: 20000, maximumAge: 600000 });
  });
  // ---------- Steering ----------
  // The aircraft turns, climbs and banks; the eye looks out of it (state.yaw
  // and state.pitch, turned with the aircraft) and the camera follows its
  // attitude (cameraOf). A simple model, not a simulator: a banked aircraft
  // turns as in a coordinated turn, at g tan(bank) / v; the climb is the
  // angle of the flight path, the altitude changes at v sin(climb) and the
  // way over the sea at v cos(climb); the rudder turns the heading at
  // YAW_RATE. The controls give rates (keys, the stick: -1 to 1); let go,
  // the attitude stays, and a steady turn needs nothing held. Level brings
  // the bank and the climb back to 0 at the same rates. At speed 0 the
  // aircraft stands: bank and climb only tilt the view, the rudder turns it
  // where it is. The HUD (below) shows the flight.
  const G = 9.81e-3;                                           // km/s²
  const ROLL_RATE = 30 * RAD, PITCH_RATE = 5 * RAD, YAW_RATE = 3 * RAD, TURN_MAX = 30 * RAD;   // a second
  const BANK_MAX = 60 * RAD, CLIMB_MAX = 15 * RAD;                 // the limits of the attitude
  const levelButton = document.getElementById('level');
  const clampTo = (x, m) => Math.min(m, Math.max(-m, x));
  const toward = (x, to, by) => x > to ? Math.max(to, x - by) : Math.min(to, x + by);
  // The keys held (by code: the same keys on every layout), the stick's
  // deflection, and whether the aircraft is levelling.
  const STEER_KEYS = { ArrowLeft: [0, -1], KeyA: [0, -1], ArrowRight: [0, 1], KeyD: [0, 1],
    ArrowUp: [1, -1], KeyW: [1, -1], ArrowDown: [1, 1], KeyS: [1, 1], KeyQ: [2, -1], KeyE: [2, 1] };
  const keysHeld = new Set(), stickAt = [0, 0];
  let levelling = false;
  // The compass bearing of a heading (0 north, 90 east): the heading is a
  // yaw, 0 towards the south and 90 degrees towards the west.
  const bearing = h => (((180 + h / RAD) % 360) + 360) % 360;
  // The sound follows a climb at a step of 10 m (the altitude itself is set
  // by setAltitude, above: state, slider, field and the limits).
  let soundAlt = null;
  function climbTo(km) {
    setAltitude(km);
    const heard = Math.round(state.alt * 100);
    if (heard !== soundAlt) {
      soundAlt = heard;
      sound.follow();
    }
  }
  // Turns the aircraft by d radians, and the eye with it.
  function turnBy(d) {
    state.heading += d;
    state.yaw += d;
  }
  // One frame of flight, dt seconds: the controls, the turn, the climb and
  // the way. Returns true while a control acts (the frames must go on).
  function fly(dt) {
    let roll = stickAt[0], pitch = stickAt[1], rudder = 0;
    for (const code of keysHeld) {
      const [axis, sign] = STEER_KEYS[code];
      if (axis === 0) roll += sign;
      else if (axis === 1) pitch += sign;
      else rudder += sign;
    }
    roll = clampTo(roll, 1);
    pitch = clampTo(pitch, 1);
    rudder = clampTo(rudder, 1);
    if (roll || pitch || rudder) levelling = false;
    let bank = state.bank, climb = state.climb;
    if (levelling) {
      bank = toward(bank, 0, ROLL_RATE * dt);
      climb = toward(climb, 0, PITCH_RATE * dt);
      if (!bank && !climb) levelling = false;
    }
    if (roll) bank = clampTo(bank + roll * ROLL_RATE * dt, BANK_MAX);
    if (pitch) climb = clampTo(climb + pitch * PITCH_RATE * dt, CLIMB_MAX);
    const v = state.speed / 3600;                       // km/s
    // At the top and the bottom of the altitude's range the aircraft levels off.
    const limited = v > 0 && (climb > 0 && state.alt >= ALT_MAX || climb < 0 && state.alt <= ALT_MIN);
    if (limited && !pitch) climb = toward(climb, 0, PITCH_RATE * dt);
    state.bank = bank;
    state.climb = climb;
    const rate = clampTo((v > 0 && bank ? G * Math.tan(bank) / v : 0) + rudder * YAW_RATE, TURN_MAX);
    const was = state.heading;
    if (rate && dt) turnBy(rate * dt);
    // The way: along the heading of the middle of the frame (the chord of
    // the arc flown).
    const step = state.speed / 3600 * dt, h = state.heading === was ? was : (was + state.heading) / 2;
    const ahead = climb ? step * Math.cos(climb) : step;
    state.drift[0] = wrap(state.drift[0] + ahead * Math.sin(h));
    state.drift[1] = wrap(state.drift[1] + ahead * Math.cos(h));
    state.place[0] = bigWrap(state.place[0] + ahead * Math.sin(h));
    state.place[1] = bigWrap(state.place[1] + ahead * Math.cos(h));
    if (LAND_ON) landStep(ahead * Math.sin(h), ahead * Math.cos(h));
    if (climb && step) {
      const was = state.alt;
      climbTo(state.alt + step * Math.sin(climb));
      state.climbed += state.alt - was;
    }
    return !!(roll || pitch || rudder || levelling || limited);
  }
  // Keys steer, but not where the focus takes them: no key in a select or a
  // text field, no arrow on a slider (a letter there steers). They do not
  // bring the panel back (see wake below): it would cover the view.
  const steers = e => {
    if (e.ctrlKey || e.metaKey || e.altKey || !(STEER_KEYS[e.code] || e.code === 'KeyL' || e.code === 'KeyH' || e.code === 'KeyI')) return false;
    const el = e.target instanceof Element ? e.target : null;
    if (!el) return true;
    if (el.closest('select, textarea, [contenteditable]') || el.tagName === 'INPUT' && el.type !== 'range' && el.type !== 'checkbox') return false;
    return !(el.tagName === 'INPUT' && e.code.startsWith('Arrow'));
  };
  window.addEventListener('keydown', e => {
    if (!steers(e)) return;
    e.preventDefault();
    if (e.code === 'KeyH') {
      if (!e.repeat) setHud(!hudOn, true);
      return;
    }
    if (e.code === 'KeyI') {
      if (!e.repeat) setDebug(!debug.on, true);
      return;
    }
    if (e.code === 'KeyL') levelling = true;
    else keysHeld.add(e.code);
    kick();
  });
  window.addEventListener('keyup', e => { keysHeld.delete(e.code); });
  window.addEventListener('blur', () => keysHeld.clear());
  function levelOff() {
    levelling = true;
    kick();
  }
  levelButton.addEventListener('click', levelOff);
  // The stick: on a touch screen, or with ?stick=1. Held, it hides the panel
  // (as when nothing moves); its deflection, to its rim, is the rate: to the
  // side it rolls, down it pulls the nose up, as a stick in an aircraft.
  const stickPad = document.querySelector('.stick'), stickKnob = stickPad.querySelector('.knob');
  let stickId = null;
  const moveStick = e => {
    const r = stickPad.getBoundingClientRect(), R = r.width / 2;
    let x = (e.clientX - r.left - R) / R, y = (e.clientY - r.top - R) / R;
    const n = Math.hypot(x, y);
    if (n > 1) { x /= n; y /= n; }
    stickAt[0] = x;
    stickAt[1] = y;
    stickKnob.style.setProperty('--x', (x * R * 0.6).toFixed(1) + 'px');
    stickKnob.style.setProperty('--y', (y * R * 0.6).toFixed(1) + 'px');
    kick();
  };
  stickPad.addEventListener('pointerdown', e => {
    if (e.target.closest('.stick-level')) return;
    stickId = e.pointerId;
    stickPad.setPointerCapture(e.pointerId);
    stickPad.classList.add('held');
    hero.classList.add('still');
    moveStick(e);
  });
  stickPad.addEventListener('pointermove', e => { if (e.pointerId === stickId) moveStick(e); });
  const letStickGo = e => {
    if (e.pointerId !== stickId) return;
    stickId = null;
    stickPad.classList.remove('held');
    stickAt[0] = stickAt[1] = 0;
    stickKnob.style.removeProperty('--x');
    stickKnob.style.removeProperty('--y');
  };
  stickPad.addEventListener('pointerup', letStickGo);
  stickPad.addEventListener('pointercancel', letStickGo);
  stickPad.querySelector('.stick-level').addEventListener('click', levelOff);
  stickPad.hidden = !(params.get('stick') === '1' || matchMedia('(pointer: coarse)').matches);

  // ---------- HUD ----------
  // A head-up display, on a 2D canvas of its own over the picture: the
  // flight as numbers and lines, off by default (the page's aim is a
  // picture as a photograph). The panel's switch, H and ?hud=1 / ?hud=0
  // turn it on and off; the choice is kept, as the language is. Off, its
  // canvas is hidden and holds no pixels, and nothing is drawn. On, it is
  // drawn again in a frame only when something it shows has changed (the
  // camera, the size, the flight).
  //
  // It is in two parts, as the display of a helmet: one fixed to the
  // screen (to the eye), one fixed to the airframe.
  //
  // The helmet's part is always in view, wherever the eye looks: the speed
  // (km/h) on the left, the altitude (in the panel's unit) and the vertical
  // speed (m/s) on the right, the aircraft's heading (compass bearing, 0
  // north) in a box at the top. They stand upright on the screen, so they
  // bank with a view from the aircraft, as the head does.
  //
  // The airframe's part is a glass fixed to the airframe, as a real HUD: a
  // plane square to the nose, at a distance of 1, with the airframe's right
  // and up as its axes (airframe), each point projected with the picture's
  // own camera (cameraOf). It is seen only where the view takes in the
  // direction of flight: looking ahead it fills the middle of the view,
  // looking 20 degrees aside it is seen 20 degrees aside, a little askew,
  // and looking out of the side window it is out of view. On it: the
  // flight path marker at the nose (the model flies where the nose points:
  // no angle of attack, no sideslip); the horizon line and the pitch ladder
  // (every 5 degrees, solid above the horizon, dashed below, numbered),
  // true to the world: the horizon line lies on the plane of zero pitch
  // through the eye (the sea's horizon lies a little below it, by the dip of
  // the altitude: 0.56 degrees at 0.3 km, 3.4 at 11 km), the rungs along
  // the vertical through the nose; the bank scale round the nose (10, 20,
  // 30, 45, 60 degrees), its pointer square to the horizon.
  //
  // Both are laid out in degrees (HUD_DEG): the helmet's part from the
  // middle of the screen, the glass from the nose, at the same size. So
  // looking ahead, where the nose is in the middle of the screen, the two
  // are one HUD: the readouts beside and above the ladder and the bank
  // scale. Looking aside, the glass moves under the readouts; it is wiped
  // out where they are, with a soft edge, so that they stay readable. Both
  // keep their size in degrees, whatever the screen, but never smaller
  // than HUD_MIN_PX a degree (a phone on its side), and the readouts come
  // in from the sides of a narrow screen. Green with a thin dark edge,
  // readable on cloud, blue sky and night; at the screen's pixels; only
  // numbers and units, so no language.
  const hudCanvas = document.querySelector('.hud'), hudSwitch = document.getElementById('hud');
  let hudOn = false, hudDrawn = '', hudLines = null;
  // (At the start it only takes the choice: the first frame draws it. A
  // canvas never drawn holds no pixels; one drawn gives them back when off.)
  function setHud(on, keep, draw = true) {
    hudOn = on;
    hudSwitch.checked = on;
    hudCanvas.hidden = !on;
    hudDrawn = '';
    if (!on && hudLines) {
      hudCanvas.width = hudCanvas.height = 0;
      hudLines = null;
    } else if (on && draw) drawHud();
    if (keep) try { localStorage.setItem('sky.hud', on ? '1' : '0'); } catch (err) {}
  }
  hudSwitch.addEventListener('change', () => setHud(hudSwitch.checked, true));
  // The direction at azimuth a (the yaw convention) and elevation e.
  const toward3 = (a, e) => [Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)];
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  function drawHud() {
    if (!hudOn) return;
    const box = hudCanvas.getBoundingClientRect(), w = box.width, h = box.height, dpr = window.devicePixelRatio || 1;
    if (!w || !h) return;
    const v = view(), cam = cameraOf(v);
    const key = [w, h, dpr, ...cam, state.heading, state.bank, state.climb, state.speed, state.alt].join();
    if (key === hudDrawn) return;
    hudDrawn = key;
    const W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (hudCanvas.width !== W || hudCanvas.height !== H) {
      hudCanvas.width = W;
      hudCanvas.height = H;
    }
    const g = hudCanvas.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    paintHud(g, w, h, W / w, cam, airframe(v));
  }
  // The layout, in degrees (x right, y up): the size of the numbers; on the
  // glass, from the nose, the ladder's area (its half width, which is also
  // the radius of its round top, and its bottom), its rungs, and the bank
  // scale's radius (round the ladder's top); on the screen, from its
  // middle, the heading box's bottom edge and the speed and altitude
  // boxes' inner edges. About 28 degrees across, from 12 below the nose to
  // 12.6 above.
  const HUD_DEG = { font: 1, ladder: [8.6, -12], rung: 4.2, gap: 1.4, reach: 16, bank: 9.3, heading: 11.3, boxes: 9.2 };
  const HUD_MIN_PX = 10, HUD_SIDE_PX = 16;
  const HUD_GREEN = '#52ff8c', HUD_EDGE = 'rgba(0, 24, 8, .62)';
  function paintHud(g, w, h, dpr, cam, [R, U, N]) {
    const s0 = h / 2 / Math.tan(FOV / 2);                           // px per unit of the glass, looking ahead
    // One degree of the layout: px on the screen, units of the glass.
    const u = Math.max(HUD_MIN_PX, s0 * RAD), k = u / s0;
    const D = HUD_DEG, F = D.font * k, px = 1 / dpr;
    const lw = Math.max(1, Math.round(1.25 * dpr)) * px, edge = lw + 2 * Math.max(1, Math.round(dpr)) * px;
    const font = `${u.toFixed(2)}px ui-monospace, "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace`;
    const deg = (x, y) => [x * k, y * k];
    const NEAR = 0.05;
    const screen = c => [w / 2 + s0 * c[0] / c[2], h / 2 - s0 * c[1] / c[2]];
    // A plane in front of the eye, as the camera sees it: a point (x, y) of
    // it is O + x X + y Y, in camera coordinates (linear in x and y). The
    // glass is one (O, X, Y: the nose, the airframe's right and up); the
    // helmet's plane is the screen's own (the camera's forward, right, up).
    function plane(O, X, Y) {
      const camOf = ([x, y]) => [0, 1, 2].map(i => O[i] + x * X[i] + y * Y[i]);
      const on = p => { const c = camOf(p); return c[2] > NEAR ? screen(c) : null; };
      // Lines on the plane (polylines of its points), cut where they pass
      // behind the eye (the depth is linear along a line of the plane).
      const lineTo = (path, pts, closed) => {
        const all = closed ? [...pts, pts[0]] : pts;
        let open = false;
        for (let i = 0; i + 1 < all.length; i++) {
          let a = all[i], b = all[i + 1];
          const za = camOf(a)[2], zb = camOf(b)[2];
          if (za <= NEAR && zb <= NEAR) { open = false; continue; }
          const cut = (p, q, zp, zq) => { const t = (NEAR - zp) / (zq - zp); return [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]; };
          let restart = !open;
          if (za <= NEAR) { a = cut(a, b, za, zb); restart = true; }
          if (zb <= NEAR) b = cut(b, a, zb, za);
          const A = on(a) || screen(camOf(a)), B = on(b) || screen(camOf(b));
          if (restart) path.moveTo(A[0], A[1]);
          path.lineTo(B[0], B[1]);
          open = zb > NEAR;
        }
      };
      // A region of the plane as a clip on the screen (cut at the eye's plane).
      const clipTo = pts => {
        const kept = [];
        for (let i = 0; i < pts.length; i++) {
          const a = pts[i], b = pts[(i + 1) % pts.length], za = camOf(a)[2], zb = camOf(b)[2];
          if (za > NEAR) kept.push(a);
          if ((za > NEAR) !== (zb > NEAR)) { const t = (NEAR - za) / (zb - za); kept.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]); }
        }
        g.beginPath();
        if (kept.length < 3) { g.rect(0, 0, 0, 0); g.clip(); return; }
        kept.forEach((p, i) => { const q = screen(camOf(p)); if (i) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); });
        g.closePath();
        g.clip();
      };
      // What is drawn on the plane, in layers: lines solid and dashed, and
      // text at p along the plane's angle a, with the plane's own transform
      // there (looking ahead, the screen's), sized for s0.
      const layer = () => {
        const L = { solid: new Path2D(), dashed: new Path2D(), texts: [] };
        L.text = (p, t, align = 'center', a = 0) => L.texts.push({ p, t, align, a });
        return L;
      };
      const paint = (L) => {
        for (const pass of [0, 1]) {
          g.setTransform(dpr, 0, 0, dpr, 0, 0);
          g.lineJoin = g.lineCap = 'round';
          g.strokeStyle = pass ? HUD_GREEN : HUD_EDGE;
          g.lineWidth = pass ? lw : edge;
          g.setLineDash([]);
          g.stroke(L.solid);
          g.setLineDash([0.6 * u, 0.4 * u]);
          g.stroke(L.dashed);
          g.setLineDash([]);
          for (const t of L.texts) {
            const c = camOf(t.p);
            if (c[2] <= NEAR) continue;
            const P = screen(c), e = 1e-4, X = screen(camOf([t.p[0] + e, t.p[1]])), Y = screen(camOf([t.p[0], t.p[1] + e]));
            const jx = [(X[0] - P[0]) / e / s0, (X[1] - P[1]) / e / s0], jy = [(Y[0] - P[0]) / e / s0, (Y[1] - P[1]) / e / s0];
            const ca = Math.cos(t.a), sa = Math.sin(t.a);
            const ax = [jx[0] * ca + jy[0] * sa, jx[1] * ca + jy[1] * sa], down = [jx[0] * sa - jy[0] * ca, jx[1] * sa - jy[1] * ca];
            g.setTransform(dpr * ax[0], dpr * ax[1], dpr * down[0], dpr * down[1], dpr * P[0], dpr * P[1]);
            g.font = font;
            g.textAlign = t.align;
            g.textBaseline = 'middle';
            if (pass) {
              g.fillStyle = HUD_GREEN;
              g.fillText(t.t, 0, 0);
            } else {
              g.lineWidth = edge / Math.hypot(...ax);
              g.strokeText(t.t, 0, 0);
            }
          }
        }
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
      };
      return { camOf, on, lineTo, clipTo, layer, paint };
    }
    const cc = d => [cam[0] * d[0] + cam[1] * d[1] + cam[2] * d[2], cam[3] * d[0] + cam[4] * d[1] + cam[5] * d[2],
      cam[6] * d[0] + cam[7] * d[1] + cam[8] * d[2]];
    const glass = plane(cc(N), cc(R), cc(U)), helmet = plane([0, 0, 1], [1, 0, 0], [0, 1, 0]);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);

    // The helmet's layout: the readouts' boxes (in degrees from the middle
    // of the screen), each with the zone it keeps clear of the glass (CSS
    // px: x, y, width, height). The speed and altitude boxes come in from
    // the sides of a narrow screen.
    const pad = 0.3, bh = 0.75, speedW = 4.6, altW = 5.4;
    const bx = Math.max(1, Math.min(D.boxes, (w / 2 - HUD_SIDE_PX) / u - altW));
    const hy = D.heading, hw = 1.6, hh = 1.25;
    const zone = (x0, y0, x1, y1) => [w / 2 + (x0 - pad) * u, h / 2 - (y1 + pad) * u, (x1 - x0 + 2 * pad) * u, (y1 - y0 + 2 * pad) * u];
    // (The vertical speed, under the altitude's box: its zone reaches as far
    // as the text does, at 0.6 of the font's size a character, past the box
    // from nine characters on, "+2157 m/s" at 30 000 km/h; up to 3000 km/h
    // the text is at most "+216 m/s", within the box.)
    const vs = Math.round(state.speed / 3.6 * Math.sin(state.climb)), vsText = (vs > 0 ? '+' : '') + vs + ' m/s';
    const zones = { speed: zone(-bx - speedW, -1.4 - 0.5, -bx, bh), altitude: zone(bx, -2.8 - 0.5, bx + Math.max(altW, 0.6 + 0.6 * vsText.length), bh),
      heading: zone(-hw, hy, hw, hy + hh) };
    hudLines = { w, h, scale: s0, unit: u, anchor: glass.on([0, 0]), horizon: null, airframe: false, helmet: zones };

    // The glass, unless none of it is in front of the eye.
    const corners = [deg(-15, -13), deg(15, -13), deg(15, 15), deg(-15, 15)];
    if (!corners.every(p => glass.camOf(p)[2] <= NEAR)) {
      // In view where a point of its area lands on the screen.
      for (let i = 0; i <= 8 && !hudLines.airframe; i++) {
        for (let j = 0; j <= 8; j++) {
          const P = glass.on(deg(-10.5 + 21 * i / 8, -12 + 22.5 * j / 8));
          if (P && P[0] >= 0 && P[0] <= w && P[1] >= 0 && P[1] <= h) { hudLines.airframe = true; break; }
        }
      }
      // The ladder and the horizon, true to the world, in the ladder's area.
      const ladder = glass.layer(), lad = ladder.solid;
      const [lr, lb] = D.ladder;
      const rungL = D.rung * k, gap = D.gap * k, tip = 0.3 * F;
      const inArea = ([x, y]) => y >= lb * k && (y <= 0 ? Math.abs(x) <= lr * k : Math.hypot(x, y) <= lr * k);
      // A world direction on the glass (its glass coordinates), or null.
      const toGlass = d => { const n = dot3(d, N); return n > NEAR ? [dot3(d, R) / n, dot3(d, U) / n] : null; };
      for (let e = -85; e <= 85; e += 5) {
        const p = toGlass(toward3(state.heading, e * RAD)), q = toGlass(toward3(state.heading + 1e-4, e * RAD));
        if (!p || !q || Math.hypot(p[0], p[1]) > D.reach * k && e) continue;
        const n = Math.hypot(q[0] - p[0], q[1] - p[1]), t = [(q[0] - p[0]) / n, (q[1] - p[1]) / n], up = [-t[1], t[0]];
        const at = (s, v = 0) => [p[0] + s * t[0] + v * up[0], p[1] + s * t[1] + v * up[1]];
        if (e === 0) {
          const P = glass.on(p), Q = glass.on(at(1e-3));
          if (P && Q) hudLines.horizon = { x: P[0], y: P[1], angle: -Math.atan2(Q[1] - P[1], Q[0] - P[0]) / RAD };
          for (const s of [-1, 1]) glass.lineTo(lad, [at(s * gap), at(s * 0.6)]);
          continue;
        }
        const toH = e > 0 ? -1 : 1, angle = Math.atan2(t[1], t[0]), flip = Math.abs(angle) > Math.PI / 2;
        for (const s of [-1, 1]) {
          glass.lineTo(e > 0 ? lad : ladder.dashed, [at(s * gap), at(s * rungL)]);
          glass.lineTo(lad, [at(s * rungL), at(s * rungL, toH * tip)]);
          // A number only where it fits in the area whole (the rung's line
          // may be cut at the area's edge; a number is not).
          const t0 = rungL + 0.4 * F, t1 = t0 + 0.62 * F * String(e).length;
          if ([at(s * t0, -0.5 * F), at(s * t0, 0.5 * F), at(s * t1, -0.5 * F), at(s * t1, 0.5 * F)].every(inArea)) {
            ladder.text(at(s * t0), String(e), (s > 0) !== flip ? 'left' : 'right', flip ? angle - Math.PI : angle);
          }
        }
      }
      g.save();
      const area = [deg(-lr, lb), deg(lr, lb)];
      for (let a = 0; a <= 180; a += 6) area.push(deg(lr * Math.cos(a * RAD), lr * Math.sin(a * RAD)));
      glass.clipTo(area);
      glass.paint(ladder);
      g.restore();
      const ins = glass.layer(), L = ins.solid;
      // The flight path marker: the nose.
      {
        const r = 0.45 * F, ring = [];
        for (let i = 0; i < 24; i++) ring.push([r * Math.cos(i * Math.PI / 12), r * Math.sin(i * Math.PI / 12)]);
        glass.lineTo(L, ring, true);
        glass.lineTo(L, [[-r, 0], [-r - F, 0]]);
        glass.lineTo(L, [[r, 0], [r + F, 0]]);
        glass.lineTo(L, [[0, r], [0, r + 0.6 * F]]);
      }
      // The bank scale round the nose, its pointer at minus the bank.
      {
        const bR = D.bank * k, polar = (a, r) => [r * Math.sin(a), r * Math.cos(a)], arc = [];
        for (let a = -60; a <= 60; a += 3) arc.push(polar(a * RAD, bR));
        glass.lineTo(L, arc);
        for (const b of [-60, -45, -30, -20, -10, 10, 20, 30, 45, 60]) glass.lineTo(L, [polar(b * RAD, bR), polar(b * RAD, bR + (b % 30 === 0 ? 0.8 : 0.45) * F)]);
        glass.lineTo(L, [[0, bR], [-0.4 * F, bR + 0.6 * F], [0.4 * F, bR + 0.6 * F]], true);
        const t = -state.bank, r1 = bR - 0.95 * F, side = [0.28 * F * Math.cos(t), -0.28 * F * Math.sin(t)], c1 = polar(t, r1);
        glass.lineTo(L, [polar(t, bR - 0.15 * F), [c1[0] + side[0], c1[1] + side[1]], [c1[0] - side[0], c1[1] - side[1]]], true);
      }
      glass.paint(ins);
      // Wiped out under the readouts: at full in their zones, fading over
      // 0.8 of a degree round them (nested rectangles, each taking a share
      // of what is left, so that the fade is even).
      g.save();
      g.globalCompositeOperation = 'destination-out';
      const steps = 4, soft = 0.8 * u;
      for (const [x, y, zw, zh] of Object.values(zones)) {
        for (let i = 0; i <= steps; i++) {
          const grow = soft * (steps - i) / steps, left = 1 - i / (steps + 1), next = 1 - (i + 1) / (steps + 1);
          g.globalAlpha = 1 - next / left;
          g.fillRect(x - grow, y - grow, zw + 2 * grow, zh + 2 * grow);
        }
      }
      g.restore();
    }

    // The readouts, upright on the screen.
    const ro = helmet.layer(), L = ro.solid;
    const box = (x0, y0, x1, y1) => helmet.lineTo(L, [deg(x0, y0), deg(x1, y0), deg(x1, y1), deg(x0, y1)], true);
    // The heading, in a box at the top (with ?land=1, at the place under the eye: landBearing).
    box(-hw, hy, hw, hy + hh);
    ro.text(deg(0, hy + hh / 2), String(Math.round(LAND_ON ? landBearing(state.heading) : bearing(state.heading)) % 360).padStart(3, '0'));
    // The speed on the left, the altitude and the vertical speed on the right.
    box(-bx - speedW, -bh, -bx, bh);
    const [speedNum, speedUnit] = speedText(state.speed);
    ro.text(deg(-bx - 0.4, 0), speedNum, 'right');
    ro.text(deg(-bx - 0.4, -1.4), speedUnit, 'right');
    const [altNum, altUnit] = altText(state.alt).split(' ');
    box(bx, -bh, bx + altW, bh);
    ro.text(deg(bx + 0.4, 0), altNum, 'left');
    ro.text(deg(bx + 0.4, -1.4), altUnit, 'left');
    ro.text(deg(bx + 0.4, -2.8), vsText, 'left');
    helmet.paint(ro);
  }
  {
    const asked = params.get('hud');
    let stored = null;
    try { stored = localStorage.getItem('sky.hud'); } catch (err) {}
    setHud(asked === '1' || asked === '0' ? asked === '1' : stored === '1', false, false);
  }
  // For the tools, false when off, else: the glass's anchor (the nose on
  // the screen, CSS px, or null behind the eye), its horizon line as drawn
  // (its point on the vertical through the nose and its angle, degrees
  // counter-clockwise, or null), whether any of its area is on the screen
  // (airframe), the px of a unit of the glass looking ahead (scale) and of
  // a degree of the layout (unit), and the zones the helmet's readouts
  // keep clear (helmet: speed, altitude, heading, as x, y, width, height in
  // CSS px).
  window.__hud = () => hudOn && hudLines;
  // For the tools: the flight as it is now (degrees, km), and the camera.
  window.__flight = () => ({ heading: state.heading / RAD, yaw: state.yaw / RAD, pitch: state.pitch / RAD,
    bank: state.bank / RAD, climb: state.climb / RAD, alt: state.alt, at: [...state.drift], place: [...state.place], sun: [...state.sun],
    cam: [...cameraOf(view())] });

  // Drag to look around, up to straight up and straight down (from orbit,
  // at the Earth under the eye).
  let drag = null;
  heroCanvas.addEventListener('pointerdown', e => {
    drag = { x: e.clientX, y: e.clientY, yaw: state.yaw, pitch: state.pitch };
    heroCanvas.setPointerCapture(e.pointerId);
  });
  heroCanvas.addEventListener('pointermove', e => {
    if (!drag) return;
    const k = FOV / heroCanvas.clientHeight;
    state.yaw = drag.yaw - (e.clientX - drag.x) * k;
    state.pitch = Math.min(90 * RAD, Math.max(-90 * RAD, drag.pitch + (e.clientY - drag.y) * k));
    update();
  });
  const endDrag = () => { drag = null; };
  heroCanvas.addEventListener('pointerup', endDrag);
  heroCanvas.addEventListener('pointercancel', endDrag);

  // The overlays get out of the way of the sky (see .told and .still in the
  // style). None of this draws: it only sets classes on the hero.
  const hero = document.querySelector('.hero'), panel = document.querySelector('.panel');
  const fsButton = document.querySelector('.fs'), langSelect = document.getElementById('lang');
  const INTRO_MS = 6000, IDLE_MS = 4000;
  let introTimer = 0;
  function showIntro() {
    hero.classList.remove('told');
    clearTimeout(introTimer);
    introTimer = setTimeout(() => hero.classList.add('told'), INTRO_MS);
  }
  // The panel and the button stay while the pointer is over them, while a
  // slider is held, while a select's list may be open (from the press that
  // opens it to a choice, a blur or the next move elsewhere: the page gets
  // no events while the list is open), and while the keyboard is in them
  // (a key was pressed since the last pointer press: Chrome counts a select
  // focused by the mouse as :focus-visible, so that cannot tell).
  const controls = [panel, fsButton];
  let over = 0, pressed = false, opened = null, keyed = false, idleTimer = 0;
  const held = () => over > 0 || pressed || !!opened
    || keyed && controls.some(c => c.contains(document.activeElement));
  function rest() {
    if (held()) idleTimer = setTimeout(rest, IDLE_MS);
    else hero.classList.add('still');
  }
  function wake() {
    hero.classList.remove('still');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(rest, IDLE_MS);
  }
  for (const c of controls) {
    c.addEventListener('pointerenter', () => { over++; });
    c.addEventListener('pointerleave', () => { over = Math.max(0, over - 1); });
    c.addEventListener('pointerdown', e => {
      pressed = true;
      if (e.target.tagName === 'SELECT') opened = e.target;
    });
    c.addEventListener('focusin', wake);
  }
  const letGo = () => { pressed = false; };
  window.addEventListener('pointerup', letGo);
  window.addEventListener('pointercancel', letGo);
  const closed = () => { opened = null; };
  for (const sel of panel.querySelectorAll('select')) {
    sel.addEventListener('change', closed);
    sel.addEventListener('blur', closed);
  }
  // (The stick steers: it leaves the panel as it is.)
  const onStick = e => e.target instanceof Element && !!e.target.closest('.stick');
  window.addEventListener('pointermove', e => {
    if (onStick(e)) return;
    if (opened && e.target !== opened) opened = null;
    // The release can be lost (in a select's list, outside the window).
    if (!e.buttons) pressed = false;
    wake();
  }, { passive: true });
  window.addEventListener('pointerdown', e => { if (!onStick(e)) { keyed = false; wake(); } }, { passive: true });
  window.addEventListener('keydown', e => { if (!steers(e)) { keyed = true; wake(); } });

  // Background sound: its air follows the altitude and the speed, and it
  // never asks for a frame.
  const sound = SkySound.attach({
    select: document.getElementById('sound'), volume: document.getElementById('volume'),
    note: document.getElementById('soundOut'), volumeOut: document.getElementById('volumeOut'),
    waiting: () => TEXT[LANG].soundWait, params, aircraft: () => state,
    covered: !hero.classList.contains('shown'),
  });
  // The picture shown (true), or covered by the loading state: the hero's
  // class, and the sound, which is silent while the picture is not seen.
  // Covered, the sound fades out at once. Shown, it comes back in a task of
  // its own, after the frame and the tasks that frame asked for (the scene's
  // compile ahead): its first start builds the noise (tens of ms), which
  // must not count in the first picture's time, and an error of the sound
  // must never reach the drawing (a level lower for it).
  const toSound = on => {
    try { sound.cover(on); } catch (err) { console.error(err); }
  };
  const showPicture = on => {
    hero.classList.toggle('shown', on);
    if (!on) toSound(true);
    else setTimeout(() => setTimeout(() => { if (hero.classList.contains('shown')) toSound(false); }, 0), 0);
  };
  alt.addEventListener('input', sound.follow);
  speed.addEventListener('input', sound.follow);

  // The language: at once, and kept for the next visit. The title and the
  // hint come back for a while, in the new language.
  langSelect.addEventListener('change', () => {
    applyLanguage(langSelect.value);
    try { localStorage.setItem('sky.lang', LANG); } catch (err) {}
    showLabels();
    showFullScreen();
    sound.show();
    showQuality();
    showWeather();
    showIntro();
  });

  // Full screen: the hero with its overlays. Esc and the browser's own exits
  // come through fullscreenchange too. Where the browser has no full screen
  // for pages (an iPhone), the button stays hidden.
  function showFullScreen() {
    const label = TEXT[LANG][document.fullscreenElement ? 'exitFullScreen' : 'fullScreen'];
    fsButton.setAttribute('aria-label', label);
    fsButton.title = label;
  }
  if (document.fullscreenEnabled) {
    fsButton.hidden = false;
    fsButton.addEventListener('click', () => {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      else hero.requestFullscreen().catch(() => {});
    });
    document.addEventListener('fullscreenchange', () => {
      showFullScreen();
      update();
    });
  }
  showFullScreen();

  new ResizeObserver(update).observe(document.body);
  window.addEventListener('resize', update);
  readInputs();
  // The time and the moon's age run unrounded while playing: ?debug=1 gives them so, and they are taken as given
  // (a slider would round them to its step), when in range.
  for (const id of ['time', 'moon']) {
    const x = params.has(id) && params.get(id) !== '' ? +params.get(id) : NaN, el = document.getElementById(id);
    if (x >= +el.min && x <= +el.max) { state[sliders[id]] = x; update(); }
  }
  // ?now=1 is the button; ?rate= (one of the select's) and ?play=1 are the
  // select and the play button.
  if (params.get('now') === '1') toNow();
  if ([...rate.options].some(o => o.value === params.get('rate'))) {
    rate.value = params.get('rate');
    rate.dispatchEvent(new Event('change'));
  }
  if (params.get('play') === '1' && !playing) setPlaying(true);
  // Start with the sun off to one side, where it models the clouds best.
  celestial();
  state.yaw = params.has('yaw') ? params.get('yaw') * RAD : Math.atan2(state.sun[0], state.sun[2]) + 65 * RAD;
  if (params.has('pitch')) state.pitch = params.get('pitch') * RAD;
  // The view starts out of a window ahead and to the right of the nose.
  state.heading = params.has('heading') ? (+params.get('heading') || 0) * RAD : state.yaw - 60 * RAD;
  // The attitude, degrees: ?bank=20 (the right wing down), ?climb=5 (the nose up).
  state.bank = clampTo((+params.get('bank') || 0) * RAD, BANK_MAX);
  state.climb = clampTo((+params.get('climb') || 0) * RAD, CLIMB_MAX);
  // A place to start from, in km: ?at=120,40
  if (params.has('at')) {
    const [x, z] = params.get('at').split(',');
    state.drift = [wrap(+x || 0), wrap(+z || 0)];
    state.place = [bigWrap(+x || 0), bigWrap(+z || 0)];
  } else if (weatherAt) {
    state.drift = [wrap(weatherAt[0]), wrap(weatherAt[1])];
    state.place = [bigWrap(weatherAt[0]), bigWrap(weatherAt[1])];
  }
  showWeather();

  // ---------- Loading ----------
  // The page shows at once, in its loading state (.loading in the style).
  // The renderer is made after that has been painted, a step at a time
  // (makeSky): nothing holds the main thread for long, and nothing waits
  // for the GPU. Then the first frame is asked for and the time starts;
  // the loading state fades once the first picture is on the canvas.
  // data-sky on the hero tells the test tools when the loading has ended.
  // The next frame of the browser; in a hidden tab, which has no animation
  // frames, a while later.
  function nextFrame() {
    return new Promise(resolve => {
      if (document.hidden) setTimeout(resolve, 100);
      else requestAnimationFrame(() => resolve());
    });
  }
  // Runs jobs (generators: see buildDepths) to their ends in slices of
  // about SLICE_MS, a slice a wait; report(share) after each job.
  const SLICE_MS = 8;
  // The next task (a frame in a hidden tab, where timers are slowed anyway).
  const soon = () => document.hidden ? nextFrame() : new Promise(resolve => setTimeout(resolve, 0));
  // wait: how a slice yields (the next frame, or the next task).
  async function slices(jobs, report, wait = nextFrame) {
    let start = performance.now();
    for (let k = 0; k < jobs.length; k++) {
      while (!jobs[k].next().done) {
        if (performance.now() - start > SLICE_MS) {
          await wait();
          start = performance.now();
        }
      }
      report((k + 1) / jobs.length);
    }
  }
  const loadingLine = hero.querySelector('.loading .line');
  let share = 0;
  const done = s => {
    if (s > share) loadingLine.style.setProperty('--done', share = s);
  };

  // ---------- Stats ----------
  // ?stats (or ?stats=1): a small overlay with what the hero costs on this
  // device, to read off a phone (a screenshot): frames a second over the
  // last STATS_SPAN ms and the longest gap between two of them, the GPU's
  // time a frame (where the GPU tells it), the quality level, the canvas's
  // size and the CSS size it fills, the device pixel ratio, the sizes the
  // frame and its passes are drawn at, the drawing scale, the time from
  // opening the page to the first picture, the GPU memory its textures and
  // canvas take (counted as they are made: see countMemory), the contexts
  // lost and the levels that failed, and the GPU's name. Without it,
  // nothing of this runs.
  const STATS_SPAN = 3000;
  const stats = params.has('stats') && params.get('stats') !== '0'
    ? { frames: [], shown: 0, shownAt: 0, gpu: [], js: [], memory: { bytes: 0 }, first: null, lost: 0, element: null, bench: params.get('stats') === 'bench' ? [] : null, bench3: params.get('stats') === 'bench3' ? { lines: ['bench3: waiting'] } : null,
        // The parts of a frame: the script's time in each (a mean over the
        // last few dozen frames), and the draws and pixels of the last frame.
        parts: { mean: new Map(), lap(name, ms) { this.mean.set(name, (this.mean.get(name) ?? ms) * 0.95 + ms * 0.05); }, draws: 0, pixels: 0 } } : null;
  function showStats() {
    stats.shownAt = performance.now();
    if (!stats.element) {
      stats.element = document.createElement('pre');
      stats.element.className = 'stats';
      document.body.append(stats.element);
    }
    const now = performance.now(), from = now - STATS_SPAN;
    stats.frames = stats.frames.filter(t => t >= from);
    stats.gpu = stats.gpu.filter(([t]) => t >= from);
    stats.js = stats.js.filter(([t]) => t >= from);
    const js = stats.js.length ? stats.js.reduce((a, [, ms]) => a + ms, 0) / stats.js.length : null;
    const jsWorst = stats.js.reduce((a, [, ms]) => Math.max(a, ms), 0);
    const f = stats.frames;
    let worst = 0;
    for (let i = 1; i < f.length; i++) worst = Math.max(worst, f[i] - f[i - 1]);
    const fps = f.length > 1 && now - f[f.length - 1] < 500 ? (f.length - 1) / ((f[f.length - 1] - f[0]) / 1000) : 0;
    const gpu = stats.gpu.length ? stats.gpu.reduce((a, [, ms]) => a + ms, 0) / stats.gpu.length : null;
    const gl = heroCanvas.getContext('webgl2');
    if (gl && !stats.name) {
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      stats.name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    }
    const z = render && render.sizes && render.sizes();
    const Q = z && QUALITY[z.level];
    const wh = a => a ? a.join('x') : '-';
    // How the picture reaches the screen's pixels: enlarged by the page (the
    // shader "enlarge"), and stretched by the browser past the canvas.
    const shownLine = z => {
      const by = z.shown[0] / z.picture[0], browser = heroCanvas.clientWidth * (window.devicePixelRatio || 1) / z.shown[0];
      return `shown ${wh(z.shown)}: ${by > 1.005 ? `enlarged ${by.toFixed(2)}x by the page` : 'as drawn'}` +
        (Math.abs(browser - 1) > 0.005 ? `, ${browser > 1 ? 'stretched' : 'shrunk'} ${browser.toFixed(2)}x by the browser` : ', 1:1 on the screen');
    };
    if (stats.memory.update) stats.memory.update();
    stats.element.textContent = [
      `${fps ? fps.toFixed(1) + ' fps, worst ' + worst.toFixed(0) + ' ms' : 'not drawing'}${gpu !== null ? `, GPU ${gpu.toFixed(1)} ms` : ''}`,
      js !== null ? `JS ${js.toFixed(1)} ms a frame, worst ${jsWorst.toFixed(0)} ms` : '',
      stats.parts.mean.size ? 'JS by part ' + [...stats.parts.mean].map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ') : '',
      stats.drawn ? `${stats.drawn[0]} draws a frame, ${(stats.drawn[1] / 1e6).toFixed(2)} Mpx` : '',
      stats.bench && stats.bench.length ? 'bench ' + stats.bench.map(([sc, f, j]) => `${sc}: ${f.toFixed(1)} fps JS ${j.toFixed(1)}`).join(', ') : '',
      ...(stats.bench3 ? stats.bench3.lines : []),
      `quality ${level || '-'}${choice === 'auto' ? ' (auto)' : ''}`,
      `canvas ${heroCanvas.width}x${heroCanvas.height}, CSS ${heroCanvas.clientWidth}x${heroCanvas.clientHeight}, DPR ${(window.devicePixelRatio || 1).toFixed(2)}`,
      z ? shownLine(z) : '',
      z ? `picture ${wh(z.picture)}, frame ${wh(z.frame)}, scale ${z.scale.toFixed(2)}` : 'picture -',
      z ? `clouds ${state.cloud > 0 ? wh(z.passes) : '-'}, light ${state.cloud > 0 ? wh(z.light) : '-'}, cirrus ${state.cirrus > 0 ? wh(z.frame.map(x => Math.ceil(x / (Q.ciPass || Q.pass)))) : '-'}` : '',
      `first picture ${stats.first === null ? '-' : (stats.first / 1000).toFixed(1) + ' s'}`,
      stats.marks && stats.marks.length ? 'start ' + startParts(stats.marks) : '',
      `GPU memory ${(stats.memory.bytes / 1e6).toFixed(0)} MB`,
      `context lost ${stats.lost}, failed ${tried.length}`,
      stats.name || '',
    ].filter(Boolean).join('\n');
  }
  // The parts of the start, for the overlay: when each ended (s since the
  // page was opened), by the names of `mark` in makeSky; the programs as
  // one, when the last was done.
  const START_PARTS = [['WebGL2 context made', 'context'], ['tables built', 'tables'], ['program', 'programs'], ['noise and weather built', 'noise'],
    ['cirrus built', 'cirrus'], ['waves built', 'waves'], ['first frame drawn', 'frame']];
  const startParts = marks => START_PARTS.map(([what, name]) => {
    const at = marks.filter(([m]) => m === what || (what === 'program' && m.startsWith('program '))).map(([, s]) => s);
    return at.length ? `${name} ${Math.max(...at).toFixed(1)}` : '';
  }).filter(Boolean).join(', ') + ' s';
  if (stats) setInterval(showStats, 500);
  // ?stats=bench: from 3 s after the first picture, the drawing scale is
  // held at each of BENCH_SCALES for BENCH_MS in turn, and the frames a
  // second and the script's time are noted for each (the last 2 s of it):
  // a time that falls with the scale's square is the pixels', one that
  // stays is the frame's fixed cost. Then the scale is let go.
  const BENCH_SCALES = [1, 0.71, 0.5, 0.35], BENCH_MS = 4000;
  // ?stats=bench3: what each part of the frame costs, and what each cut
  // saves, measured as the first bench does, by the frames a second (the
  // GPU's time cannot be read on a phone: no timer queries, and a phone's
  // GPU draws a target only when it is needed, so reads round a draw time
  // nothing). For each configuration in BENCH3: the scale held at 1, the
  // first BENCH3_SKIP ms let go, then the mean time between pictures over
  // BENCH3_MS. The screen's 60 Hz caps the reading at 16.7 ms: where the
  // first configuration reads under twice BENCH3_CAP, the passes and the
  // scene are drawn K times a frame (K = 2, 4, 8), and all are measured at
  // that K. The variants of the programs (the candidate cuts) are compiled
  // first.
  const BENCH3_SKIP = 500, BENCH3_MS = 2500, BENCH3_CAP = 20;
  const BENCH3 = [
    ['no clouds', { cloud: 0 }], ['no cirrus', { cirrus: 0 }], ['no light pass', { skip: { light: true } }],
    ['light every 2nd', { skip: { lightOdd: true } }], ['LOD for frame', { clouds: '#define Q_BENCH_CLOUD_LOD' }], ['cirrus once', { cirrus: '#define Q_BENCH_CI_ONCE' }],
  ];
  if (stats && stats.bench3) {
    const B = stats.bench3;
    const wait = ms => new Promise(r => setTimeout(r, ms));
    // (Frames from now, by the pictures: timers may wait behind slow frames.)
    const frames = n => new Promise(r => { stats.after = [stats.shown + n, r]; });
    const time = async () => {
      const t0 = performance.now(), n0 = stats.shown;
      while (performance.now() - t0 < BENCH3_SKIP) await frames(1);
      const t1 = performance.now(), n1 = stats.shown;
      while (performance.now() - t1 < BENCH3_MS) await frames(1);
      return (performance.now() - t1) / Math.max(stats.shown - n1, 1);
    };
    const run = async () => {
      while (!stats.first || !render || !render.pin) await wait(500);
      await wait(2000);
      const gl = heroCanvas.getContext('webgl2'), timer = !!gl.getExtension('EXT_disjoint_timer_query_webgl2');
      const defs = d => d;
      B.lines = ['bench3: compiling the variants'];
      const want = [];
      for (const [name, c = {}] of BENCH3) {
        if (c.scene) want.push([name + ' scene', '', defs(c.scene)]);
        if (c.clouds) want.push([name + ' clouds', 'CLOUD_PASS', defs(c.clouds)]);
        if (c.cirrus) want.push([name + ' cirrus', 'CIRRUS_PASS', defs(c.cirrus)]);
      }
      const made0 = await render.variants(want);
      const before = render.sizes() ? render.sizes().scale : 1;
      render.pin(1);
      const kept = { cloud: state.cloud, cirrus: state.cirrus };
      // One configuration: set, measured, and put back.
      const one = async (c, label) => {
        B.lines = [label];
        if ('cloud' in c) state.cloud = c.cloud;
        if ('cirrus' in c) state.cirrus = c.cirrus;
        render.use(c.made && c.made.scene, c.made && c.made.clouds, c.made && c.made.cirrus);
        render.bench(K, c.skip);
        update();
        const ms = await time();
        render.bench(1);
        render.use();
        Object.assign(state, kept);
        update();
        return ms;
      };
      // K, on "as is" after a settling run of it (see BENCH3_CAP).
      let K = 1, base = await one({}, 'bench3: settling');
      while (base < 2 * BENCH3_CAP && K < 8) {
        K *= 2;
        base = await one({}, `bench3: as is, K ${K}`);
      }
      // Each row against an "as is" just before it: the phone's speed
      // drifts over the run (it grows warm), and the pair sees the same.
      const rows = [];
      for (const [i, [name, c = {}]] of BENCH3.entries()) {
        const made = { scene: made0[name + ' scene'], clouds: made0[name + ' clouds'], cirrus: made0[name + ' cirrus'] };
        if ((c.scene && !made.scene) || (c.clouds && !made.clouds) || (c.cirrus && !made.cirrus)) {
          rows.push(`${name} -`);
          continue;
        }
        const a = await one({}, `bench3 ${i + 1}/${BENCH3.length}: as is`);
        const b = await one({ ...c, made }, `bench3 ${i + 1}/${BENCH3.length}: ${name}`);
        rows.push(`${name} ${b.toFixed(1)} (${b - a >= 0 ? '+' : ''}${(b - a).toFixed(1)})`);
      }
      // (The drawing scale as it was, and the frames since.)
      render.pin(before);
      render.pin(0);
      stats.frames = [];
      stats.js = [];
      B.lines = [`bench3, ms a frame at scale 1 (+/- against as is just before), K = ${K}, as is ${base.toFixed(1)} (timer query ${timer ? 'yes' : 'no'}):`];
      for (let i = 0; i < rows.length; i += 2) B.lines.push('  ' + rows.slice(i, i + 2).join(', '));
    };
    run().catch(err => { B.lines = ['bench3 failed: ' + String(err && err.message || err).slice(0, 200)]; });
  }
  if (stats && stats.bench) {
    const run = async () => {
      while (!stats.first || !render || !render.pin) await new Promise(r => setTimeout(r, 500));
      await new Promise(r => setTimeout(r, 3000));
      for (const sc of BENCH_SCALES) {
        render.pin(sc);
        await new Promise(r => setTimeout(r, BENCH_MS - 2000));
        const from = performance.now();
        await new Promise(r => setTimeout(r, 2000));
        const f = stats.frames.filter(t => t >= from), j = stats.js.filter(([t]) => t >= from);
        stats.bench.push([sc, f.length > 1 ? (f.length - 1) / ((f[f.length - 1] - f[0]) / 1000) : 0, j.length ? j.reduce((a, [, ms]) => a + ms, 0) / j.length : 0]);
      }
      if (render && render.pin) render.pin(0);
    };
    run();
  }

  // ---------- Quality ----------
  // The level drawn (see QUALITY): the address (?quality=), else the
  // panel's last choice, else the automatic one: the level this device
  // reached on its last visit, or a first guess from what it says of
  // itself; then a step down while frames are too slow, or up while they
  // are fast (see "Quality levels" in docs/design.md). A level that fails
  // to start falls back to the one below.
  const quality = document.getElementById('quality');
  const named = q => LEVELS.includes(q);
  // (The panel's name of a level: TEXT.qualityLow and so on.)
  const levelText = l => TEXT[LANG]['quality' + l[0].toUpperCase() + l.slice(1)];
  // crashed: a level that started on the last visit and did not draw for
  // QUALITY_OK_MS (sky.qualityTrying: set as a level starts, removed once it
  // has drawn that long): the tab died, or the context was lost for good.
  const QUALITY_OK_MS = 10000;
  let storedQuality = null, memo = null, crashed = null;
  try {
    storedQuality = localStorage.getItem('sky.quality');
    memo = JSON.parse(localStorage.getItem('sky.qualityAuto'));
    crashed = localStorage.getItem('sky.qualityTrying');
  } catch (err) {}
  const askedQuality = params.get('quality');
  // choice: 'auto' or a level; level: the level drawn (null until the context says what it can do).
  let choice = named(askedQuality) || askedQuality === 'auto' ? askedQuality : named(storedQuality) ? storedQuality : 'auto';
  let level = named(choice) ? choice : null;
  // The automatic choice goes no higher than a level it once stepped down from.
  let ceiling = memo && named(memo.ceiling) ? memo.ceiling : 'max';
  const below = l => LEVELS[Math.max(0, LEVELS.indexOf(l) - 1)];
  const lower = (a, b) => LEVELS[Math.min(LEVELS.indexOf(a), LEVELS.indexOf(b))];
  const remember = () => {
    try { localStorage.setItem('sky.qualityAuto', JSON.stringify({ level, ceiling })); } catch (err) {}
  };
  // A level failed, and `to` is drawn instead: the automatic choice goes no
  // higher for good, and a level chosen in the panel (not in the address)
  // becomes `to` (the panel shows it), so that the next visit does not fail
  // again.
  let wentDown = false;
  const steppedDown = to => {
    if (choice === 'auto') {
      ceiling = lower(ceiling, to);
      wentDown = true;
      remember();
    } else if (!named(askedQuality)) {
      choice = to;
      try { localStorage.setItem('sky.quality', to); } catch (err) {}
    }
  };
  if (named(crashed) && !named(askedQuality)) {
    console.info(`Sky: quality ${crashed} did not last on the last visit`);
    if (choice === 'auto') ceiling = lower(ceiling, below(crashed));
    else if (choice === crashed) level = choice = below(crashed);
  }
  // A visit that ends in the usual way (a reload, another page, the tab
  // closed, also while it loads) did not crash: only a tab that died
  // leaves sky.qualityTrying behind. (Reloaded within QUALITY_OK_MS, the
  // page stepped down a level for good each time.)
  addEventListener('pagehide', () => {
    try { localStorage.removeItem('sky.qualityTrying'); } catch (err) {}
  });
  // The first guess, from cheap signals: low on a renderer without a GPU, on
  // a phone or a tablet, and where the GPU lacks what the frames need (half
  // floats to draw into, large textures); max for the strongest desktop
  // GPUs, high for other dedicated ones, mid for the rest (integrated GPUs,
  // and GPUs that do not give their name), and at most mid with little
  // memory or few cores.
  // A phone or a tablet: the user agent says mobile, or the pointer is
  // coarse and the screen under 900 CSS pixels on its short side.
  const ua = navigator.userAgentData;
  const phone = (ua ? ua.mobile : /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent))
    || (matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900);
  // A phone starts at low, and the automatic choice takes it no higher than
  // mid: its GPU is many times slower than a desktop's, and its screen hides
  // what the higher levels add.
  if (phone) ceiling = lower(ceiling, 'mid');
  function guess(gl) {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    const floats = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
    if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(name) || phone || !floats
      || gl.getParameter(gl.MAX_TEXTURE_SIZE) < 8192) return 'low';
    let l = /RTX\s*(30[89]0|40[789]0|50[789]0)|RX\s*(6[89]|7[89]|9[07])\d0|Apple M\d+ (Max|Ultra)/i.test(name) ? 'max'
      : /GeForce|Quadro|RTX|Radeon (RX|Pro)|Arc|Apple M\d+ Pro/i.test(name) ? 'high' : 'mid';
    if ((navigator.deviceMemory || 8) <= 4 || (navigator.hardwareConcurrency || 8) <= 4) l = lower(l, 'mid');
    return l;
  }
  function showQuality() {
    const T = TEXT[LANG];
    // (An explicit level that could not start shows the one drawn.)
    quality.value = choice === 'auto' ? 'auto' : level || choice;
    quality.options[0].textContent = choice === 'auto' && level ? T.qualityAutoAt(levelText(level)) : T.qualityAuto;
  }
  showQuality();
  quality.addEventListener('change', () => {
    choice = quality.value;
    // (Auto chosen in the panel starts afresh: no ceiling, and the next
    // visit starts from the first guess.)
    if (choice === 'auto') {
      ceiling = 'max';
      wentDown = false;
    }
    try {
      if (choice === 'auto') {
        localStorage.removeItem('sky.quality');
        localStorage.removeItem('sky.qualityAuto');
      } else localStorage.setItem('sky.quality', choice);
    } catch (err) {}
    showQuality();
    if (named(choice) && choice !== level && loaded) restart(choice);
  });

  // The automatic steps. After the first picture, AUTO_WAIT ms are let go
  // by (the first frames are slow on any GPU); then windows of at least
  // AUTO_SPAN ms and 20 frames that follow one another. A window whose
  // pictures were drawn at under AUTO_SMALL of the size per side (on the
  // mean: the drawing size had to shrink to keep 25 frames a second; see
  // The drawing size) steps down, and the level above becomes the ceiling
  // for good (no step back up: no back and forth). One drawn at full size
  // throughout, fast enough that the level above would still draw at
  // AUTO_FAST ms a frame by the costs in QUALITY, steps up. At most
  // AUTO_STEPS steps a visit. The level reached is the next visit's start.
  // Where the GPU tells the time of its frames (gpuTimed), that decides the
  // step up instead: the level above would take under AUTO_GPU ms of the
  // GPU's a frame. The wall clock cannot tell how much time is left on a
  // frame that waits for the screen (at 60 Hz, never under 16.7 ms). And
  // the GPU's times keep the step down for a GPU that is busy.
  const AUTO_WAIT = 2000, AUTO_SPAN = 3000, AUTO_SMALL = 0.6, AUTO_FAST = 30, AUTO_GPU = 12, AUTO_STEPS = 3;
  let shownAt = 0, measure = null, autoSteps = 0, restarting = false;
  // The GPU's work for a frame at level l on this canvas: its cost per pixel times its pixels.
  const work = l => {
    const [w, h] = drawnSize(heroCanvas.clientWidth || 1, heroCanvas.clientHeight || 1, QUALITY[l]);
    return QUALITY[l].cost * w * h;
  };
  // The GPU's time of a frame, into the window being measured.
  const gpuTimed = ms => {
    if (stats) stats.gpu.push([performance.now(), ms]);
    if (measure) {
      measure.gn++;
      measure.gpu += ms;
    }
  };
  const timed = (ms, small) => {
    if (choice !== 'auto' || restarting || !shownAt || !render) return;
    const now = performance.now();
    if (now - shownAt < AUTO_WAIT) return;
    if (!measure) measure = { from: now, n: 0, ms: 0, small: 0, full: true, gn: 0, gpu: 0 };
    measure.n++;
    measure.ms += ms;
    measure.small += small;
    measure.full = measure.full && small === 1;
    if (now - measure.from < AUTO_SPAN || measure.n < 20) return;
    const m = measure, i = LEVELS.indexOf(level), up = LEVELS[i + 1];
    measure = null;
    let to = null;
    if (autoSteps >= AUTO_STEPS) return;
    // (Where the GPU tells its time, a step down needs it busy: its time
    // a frame, scaled to the full size, at least AUTO_FAST. Frames slowed by
    // something else, a busy CPU or a throttled window, are no reason to
    // draw less; a level stepped down from is never tried again.)
    // (At a level that keeps its size, minScale 1, the size the frames' time
    // would have shrunk it to: under AUTO_SMALL, frames over 83 ms.)
    const drawn = m.small / m.n, busy = m.gn < 20 || m.gpu / m.gn / (drawn * drawn) >= AUTO_FAST;
    const scale = QUALITY[level].minScale >= 1 ? Math.min(1, Math.sqrt(SCALE_AIM * m.n / m.ms)) : drawn;
    if (scale < AUTO_SMALL && i > 0 && busy) {
      to = LEVELS[i - 1];
      steppedDown(to);
    } else if (up && !wentDown && i < LEVELS.indexOf(ceiling) && m.full
      && (m.gn >= 20 ? m.gpu / m.gn : m.ms / m.n) * work(up) / work(level) < (m.gn >= 20 ? AUTO_GPU : AUTO_FAST)) {
      to = up;
    }
    if (to) {
      autoSteps++;
      console.info(`Sky: quality ${level} to ${to} (${(m.ms / m.n).toFixed(1)} ms a frame${m.gn ? `, ${(m.gpu / m.gn).toFixed(1)} of the GPU's` : ''}, at ${(m.small / m.n).toFixed(2)} of the size)`);
      restart(to);
    }
    remember();
  };

  // A context for a new level: the last level's textures and programs are
  // freed by losing the context on purpose (WEBGL_lose_context), and the
  // browser gives it back empty. A context lost for real is waited for.
  let used = false, retiring = null, back = null;
  const once = type => new Promise(resolve => heroCanvas.addEventListener(type, resolve, { once: true }));
  heroCanvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();                      // so that the browser may give it back
    if (stats && !retiring) stats.lost++;
    back = once('webglcontextrestored');
    if (retiring) {
      const ext = retiring;
      retiring = null;
      setTimeout(() => ext.restoreContext(), 0);
      return;
    }
    console.error('Sky: the WebGL context was lost.');
    // Lost while drawing (a driver gave up, or the GPU was reset): start
    // again a level lower. (Lost while loading, the loading throws.)
    if (render && !restarting) fall(new Error('The WebGL context was lost while drawing.'));
  });
  async function freshContext() {
    if (!used) {
      used = true;
      return;
    }
    const gl = heroCanvas.getContext('webgl2');
    if (!gl) return;
    if (!gl.isContextLost()) {
      const ext = gl.getExtension('WEBGL_lose_context');
      if (!ext) return;                      // (the old level's work stays until it is collected)
      retiring = ext;
      const gone = once('webglcontextlost');
      ext.loseContext();
      await gone;
    }
    let late;
    await Promise.race([back, new Promise((resolve, reject) => {
      late = setTimeout(() => reject(new Error('The WebGL context was lost, and the browser did not give it back.')), 10000);
    })]).finally(() => clearTimeout(late));
  }

  // What failed at each level tried, for the message.
  const tried = [];
  const view = () => ({ yaw: state.yaw, pitch: state.pitch, heading: state.heading, climb: state.climb, bank: state.bank,
    fov: FOV, alt: state.alt, cloud: state.cloud, look: AIR_LOOK });
  // Makes the renderer at `level`, or the first level below it that starts.
  async function load() {
    for (;;) {
      try {
        await freshContext();
        const made = await makeSky(heroCanvas, view, {
          done, timed, wake: kick,
          // (The GPU's times only where they are used: the tools' pages
          // name a level, and their GL traces stay those of before.)
          gpuTimed: choice === 'auto' || stats ? gpuTimed : null,
          memory: stats && stats.memory,
          pictured: stats && (now => {
            stats.frames.push(now);
            stats.shown++;
            if (stats.after && stats.shown >= stats.after[0]) stats.after.splice(0)[1]();
            // (While frames wait for the GPU, timers may wait behind them:
            // the overlay is then brought up to date from here.)
            if (now - stats.shownAt > 1000) showStats();
          }),
          parts: stats && stats.parts,
          marks: stats && (stats.marks = []),
          shown: () => {
            shownAt = performance.now();
            if (stats && stats.first === null) stats.first = shownAt;
            showPicture(true);
            const at = level;
            setTimeout(() => {
              try { if (level === at && render) localStorage.removeItem('sky.qualityTrying'); } catch (err) {}
            }, QUALITY_OK_MS);
          },
          level: gl => {
            if (!level) level = lower(memo && named(memo.level) ? memo.level : guess(gl), ceiling);
            try { localStorage.setItem('sky.qualityTrying', level); } catch (err) {}
            showQuality();
            return level;
          },
        });
        if (!made) throw Object.assign(new Error('This browser gives no WebGL2.'), { none: true });
        return made;
      } catch (err) {
        console.error(err);
        tried.push(`${level || '?'}: ${String(err && err.message || err).trim()}`);
        if (err.none || !level || level === LEVELS[0]) throw Object.assign(new Error(tried.join('\n')), { none: err.none });
        level = below(level);
        steppedDown(level);
        showQuality();
        share = 0;
        loadingLine.style.setProperty('--done', 0);
      }
    }
  }
  // The loading failed at every level: its text says so, and stays, with
  // the reasons (a phone has no console to read) and the GPU's name.
  function fail(err) {
    const said = hero.querySelector('.loading p');
    said.dataset.t = err.none ? 'noWebGL' : 'failed';
    said.textContent = TEXT[LANG][said.dataset.t];
    showPicture(false);
    hero.classList.add('failed');
    let why = hero.querySelector('.loading .why');
    if (!why) {
      why = document.createElement('pre');
      why.className = 'why';
      said.after(why);
    }
    let gpu = '';
    try {
      const g = heroCanvas.getContext('webgl2');
      const info = g && g.getExtension('WEBGL_debug_renderer_info');
      gpu = g ? String(g.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : g.RENDERER)) : 'no WebGL2';
    } catch (e) {}
    why.textContent = (String(err && err.message || err).trim().slice(0, 1600) + '\n' + gpu).trim();
    render = null;
    hero.dataset.sky = 'failed';
  }
  // A failure once the page draws: a level lower, or the message. (At the
  // lowest level, once a visit, the same level again: a phone's GPU process
  // may be reset by something else, and low drew before.)
  let again = false;
  function fall(err) {
    console.error(err);
    tried.push(`${level}: ${String(err && err.message || err).trim()}`);
    if (level === LEVELS[0] && !again) {
      again = true;
      restart(level, 'lostAgain');
    } else if (level === LEVELS[0]) fail(new Error(tried.join('\n')));
    else {
      steppedDown(below(level));
      restart(below(level), 'lost');
    }
  }
  // Another level, once the page draws: the loading state again, over the
  // dark, while it compiles and bakes.
  // (note: the loading's text meanwhile, a key of TEXT.)
  async function restart(to, note = 'loading') {
    if (restarting) return;
    restarting = true;
    const asked = choice;
    measure = null;
    render = null;
    level = to;
    if (choice === 'auto') remember();
    showQuality();
    showPicture(false);
    hero.dataset.sky = 'loading';
    const said = hero.querySelector('.loading p');
    said.dataset.t = note;
    said.textContent = TEXT[LANG][note];
    share = 0;
    loadingLine.style.setProperty('--done', 0);
    try {
      render = await load();
      hero.dataset.sky = 'ready';
      said.dataset.t = 'loading';
      said.textContent = TEXT[LANG].loading;
    } catch (err) {
      fail(err);
    }
    restarting = false;
    update();
    // (A level chosen in the panel meanwhile.)
    if (render && choice !== asked && named(choice) && choice !== level) restart(choice);
  }
  // ---------- Debug ----------
  // ?debug=1 (or the I key, remembered like the HUD): the build, the address
  // that draws this view again, the renderer, the canvas and the frame time,
  // in a corner, so that a screenshot says how to see the same. Off, nothing
  // of it exists in the page but window.__debug and the key. window.__debug()
  // gives it all for the tools, on or off.
  const rounded = (x, n) => +(+x).toFixed(n);
  // The address of the view now, as the page reads it: every parameter that
  // shapes the picture. (Not ?expo: the page meters its own; it is shown.)
  function debugQuery() {
    const deg = x => rounded(((x / RAD) % 360 + 540) % 360 - 180, 2);
    const q = {
      date: rounded(state.day, 0), time: rounded(state.time, 3), clock: state.clock,
      lat: rounded(state.lat, 2), lon: rounded(state.lon, 2), alt: rounded(state.alt, 4),
      at: rounded(state.place[0], 3) + ',' + rounded(state.place[1], 3),
      yaw: deg(state.yaw), pitch: rounded(state.pitch / RAD, 2),
      heading: deg(state.heading), bank: rounded(state.bank / RAD, 2), climb: rounded(state.climb / RAD, 2),
      speed: rounded(state.speed, 1), cloud: rounded(state.cloud, 3), mid: rounded(state.mid, 3), cirrus: rounded(state.cirrus, 3),
      haze: rounded(state.haze, 2), wind: rounded(state.wind, 1), moon: rounded(state.moonAge, 3),
      quality: level || (named(choice) ? choice : 'auto'), pixels: pixels.value,
      hud: hudOn ? 1 : 0, lang: LANG,
    };
    // (The middle layer's record, where it is not as at first: a weather sets it.)
    for (const k in MID_RANGE) if (state.midLayer[k] !== MID_FIRST[k] && state.midLayer[k] !== null) q['mid' + k] = rounded(state.midLayer[k], 3);
    if (params.has('res')) q.res = params.get('res');
    // (On the UTC clock the year makes the moment; and a year given is kept.)
    if (state.clock === 'utc' || yearGiven) q.year = YEAR;
    return Object.entries(q).map(([k, v]) => k + '=' + v);
  }
  function debugData() {
    const gl = render ? heroCanvas.getContext('webgl2') : null;
    const info = gl && gl.getExtension('WEBGL_debug_renderer_info');
    const query = debugQuery().join('&'), E = window.__exposure;
    const meta = document.querySelector('meta[name="build"]');
    return {
      build: meta ? meta.content : 'dev', query, url: location.origin + location.pathname + '?' + query,
      renderer: gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : null,
      canvas: [heroCanvas.width, heroCanvas.height], css: [heroCanvas.clientWidth, heroCanvas.clientHeight],
      dpr: window.devicePixelRatio || 1, quality: level, choice,
      frameMs: debug.at && performance.now() - debug.at < 1000 ? rounded(debug.ms, 1) : null,
      exposure: typeof E === 'number' ? rounded(E, 3) : null,
    };
  }
  window.__debug = debugData;
  let debugBox = null, debugTimer = 0;
  function showDebug() {
    const d = debugData(), box = debugBox;
    box.head.textContent = `build ${d.build}\n${d.renderer || 'no renderer yet'}\n` +
      `canvas ${d.canvas.join('x')}, CSS ${d.css.join('x')}, DPR ${rounded(d.dpr, 2)}\n` +
      `quality ${d.quality || '-'}${d.choice === 'auto' ? ' (auto)' : ''}, ${d.frameMs === null ? 'at rest' : d.frameMs + ' ms a frame'}, ` +
      `exposure ${d.exposure === null ? '-' : d.exposure + ' (log2)'}`;
    // The line breaks after each &, not inside a number.
    box.line.replaceChildren(...d.query.split('&').flatMap((p, i) => [document.createTextNode((i ? '&' : '?') + p), document.createElement('wbr')]));
    box.url = d.url;
  }
  function copyDebugUrl() {
    const text = debugData().url, done = () => { debugBox.button.textContent = 'Copied'; setTimeout(() => { if (debugBox) debugBox.button.textContent = 'Copy URL'; }, 1500); };
    const old = () => {
      const t = document.createElement('textarea');
      t.value = text;
      t.style.cssText = 'position:fixed;opacity:0';
      document.body.append(t);
      t.select();
      try { if (document.execCommand('copy')) done(); } catch (err) {}
      t.remove();
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, old);
    else old();
  }
  function setDebug(on, keep) {
    debug.on = on;
    document.body.classList.toggle('debugging', on);
    if (on && !debugBox) {
      const el = document.createElement('div');
      el.className = 'debug';
      const head = document.createElement('div'), line = document.createElement('span'), button = document.createElement('button');
      line.className = 'q';
      button.type = 'button';
      button.textContent = 'Copy URL';
      button.addEventListener('click', copyDebugUrl);
      el.append(head, line, button);
      document.body.append(el);
      debugBox = { el, head, line, button, url: '' };
    }
    if (debugBox) debugBox.el.hidden = !on;
    clearInterval(debugTimer);
    debug.at = 0;
    if (on) {
      showDebug();
      debugTimer = setInterval(showDebug, 300);
    }
    if (keep) try { localStorage.setItem('sky.debug', on ? '1' : '0'); } catch (err) {}
  }
  {
    const asked = params.get('debug');
    let stored = null;
    try { stored = localStorage.getItem('sky.debug'); } catch (err) {}
    if (asked === '1' || asked === '0' ? asked === '1' : stored === '1') setDebug(true, false);
  }

  // After the first paint: an animation frame runs before it, a message after.
  nextFrame()
    .then(nextFrame)
    .then(() => new Promise(resolve => {
      const channel = new MessageChannel();
      channel.port1.onmessage = resolve;
      channel.port2.postMessage(0);
    }))
    .then(load)
    .catch(err => {
      fail(err);
      return null;
    })
    .then(made => {
      render = made;
      loaded = true;
      hero.dataset.sky = made ? 'ready' : 'failed';
      if (choice === 'auto' && made) remember();
      kick();
      // A time-lapse asked for in the address starts now, not during the loading.
      if (playing) {
        if (pace !== 1) last = performance.now();
        schedule();
      }
      showIntro();
      wake();
    });
})();
