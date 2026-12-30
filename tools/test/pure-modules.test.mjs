// Unit tests that import the page's pure modules directly (js/*.js, steps 3b and 3c of #4): each loads in Node,
// where there is no window, document or location, and holds a few plain facts. node --test tools/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadPage, pageShaders } from '../ref/air.mjs';
import { loadSky } from '../ref/sky.mjs';

const PURE = ['constants', 'sizes', 'atmosphere', 'state', 'astronomy', 'stars', 'exposure', 'camera', 'slices', 'gl', 'glsl', 'shaders'];
const M = {};
for (const m of PURE) M[m] = await import(`../../js/${m}.js`);
const { RAD } = M.constants;
const DEG = 1 / RAD;

test('the pure modules load with no browser global', () => {
  for (const g of ['window', 'document', 'location', 'localStorage']) assert.equal(typeof globalThis[g], 'undefined', g);
  for (const m of PURE) assert.ok(Object.keys(M[m]).length > 0, m);
});

test('constants: the angles, the quality levels in order, the drawing limits, the heights', () => {
  const C = M.constants;
  assert.equal(C.RAD * 180, Math.PI);
  assert.equal(C.OBLIQUITY, 23.44 * C.RAD);
  assert.deepEqual(C.LEVELS, Object.keys(C.QUALITY));
  const px = C.LEVELS.map((l) => C.QUALITY[l].pixels);
  assert.ok(px.every((p, i) => i === 0 || p > px[i - 1]), `pixels by level: ${px}`);
  assert.equal(C.HERO_PIXELS.fhd, 1920 * 1080);
  assert.ok(C.ALT_MIN < C.CRUISE && C.CRUISE < C.ALT_MAX);
});

test('sizes: the smaller frame covers the picture at its vertical scale', () => {
  const { frameSize } = M.sizes;
  assert.deepEqual(frameSize([730, 411], 0.5), [366, 206]);
  assert.deepEqual(frameSize([730, 411], 0.81 * 0.5), [295, 166]);
  assert.deepEqual(frameSize([720, 1280], 0.5), [360, 640]);
  for (const size of [[1, 1], [412, 915], [730, 411], [894, 335]]) {
    const [w, h] = size, [width, height] = frameSize(size, 0.5);
    for (const scale of [0.5, 0.6, 0.81, 1]) {
      const [x, y] = frameSize(size, scale * 0.5);
      assert.ok(x > 0 && y > 0 && x <= width && y <= height);
      assert.ok((x - 1) * h < w * y && w * y <= x * h);
    }
  }
});

test('sizes: the drawn size keeps to the drawing limit, which the setter changes', () => {
  const { setHeroPixels, drawnSize, shownSize } = M.sizes, { HERO_PIXELS } = M.constants;
  globalThis.window = { devicePixelRatio: 2 };
  try {
    const Q = { dpr: 2, pixels: 1e9, enlarge: false };
    assert.deepEqual(drawnSize(1280, 720, Q), [2560, 1440]); // the default limit, wqhd
    setHeroPixels(HERO_PIXELS.fhd);
    assert.deepEqual(drawnSize(1280, 720, Q), [1920, 1080]);
    assert.deepEqual(drawnSize(1280, 720, { ...Q, dpr: 1 }), [1280, 720]);
    assert.deepEqual(shownSize(1280, 720, Q, [1920, 1080], null), [1920, 1080]); // no enlarging: the drawn size
    assert.deepEqual(shownSize(1280, 720, { ...Q, enlarge: true }, [1920, 1080], null), [2560, 1440]);
    // Issue #269: at a level whose own limit is under every choice (high's,
    // Full HD), the choice still changes the drawn size; at WQHD, the
    // default, it is the level's own.
    const high = { dpr: 2, pixels: HERO_PIXELS.fhd, enlarge: true }, at = k => { setHeroPixels(HERO_PIXELS[k]); return drawnSize(2560, 1318, high); };
    assert.deepEqual(at('wqhd'), [2007, 1033]);
    assert.deepEqual(at('fhd'), [1505, 775]);
    assert.deepEqual(at('4k'), [3010, 1550]);
  } finally {
    setHeroPixels(HERO_PIXELS.wqhd);
    delete globalThis.window;
  }
});

