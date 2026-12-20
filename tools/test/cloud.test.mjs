import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capture, frame } from '../ref/cloud-grid.mjs';
import { HEIGHT, RANGE, RATE, solver } from '../ref/cloud-mc.mjs';

test('cloud reference uses the actual camera axes, sun and eye, even with padding', () => {
  // A north-facing camera. Sun from the right and above, grid z to the left.
  const view = { cam: [1, 0, 0, 0, 1, 0, 0, 0, 1], sun: [0.6, 0.8, 0], tan: 0.6, alt: 3 };
  assert.deepEqual(frame(view, 24), { light: [0, 0.8, -0.6], tan: 0.6, size: 240, eye: [24, 72, 120], pitch: 0 });
  const east = frame({ ...view, cam: [0, 0, -1, -0.6, 0.8, 0, 0.8, 0.6, 0] }, 0);
  assert.equal(east.pitch, Math.asin(0.6));
  assert.equal(east.light[0], 0.6);
  assert.equal(east.light[2], 0);
  assert.throws(() => frame({ ...view, cam: [0, 1, 0, -1, 0, 0, 0, 0, 1] }, 0), /horizon/);
});

const size = 2, scene = { size, eye: [0, 64.5, 0.5], light: [-1, 0, 0], pitch: 0, tan: 0 };
const ray = grid => solver({ ...scene, grid })(0, 0, 1, 1, 20000);

test('a miss sees no cloud light and a short grid is an error', () => {
  assert.deepEqual(ray(new Uint8Array(size * size * HEIGHT)), [0, 0, 0, 0, 0]);
  assert.throws(() => ray(new Uint8Array(1)), /grid size/);
  assert.throws(() => solver({ ...scene, grid: new Uint8Array(size * size * HEIGHT), light: [0, 0, 0] }), /light/);
});

test('one cell, normal incidence, sun behind the eye', () => {
  const grid = new Uint8Array(size * size * HEIGHT);
  grid[64 * size * size] = 34;
  const result = ray(grid);
  assert.deepEqual(ray(grid), result);
  const [one, many, up, down, hit] = result;
  // The density of the first collision at optical depth t is exp(-t).
  // The return shadow ray gets out with probability exp(-t) too.
  const tau = 34 * RANGE / (255 * RATE), g = 0.85;
  const phase = (1 - g) / (4 * Math.PI * (1 + g) ** 2);
  assert.ok(Math.abs(hit - (1 - Math.exp(-tau))) < 0.015);
  assert.ok(Math.abs(one / phase - (1 - Math.exp(-2 * tau)) / 2) < 0.015);
  assert.ok(many > 0);
  assert.ok(Math.abs(up + down - hit) < 0.001);
});

test('a capture cannot replace an earlier still or leave it with a stale grid', async () => {
  await assert.rejects(capture(null, null, '.', 'wall', 0), { code: 'EEXIST' });
  await assert.rejects(capture(null, null, '.', 'pole', 0), /view/);
  await assert.rejects(capture(null, null, '.', 'wall', -1), /pad/);
});
