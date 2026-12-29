import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraOf } from '../../js/camera.js';
import { RAD } from '../../js/constants.js';
import { eye, cupolaFov, pitchLimit, station, admitted } from '../../js/cupola.js';

const lens = (yaw, pitch, heading = 0) => station(cameraOf({
  yaw: (yaw + heading) * RAD, pitch: pitch * RAD, heading: heading * RAD, climb: 0, bank: 0,
}), heading * RAD);

const ray = (yaw, pitch, heading) => lens(yaw, pitch, heading).slice(6);
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' against ' + b);

test('the round window faces the ground, whatever the heading or compass direction', () => {
  for (const h of [0, 75, -95, 180, 375]) {
    for (const a of [-40, 15, 135, 200]) {
      const local = ray(a, -90, h);
      close(local[0], 0);
      close(local[1], 0);
      close(local[2], 1);
      const frame = lens(a, -20, h);
      lens(a, -20).forEach((x, i) => close(x, frame[i]));
    }
  }
});

test('the limb fits in each side window while the posts block direct light', () => {
  const dip = -Math.acos(6371 / 6771) / RAD;
  const d = eye(dip * RAD);
  for (let i = 0; i < 360; i += 60) {
    for (const p of [dip + 10, dip, dip - 10]) {
      close(admitted(ray(i, p), d), 1);
      close(admitted(ray(i + 30, p), d), 0);
      close(admitted(ray(i, p, 27), d), 1);
    }
    close(admitted(ray(i, -44), d), 0);
    close(admitted(ray(i, 3), d), 0);
  }
});

test('the lip occludes a disc gradually and the far rim sets the clear angle', () => {
  const d = eye(-90 * RAD);
  const edge = Math.atan(0.39 / (d + 0.076)) / RAD;
  const values = [-0.5, -0.1, 0, 0.1, 0.5].map(a => admitted(ray(10, -90 + edge + a), d));
  close(values[0], 1);
  close(values[2], 0.5);
  close(values[4], 0);
  for (let i = 1; i < values.length; i++) assert.ok(values[i] < values[i - 1]);
});

test('looking from the end plate to the side moves the eye closer and leaves the rim in view on a phone', () => {
  for (const a of [16 / 9, 1, 390 / 844, 320 / 720]) {
    const down = cupolaFov(-90 * RAD, a), side = cupolaFov(-20 * RAD, a);
    assert.ok(down > side && side > 60 * RAD && down < 145 * RAD);
    const fraction = 0.39 / (eye(-90 * RAD) + 0.076) / Math.tan(down / 2) / Math.min(a, 1);
    assert.ok(fraction > 0.4 && fraction < 0.61);
  }
  assert.ok(eye(-20 * RAD) < eye(-90 * RAD));
  close(pitchLimit(-113 * RAD), -90 * RAD);
  close(pitchLimit(-60 * RAD), -60 * RAD);
  close(pitchLimit(10 * RAD), 0);
});
