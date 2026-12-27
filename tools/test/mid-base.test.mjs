// Unit tests of the middle layer's base (js/state.js): how high the low clouds may reach (lowTop), and the base drawn
// (midUniform), which is no lower. node --test tools/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { state, setLow, setMid, lowTop, lowLimit, lowLightKey, midUniform, midKey } from '../../js/state.js';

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

test('the middle layer follows changes below it and recovers its requested height without a second setMid', () => {
  low(0);
  assert.equal(base(2.6), 2.6);
  const clear = midKey();
  low(0.5);
  assert.equal(midUniform()[2], 5);
  const raised = midKey();
  assert.notEqual(raised, clear);
  setMid({ base: 2.1 });
  assert.equal(midKey(), raised);
  low(1, { form: 1, depth: 0.4 });
  assert.equal(midUniform()[2], 2.1);
  assert.notEqual(midKey(), raised);
  low(0);
  assert.equal(state.midLayer.base, 2.1);
  assert.equal(midUniform()[2], 2.1);
});

test('a sparse field fits beneath the middle layer, including the last tall heaps', () => {
  state.mid = 0.6;
  low(0.02);
  const h = base(1.5);
  assert.ok(Math.abs(h - 1.568) < 1e-6);
  const [ceiling, extra] = lowLimit();
  assert.equal(ceiling, h);
  assert.ok(ceiling + extra >= 3.90); // the highest point on uTops here is 3.896 km
  const under = lowLightKey();
  assert.equal(base(2.6), 2.6);
  assert.notEqual(lowLightKey(), under);
  assert.ok(Math.abs(lowLimit()[1] - 1.32) < 1e-6);
  for (const c of [0.001, 0.01, 0.02, 0.03, 0.04, 0.05, 0.3, 0.7, 1]) for (const r of RECORDS) {
    low(c, r);
    for (const b of [1.5, 2.6, 4, 5, 5.2, 9]) {
      const drawn = base(b);
      const [limit, extra] = lowLimit();
      assert.equal(limit, Math.min(5, drawn));
      assert.ok(extra >= 0 && limit + extra <= 5);
      if (c >= 0.05 || b >= 5) assert.equal(extra, 0);
    }
  }
});

test('with no middle layer or a high base the low clouds have the full shell', () => {
  low(0.02);
  state.mid = 0;
  base(1.5);
  const free = lowLightKey();
  assert.deepEqual(lowLimit(), [5, 0]);
  state.mid = 0.6;
  assert.notEqual(lowLightKey(), free);
  base(5.2);
  assert.equal(lowLightKey(), free);
  assert.deepEqual(lowLimit(), [5, 0]);
});

test('a trace of middle cloud starts above the last heaps and settles gradually', () => {
  low(0.02);
  state.mid = 0;
  base(1.5);
  const clear = lowLightKey();
  for (const amount of [0.0001, 0.01]) {
    state.mid = amount;
    assert.ok(midUniform()[2] >= 3.9);
    assert.equal(lowLimit()[1], 0);
  }
  let previous = midUniform()[2];
  for (let i = 2; i <= 10; i++) {
    state.mid = i / 100;
    const height = midUniform()[2];
    assert.ok(height < previous && previous - height < 0.27);
    assert.ok(Math.abs(lowLimit()[0] + lowLimit()[1] - 3.92) < 1e-6);
    previous = height;
  }
  assert.equal(previous, lowTop());
  assert.equal(state.midLayer.base, 1.5);
  state.mid = 0;
  assert.equal(lowLightKey(), clear);
});

test('a sparse middle layer keeps its requested base over clear air', () => {
  state.mid = 0.01;
  low(0);
  assert.equal(base(1.5), 1.5);
  low(0.0001);
  assert.ok(midUniform()[2] < 1.53);
  state.mid = 0.00001;
  assert.ok(midUniform()[2] >= 3.9);
  low(0.01);
  for (const h of [5, 5.2, 7, 9]) assert.equal(base(h), h);
});

test('a lifted low base leaves room for the last heaps as the middle layer descends', () => {
  state.mid = 0.55;
  for (const offset of [0.65, 1, 1.3, 2.25]) {
    low(0.02, { base: offset });
    const height = base(1.5);
    assert.equal(height, 1.5 + offset);
    assert.equal(lowLimit()[0], height);
    assert.equal(state.midLayer.base, 1.5);
    // Leave the full lift at the first step. Below it, return the middle
    // layer to its requested height in proportion to the cover left.
    for (let i = 19; i >= 0; i--) {
      state.cloud = i / 1000;
      const expected = 1.5 + offset * Math.min(i / 10, 1);
      assert.ok(Math.abs(midUniform()[2] - expected) < 1e-9);
    }
  }
});

test('a shallow, raised sheet still has room beneath the lowest middle layer', () => {
  state.mid = 0.5;
  for (const depth of [0.4, 0.8]) {
    low(0.01, { base: 2.25, depth, form: 1 });
    assert.equal(base(1.5), 3.75); // 600 m above the highest local base of 3.15 km
    state.cloud = 0.02;
    assert.equal(midUniform()[2], 3.75);
    assert.equal(state.midLayer.base, 1.5);
    state.cloud = 0;
    assert.equal(midUniform()[2], 1.5);
  }
});
