import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { readPng, writePng } from '../lib/png.mjs';
import { changes, sample, samplePlan } from '../lib/sample.mjs';

test('the same seed gives the same view even in a subset', () => {
  const all = samplePlan({ seed: '112' });
  const some = samplePlan({ seed: '112', only: 'climb,side', size: '480x270' });
  assert.equal(all.version, 1);
  assert.deepEqual(some.views, [all.views[0], all.views[4]]);
  assert.deepEqual(some.size, { w: 480, h: 270 });
  const params = v => new URLSearchParams(v.q);
  assert.deepEqual(all.views.map(v => params(v).get('alt')), ['2', '3', '11', '40', '0.32']);
  assert.equal(params(all.views[0]).get('at'), '-33.375,29.729');
  assert.equal(params(all.views[4]).get('at'), '-51.385,-0.72');
  const other = samplePlan({ seed: '113' });
  for (const [i, v] of all.views.entries()) {
    assert.notEqual(params(v).get('at'), params(other.views[i]).get('at'));
    assert.equal(params(v).get('speed'), v.stop ? '900' : '0');
    assert(v.frames.every((n, j) => n > (v.frames[j - 1] ?? 0)));
    if (v.stop) assert(v.frames.includes(v.stop) && v.frames.at(-1) > v.stop);
  }
});

test('a plan shows the whole cost of both pages without a GPU, repository export or queue', () => {
  const r = spawnSync(process.execPath, [path.resolve(import.meta.dirname, '../sky.mjs'), 'sample', '--plan',
    '--seed', '0', '--base', 'missing-revision', '--only', 'side,climb'], {
    encoding: 'utf8', env: { ...process.env, SKY_WRAPPED: '', SKY_WRAP: 'missing-wrapper' },
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /sample v1 seed 0, 960x540, 2 page\(s\), 4 visits, 724 frame steps, 62 pictures/);
  assert.match(r.stdout, /climb \?.*stop after 270/);
  assert.doesNotMatch(r.stdout, /sunset/);
});

test('reject accidental changes to the sample', () => {
  for (const seed of [undefined, '', '-1', '0.5', '4294967296', 'sunset']) assert.throws(() => samplePlan({ seed }), /seed/);
  for (const opt of [{ only: 'noon' }, { size: '16.5x9' }, { _: ['extra'] }, { size: '960x540x2' }, { quick: '' }]) {
    assert.throws(() => samplePlan({ seed: '5', ...opt }));
  }
});

test('a flash changes the mean, a moving edge can change without changing the mean', () => {
  const off = [0, 0, 0, 0], on = [50, 50, 50, 50];
  assert.deepEqual(changes(on, 2), { mean: 50 });
  assert.deepEqual(changes(off, 2, on, off), { mean: 0, change: 50, edgeChange: 0, secondDifference: 100 });
  const moved = changes([0, 0, 0, 200], 2, on);
  assert.equal(moved.mean, 50);
  assert(moved.edgeChange > 0);
});

test('a continuous tab stops at the specified step and keeps its final picture for comparison', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sky-sample-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const plan = samplePlan({ seed: '9', only: 'climb', size: '128x72' });
  const [v] = plan.views;
  let closed = 0, change = '';
  const session = {
    renderer: async () => 'test', chrome: { version: 'test' },
    async open(root, q, opt) {
      assert.equal(q, v.q);
      let step = 0, stopped = false;
      return {
        errors: [], warnings: [],
        async step(count, ms) { assert.equal(ms, v.ms); step += count; },
        async eval(code) {
          if (code.includes('dispatchEvent')) {
            assert.equal(step, v.stop);
            stopped = true;
            return;
          }
          assert.equal(stopped, step > v.stop);
          const n = change === 'glide' ? step : Math.min(step, v.stop), second = root === 'b';
          return { flight: { alt: change === 'level' ? 1 : n, place: [n, change === 'turn' && second ? 1 : 0] },
            query: change === 'sun' && second ? 'time=12' : q, quality: change === 'auto' && second ? 'high' : 'max',
            canvas: [opt.w, opt.h], dpr: 1,
            exposure: 0, draws: { frame: '128x72', screen: change === 'frozen' ? 1 : step } };
        },
        async shot(file) {
          fs.mkdirSync(path.dirname(file), { recursive: true });
          writePng(file, { ...opt, rgb: new Uint8Array(opt.w * opt.h * 3).fill(step % 256) });
          return fs.readFileSync(file);
        },
        async close() { closed++; },
      };
    },
  };
  const pages = [{ side: 'base', root: 'a' }, { side: 'page', root: 'b' }];
  await sample(session, plan, pages, dir);
  const { runs } = JSON.parse(fs.readFileSync(path.join(dir, 'sample.json')));
  const { shots } = runs[0].views[0];
  assert.equal(closed, 2);
  assert.deepEqual(runs[0].views, runs[1].views);
  assert.deepEqual(shots.map(s => s.step), v.frames);
  assert.equal(shots.find(s => s.step === 80).change, undefined);
  assert.equal(shots.find(s => s.step === 81).change, 1);
  assert.equal(shots.find(s => s.step === 82).secondDifference, 0);
  assert.equal(shots.find(s => s.step === v.stop + 1).fromRest, 45);
  assert.equal(shots.at(-1).fromRest, 0);
  assert(readPng(path.join(dir, 'sample.png')).w > plan.size.w * 2);
  const cases = [
    ['turn', /different flight/], ['sun', /different query/], ['auto', /different quality/],
    ['level', /climb stalled/], ['frozen', /climb stalled/], ['glide', /flight did not stop/],
  ];
  for (const [key, message] of cases) {
    change = key;
    await assert.rejects(sample(session, plan, pages, path.join(dir, key)), message);
  }
  assert.equal(closed, 11);
});
