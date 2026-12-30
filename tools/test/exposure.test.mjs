// The daylight meter as a bright gap opens in cloud near the sun.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDepths } from '../../js/atmosphere.js';
import { dayCloud, exposureFor, wingSky } from '../../js/exposure.js';
import { state, setLow, setMid } from '../../js/state.js';

test('a bright edge by the sun has less say as it gets brighter', () => {
  for (const _ of buildDepths());
  Object.assign(state, { sunOn: 1, cloud: 1, mid: 0.7, haze: 0.75, alt: 2.5, elev: 18.33 });
  setLow({ depth: 0.77, form: 1, smooth: 0.85, wet: 1 });
  setMid({ base: 2.095, depth: 1.25, rolls: 0 });
  // Nineteen blocks are enough to set the highlight level. The other
  // blocks do not change as the edge brightens. All levels are in stops.
  const below = new Float64Array(256).fill(0.45);
  function meter(level, weight) {
    const blocks = new Float64Array(256).fill(-0.75).fill(-0.25, 92).fill(0.4, 185).fill(level, 237);
    const near = new Float64Array(256).fill(weight, 219);
    return exposureFor(blocks, near, below);
  }
  for (const weight of [0, -0.5, -1]) {
    let previous = meter(2, weight);
    for (let i = 1; i <= 32; i++) {
      const now = meter(2 + i / 8, weight);
      assert.ok(now <= previous && now >= previous - 0.126);
      previous = now;
    }
  }
  const fall = weight => meter(2, weight) - meter(5, weight);
  assert.ok(Math.abs(fall(0) - 3) < 0.01); // far from the sun
  assert.ok(fall(-1) > 0.8 && fall(-1) < 1.3);
  assert.ok(fall(-1) < fall(-0.5) && fall(-0.5) < fall(0));
});

test('only the window seat uses the wet daylight reading, with or without the pane', () => {
  Object.assign(state, { cloud: 1, mid: 0, alt: 0.3, elev: 30, seat: 0, pane: true });
  setLow({ base: 0, form: 1, depth: 1, wet: 1 });
  const open = dayCloud();
  assert.deepEqual(open, { cover: 0, fog: 0, held: 0 });
  state.seat = -1;
  const wet = dayCloud();
  assert.equal(wet.cover, 1);
  assert.equal(wet.fog, 1);
  assert.ok(wet.held > 0);
  state.seat = 1;
  state.pane = false;
  assert.deepEqual(dayCloud(), wet);

  state.alt = 1.35;
  const inside = dayCloud();
  assert.ok(Math.abs(inside.cover - 0.5) < 1e-6 && inside.held < wet.held);
  state.alt = 2.5;
  assert.equal(dayCloud().cover, 0);
  state.mid = 1;
  setMid({ base: 3.5, depth: 1 });
  assert.equal(dayCloud().cover, 1);
  state.alt = 4;
  assert.ok(Math.abs(dayCloud().cover - 0.5) < 1e-6);
  state.alt = 4.5;
  assert.equal(dayCloud().cover, 0);

  state.alt = 0.3;
  state.elev = -8;
  assert.deepEqual(dayCloud(), open);
  state.elev = 30;
  setLow({ wet: 0 });
  assert.deepEqual(dayCloud(), open);
});

test('at fixed exposure the light from a sheet on the wing follows the cloud as the viewer looks around', () => {
  for (const _ of buildDepths());
  Object.assign(state, { cloud: 0, mid: 0, alt: 0.3, seat: 1, pitch: 0, haze: 1, sunOn: 1, sun: [0.8, 0.6, 0] });
  assert.deepEqual(wingSky(0), [0, 0]);
  state.mid = 1;
  setMid({ form: 0, base: 3, depth: 1 });
  const [cover, light] = wingSky(0);
  assert.equal(cover, 1);
  assert.ok(light > 0);
  state.pitch = -0.6;
  assert.deepEqual(wingSky(0), [cover, light]);
  assert.ok(wingSky(1)[1] > light);
  setMid({ depth: 2 });
  assert.ok(wingSky(0)[1] < light);
  state.alt = 4;
  assert.equal(wingSky(0)[0], 0.5);
  state.alt = 5;
  assert.deepEqual(wingSky(0), [0, 0]);

  state.alt = 0.3;
  state.cloud = 1;
  setLow({ base: 0, depth: 1, form: 1, wet: 0 });
  const both = wingSky(0);
  state.mid = 0;
  const low = wingSky(0);
  assert.equal(low[0], 1);
  assert.ok(both[1] > 0 && both[1] < low[1]);
  // A reading of zero is a clear sky, even with the slider at one.
  state.localLow = 0;
  assert.deepEqual(wingSky(0), [0, 0]);
  state.cloud = 0;
  state.localLow = 1;
  assert.deepEqual(wingSky(0), low);
  state.localLow = null;
  assert.deepEqual(wingSky(0), [0, 0]);
  state.cloud = 1;
  state.sun = [0.8, -0.6, 0];
  assert.deepEqual(wingSky(0), [0, 0]);
});
