// Unit tests of the land probe's JS (?land=1), read out of index.html: node --test tools/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { PAGE, pageText, loadPage } from '../ref/air.mjs';

// A function of the page's script, by its first line, to the first line that closes it at the same indent.
function piece(text, head) {
  const a = text.indexOf(head);
  assert.ok(a >= 0, `${head} not found`);
  const b = text.indexOf('\n  };\n', a);
  return text.slice(a, b + 5);
}

test('the land\'s three spectra: each has its channel\'s colour in the sun, and white is flat', () => {
  const P = loadPage(PAGE), text = pageText(PAGE);
  const landBasis = new Function('W', 'WL', piece(text, 'const landBasis = () => {') + 'return landBasis;')(P.W, P.WL);
  const B = landBasis();
  assert.equal(B.length, 36);
  const white = P.W.map((w) => w.reduce((a, x) => a + x, 0));
  for (let i = 0; i < 3; i++) for (let c = 0; c < 3; c++) {
    const seen = P.W[c].reduce((a, w, l) => a + w * B[12 * i + l], 0) / white[c];
    assert.ok(Math.abs(seen - (i === c ? 1 : 0)) < 1e-6, `spectrum ${i} in channel ${c}: ${seen}`);
  }
  for (let l = 0; l < 12; l++) assert.ok(Math.abs(B[l] + B[12 + l] + B[24 + l] - 1) < 1e-6, `white at ${P.WL[l]} nm`);
});

// The page's land place (landStep, landSky, landAxes, landPlace, landFrame) on a state of our own.
function landPlaceOf(lat, lon) {
  const text = pageText(PAGE), RAD = Math.PI / 180, RG = 6360;
  const state = { lat, lon, landTurn: new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]), landSkyTurn: new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]) };
  const heads = ['const landStep = (west, south) => {', 'const landSky = v => {', 'const landAxes = () => {', 'const landPlace = () => {', 'const landBearing = h => {', 'const landFrame = () =>'];
  const body = heads.slice(0, 5).map((h) => piece(text, h)).join('') + text.slice(text.indexOf(heads[5])).split('\n')[0];
  const f = new Function('state', 'RG', 'RAD', `${body}\nreturn { landStep, landSky, landAxes, landPlace, landBearing, landFrame };`)(state, RG, RAD);
  // Flies d km along heading h (degrees, as the page's: 0 south, 90 west) in steps of at most 1 km.
  f.fly = (h, d) => {
    const n = Math.ceil(d), s = d / n;
    for (let i = 0; i < n; i++) f.landStep(s * Math.sin(h * RAD), s * Math.cos(h * RAD));
  };
  f.up = () => { const F = f.landAxes(); return [F[3], F[4], F[5]]; };
  return Object.assign(f, { state, RAD, RG });
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => a.map((x, i) => x - b[i]);

test('the land\'s frame: the eye\'s up at lat and lon, west and south level, before any way is flown', () => {
  const geo = (v, RAD) => [Math.asin(v[2]) / RAD, Math.atan2(v[1], v[0]) / RAD];
  for (const [lat, lon] of [[35, 135], [-33.9, 18.4], [0, -179.9], [64, -21]]) {
    const p = landPlaceOf(lat, lon), F = p.landFrame();
    const [la, lo] = geo(F.slice(3, 6), p.RAD);
    assert.ok(Math.abs(la - lat) < 1e-4 && Math.abs(lo - lon) < 1e-4, `up at ${la}, ${lo} for ${lat}, ${lon}`);
    const [pl, pn] = p.landPlace();
    assert.ok(Math.abs(pl / p.RAD - lat) < 1e-9 && Math.abs(pn / p.RAD - lon) < 1e-9);
    // West has no z and lies towards smaller longitudes; south points down the axis.
    assert.ok(Math.abs(F[2]) < 1e-7);
    const w = geo([F[3] + 0.01 * F[0], F[4] + 0.01 * F[1], F[5] + 0.01 * F[2]].map((x, _, v) => x / Math.hypot(...v)), p.RAD);
    assert.ok(w[1] < lon || lon < -179, `west of ${lon}: ${w[1]}`);
    assert.ok(F[8] < 0, 'south is towards the south pole');
    // A degree of latitude south is RG RAD km.
    p.fly(0, p.RG * p.RAD);
    const s = p.landPlace().map((x) => x / p.RAD);
    assert.ok(Math.abs(s[0] - (lat - 1)) < 1e-6 && Math.abs(s[1] - lon) < 1e-6, `south: ${s}`);
  }
});

