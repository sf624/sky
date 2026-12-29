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
    let wakes = 0;
    const wake = () => wakes++, render = {};
    ${part('render.pin = s => {', '\n    };')}
    };
    function frame(flying, auroraWait = false) {
      const moved = flying, reset = restart, look = 0, lookPast = 0, tinting = false, adapting = false;
      const landEasing = false, midWait = false, cellsWait = false, easing = false;
      const calm = 1000, settleFrames = 64, RELIGHT = 4, now = 300;
      restart = false;
      ${part('const lit = !reset && look !== lookPast;', 'const [dw, dh] = drawSize;')}
      ${part('\n      chained = ', '\n      sizes = { shown:')}
      return { small, chained };
    }
    return { pin: render.pin, frame, wakes: () => wakes };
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

test('keep polling while the first aurora program links, even on a settled sky', () => {
  const r = settled();
  assert.equal(r.frame(false, true), true);
  assert.equal(r.frame(false, false), false);
});
