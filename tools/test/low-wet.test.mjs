// The wetness of a low layer, its URL setting and the renderer's keys.
import test from 'node:test';
import assert from 'node:assert/strict';
import { state, setLow, lowKey, lowUniform, MID_RANGE } from '../../js/state.js';
import { PAGE, pageText } from '../ref/air.mjs';

const first = structuredClone(state.low);
test.afterEach(() => { state.low = structuredClone(first); });

test('a wet deck has its own key but keeps the geometry in uLow', () => {
  assert.equal(state.low.wet, 0);
  const dry = lowKey(), shape = lowUniform();
  setLow({ wet: 0.5 });
  const damp = lowKey();
  assert.notEqual(damp, dry);
  assert.equal(state.low.wet, 0.5);
  setLow({ wet: 2 });
  assert.equal(state.low.wet, 1);
  assert.notEqual(lowKey(), damp);
  assert.deepEqual(lowUniform(), shape);
  setLow({ wet: -0.2 });
  assert.equal(lowKey(), dry);
});

test('changing the shape keeps the wetness unless it was given too', () => {
  setLow({ wet: 0.9, form: 1 });
  setLow({ smooth: 0.8, base: 0.3 });
  assert.equal(state.low.wet, 0.9);
  setLow({ wet: 0, base: 0 });
  assert.equal(state.low.wet, 0);
  assert.equal(state.low.smooth, 0.8);
});

test('Copy URL keeps a wet layer, including the limits imposed by the height of its base', () => {
  // Run the same query builder as the I key, without the overlay or a clipboard.
  const text = pageText(PAGE);
  const start = text.indexOf('  function debugQuery()'), end = text.indexOf('  function debugData()', start);
  assert.ok(start >= 0 && end > start);
  const env = {
    state, LOW_FIRST: first, MID_RANGE, MID_FIRST: state.midLayer, RAD: Math.PI / 180,
    rounded: (x, n) => +x.toFixed(n), level: 'high', pixels: { value: 'auto' }, hudOn: false,
    LANG: 'en', params: new URLSearchParams(), yearGiven: false, auroraKp: null, LAND_ON: false, RELIEF_ON: false, AERIAL_ON: false,
    flightTurn: () => '0.1,-0.2,1',
  };
  const query = new Function(...Object.keys(env), text.slice(start, end) + 'return debugQuery();');
  const copied = () => new URLSearchParams(query(...Object.values(env)).join('&'));
  assert.ok(![...copied().keys()].some(k => k.startsWith('low.')));
  setLow({ base: 2.2, depth: 1.5, form: 1, smooth: 0.85, wet: 0.75 });
  const expected = lowKey(), q = copied();
  assert.equal(q.get('low.wet'), '0.75');
  assert.equal(q.get('low.towers'), '0');
  state.low = { ...first };
  const low = {};
  for (const [k, v] of q) if (k.startsWith('low.')) low[k.slice(4)] = Number(v);
  setLow(low);
  assert.equal(lowKey(), expected);
  assert.equal(q.has('land'), false);
  assert.equal(q.has('relief'), false);
  assert.equal(q.has('turn'), false);
  env.LAND_ON = true;
  assert.equal(copied().get('land'), '1');
  assert.equal(copied().get('relief'), '0');
  assert.equal(copied().get('turn'), '0.1,-0.2,1');
  env.flightTurn = () => '';
  assert.equal(copied().has('turn'), false);
  env.RELIEF_ON = true;
  assert.equal(copied().has('relief'), false);
  assert.equal(copied().has('aerial'), false);
  env.AERIAL_ON = true;
  assert.equal(copied().get('aerial'), 'gsi');
  const selected = state.alt;
  try {
    state.alt = 0.3;
    state.terrain = 5;
    assert.equal(state.alt, 5.3);
    assert.equal(copied().get('alt'), '0.3');
  } finally {
    state.terrain = 0;
    state.alt = selected;
  }
  assert.equal(q.has('aurora'), false);
  for (const kp of [0, 5.5]) {
    env.auroraKp = kp;
    assert.equal(copied().get('aurora'), String(kp));
    assert.equal(copied().get('low.wet'), '0.75');
  }
});