test('the land does not slide: 15 km flown north after 2000 km east at 60 N go 15 km along the page\'s north, none across', () => {
  const p = landPlaceOf(60, 10);
  p.fly(270, 2000);
  const F = p.landAxes(), west = [F[0], F[1], F[2]], south = [F[6], F[7], F[8]], a = p.up();
  p.fly(180, 15);
  const d = sub(p.up(), a).map((x) => x * p.RG);
  assert.ok(Math.abs(dot(d, west)) < 1e-6, `across: ${dot(d, west)} km`);
  assert.ok(Math.abs(-dot(d, south) - 15) < 1e-3, `along: ${-dot(d, south)} km`);
  // The way flown east is a great circle: the eye stays in the plane of the start's up and east.
  const q = landPlaceOf(60, 10), up0 = q.up(), F0 = q.landAxes(), n = [F0[6], F0[7], F0[8]];
  for (let i = 0; i < 20; i++) {
    q.fly(270, 1000);
    assert.ok(Math.abs(dot(q.up(), n)) < 1e-9, `off the great circle after ${1000 * (i + 1)} km`);
  }
  assert.ok(Math.abs(dot(q.up(), up0) - Math.cos(20000 / q.RG)) < 1e-9);
});

test('the compass: the heading at the place under the eye, on a great circle no longer east after 2000 km east at 60 N', () => {
  const p = landPlaceOf(60, 10);
  // At the start, as the page's axes: north 0, east 90, south 180, west 270 (headings as yaw: 0 south, 90 west).
  for (const [h, b] of [[180, 0], [-90, 90], [0, 180], [90, 270]]) {
    const got = p.landBearing(h * p.RAD);
    assert.ok(Math.abs(((got - b + 540) % 360) - 180) < 1e-9, `heading ${h}: ${got}`);
  }
  p.fly(-90, 2000);
  // Clairaut: cos(lat) sin(course) is the same along a great circle; 2000 km on, the course is past 90, to the south-east.
  const d = 2000 / p.RG, lat = Math.asin(Math.sin(60 * p.RAD) * Math.cos(d));
  const want = 180 - Math.asin(Math.cos(60 * p.RAD) / Math.cos(lat)) / p.RAD, got = p.landBearing(-90 * p.RAD);
  assert.ok(Math.abs(got - 90) > 20, `still east: ${got}`);
  assert.ok(Math.abs(got - want) < 0.01, `${got} against ${want}`);
});

test('the land\'s place over a pole and across 180 degrees: no jump; the sky turns with it', () => {
  for (const [lat, lon, h] of [[89.5, 30, 180], [-89.5, -60, 0], [0.3, 179.95, 270], [10, -179.95, 90], [89.9, 0, 270]]) {
    const p = landPlaceOf(lat, lon);
    let F = p.landAxes(), lat0 = p.landPlace()[0];
    for (let i = 0; i < 400; i++) {
      p.fly(h, 0.5);
      const G = p.landAxes(), l = p.landPlace()[0];
      // Each axis moves by the step's angle at most (0.5 km / RG), and so does the latitude.
      for (let j = 0; j < 9; j++) assert.ok(Math.abs(G[j] - F[j]) < 1.01 * 0.5 / p.RG * Math.SQRT2, `axes jump at ${i} from ${lat}, ${lon}`);
      assert.ok(Math.abs(l - lat0) <= 1.0001 * 0.5 / p.RG, `latitude jumps at ${i} from ${lat}, ${lon}`);
      F = G; lat0 = l;
      // Still a rotation.
      const W = p.state.landTurn;
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
        const v = W[3 * a] * W[3 * b] + W[3 * a + 1] * W[3 * b + 1] + W[3 * a + 2] * W[3 * b + 2];
        assert.ok(Math.abs(v - (a === b ? 1 : 0)) < 1e-12);
      }
    }
    // The north pole as celestial makes it at the start (towards -z, raised by the latitude), turned by landSky,
    // is the Earth's axis in the eye's axes: the stars' north is the land's.
    const R = lat * p.RAD, pole = p.landSky([0, Math.sin(R), -Math.cos(R)]), G = p.landAxes();
    const axis = [G[2], G[5], G[8]];
    for (let j = 0; j < 3; j++) assert.ok(Math.abs(pole[j] - axis[j]) < 1e-9, `pole ${pole} against ${axis}`);
  }
  // Over the north pole: 89.5 N, 111 km on, the eye is at 89.5 N on the other side.
  const p = landPlaceOf(89.5, 30);
  p.fly(180, p.RG * p.RAD);
  const [la, lo] = p.landPlace().map((x) => x / p.RAD);
  assert.ok(Math.abs(la - 89.5) < 1e-6 && Math.abs(lo - -150) < 1e-6, `over the pole: ${la}, ${lo}`);
});