test("atmosphere: Rayleigh's phase function sums to one, the depth table is finite and equals the page text's", () => {
  const A = M.atmosphere;
  let sum = 0;
  for (let i = 0; i < 2000; i++) { const mu = -1 + (i + 0.5) / 1000; sum += 2 * Math.PI * A.phaseR(mu) / 1000; }
  assert.ok(Math.abs(sum - 1) < 1e-6, sum);
  assert.ok(A.RG < A.RT);
  for (const _ of A.buildDepths());
  assert.ok(A.depths.length > 0 && A.depths.every((v) => Number.isFinite(v) && v >= 0));
  const P = loadPage(); // the same lines, read out of the joined page text
  for (const _ of P.buildDepths());
  assert.equal(P.depths.length, A.depths.length);
  assert.ok(P.depths.every((v, i) => v === A.depths[i]));
});

test('state: the view starts at cruise height, and setBuiltHaze changes the binding every importer sees', () => {
  const S = M.state;
  assert.equal(S.state.alt, M.constants.CRUISE);
  assert.equal(S.builtHaze, null);
  const t = { table: 1 };
  S.setBuiltHaze(t);
  assert.equal(S.builtHaze, t);
  S.setBuiltHaze(null);
  assert.equal(S.builtHaze, null);
});

// The sun's elevation (degrees) at latitude 35 on the solar clock: the moment from onClock, as celestial() does.
const sunAt = (day, hours) => {
  const A = M.astronomy;
  const [y, d, h] = A.onClock('utc', 2026, day, hours, 0);
  const [sunLon, sidereal] = A.sunAndSidereal(y, d, h, 0), [ra, dec] = A.fromEcliptic(sunLon);
  return Math.asin(A.onSky(dec, sidereal - ra, 35 * RAD)[1]) * DEG;
};
test('astronomy: at latitude 35, noon at the equinox 55 degrees, at the June solstice 78.4, midnight below', () => {
  assert.ok(Math.abs(sunAt(79, 12) - 55) < 0.5, sunAt(79, 12));
  assert.ok(Math.abs(sunAt(172, 12) - 78.4) < 0.1, sunAt(172, 12));
  for (const day of [1, 79, 172, 266, 355]) assert.ok(sunAt(day, 0) < 0, `day ${day}`);
  assert.ok(Math.abs(M.astronomy.horizonDip(11) - 3.4) < 0.05);
});

test('astronomy: the module and the page text give the same sun on a grid', () => {
  const A = M.astronomy, S = loadSky();
  for (let d = 1; d < 366; d += 7) for (let h = 0; h < 24; h += 1.5) {
    assert.deepEqual(A.sunAndSidereal(2026, d, h, 135), S.sunAndSidereal(2026, d, h, 135));
    assert.deepEqual(A.onClock('utc', 2026, d, h, 135), S.onClock('utc', 2026, d, h, 135));
  }
});

test('stars: the texture has GRID x GRID cells of SLOTS stars, four floats each, built when asked (from data/stars.bin: stars.test.mjs)', () => {
  const S = M.stars;
  assert.equal(S.starData.length, S.GRID * S.GRID * S.SLOTS * 4);
  assert.ok(S.starData.every((v) => v === -1)); // every slot empty until buildStars runs
  assert.equal(S.buildStars.constructor.name, 'GeneratorFunction');
});

