import assert from 'node:assert/strict';
import test from 'node:test';
import { landLimit, warmGround } from '../../js/exposure.js';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} differs from ${b}`);

test('warm ground: leave out the light on grey ground and the air', () => {
  for (const grey of [-0.7, 0, 0.6]) {
    for (const air of [0, 0.25, 0.5]) {
      close(warmGround(grey, grey, air, 0.25), 0);
      close(warmGround(grey - 0.5, grey, air, 0.25), 0);
      close(warmGround(grey + 0.34 * (1 - air), grey, air, 0.25), 0.5);
      close(warmGround(grey + 0.55 * (1 - air), grey, air, 0.25), 1);
    }
  }
});

test('warm ground: a thick layer of air hides the colour of the ground', () => {
  close(warmGround(1, 0, 0.5, 0.25), 1);
  close(warmGround(1, 0, 0.65, 0.25), 0.5);
  close(warmGround(1, 0, 0.8, 0.25), 0);
  close(warmGround(1, 0, 1, 0.25), 0);
});

test('warm ground: rule out bright cloud even when the light looks as warm as sand', () => {
  for (const r of [0, 0.25, 0.375]) close(warmGround(0.6, 0, 0, r), 1);
  close(warmGround(0.6, 0, 0, 0.5625), 0.5);
  for (const r of [0.75, 1, 2]) close(warmGround(0.6, 0, 0, r), 0);
  close(warmGround(0.34 * 0.42, 0, 0.65, 0.5625), 0.125);
});

test('land exposure: half a stop at most, only by day', () => {
  for (const elev of [-12, 0, 8]) close(landLimit(elev), 0);
  close(landLimit(14), 0.25);
  close(landLimit(20), 0.5);
  close(landLimit(90), 0.5);
});