test('the land\'s windows: 16 tiles in 16 slots, round the eye, across 180 degrees and at the poles', () => {
  const text = pageText(PAGE);
  const landWindow = new Function(piece(text, 'const landWindow = (x, y, cols, rows, was, n = 4, alt) => {') + 'return landWindow;')();
  for (const [cols, rows] of [[20, 10], [80, 40]]) {
    for (let x = 0; x < cols; x += 0.37) for (const y of [0.1, 1.2, rows / 2 + 0.3, rows - 0.2]) {
      const w = landWindow(x, y, cols, rows);
      assert.equal(new Set(w.map((t) => t[2])).size, 16, `slots at ${x}, ${y}`);
      assert.equal(new Set(w.map((t) => `${t[0]}_${t[1]}`)).size, 16);
      for (const [ix, iy, slot] of w) {
        assert.ok(ix >= 0 && ix < cols && iy >= 0 && iy < rows && slot === (ix % 4) + 4 * (iy % 4));
      }
      // Every tile within 1.5 tiles of the eye (wrapped in x; inside the map in y) is in it.
      for (let dx = -1.5; dx <= 1.5; dx += 0.25) for (let dy = -1.5; dy <= 1.5; dy += 0.25) {
        const yy = y + dy;
        if (yy < 0 || yy >= rows) continue;
        const ix = ((Math.floor(x + dx) % cols) + cols) % cols, iy = Math.floor(yy);
        assert.ok(w.some((t) => t[0] === ix && t[1] === iy), `${ix}_${iy} near ${x}, ${y}`);
      }
    }
  }
});

test('the land\'s windows keep their tiles while the eye goes back and forth over a tile\'s middle', () => {
  const text = pageText(PAGE);
  const landWindow = new Function(piece(text, 'const landWindow = (x, y, cols, rows, was, n = 4, alt) => {') + 'return landWindow;')();
  const key = (w) => w.map((t) => `${t[0]}_${t[1]}`).sort().join();
  for (const [cols, rows] of [[20, 10], [80, 40]]) {
    for (const [x, y] of [[10.5, 5.5], [0.5, 3.5], [cols - 0.5, rows / 2 + 0.5], [3.5, 1.5]]) {
      // Up to 0.24 tiles either way across the middle (x.5), in x and in y: the same 16 tiles.
      let w = landWindow(x + 0.01, y + 0.01, cols, rows, null);
      const first = key(w);
      for (const d of [-0.24, 0.2, -0.1, 0.24, -0.24]) {
        w = landWindow(((x + d) % cols + cols) % cols, y - d, cols, rows, w.at);
        assert.equal(key(w), first, `window moved at ${x + d}, ${y - d}`);
      }
      // Further, the window moves; every tile within 1.25 tiles of the eye is in it, and a new window has 1.5.
      for (let dx = -3; dx <= 3; dx += 0.37) {
        const xx = ((x + dx) % cols + cols) % cols, yy = Math.min(Math.max(y + dx / 2, 0.1), rows - 0.1);
        w = landWindow(xx, yy, cols, rows, w.at);
        for (let ox = -1.25; ox <= 1.25; ox += 0.25) for (let oy = -1.25; oy <= 1.25; oy += 0.25) {
          if (yy + oy < 0 || yy + oy >= rows) continue;
          const ix = ((Math.floor(xx + ox) % cols) + cols) % cols, iy = Math.floor(yy + oy);
          assert.ok(w.some((t) => t[0] === ix && t[1] === iy), `${ix}_${iy} near ${xx}, ${yy}`);
        }
      }
    }
  }
});

// As each part of the map comes in, the renderer must keep a settled
// frame for the index and follow a fading image with fresh frames.
test('the index keeps the running mean and a new tile wakes the renderer', () => {
  const text = pageText(PAGE);
  const part = (from, until) => {
    const i = text.indexOf(from), j = text.indexOf(until, i);
    assert.ok(i >= 0 && j > i, from);
    return text.slice(i, j);
  };
  const step = new Function('land', 'lookPast', 'wind', 'region', `
    const LAND_ON = true, state = { wind, low: { wet: 0 }, seat: 0 }, aurora = null, builtHaze = 0, altSeen = 3;
    const v = { cloud: 0 }, lowKey = () => '', midOn = false, turned = 0;
    const reset = false;
    ${part('const landEasing =', 'if (LAND_ON) landSay(')}
    ${part('const wetSeat =', 'const moved =')}
    ${part('const lit = !reset && look', '\n')}
    return { look, lit, landEasing };
  `);
  const land = { state: 'loading', version: 0, seen: 0, fading: 0 };
  const { look } = step(land, '', 6);
  assert.notEqual(step(land, look, 6, '35,135,400').look, look, 'monthly data has arrived');
  for (const state of ['ready', 'failed']) {
    land.state = state;
    assert.deepEqual(step(land, look, 6), { look, lit: false, landEasing: false });
  }
  land.state = 'ready';
  land.version++;
  assert.deepEqual(step(land, look, 6), { look, lit: false, landEasing: true });
  assert.equal(land.seen, land.version);
  land.fading = 1;
  assert.equal(step(land, look, 6).landEasing, true);
  land.fading = 0;
  assert.equal(step(land, look, 6).landEasing, false);
  assert.equal(step(land, look, 12).lit, true);
});

