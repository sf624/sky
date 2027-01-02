import { RAD, CRUISE, ALT_MIN } from './constants.js';
  // Axes: x west, y up, z south. The view starts towards the south-west.
  // The low layer's record within its bounds (setLow; LOW_RANGE: the least and the most of each field). The shell
  // of the low clouds ends at CT = 5 km in fs, and what stands higher is cut off flat: so a lifted base takes from
  // the depth (the highest heap's dome and its heads, 1.8 km times the depth and 0.28 km over a base 0.3 km above
  // the level), and it has no towers (2.1 to 3.7 km over the base, whose height is not a field yet).
  const LOW_RANGE = { base: [0, 2.25], depth: [0.4, 1.5], form: [-1, 1], smooth: [0, 1], towers: [0, 1], wet: [0, 1] };
  const LOW_TOP = 5 - 0.6 - 0.3 - 0.28 - 0.02, LOW_TOWER_BASE = 0.1;
  const setLow = low => {
    for (const k in LOW_RANGE) if (k in low) state.low[k] = Math.min(LOW_RANGE[k][1], Math.max(LOW_RANGE[k][0], low[k]));
    state.low.depth = Math.min(state.low.depth, (LOW_TOP - state.low.base) / 1.8);
    if (state.low.base > LOW_TOWER_BASE) state.low.towers = 0;
  };
  // The record as fs takes it (uLow), and as a key for what is built from the layer (the map of the tops, the
  // depth maps, the look of the frame).
  const lowUniform = () => [state.low.base, state.low.depth, state.low.form, state.low.smooth];
  const lowKey = () => [...lowUniform(), state.low.towers, state.low.wet].join();
  // The middle layer's record within its bounds (setMid), as the low layer's. Its base is at least the low shell's
  // estimated cloud top (lowTop, km). The renderer sorts whole layers by their mean distance along the ray.
  // The estimate follows the tallest clouds on the 256 km map (uTops). Blend the bounds as heaps give way to
  // a sheet, so that moving the cloud slider does not make the upper layer jump. Below 0.05 cover, ease the
  // estimate down to zero as the sky clears. Keep the last heaps below the middle layer with lowLimit.
  const ramp = (from, to, x) => Math.min(1, Math.max(0, (x - from) / (to - from)));
  const lowPeak = () => {
    const { base, depth, form, towers } = state.low, x = state.cloud + form, level = 0.9 + base;
    const sheet = level + 1.45 * depth + 0.03, heaps = Math.max(sheet, level + Math.max(2.3, 1.8 * depth) + 0.72);
    // TW_HEIGHT.y scales with the allowed share of towers. Allow 0.6 km for the heads (CF_OUT) and
    // 50 m for the map's margin. Assuming full height at any nonzero share made the base jump over 1 km.
    const tower = Math.min(5, level + 3.7 * towers + 0.65);
    const withTowers = ramp(0.7, 0.6, x) * ramp(0.15, 0.3, state.cloud);
    const top = sheet + (heaps - sheet) * ramp(0.9, 0.72, x);
    return Math.min(5, top + Math.max(tower - top, 0) * withTowers);
  };
  const lowTop = () => ramp(0, 0.05, state.cloud) * lowPeak();
  const midBase = () => {
    // Lift the floor with the low base, even for the first step of low cover.
    // The estimated top alone can sink below a thin, high sheet as it clears.
    const top = lowTop(), lift = state.mid > 0 ? state.low.base * ramp(0, 0.01, state.cloud) : 0;
    const base = Math.max(state.midLayer.base, top, MID_RANGE.base[0] + lift);
    if (state.mid === 0 || state.mid >= 0.1 || state.cloud >= 0.05) return base;
    // With only a few low heaps, keep the first trace of middle cloud above them.
    // Otherwise touching the middle slider can lower their tops by over 2 km at once.
    // Let the middle layer settle as it grows, or as the last low cloud clears.
    const hold = ramp(0.1, 0.01, state.mid) * ramp(0, Math.min(state.mid, 0.01), state.cloud);
    return base + hold * Math.max(0, lowPeak() - base);
  };
  // Keep the requested height here and apply the bound in midUniform, since the low weather can change.
  const MID_RANGE = { form: [0, 1], base: [1.5, 9], depth: [0.1, 2.5], rolls: [0, 1] };
  const setMid = mid => {
    for (const k in MID_RANGE) if (k in mid) state.midLayer[k] = Math.min(MID_RANGE[k][1], Math.max(MID_RANGE[k][0], mid[k]));
  };
  // The record for fs (uMid) and for the cache. With no depth specified, use 1.2 km for a sheet and 0.4 for cells.
  const midUniform = () => [state.mid, state.midLayer.form, midBase(), state.midLayer.depth ?? 1.2 - 0.8 * state.midLayer.form];
  const midKey = () => [...midUniform(), state.midLayer.rolls].join();
  // Sparse cover can still leave a few tall heaps. To keep them under the middle layer as
  // lowTop falls, give the field the ceiling and how much height it must fit under it, in km.
  // Changes affect the shadow and column maps. The original map of tops is still an upper bound.
  const lowLimit = () => {
    if (state.mid === 0 || state.midLayer.base >= 5) return [5, 0];
    const limit = midBase();
    return [limit, Math.max(0, lowPeak() - limit)];
  };
  const lowLightKey = () => [lowKey(), ...lowLimit()].join();
  const state = {
    cupola: false,
    time: 15, day: 80, moonAge: 13, haze: 1, yaw: 45 * RAD, pitch: -8 * RAD,
    elev: 0, sun: [0, 1, 0], sunOn: 1, moon: [0, 1, 0], moonI: 0, sky: new Float32Array(9),
    // Controls and shared links keep the selected height above sea level.
    // The instruments, camera and light see the same height even when the
    // ground rises above it. Return to the selection as the land falls.
    selectedAlt: CRUISE, terrain: 0,
    get alt() { return Math.max(this.selectedAlt, this.terrain + ALT_MIN); },
    set alt(km) { this.selectedAlt = km; },
    localWeather: false, localLow: null, cloud: 0.5, wind: 6, light: [0, 1, 0], lightI: 1, lightShare: 1,
    // Flight: speed in km/h, heading like yaw, and the way made (km, wrapped to the weather map).
    // The aircraft's climb (the nose up) and bank (the right wing down), radians (see fly);
    // climbed: the height the flight itself has climbed (km, a running sum), which
    // tells the picture a climb from a jump of the altitude.
    seat: 0, pane: true, overWing: false, wingEye: null, flaps: 'auto', stroke: null, flown: 0, lastSpeed: 500,
    speed: 900, heading: 0, climb: 0, bank: 0, drift: [0, 0], place: [0, 0], climbed: 0, cirrus: 0.4,
    // (With ?land=1: the turn of the page's axes by the way flown from the start, and the turn the sky was last
    // placed by for the tables, and the lights as placed then: see landStep, landSky, placed.)
    placed: null,
    landTurn: new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]), landSkyTurn: new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]),
    // The low layer's record, beside its amount (cloud): what cloudLayer in fs makes a layer of (uLow, uLowTowers).
    // base: km added to the level of the bases; depth: a factor on the depth; form: a bias on the amount that turns
    // heaps into a sheet (-1: heaps at every amount, 1: a sheet); smooth: how even a sheet is; towers: the share of
    // the towers that grow. A closed sheet can run into mist below it (wet, uWet in the shader).
    // Zero gives a dry overcast, one gives rain.
    low: { base: 0, depth: 1, form: 0, smooth: 0, towers: 1, wet: 0 },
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
    // time are read on: 'solar' (local solar time) or 'utc' (see celestial).
    // The auroral oval uses the longitude on both clocks.
    lat: 35, lon: 135, clock: 'solar',
  };
  let builtHaze = null;
  const setBuiltHaze = v => { builtHaze = v; };
export { setLow, lowUniform, lowKey, lowTop, lowLimit, lowLightKey, MID_RANGE, setMid, midUniform, midKey, state, setBuiltHaze, builtHaze };
