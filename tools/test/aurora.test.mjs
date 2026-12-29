import test from 'node:test';
import assert from 'node:assert/strict';
import { RAD, BIG_KM } from '../../js/constants.js';

globalThis.location = { search: '?aurora=5' };
const { auroraFor, auroraClock, ovalBorder } = await import('../../js/aurora.js');
const { state } = await import('../../js/state.js');

const sunset = [-0.48, -0.64, 0.60];
const fieldAt = (lat, lon, x = 0) => {
  Object.assign(state, { lat, lon, speed: 0, place: [x, 0], sun: sunset, day: 355, time: 22 });
  auroraClock(0, false, 1);
  const light = auroraFor(11, 17);
  assert.ok(light);
  return { light, get: name => light.uniforms.find(row => row[1] === name).slice(2) };
};
const compare = (a, b, eps) => {
  assert.equal(a.length, b.length);
  a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < eps, `${x} and ${b[i]}`));
};

test('the field stays defined on both magnetic poles', () => {
  for (const [lat, lon] of [[80.85, -72.76], [-80.85, 107.24]]) {
    const at = fieldAt(lat, lon), f = at.get('uField')[1];
    compare([f[1]], [1], 1e-6);
    for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) {
      const v = [0, 1, 2].reduce((a, i) => a + f[3 * j + i] * f[3 * k + i], 0);
      compare([v], [j === k ? 1 : 0], 1e-6);
    }
    assert.ok([...at.light.from, ...at.light.light].every(Number.isFinite));
    for (const off of [-1e-5, 1e-5]) {
      const next = fieldAt(lat + off, lon);
      compare(f, next.get('uField')[1], 1e-6);
      compare(at.get('uEqCos'), next.get('uEqCos'), 0.001);
      compare([at.light.body], [next.light.body], 1e-6);
    }
  }
});

test('the two ends of the oval meet at the border given by the table', () => {
  for (const lat of [-67, 70]) for (const lon of [-72.761, -72.759, 0, 104]) {
    const { get, light } = fieldAt(lat, lon);
    const zero = get('uPhase')[0] / (15 * RAD) + 23.5;
    for (const side of ['Pole', 'Eq']) {
      const c = get('u' + side + 'Cos'), s = get('u' + side + 'Sin');
      for (let j = -48; j <= 48; j++) {
        const a = Math.PI * j / 48;
        const dist = s.reduce((v, b, i) => v + c[i + 1] * Math.cos((i + 1) * a) + b * Math.sin((i + 1) * a), c[0]);
        compare([dist], [6470 * RAD * ovalBorder(side.toLowerCase(), light.kp, zero + j / 4)], 1e-7);
      }
    }
  }
});

test('the eye can cross the date line and the weather wrap without moving the oval', () => {
  const west = fieldAt(65, 179.99999), east = fieldAt(65, -179.99999);
  compare(west.get('uField')[1], east.get('uField')[1], 1e-6);
  const before = fieldAt(70, -17, BIG_KM / 2 - 0.001), after = fieldAt(70, -17, -BIG_KM / 2 + 0.001);
  compare(before.get('uField')[1], after.get('uField')[1], 1e-6);
  // Return the way we came so the next test starts at the origin.
  fieldAt(70, -17, BIG_KM / 2 - 0.001);
  fieldAt(70, -17, 0);
});

test('a dark exposure, a distant oval and a stopped clock', () => {
  const n = fieldAt(67, 19);
  assert.equal(auroraFor(11, -5), null);
  const time = () => auroraFor(11, 17).uniforms.find(row => row[1] === 'uTime')[2];
  const start = n.get('uTime')[0];
  auroraClock(1, false, 1);
  assert.equal(time(), start);
  auroraClock(1, true, 960);
  assert.equal(time(), start + 60);
  Object.assign(state, { lat: 0, lon: 0 });
  assert.equal(auroraFor(0.3, 17), null);
});