test('the four fine height slots cover the fade, including over 180 degrees and at the poles', () => {
  const f = piece(pageText(PAGE), 'const landWindow = (x, y, cols, rows, was, n = 4, alt) => {');
  const windowOf = new Function(f + 'return landWindow;')();
  let at = null;
  for (const y of [0, 0.1, 1.4, 9.999, 10, 10.4, 10.63, 19.9, 20]) {
    for (const x of [39.9, 0, 0.1, 0.49, 0.51, 0.61, 0.49, 0.39, 36.5, 36.6, 37, 39.995]) {
      const w = windowOf(x, y, 40, 20, at, 2);
      at = w.at;
      assert.equal(w.length, 4);
      assert.equal(new Set(w.map(t => t[2])).size, 4);
      for (const [i, j, k] of w) {
        assert.ok(i >= 0 && i < 40 && j >= 0 && j < 20);
        assert.equal(k, i % 2 + 2 * (j % 2));
      }
      for (const dx of [-0.3999, 0, 0.3999]) for (const dy of [-0.3999, 0, 0.3999]) {
        const i = Math.floor(((x + dx) % 40 + 40) % 40), j = Math.max(0, Math.min(19, Math.floor(y + dy)));
        assert.ok(w.some(t => t[0] === i && t[1] === j), `${x} ${y}: missing ${i}_${j}`);
      }
    }
  }
});

test('the middle colour level keeps visible peaks and the tiles that blend at their edges', () => {
  const text = pageText(PAGE), RAD = Math.PI / 180, RG = 6360;
  const dip = text.split('\n').find(s => s.includes('const horizonDip ='));
  const reach = new Function('RG', 'RAD', dip + piece(text, 'const colourReach = (x, y, cols, alt) => {') + piece(text, 'const landWindow = (x, y, cols, rows, was, n = 4, alt) => {')
    + 'return { colourReach, landWindow };')(RG, RAD);
  const L = { cols: 20, rows: 10, deg: 18 }, edge = 16 / 1080;
  const wanted = (lat, lon, alt) => reach.colourReach((lon + 180) / 18, (90 - lat) / 18, L.cols, alt);
  const at = alt => reach.landWindow(150 / 18, 5, 20, 10, null, 4, alt).filter(t => t[3]);
  assert.equal(at(undefined).length, 16);
  assert.equal(at(11).length, 4);
  assert.ok(at(400).length > at(11).length);
  const sea = wanted(0, -30, 11);
  assert.ok(sea(8, 4) && sea(8, 5) && sea(7, 4) && !sea(9, 4) && !sea(9, 7));
  assert.ok(wanted(0, -30, 400)(9, 4));
  assert.ok(wanted(0, 179.9, 11)(0, 4));
  assert.ok(wanted(89, -180, 11)(10, 0));

  // Follow the tangent from the eye to a summit at each bearing.
  // Include neighbours within the shader's 16-texel blend at a join.
  const tangent = h => Math.atan2(Math.sqrt(h * (2 * RG + h)), RG);
  for (const alt of [0.3, 11, 40, 400]) for (const lat of [-89, -67, 0, 35, 71, 89]) {
    const a = lat * RAD, d = tangent(Math.max(alt, 9.3)) + tangent(9);
    for (const lon of [-179.99, -30, 135, 179.99]) {
      const near = wanted(lat, lon, alt);
      for (let b = 0; b < Math.PI * 2; b += 0.08) {
        const p = Math.asin(Math.sin(a) * Math.cos(d) + Math.cos(a) * Math.sin(d) * Math.cos(b));
        const delta = Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(a), Math.cos(d) - Math.sin(a) * Math.sin(p));
        const x = (lon + 180 + delta / RAD) / L.deg, y = (90 - p / RAD) / L.deg;
        for (const dx of [-edge, edge]) for (const dy of [-edge, edge]) {
          const ix = (Math.floor(x + dx) + L.cols) % L.cols, iy = Math.floor(y + dy);
          if (iy >= 0 && iy < L.rows) assert.ok(near(ix, iy), `${alt} km at ${lat}, ${lon} missed ${ix}_${iy}`);
        }
      }
    }
  }
});
