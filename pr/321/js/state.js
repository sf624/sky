import { RAD, CRUISE } from './constants.js';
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
  // How high the low clouds may reach, km: the least base of the middle layer. Set over the tops that fs's own map of
  // them (uTops) gives over the whole weather map, 256 km, for amounts of 0.01 to 1 and records of every kind. Over the
  // highest level of the bases (0.9 km and the record's), by what stands there at most, as fs goes from heaps to a sheet
  // (by the amount and the record's form together): a sheet, 1.45 km times the depth; heaps, the tallest dome or the
  // layer's own, and the reach of their heads; towers among them, the shell's top. From one to the next in ramps, each
  // over the tops all along it: at once, the middle layer jumped by up to 2.7 km as the slider moved. (With hardly any
  // low cloud the ramp starts at no height, so that a clear sky lets the layer down: there, under an amount of 0.05, a
  // rare heap may stand in it.)
  const ramp = (from, to, x) => Math.min(1, Math.max(0, (x - from) / (to - from)));
  const lowTop = () => {
    const { base, depth, form, towers } = state.low, x = state.cloud + form, level = 0.9 + base;
    const sheet = level + 1.45 * depth + 0.03, heaps = Math.max(sheet, level + Math.max(2.3, 1.8 * depth) + 0.72);
    // A tower grows with the share allowed it (TW_HEIGHT.y in fs), with 0.6 km for the heads (CF_OUT) and the
    // map's 50 m margin. Taking the full shell for any share over zero made the base jump by more than 1 km.
    const tower = Math.min(5, level + 3.7 * towers + 0.65);
    const withTowers = ramp(0.7, 0.6, x) * ramp(0.15, 0.3, state.cloud);
    const top = sheet + (heaps - sheet) * ramp(0.9, 0.72, x);
    return Math.min(5, ramp(0, 0.05, state.cloud) * (top + Math.max(tower - top, 0) * withTowers));
  };
  // The middle layer's record within its bounds (setMid), as the low layer's. Its base is drawn no lower than the low
  // clouds reach (lowTop, in midUniform), so that the two share no place: the scene sorts whole layers, by their mean
  // distances along the ray.
  const MID_RANGE = { form: [0, 1], base: [1.5, 9], depth: [0.1, 2.5], rolls: [0, 1] };
  const setMid = mid => {
    for (const k in MID_RANGE) if (k in mid) state.midLayer[k] = Math.min(MID_RANGE[k][1], Math.max(MID_RANGE[k][0], mid[k]));
  };
  // The record as fs takes it (uMid, with the amount), and as a key for what is built from the layer.
  // (A depth not given goes with the form: a sheet's 1.2 km, the cells' 0.4.)
  const midUniform = () => [state.mid, state.midLayer.form, Math.max(state.midLayer.base, lowTop()), state.midLayer.depth ?? 1.2 - 0.8 * state.midLayer.form];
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
  const setBuiltHaze = v => { builtHaze = v; };
export { setLow, lowUniform, lowKey, lowTop, MID_RANGE, setMid, midUniform, midKey, state, setBuiltHaze, builtHaze };
