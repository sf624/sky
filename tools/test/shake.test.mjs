// Unit tests of the shake of the low clouds' reads of the noise near the eye (`shake` in `clouds`), read out of
// index.html: node --test tools/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGE } from '../ref/air.mjs';

const fract = (x) => x - Math.floor(x);
// The page's hash (fs), in doubles: the draws differ from the GPU's floats, not their spread.
function hash(x, y) {
  let a = fract(x * 0.1031), b = fract(y * 0.1031), c = fract(x * 0.1031);
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  a += d; b += d; c += d;
  return fract((a + b) * c);
}

// The line that sets the shake, run in JS: shake(x, y, frame) for the pixel whose gl_FragCoord is (x, y).
function load() {
  const text = fs.readFileSync(PAGE, 'utf8');
  const m = text.match(/\n {2}shake = ([^;]*);\n/);
  assert.ok(m, 'the shake not found');
  const line = m[1].replace(/\s+/g, ' ');
  const h = '\\s*hash\\(gl_FragCoord\\.(xy|yx) \\+ ([\\d.]+)\\)';
  const re = new RegExp(`^fract\\(vec3\\(${h},${h},${h}\\) \\+ uPass \\* vec3\\(([\\d.]+), ([\\d.]+), ([\\d.]+)\\)\\) - 0\\.5$`);
  const v = line.match(re);
  assert.ok(v, `an unknown shake: ${line}`);
  const starts = [0, 1, 2].map((c) => ({ swap: v[1 + 2 * c] === 'yx', add: Number(v[2 + 2 * c]) }));
  const step = v.slice(7, 10).map(Number);
  // (uPass: the frame's count, 0 to 63, as the JS sets it.)
  return (x, y, frame) => starts.map((s, c) => fract((s.swap ? hash(y + s.add, x + s.add) : hash(x + s.add, y + s.add))
    + (frame % 64) * step[c]) - 0.5);
}
// The mean over frames from..from + n - 1 of a smooth function of the shake, against its mean over the cube.
const f = ([x, y, z]) => Math.cos(5 * x + 1) * Math.cos(4 * y - 0.5) * Math.cos(6 * z + 0.3);
const cube = [[5, 1], [4, -0.5], [6, 0.3]].reduce((p, [k, c]) => p * (Math.sin(0.5 * k + c) - Math.sin(-0.5 * k + c)) / k, 1);
const pixels = Array.from({ length: 200 }, (_, i) => [0.5 + (i * 37) % 1280, 0.5 + (i * 101) % 720]);

test('shake: each component within half a texel', () => {
  const shake = load();
  for (const [x, y] of pixels.slice(0, 20)) {
    for (let pass = 0; pass < 5000; pass += 7) for (const s of shake(x, y, pass)) assert.ok(s >= -0.5 && s < 0.5, `${s} at ${pass}`);
  }
});

test('shake: any 39 frames in a row (a still at rest) spread evenly at each pixel, along each axis and over the cube', () => {
  const shake = load(), n = 39;
  let worst = 0, sum = 0, runs = 0;
  for (const [x, y] of pixels) {
    for (let from = 0; from < 64; from += 3) {
      let mean = 0;
      for (let k = 0; k < n; k++) mean += f(shake(x, y, from + k)) / n;
      worst = Math.max(worst, Math.abs(mean - cube));
      sum += (mean - cube) ** 2;
      runs++;
      // Each component alone: in each of 13 slices of the range, 3 frames (2 to 4; 1 to 5 in a run across uPass's
      // wrap at 64), and none empty. (Roberts's R3, whose second step is 0.67, near 2/3, left 6 frames in some
      // slices and none in others.)
      for (let c = 0; c < 3; c++) {
        const bins = new Array(13).fill(0);
        for (let k = 0; k < n; k++) bins[Math.min(12, Math.floor((shake(x, y, from + k)[c] + 0.5) * 13))]++;
        const spread = from + n > 64 ? 4 : 2;
        assert.ok(Math.min(...bins) >= 1 && Math.max(...bins) - Math.min(...bins) <= spread, `component ${c} at ${x}, ${y} from ${from}: ${bins}`);
      }
    }
  }
  // What each pixel's mean misses is the grain left at rest. Draws apart for each pixel and frame (a hash) miss by
  // 0.054 (root mean square) and up to 0.21 over such runs; these by 0.030 and up to 0.11.
  const rms = Math.sqrt(sum / runs);
  assert.ok(rms < 0.04 && worst < 0.15, `the mean over 39 frames misses the cube's by ${rms} (rms), up to ${worst}`);
});

test('shake: noise from pixel to pixel within a frame, so that a patch of pixels does not move together', () => {
  // One shake for the whole frame (in a first version of #206) moved the whole near cloud at once each frame: in
  // flight, where the mean holds some ten frames, it brightened and darkened patch by patch. The mean of each
  // component over a patch of 8 by 8 pixels changes little from frame to frame (one shake: by up to 0.6), and
  // neighbouring pixels are not tied.
  const shake = load();
  let worstStep = 0, tied = 0, count = 0;
  for (const [x0, y0] of pixels.slice(0, 40)) {
    let past = null;
    for (let frame = 0; frame < 16; frame++) {
      const mean = [0, 0, 0];
      for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) shake(x0 + i, y0 + j, frame).forEach((s, c) => { mean[c] += s / 64; });
      if (past) worstStep = Math.max(worstStep, ...mean.map((m, c) => Math.abs(m - past[c])));
      past = mean;
      for (let i = 0; i < 8; i++) {
        const a = shake(x0 + i, y0, frame), b = shake(x0 + i + 1, y0, frame);
        tied += a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
        count += 3;
      }
    }
  }
  // (64 draws spread evenly over a texel: their mean's own spread is 0.036.)
  assert.ok(worstStep < 0.2, `a patch's mean shake changes by ${worstStep} from frame to frame`);
  // The correlation of neighbours (one component's variance is 1/12).
  assert.ok(Math.abs(tied / count) * 12 < 0.1, `neighbouring pixels' shakes tied by ${tied / count * 12}`);
});
