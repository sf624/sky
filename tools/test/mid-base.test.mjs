// Unit tests of the middle layer's base (js/state.js): how high the low clouds may reach (lowTop), and the base drawn
// (midUniform), which is no lower. node --test tools/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { state, setLow, setMid, lowTop, midUniform } from '../../js/state.js';

const LOW = { base: 0, depth: 1, form: 0, smooth: 0, towers: 1 }, MID = { form: 1, base: 5.2, depth: null, rolls: 0.5 };
const low = (cloud, record = {}) => { state.cloud = cloud; Object.assign(state.low, LOW); setLow(record); };
const base = (asked) => { Object.assign(state.midLayer, MID); setMid({ base: asked }); return midUniform()[2]; };
const RECORDS = [{}, { form: 1 }, { form: 1, smooth: 1 }, { form: -1 }, { form: 0.5 }, { towers: 0 }, { depth: 0.5 }, { depth: 0.5, towers: 0 },
  { depth: 1.5, towers: 0 }, { depth: 0.8, form: 1, smooth: 0.8 }, { depth: 0.4, form: 1 }, { base: 1, form: 1 }, { base: 1 }];

// The highest low cloud anywhere on the weather map (256 km), km, as the page draws the map of the tops (uTops: the
// height over which the march meets no cloud, with its margin of 50 m), at the amounts CLOUDS, for each of RECORDS.
const CLOUDS = [0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 1];
const TOPS = [
  [3.91, 3.91, 3.91, 3.91, 4.93, 4.93, 4.91, 4.21, 3.90, 3.81, 3.41, 2.36, 2.36, 2.36, 2.36],
  Array(15).fill(2.36),
  Array(15).fill(2.10),
  [3.91, 3.91, 3.91, 3.91, ...Array(11).fill(4.93)],
  [3.90, 3.88, 3.60, ...Array(12).fill(2.36)],
  [3.91, 3.91, 3.91, 3.91, 3.91, 3.91, 3.91, 3.90, 3.90, 3.81, 3.41, 2.36, 2.36, 2.36, 2.36],
  [3.86, 3.86, 3.86, 3.86, 4.93, 4.93, 4.91, 4.21, 3.86, 3.79, 3.38, 2.34, 1.64, 1.64, 1.64],
  [3.86, 3.86, 3.86, 3.86, 3.86, 3.86, 3.86, 3.86, 3.86, 3.79, 3.38, 2.34, 1.64, 1.64, 1.64],
  [4.24, 4.24, 4.24, 4.24, 4.24, 4.24, 4.17, 4.05, 3.93, 3.84, 3.45, 3.10, 3.10, 3.10, 3.10],
  Array(15).fill(1.89),
  Array(15).fill(1.50),
  Array(15).fill(3.36),
  [4.91, 4.91, 4.91, 4.91, 4.91, 4.91, 4.90, 4.90, 4.90, 4.81, 4.41, 3.36, 3.36, 3.36, 3.36],
];

test('lowTop: over the tops of the page\'s own map, for every amount from 0.05 and record measured', () => {
  RECORDS.forEach((r, i) => CLOUDS.forEach((c, j) => {
    low(c, r);
    assert.ok(lowTop() >= TOPS[i][j], `${JSON.stringify(r)} at ${c}: ${lowTop().toFixed(2)} under ${TOPS[i][j]}`);
  }));
});

test('lowTop: near the tops where the low layer is a sheet, and never over the shell\'s top', () => {
  low(1, { form: 1 });
  assert.ok(lowTop() < 2.5);
  low(1, { form: 1, depth: 0.4 });
  assert.ok(lowTop() < 1.6);
  for (const r of RECORDS) for (let c = 0; c <= 1; c += 0.01) { low(c, r); assert.ok(lowTop() >= 0 && lowTop() <= 5); }
});

test('lowTop: no jump as the amount, the form, the depth, the towers or the base move', () => {
  const steady = (at, from, to, most, what) => {
    let before = null;
    for (let i = 0; i <= 2000; i++) {
      at(from + (to - from) * i / 2000);
      const now = lowTop();
      if (before !== null) assert.ok(Math.abs(now - before) <= most, `${what} at ${from + (to - from) * i / 2000}: ${before} to ${now}`);
      before = now;
    }
  };
  // (80 km for each 1 of the amount at most, from none on, over an amount of 0.05; 30 from there.)
  for (const r of RECORDS) steady(c => low(c, r), 0, 1, 0.05, `cloud, ${JSON.stringify(r)}`);
  for (const r of RECORDS) steady(c => low(c, r), 0.05, 1, 0.015, `cloud from 0.05, ${JSON.stringify(r)}`);
  for (const c of [0.05, 0.3, 0.6, 1]) {
    steady(form => low(c, { form }), -1, 1, 0.03, `form at ${c}`);
    steady(depth => low(c, { depth }), 0.4, 1.5, 0.01, `depth at ${c}`);
    steady(towers => low(c, { towers }), 0, 1, 0.002, `towers at ${c}`);
    steady(b => low(c, { base: b, towers: 0 }), 0, 2.25, 0.01, `base at ${c}`);
  }
});

test('the middle layer: a base of 5 to 9 km is drawn as asked, whatever the low clouds', () => {
  for (const r of RECORDS) for (const c of [0, 0.01, 0.4, 0.6, 1]) for (const b of [5, 5.2, 6.37, 9]) {
    low(c, r);
    assert.equal(base(b), b);
  }
});

test('the middle layer: a lower base stands on the low clouds, and the record keeps what was asked', () => {
  low(1, { form: 1, smooth: 0.8, depth: 0.8 });
  assert.equal(base(2.2), 2.2);
  assert.equal(base(1.5), lowTop());
  assert.equal(state.midLayer.base, 1.5);
  low(0.5);
  assert.equal(base(2.2), 5);
  low(0);
  assert.equal(base(2.2), 2.2);
  assert.equal(base(0.3), 1.5);
  assert.equal(base(12), 9);
});