test('exposure: smooth01 eases from 0 to 1, luminance of white is 1, NIGHT a small positive level', () => {
  const E = M.exposure;
  assert.deepEqual([-1, 0, 0.5, 1, 2].map(E.smooth01), [0, 0, 0.5, 1, 1]);
  for (let x = 0; x < 1; x += 0.05) assert.ok(E.smooth01(x + 0.05) >= E.smooth01(x));
  assert.ok(Math.abs(E.lumOf([1, 1, 1]) - 1) < 1e-12);
  assert.ok(E.NIGHT > 0 && E.NIGHT < 1e-6, E.NIGHT);
});

test('exposure: extra sensitivity to stars follows dark adaptation throughout the frame', t => {
  const { state } = M.state;
  const { alt, elev } = state;
  t.after(() => Object.assign(state, { alt, elev }));
  const { starGapFor, shownFor } = M.exposure;
  const { STAR_EXPO, NIGHT_OPEN } = M.constants;
  // Daylight on Earth with black space above it. Neither moon nor dusk can raise a star to night exposure.
  state.alt = 400;
  state.elev = 7.47;
  assert.deepEqual(starGapFor(-0.302), [0, 0]);
  // Once the sun has set, the exposure still has to open up.
  state.elev = -30;
  assert.deepEqual(starGapFor(5.5), [0, 0]);
  const half = starGapFor(7.25), mid = shownFor(7.25);
  assert.deepEqual(half, [(STAR_EXPO - mid) / 2, (NIGHT_OPEN - mid) / 2]);
  for (const e of [9, 12, 15, 18]) {
    const shown = shownFor(e);
    assert.deepEqual(starGapFor(e), [Math.max(0, STAR_EXPO - shown), NIGHT_OPEN - shown]);
  }
});

test('exposure: the Earth can be in twilight while the sun still shines on the observer', t => {
  const { state } = M.state;
  const { alt, elev } = state;
  const { starGapFor, shownFor } = M.exposure;
  const { STAR_EXPO, NIGHT_OPEN } = M.constants;
  for (const _ of M.atmosphere.buildDepths());
  t.after(() => Object.assign(state, { alt, elev }));
  const e = 9;
  const full = () => [STAR_EXPO - shownFor(e), NIGHT_OPEN - shownFor(e)];
  state.alt = 400;
  // Facing the sun above the limb. The meter opens up for the dark Earth below.
  state.elev = -19;
  assert.deepEqual(starGapFor(e), [0, 0]);
  state.elev = -21;
  starGapFor(e).forEach((gap, i) => assert.ok(gap > 0 && gap < full()[i], gap));
  state.elev = -23;
  assert.deepEqual(starGapFor(e), full());
  // At cruise the same sun has long since set.
  state.alt = 11;
  state.elev = -19;
  assert.deepEqual(starGapFor(e), full());
});

test("exposure: the night eye's sky level (seenOf) leaves out what is black to the eye, smoothly", () => {
  const { seenOf, DARK } = M.exposure;
  const { DUSK_SHARE, BAND, DARK_SPAN } = M.constants;
  const sorted = (a) => Float64Array.from(a).sort();
  const sky = Array.from({ length: 400 }, (_, i) => -24.5 + 1.5 * i / 399);
  const read = (a) => seenOf(sorted(a), DUSK_SHARE, BAND);
  // A sky alone: the level at the share, within a hundredth of a stop of the sorted levels' own.
  assert.ok(Math.abs(read(sky) - (-24.5 + 1.5 * DUSK_SHARE)) < 0.01, read(sky));
  // Black blocks (at the meter's floor) do not move it, however many.
  assert.equal(read([...sky, ...new Array(3000).fill(-34)]), read(sky));
  // Nothing seen: the dark limit itself.
  assert.equal(read(new Array(2304).fill(-34)), DARK);
  // A block going dark moves it without a step.
  let last = read(sky), most = 0;
  for (let x = DARK + DARK_SPAN + 1; x > DARK - 1; x -= 0.01) {
    const now = read([...sky.slice(0, 20), x]);
    if (x < DARK + DARK_SPAN + 0.99) most = Math.max(most, Math.abs(now - last));
    last = now;
  }
  assert.ok(most < 0.01, most);
});

