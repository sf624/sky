import test from 'node:test';
import assert from 'node:assert/strict';
import { state } from '../../js/state.js';
import { RG } from '../../js/atmosphere.js';

globalThis.location = { search: '?land=1' };
const { landStep, landPlace, landAxes, flightTurn, restoreFlight } = await import('../../js/world.js');
const start = state.landTurn.slice();

test('Copy URL retains the whole Earth frame after turns, regardless of weather', () => {
  state.landTurn.set(start);
  state.lat = 60;
  state.lon = 179;
  assert.equal(flightTurn(), '');
  // Include a turn over the pole, the date line, a quarter turn, the
  // antipode and a closed path with a different orientation.
  const quarter = Math.PI * RG / 2;
  for (const [west, south] of [[0, -quarter], [0, quarter], [0, quarter], [quarter, 0],
    [0, 100], [-500, 600], [10, -2000], [10, 0], [-3000, 11]]) {
    landStep(west, south);
    const frame = landAxes(), text = flightTurn();
    state.landTurn.set(start);
    state.place = [0, 0];
    restoreFlight(text);
    const actual = landAxes();
    assert.ok(frame.every((x, i) => Math.abs(x - actual[i]) * RG < 1e-5), text);
    assert.deepEqual(state.place, [0, 0]);
  }
});

test('only a complete rotation in range can change the starting place', () => {
  state.landTurn.set(start);
  for (const q of [null, '', '1,2', '4,5,6,7', ',2,3', '1,no,4', '10,10,Infinity', '-181,0,0', '0,91,0', '1,0,183']) {
    restoreFlight(q);
    assert.deepEqual(state.landTurn, start, q);
  }
  state.lat = 35.3;
  state.lon = 136.5;
  restoreFlight('0.21590502,0.19394035,-0.00036541');
  const [lat, lon] = landPlace().map(x => x * 180 / Math.PI);
  assert.ok(Math.abs(lat - 35.1057723) < 1e-6 && Math.abs(lon - 136.2360882) < 1e-6);
  assert.equal(flightTurn(), '0.21590502,0.19394035,-0.00036541');
});
