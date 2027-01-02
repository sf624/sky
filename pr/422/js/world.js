import { RAD, ORBIT_KM, BIG_KM, BIG_NEAR, BIG_REACH } from './constants.js';
import { RG } from './atmosphere.js';
import { state } from './state.js';
import { horizonDip } from './astronomy.js';
import { LAND_ON } from './flags.js';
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
  // The flight can cross a pole or change heading. The point on the
  // repeating weather map cannot recover the turn of the globe. Encode
  // the up vector by two angles in the departure frame, then the twist
  // of the west axis around it. At either pole the twist absorbs the
  // choice of longitude. Eight decimal places keep the error below 1 cm.
  const flightTurn = () => {
    const m = state.landTurn;
    const a = Math.atan2(m[3], m[4]), b = Math.atan2(m[5], Math.hypot(m[3], m[4]));
    const sin = Math.sin(a), cos = Math.cos(a);
    const x = m[0] * cos - m[1] * sin;
    const z = m[2] * Math.cos(b) - (m[0] * sin + m[1] * cos) * Math.sin(b);
    const degrees = [a, b, Math.atan2(z, x)].map(angle => +(angle / RAD).toFixed(8));
    return degrees.some(Boolean) ? degrees.join(',') : '';
  };
  const restoreFlight = text => {
    if (!text) return;
    const fields = text.split(',');
    if (fields.length !== 3 || fields.some(x => !x.trim() || !Number.isFinite(+x) || Math.abs(+x) > 180)) return;
    const [a, b, c] = fields.map(x => +x * RAD);
    if (Math.abs(b) > Math.PI / 2) return;
    const x = [Math.cos(a), -Math.sin(a), 0];
    const up = [Math.sin(a) * Math.cos(b), Math.cos(a) * Math.cos(b), Math.sin(b)];
    const z = [-Math.sin(a) * Math.sin(b), -Math.cos(a) * Math.sin(b), Math.cos(b)];
    for (let i = 0; i < 3; i++) {
      state.landTurn[i] = x[i] * Math.cos(c) + z[i] * Math.sin(c);
      state.landTurn[3 + i] = up[i];
      state.landTurn[6 + i] = z[i] * Math.cos(c) - x[i] * Math.sin(c);
    }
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
  // A line from the eye to a 9 km summit can just graze the sea.
  // The eye can rise to 300 m above that summit as heights arrive.
  // Add one degree for the 16-texel edge blend and for flight.
  const colourReach = (x, y, cols, alt) => {
    const deg = 360 / cols, lat = (90 - y * deg) * RAD;
    const arc = horizonDip(Math.max(alt, 9.3)) + horizonDip(9) + 1;
    // A cap that contains a pole reaches all longitudes.
    const lon = Math.abs(lat) + arc * RAD >= Math.PI / 2 ? 180
      : Math.asin(Math.sin(arc * RAD) / Math.cos(lat)) / RAD;
    return (ix, iy) => {
      const dx = Math.abs(ix + 0.5 - x);
      return Math.min(dx, cols - dx) <= 0.5 + lon / deg && Math.abs(iy + 0.5 - y) <= 0.5 + arc / deg;
    };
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
  // and rows: the level's), as [ix, iy, slot, needed], and its corner (at: x0, y0):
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
  // The fine heights need only 2 x 2 tiles. They fade to the coarse
  // surface from 0.23 to 0.40 tiles away (see reliefAt).
  // With an altitude, mark which tiles can contribute to the view.
  const landWindow = (x, y, cols, rows, was, n = 4, alt) => {
    const margin = n === 2 ? 0.40 : 1.25;
    const keep = (e, a, count) => {
      const d = count ? e - a - count * Math.floor((e - a) / count + 0.5) : e - a;
      return d >= margin && d <= n - margin;
    };
    let x0 = Math.floor(x + 0.5 - n / 2), y0 = Math.min(Math.max(Math.floor(y + 0.5 - n / 2), 0), rows - n);
    if (was && keep(x, was[0], cols)) x0 = was[0];
    if (was && keep(y, was[1], 0)) y0 = was[1];
    const near = alt === undefined ? null : colourReach(x, y, cols, alt);
    const out = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const ix = ((x0 + i) % cols + cols) % cols, iy = y0 + j;
      out.push([ix, iy, (ix % n) + n * (iy % n), !near || near(ix, iy)]);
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
export { orbitShare, bigWrap, landStep, flightTurn, restoreFlight, landSkyDue, landSky, PLACED, placed, landAxes, landPlace, landBearing, landWindow, landFrame, bigOn, farElev };