test("exposure: the night eye's sky level is never darker than the darkest night sky (darkestOf), smoothly", () => {
  const { darkestOf, seenOf, DARK } = M.exposure;
  const { NIGHT_DARKEST, NIGHT_KNEE, DUSK_SHARE, BAND, LOG_RANGE } = M.constants;
  // Over the knee, the level itself; under it, the darkest sky: black and the dark limit ask no more.
  for (const x of [NIGHT_DARKEST + NIGHT_KNEE, -20, -10]) assert.equal(darkestOf(x), x);
  for (const x of [NIGHT_DARKEST - NIGHT_KNEE, DARK, LOG_RANGE[0], -60]) assert.equal(darkestOf(x), NIGHT_DARKEST);
  assert.equal(darkestOf(seenOf(Float64Array.from(new Array(2304).fill(-34)), DUSK_SHARE, BAND)), NIGHT_DARKEST);
  // Rising, without a step or a kink (slope 0 to 1).
  let last = darkestOf(NIGHT_DARKEST - 1), lastSlope = 0;
  for (let x = NIGHT_DARKEST - 1 + 0.001; x < NIGHT_DARKEST + 1; x += 0.001) {
    const y = darkestOf(x), slope = (y - last) / 0.001;
    assert.ok(slope >= -1e-9 && slope <= 1 + 1e-6, slope);
    assert.ok(Math.abs(slope - lastSlope) < 0.01, `${x} ${slope} ${lastSlope}`);
    last = y; lastSlope = slope;
  }
});

test("camera: level, the view's camera is the eye's own basis whatever the heading; banked and climbing, the aircraft's axes turn it", () => {
  const { airframe, cameraOf } = M.camera;
  const yaw = 0.7, pitch = 0.2, level = { yaw, pitch, heading: 0.3, climb: 0, bank: 0 };
  const m = cameraOf(level);
  assert.ok(m instanceof Float32Array && m.length === 9);
  assert.deepEqual(cameraOf({ ...level, heading: -2 }), m); // level, to the last bit: the heading plays no part
  const forward = new Float32Array([Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw)]);
  assert.deepEqual(m.slice(6, 9), forward);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], col = (c) => m.slice(3 * c, 3 * c + 3);
  for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) assert.ok(Math.abs(dot(col(a), col(b)) - (a === b ? 1 : 0)) < 1e-6);
  // A hair of bank takes the general path: it gives the level camera, to float precision.
  const near = cameraOf({ ...level, bank: 1e-9 });
  for (let i = 0; i < 9; i++) assert.ok(Math.abs(near[i] - m[i]) < 1e-6, `${i}: ${near[i]} ${m[i]}`);
  // The aircraft's axes: level towards the heading; the right wing down when banked right, the nose up when climbing.
  const [R, U, N] = airframe({ heading: 0.5, climb: 0, bank: 0 });
  assert.deepEqual(U, [0, 1, 0]);
  assert.ok(Math.abs(N[0] - Math.sin(0.5)) < 1e-15 && N[1] === 0 && Math.abs(N[2] - Math.cos(0.5)) < 1e-15);
  assert.ok(Math.abs(dot(R, N)) < 1e-15);
  assert.ok(airframe({ heading: 0.5, climb: 0, bank: 0.3 })[0][1] < 0);
  assert.ok(airframe({ heading: 0.5, climb: 0.1, bank: 0 })[2][1] > 0);
});

