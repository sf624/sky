import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOWER } from '../../js/constants.js';
import { encode, liquid, plume, preview, tower } from '../ref/plume.mjs';

test('droplets evaporate with dry air or warming, with latent heat limiting condensation', () => {
  assert.equal(liquid(0, 9, 10), 0);
  assert.equal(liquid(0, 10, 10), 0);
  const wet = liquid(0, 11, 10);
  assert.ok(wet > 0 && wet < 1);
  assert.ok(liquid(1, 11, 10) < wet);
  assert.equal(liquid(2, 11, 10), 0);
});

test('tower encoding puts zero halfway between adjacent centres and measures diagonals', () => {
  const n = 16, centre = 8 + n * (8 + n * 8);
  const mask = new Uint8Array(n ** 3);
  mask[centre] = 1;
  const bytes = encode(mask, n);
  const d = i => (bytes[centre + i] / 255 * 0.32 - 0.25) * n;
  assert.ok(Math.abs(d(0) - 0.5) < 0.011);
  for (const i of [-1, 1, n, -(n ** 2)]) assert.ok(Math.abs(d(i) + 0.5) < 0.011);
  assert.ok(Math.abs(d(1 + n + n ** 2) - (0.5 - Math.sqrt(3))) < 0.011);
  assert.equal(bytes[0], 0);
});

test('the same step and seed give the same water and the time and seed have bounds', () => {
  const water = plume(6);
  assert.ok(water.every(Number.isFinite));
  assert.ok(water.some(v => v > 0));
  assert.deepEqual(water, plume(6, 282));
  assert.notDeepEqual(water, plume(6, 283));
  assert.throws(() => plume(101), /steps/);
  assert.throws(() => plume(1.5), /steps/);
  assert.throws(() => plume(20, -1), /seed/);
  assert.throws(() => tower(new Float32Array(water.length)), /No cloud/);
});

test('the preview puts height last and refuses to overwrite a directory', () => {
  const water = new Float32Array(80 * 80 * 64);
  for (let y = 5; y < 45; y++) for (let z = 34; z < 46; z++) for (let x = 45; x < 53; x++) {
    water[y * 80 * 80 + z * 80 + x] = 1;
  }
  const bytes = tower(water);
  const inside = (x, z, y) => bytes[x + TOWER * (z + TOWER * y)] >= 200;
  assert.ok(inside(57, 48, 3) && inside(57, 48, 40));
  assert.ok(!inside(57, 48, 45) && !inside(48, 57, 3));
  assert.throws(() => preview('.', bytes), { code: 'EEXIST' });
  assert.throws(() => preview('.', bytes.subarray(1)), /layout/);
});
