// The daylight meter as a bright gap opens in cloud near the sun.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDepths } from '../../js/atmosphere.js';
import { exposureFor } from '../../js/exposure.js';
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
