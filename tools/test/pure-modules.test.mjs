// Unit tests that import the page's pure modules directly (js/*.js, step 3b of #4): each loads in Node, where there
// is no window, document or location, and holds a few plain facts. node --test tools/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadPage } from '../ref/air.mjs';
import { loadSky } from '../ref/sky.mjs';

const PURE = ['constants', 'sizes', 'atmosphere', 'state', 'astronomy', 'stars', 'exposure'];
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

test('stars: the texture has GRID x GRID cells of SLOTS stars, four floats each, built when asked (from #stars of the page)', () => {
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
