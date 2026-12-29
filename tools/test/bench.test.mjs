// Exercise the renderer's decisions on either side of the GPU work on a settled page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PAGE, pageText } from '../ref/air.mjs';

function settled() {
  const text = pageText(PAGE);
  const part = (from, until) => {
    const a = text.indexOf(from), b = text.indexOf(until, a);
    assert.ok(a >= 0 && b > a, from);
    return text.slice(a, b);
  };
  return new Function(`
    let pinnedScale = 0, scale = 0.7, restart = false, chained = false, lastStir = 0;
    let wakes = 0, seatPast = 0, flapsPast, presentations = 0;
    const state = { seat: 0, pane: true, flaps: 'auto' }, pictures = [], turn = 0, v = {}, cam = {}, pictured = null;
    function present() {
      presentations++;
      ${part('seatPast = state.seat *', 'const outside = cabinTarget(')}
    }
    const wake = () => wakes++, render = {};
    ${part('render.pin = s => {', '\n    };')}
    };
    function frame(flying, auroraWait = false, fov = 1, fovPast = 1) {
      const reset = restart, look = 0, lookPast = 0, tinting = false, adapting = false;
      const v = { fov }, cam = [0, 0, 1], camPast = cam;
      ${part('const moved = flying ||', 'const lit = !reset && look !== lookPast;')}
      const landEasing = false, midWait = false, cellsWait = false, easing = false;
      const calm = 1000, settleFrames = 64, RELIGHT = 4, now = 300;
      restart = false;
      ${part('const lit = !reset && look !== lookPast;', 'const [dw, dh] = drawSize;')}
      ${part('\n      chained = ', '\n      sizes = { shown:')}
      return { small, chained };
    }
    return { pin: render.pin, frame, wakes: () => wakes, state, presentations: () => presentations };
  `)();
}

test('a benchmark wakes a still view, draws every scale, then goes idle at full size', () => {
  const r = settled();
  assert.equal(r.frame(false), false);
  r.pin(1);
  assert.equal(r.wakes(), 1);
  for (const scale of [1, 0.71, 0.5, 0.35]) {
    r.pin(scale);
    for (let i = 0; i < 2; i++) assert.deepEqual(r.frame(false), { small: scale, chained: true });
  }
  r.pin(0);
  assert.equal(r.frame(false).small, 1);
  assert.equal(r.frame(false), false);
});

test('a flight goes back to the scale it had before the benchmark', () => {
  const r = settled();
  const before = r.frame(true);
  r.pin(0.35);
  assert.deepEqual(r.frame(true), { small: 0.35, chained: true });
  r.pin(0);
  assert.deepEqual(r.frame(true), before);
});

test('changing a seat on a settled sky presents just one new view without another sky frame', () => {
  const r = settled();
  for (const [seat, pane, draws] of [[0, true, 0], [-1, true, 1], [-1, false, 2], [1, false, 3], [0, false, 4], [0, true, 4]]) {
    Object.assign(r.state, { seat, pane });
    assert.equal(r.frame(false), false);
    assert.equal(r.frame(false), false);
    assert.equal(r.presentations(), draws);
  }
});

test('at rest each change of flap position redraws the wing once over the same sky', () => {
  const r = settled();
  r.state.seat = 1;
  for (const [flaps, count] of [['landing', 1], ['ground', 2], ['up', 3], ['takeoff', 4], ['auto', 5]]) {
    r.state.flaps = flaps;
    assert.equal(r.frame(false), false);
    assert.equal(r.frame(false), false);
    assert.equal(r.presentations(), count);
  }
  r.state.seat = 0;
  r.frame(false);
  r.state.flaps = 'ground';
  assert.equal(r.frame(false), false);
  assert.equal(r.presentations(), 6);
});

test('a change of lens wakes a settled sky even when the eye keeps pointing down', () => {
  const r = settled();
  assert.equal(r.frame(false), false);
  assert.notEqual(r.frame(false, false, 1.7, 1), false);
  assert.equal(r.frame(false, false, 1.7, 1.7), false);
  assert.notEqual(r.frame(false, false, 1, 1.7), false);
});

test('keep polling while the first aurora program links, even on a settled sky', () => {
  const r = settled();
  assert.equal(r.frame(false, true), true);
  assert.equal(r.frame(false, false), false);
});
