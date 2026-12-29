import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = { search: '' };
const { activity, auroraFor, auroraClock } = await import('../../js/aurora.js');
const { celestial, setYEAR } = await import('../../js/celestial.js');
const { state } = await import('../../js/state.js');

test('the address can specify a quiet sky, an activity or the automatic cycle', async () => {
  for (const [text, expected] of [['', null], [' ', null], ['bad', null], ['Infinity', null], ['0', 0], ['-1', 0], ['4.25', 4.25], ['10', 9]]) {
    globalThis.location.search = '?aurora=' + encodeURIComponent(text);
    const { auroraKp } = await import('../../js/flags.js?case=' + encodeURIComponent(text));
    assert.equal(auroraKp, expected);
  }
  globalThis.location.search = '';
});

test('activity and the moving sheets carry on through midnight in both kinds of year', () => {
  const view = (year, day, time, clock) => {
    setYEAR(year);
    Object.assign(state, { clock, day, time, lat: 69.6, lon: 16, alt: 11, moonAge: 0, speed: 900, dayShift: 0 });
    celestial();
    auroraClock(1 / 60, true, 1);
    const a = auroraFor(11, 12);
    assert.ok(a && a.kp >= 0.5 && a.kp <= 7.7);
    assert.equal(a.kp, activity(day * 24 + time));
    return [a.kp, a.sub, a.body, a.uniforms.find(row => row[1] === 'uTime')[2]];
  };
  for (const clock of ['utc', 'solar']) for (const [year, days] of [[2023, 365], [2024, 366], [2025, 365]]) {
    const before = view(year, days, 24 - 1 / 3600, clock);
    const after = view(year + (clock === 'utc' ? 1 : 0), 1, 0, clock);
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(before[i] - after[i]) < 0.01);
    assert.ok(Math.abs(after[3] - before[3] - 1 / 60) < 1e-7);
  }
});