test('slices: runs every job to its end, reports after each, and waits only between slices', async () => {
  const { slices } = M.slices;
  const steps = [0, 0], reports = [];
  let waits = 0;
  const job = function* (k, n, ms) { for (let i = 0; i < n; i++) { const t = performance.now(); while (performance.now() - t < ms); steps[k]++; yield; } };
  await slices([job(0, 5, 0), job(1, 3, 0)], (share) => reports.push(share), async () => { waits++; });
  assert.deepEqual(steps, [5, 3]);
  assert.deepEqual(reports, [0.5, 1]);
  assert.equal(waits, 0); // quick jobs: one slice
  steps.fill(0); reports.length = 0;
  await slices([job(0, 4, 5)], (share) => reports.push(share), async () => { waits++; });
  assert.deepEqual(steps, [4, 0]);
  assert.deepEqual(reports, [1]);
  assert.ok(waits >= 1, `waits ${waits}`); // 20 ms of work: more than one slice
});

test('gl: the compiler sees code on the original lines, including the middle cloud selection', () => {
  const { midLines, sceneSource } = M.gl;
  const src = pageShaders().get('fs').trim() + '\n';
  for (const mid of [false, true]) {
    const result = sceneSource(src, mid);
    const lines = midLines(src, mid).split('\n');
    assert.deepEqual(result.split('\n').map(x => x.trim()), lines.map(x => x.split('//')[0].trim()));
    assert.equal(result.endsWith('\n'), true);
  }
  for (const text of ['/* // */ float x;\n', '#define A 1 \\\n + 1\n']) {
    assert.equal(sceneSource(text, false), text);
  }
});

test("gl: midLines takes the middle clouds' lines of fs, or the lines without them, and leaves no marker; every line keeps its place", () => {
  const { midLines, countDraws } = M.gl;
  const fsText = pageShaders().get('fs').trim() + '\n';
  const markers = (t) => t.split('\n').filter((l) => /^\/\/(\[ middle clouds|\| without|\])$/.test(l)).length;
  assert.ok(markers(fsText) >= 3, 'fs has the middle clouds\' markers');
  const on = midLines(fsText, true), off = midLines(fsText, false);
  assert.equal(markers(on), 0);
  assert.equal(markers(off), 0);
  assert.ok(on.length > off.length && off.length > 0);
  assert.ok(!off.includes('MID_PASS') && on.includes('MID_PASS'));
  // As many lines: each one taken out, a marker too, leaves an empty line; the joiner's #line lines stay.
  const lines = (t) => t.split('\n').length;
  assert.equal(lines(on), lines(fsText));
  assert.equal(lines(off), lines(fsText));
  assert.equal(midLines('a\n//[ middle clouds\nm\n//| without\np\n//]\nb\n', true), 'a\n\nm\n\n\n\nb\n');
  assert.equal(midLines('a\n//[ middle clouds\nm\n//| without\np\n//]\nb\n', false), 'a\n\n\n\np\n\nb\n');
  assert.equal(midLines('a\n//[ middle clouds\nm\n#line 1 3\nm2\n#line 9 0\n//]\nb\n', false), 'a\n\n\n#line 1 3\n\n#line 9 0\n\nb\n');
  assert.equal(midLines('a\n//[ middle clouds\nm\n//| without\n#line 1 3\np\n//]\nb\n', true), 'a\n\nm\n\n#line 1 3\n\n\nb\n');
  assert.equal(midLines('a\n//[ middle clouds\n#line 1\n#line 1 3 // x\n//]\n', false), 'a\n\n\n\n\n');
  // countDraws: the draws, and the pixels of the viewport or of the scissor box where it is on.
  const gl = { SCISSOR_TEST: 3089, drawArrays() {}, viewport() {}, scissor() {}, enable() {}, disable() {} }, parts = {};
  countDraws(gl, parts);
  gl.viewport(0, 0, 100, 50); gl.drawArrays();
  gl.scissor(0, 0, 10, 10); gl.enable(gl.SCISSOR_TEST); gl.drawArrays();
  gl.disable(gl.SCISSOR_TEST); gl.drawArrays();
  assert.deepEqual(parts, { draws: 3, pixels: 5000 + 100 + 5000 });
});
