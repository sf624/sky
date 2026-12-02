// Unit tests of the shake of the low clouds' reads of the noise near the eye (`shake` in `clouds`), read out of
// index.html: node --test tools/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGE } from '../ref/air.mjs';

// The line that sets the shake, run in JS for a frame (each component on its own).
function load() {
  const text = fs.readFileSync(PAGE, 'utf8');
  const m = text.match(/\n {2}shake = (.*);\n/);
  assert.ok(m, 'the shake not found');
  assert.ok(!/gl_FragCoord/.test(m[1]), `the shake depends on the pixel: ${m[1]}`);
  const v = m[1].match(/vec3\(([-\d.]+), ([-\d.]+), ([-\d.]+)\)/);
  assert.ok(v && /^fract\(0\.5 \+ uPass \* vec3\(/.test(m[1]) && /\) - 0\.5$/.test(m[1]), `an unknown shake: ${m[1]}`);
  const a = v.slice(1).map(Number), fract = (x) => x - Math.floor(x);
  // (uPass: the frame's count, 0 to 63, as the JS sets it.)
  return (frame) => a.map((k) => fract(0.5 + (frame % 64) * k) - 0.5);
}
// The mean over frames from..from + n - 1 of a smooth function of the shake, against its mean over the cube.
const f = ([x, y, z]) => Math.cos(5 * x + 1) * Math.cos(4 * y - 0.5) * Math.cos(6 * z + 0.3);
const cube = [[5, 1], [4, -0.5], [6, 0.3]].reduce((p, [k, c]) => p * (Math.sin(0.5 * k + c) - Math.sin(-0.5 * k + c)) / k, 1);

test('shake: the same for every pixel, each component within half a texel', () => {
  const shake = load();
  for (let pass = 0; pass < 5000; pass += 7) for (const s of shake(pass)) assert.ok(s >= -0.5 && s < 0.5, `${s} at ${pass}`);
});

test('shake: any 39 frames in a row (a still at rest) spread evenly along each axis and over the cube', () => {
  const shake = load(), n = 39;
  let worst = 0;
  for (let from = 0; from < 64; from++) {
    let mean = 0;
    for (let k = 0; k < n; k++) mean += f(shake(from + k)) / n;
    worst = Math.max(worst, Math.abs(mean - cube));
    // Each component alone: in each of 13 slices of the range, 3 frames, and none empty. (Roberts's R3, whose
    // second step is 0.67, near 2/3, left 6 frames in some slices and none in others.)
    for (let c = 0; c < 3; c++) {
      const bins = new Array(13).fill(0);
      for (let k = 0; k < n; k++) bins[Math.min(12, Math.floor((shake(from + k)[c] + 0.5) * 13))]++;
      assert.ok(Math.min(...bins) >= 1 && Math.max(...bins) - Math.min(...bins) <= 3, `component ${c} from ${from}: ${bins}`);
    }
  }
  // Draws apart for each frame (a hash) missed by up to 0.16 over the same runs.
  assert.ok(worst < 0.06, `the mean over 39 frames misses the cube's by ${worst}`);
});
