// Selecting checks should change their number alone. Each still, sweep and
// reference is measured in the same way as in a full run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { pick, loadRegistry, sheetViews } from '../lib/look.mjs';

const size = { w: 1280, h: 720 };
const reg = loadRegistry();
const names = list => list.map(e => e.name);
const cli = (...args) => spawnSync(process.execPath,
  [fileURLToPath(new URL('../sky.mjs', import.meta.url)), 'look', ...args],
  { encoding: 'utf8', env: { ...process.env, SKY_WRAP: 'missing-wrapper' } });

test('look: default keeps the full registry, quick uses eight distinct local views', () => {
  assert.deepEqual(pick(reg), reg.entries);
  const list = pick(reg, { quick: true });
  assert.equal(list.length, 8);
  assert.equal(sheetViews(list, size, '.').length, 8);
  for (const e of list) {
    assert.ok(!e.land && !e.expected && e.measures.length);
    assert.equal(reg.entries.find(x => x.name === e.name), e);
  }
});

test('look: include every match and its references once, including a chain in reverse order', () => {
  const entries = [
    { name: 'base', measures: [] },
    { name: 'other', measures: [] },
    { name: 'middle', measures: [{ against: 'base' }] },
    { name: 'wing-tip', measures: [{ against: 'middle' }] },
    { name: 'wing-root', measures: [{ against: 'wing-tip' }] },
  ];
  const want = ['base', 'middle', 'wing-tip', 'wing-root'];
  assert.deepEqual(names(pick({ entries }, { only: 'wing-root' })), want);
  assert.deepEqual(names(pick({ entries }, { only: 'wing-*,wing-tip' })), want);
  entries[0].measures.push({ against: 'wing-tip' });
  assert.deepEqual(names(pick({ entries }, { only: 'wing-root' })), want);
  entries[0].measures.push({ against: 'missing' });
  assert.throws(() => pick({ entries }, { only: 'wing-root' }), /missing/);
});

test('look: preserve sweep values and reject empty or misspelled selectors', () => {
  const sweep = reg.entries.find(e => e.sweep);
  const list = pick(reg, { quick: true, only: sweep.name });
  const views = sheetViews(list, size, '.');
  for (const v of sweep.sweep.values) assert.ok(views.some(x => x.label.includes(sweep.name + ' ' + sweep.sweep.param + ' ' + v)));
  for (const only of ['', 'missing', 'missing-*', sweep.name + ',']) assert.throws(() => pick(reg, { quick: true, only }), /look: no/);
});

test('look --plan counts the actual selection without invoking Chrome or the queue', () => {
  const args = ['--quick', '--only', 'land-open-sea-11km'];
  const r = cli('--plan', ...args);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^look: 10 of \d+ entries, 10 distinct views per page/);
  assert.match(r.stdout, /^land-open-sea-off-11km$/m);
  assert.equal(r.stdout.trim().split('\n').length, 11);
  assert.doesNotMatch(r.stdout, /PASS|FAIL|KNOWN/);
  const bad = cli('--plan', '--quick', '--only', 'typo-*');
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /typo-/);
});
