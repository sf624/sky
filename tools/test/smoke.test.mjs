import test from 'node:test';
import assert from 'node:assert/strict';
import { blankness, problemsOf } from '../lib/smoke.mjs';

test('a picture of one colour is blank', () => {
  const rgb = new Uint8Array(30 * 3).fill(120);
  assert.equal(blankness(rgb).blank, true);
});
test('a difference within the tolerance is still blank', () => {
  const rgb = new Uint8Array(30 * 3).fill(120);
  rgb[10] = 122;
  assert.equal(blankness(rgb).blank, true);
});
test('a picture with a gradient is not blank, and its range is measured', () => {
  const rgb = new Uint8Array(4 * 3);
  for (let i = 0; i < 4; i++) rgb.set([i * 50, 10, 10], i * 3);
  const b = blankness(rgb);
  assert.equal(b.blank, false);
  assert.deepEqual(b.range, [150, 0, 0]);
  assert.equal(b.differing, 0.75);
});
test('console errors become problems, one line each', () => {
  assert.deepEqual(problemsOf(['Error: a\n  at x', 'Failed to load resource: 404 http://h/sky.css']),
    ['console error or exception: Error: a', 'console error or exception: Failed to load resource: 404 http://h/sky.css']);
});
