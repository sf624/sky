// The low clouds' shadow map as the sun moves and stops.
import test from 'node:test';
import assert from 'node:assert/strict';
import { shadowLayers } from '../../js/slices.js';

const at = degrees => {
  const a = degrees * Math.PI / 180;
  return [Math.cos(a), Math.sin(a), 0];
};
const all = [0, 1, 2, 3];

test('a moving low sun updates the sea every frame and every height within two frames', () => {
  const layers = shadowLayers();
  assert.deepEqual(layers(at(5), true, false), all);
  let previous = all;
  for (const angle of [5.75, 6.5, 5.75, 5, 4.25]) {
    const now = layers(at(angle), true, true);
    assert.ok(now.includes(0));
    assert.ok(now.length < 4);
    assert.deepEqual([...new Set([...previous, ...now])].sort(), all);
    previous = now;
  }
  assert.deepEqual(layers(at(4.25), false, true), all.filter(i => !previous.includes(i)));
  assert.deepEqual(layers(at(4.25), false, true), []);
});

test('a jump, a high sun or a changed view invalidates the whole light map', () => {
  for (const [start, angle, continuous] of [[5, 10, true], [5, 5.2, false], [30, 30.2, true]]) {
    const layers = shadowLayers();
    layers(at(start), true, false);
    layers(at(start + 0.1), true, true);
    const light = at(angle);
    assert.deepEqual(layers(light, true, continuous), all);
    assert.deepEqual(layers(light, false, true), []);
  }
});

test('turning clouds off and back on cannot strand unfinished layers in a cached map', () => {
  const layers = shadowLayers();
  layers(at(3), true, false);
  assert.deepEqual(layers(at(3.5), true, true), [0, 1]);
  assert.deepEqual(layers(null, true, false), []);
  assert.deepEqual(layers(at(3.5), false, true), [2, 3]);
  layers(null, true, false);
  assert.deepEqual(layers(at(3.6), true, true), all);
});
