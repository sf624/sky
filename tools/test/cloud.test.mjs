import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { capture, frame, isCloudFrame } from '../ref/cloud-grid.mjs';
import { HEIGHT, RANGE, RATE, solver } from '../ref/cloud-mc.mjs';

test('an empty cloud grid has zero sunlight at every order', () => {
  const sample = solver({ ...scene, grid: new Uint8Array(size * size * HEIGHT) });
  assert.deepEqual(sample(0, 0, 1, 1, 16, true), [0, 0, 0, 0, 0, 0, 0]);
});

test('two cells at normal incidence, sun behind the eye, split by cloud order', () => {
  const grid = new Uint8Array(size * size * HEIGHT);
  grid.set([17, 17], 64 * size * size);
  const sample = solver({ ...scene, grid });
  const paths = 20000, args = [0, 0, 1, 1, paths];
  const normal = sample(...args), split = sample(...args, true);
  assert.equal(normal.length, 5);
  assert.equal(split.length, 7);
  assert.deepEqual(split.slice(0, 5), normal);
  assert.deepEqual(sample(...args, false), normal);

  const [one, many, , , hit, second, higher] = split;
  // Each cell adds 17/34 = 0.5 optical depth. The first collision has
  // density exp(-t) and the shadow ray returns through the same depth t.
  // Both estimates are Bernoulli means with standard error <= 0.5/sqrt(N).
  const tolerance = 5 * 0.5 / Math.sqrt(paths), g = 0.85;
  const phase = (1 - g) / (4 * Math.PI * (1 + g) ** 2);
  assert.ok(Math.abs(1 - hit - Math.exp(-1)) < tolerance);
  assert.ok(Math.abs(one / phase - (1 - Math.exp(-2)) / 2) < tolerance);
  assert.ok(second > 0 && higher > 0);
  assert.ok(Math.abs(second + higher - many) < 1e-12 * many);
});

test('cloud order counts collisions even when the first is shadowed', () => {
  // In a single occupied cell each collision reads it twice (flight and
  // shadow), then the escaping flight reads it once. Count independently.
  let reads, sawSecond = false, sawThird = false;
  const grid = Array(HEIGHT).fill(0);
  Object.defineProperty(grid, 64, { get() { reads++; return 34; } });
  const sample = solver({ ...scene, size: 1, grid });
  for (let x = 0; x < 1024; x++) {
    reads = 0;
    const [one, many, , , , second, higher] = sample(x, 0, 1024, 1, 1, true);
    if (reads === 5) {
      assert.equal(second, many);
      assert.equal(higher, 0);
      if (one === 0 && second > 0) sawSecond = true;
    }
    if (reads === 7 && second > 0 && higher > 0) sawThird = true;
  }
  assert.ok(sawSecond && sawThird);
});

test('the grid uses the frame program, not its light pass or the orbital view', () => {
  const cloud = '#version 300 es\n#define CLOUD_PASS\n';
  const frame = cloud + '#define CLOUD_STAGE 1.0\n';
  const light = cloud + '#define CLOUD_STAGE 0.0\n';
  const orbit = cloud + '#define CELLS\n';
  assert.deepEqual([light, frame, orbit, '#define SKY_LIGHT\n'].filter(isCloudFrame), [frame]);
  assert.deepEqual([cloud, orbit].filter(isCloudFrame), [cloud]); // Before the two stages were split.
});

test('cloud reference uses the actual camera axes, sun and eye, even with padding', () => {
  // A south-facing camera. Sun from the right and above, grid z to the left.
  const view = { cam: [1, 0, 0, 0, 1, 0, 0, 0, 1], sun: [0.6, 0.8, 0], tan: 0.6, alt: 3 };
  assert.deepEqual(frame(view, 24), { light: [0, 0.8, -0.6], tan: 0.6, size: 240, eye: [24, 72, 120], pitch: 0 });
  const west = frame({ ...view, cam: [0, 0, -1, -0.6, 0.8, 0, 0.8, 0.6, 0] }, 0);
  assert.equal(west.pitch, Math.asin(0.6));
  assert.equal(west.light[0], 0.6);
  assert.equal(west.light[2], 0);
  assert.throws(() => frame({ ...view, cam: [0, 1, 0, -1, 0, 0, 0, 0, 1] }, 0), /horizon/);
});

const size = 2, scene = { size, eye: [0, 64.5, 0.5], light: [-1, 0, 0], pitch: 0, tan: 0 };
const ray = grid => solver({ ...scene, grid })(0, 0, 1, 1, 20000);

test('a miss sees no cloud light and a short grid is an error', () => {
  assert.deepEqual(ray(new Uint8Array(size * size * HEIGHT)), [0, 0, 0, 0, 0]);
  assert.throws(() => ray(new Uint8Array(1)), /grid size/);
  assert.throws(() => solver({ ...scene, grid: new Uint8Array(size * size * HEIGHT), light: [0, 0, 0] }), /light/);
});

test('one cell, normal incidence, sun behind the eye', () => {
  const grid = new Uint8Array(size * size * HEIGHT);
  grid[64 * size * size] = 34;
  const result = ray(grid);
  assert.deepEqual(ray(grid), result);
  const [one, many, up, down, hit] = result;
  // The density of the first collision at optical depth t is exp(-t).
  // The return shadow ray gets out with probability exp(-t) too.
  const tau = 34 * RANGE / (255 * RATE), g = 0.85;
  const phase = (1 - g) / (4 * Math.PI * (1 + g) ** 2);
  assert.ok(Math.abs(hit - (1 - Math.exp(-tau))) < 0.015);
  assert.ok(Math.abs(one / phase - (1 - Math.exp(-2 * tau)) / 2) < 0.015);
  assert.ok(many > 0);
  assert.ok(Math.abs(up + down - hit) < 0.001);
});

test('a capture cannot replace an earlier still or leave it with a stale grid', async () => {
  await assert.rejects(capture(null, null, '.', 'wall', 0), { code: 'EEXIST' });
  await assert.rejects(capture(null, null, '.', 'pole', 0), /view/);
  await assert.rejects(capture(null, null, '.', 'wall', -1), /pad/);
});

const slabPaths = 8192;

function checkSlab([one, many, , , hit], byte, cells, mu, jitter = 0) {
  const tau = (byte * RANGE / 255) * (cells / RATE);
  const transmission = Math.exp(-tau);
  const g = 0.85;
  const phase = (1 - g * g) / (4 * Math.PI * ((1 - g) ** 2 + 2 * g * (1 - mu)) ** 1.5);
  // Both a miss and a first collision with a clear sun ray are Bernoulli
  // events. Allow five standard errors at the predicted probability.
  function check(label, actual, p) {
    const tolerance = 5 * Math.sqrt(p * (1 - p) / slabPaths) + jitter;
    assert.ok(Math.abs(actual - p) < tolerance, `${label}: ${actual}, expected ${p} ± ${tolerance}`);
  }
  check('uncollided transmission', 1 - hit, transmission);
  // Equal normal components towards the far face leave shadow depth tau - t
  // at first collision depth t. Integrate exp(-t) exp(-(tau - t)) dt.
  check('single scattering / phase', one / phase, tau * transmission);
  assert.ok(many > 0);
}

test('a pitched ray crosses four horizontal layers towards the sun', () => {
  const size = 16, byte = 8;
  const grid = new Uint8Array(size * size * HEIGHT);
  grid.fill(byte, 62 * size * size, 66 * size * size);
  // Eye and sun rays both follow (0.8, 0.6, 0). At y = 62 and 66,
  // x = 7/3 and 23/3, well inside the grid even for the shadow ray.
  const sample = solver({ grid, size, eye: [0, 60.25, 5.5], light: [0.8, 0.6, 0],
    pitch: Math.asin(0.6), tan: 0 });
  checkSlab(sample(0, 0, 1, 1, slabPaths), byte, 4 / 0.6, 1);
});

test('only the left pixel crosses a slab offset along positive grid z', () => {
  const camera = frame({ cam: [1, 0, 0, 0, 1, 0, 0, 0, 1], sun: [-0.6, 0, -0.8],
    tan: 0.75, alt: 62.5 / RATE }, 0);
  const { size } = camera, byte = 6;
  const grid = new Uint8Array(size * size * HEIGHT);
  for (let z = 6; z < 9; z++) {
    const row = (62 * size + size / 2 + z) * size;
    grid.fill(byte, row + 3, row + 13);
  }
  const sample = solver({ ...camera, grid });
  // Pixel centres at u = ±0.75, v = 0. Jitter in either slope is at most
  // 0.75 / h < 0.0005, changing both predictions by less than 0.001.
  const h = 1501, w = h + 1, y = (h - 1) / 2;
  // Left ray (0.8, 0, 0.6) crosses at x = 8..12. Towards the sun
  // (-0.8, 0, 0.6) even the longest shadow reaches z offset 9 at x = 4.
  const mu = 0.6 ** 2 - 0.8 ** 2;
  checkSlab(sample(0, y, w, h, slabPaths), byte, 3 / 0.6, mu, 0.001);
  assert.deepEqual(sample(w - 1, y, w, h, 32), [0, 0, 0, 0, 0]);
});

test('a visible fourth collision cannot contribute to a shadowed second order', () => {
  const grid = Array(size * size * HEIGHT).fill(0), cell = 64 * size * size + 1;
  const visible = new Set();
  let reads;
  // The only cloud cell is read twice per collision (flight, shadow).
  // Only a clear shadow can reach its sunward neighbour on an even read.
  // An escaping flight leaves on an odd read and cannot re-enter.
  Object.defineProperty(grid, cell, { get() { reads++; return 34; } });
  Object.defineProperty(grid, cell - 1, { get() {
    if (reads % 2 === 0) visible.add(reads / 2);
    return 0;
  } });
  const sample = solver({ ...scene, grid, eye: [1, 64.5, 0.5] });
  for (let x = 0; x < 4096; x++) {
    reads = 0;
    visible.clear();
    const [, many, , , , second, higher] = sample(x, 0, 4096, 1, 1, true);
    if (visible.has(2) || !visible.has(4)) continue;
    assert.equal(second, 0);
    assert.ok(higher > 0);
    assert.equal(higher, many);
    return;
  }
  assert.fail('expected a path with a shadowed second and a visible fourth collision');
});

test('a pitched ray crosses four layers with the sun vertically above or below', () => {
  const size = 16, byte = 8, c = 0.6, g = 0.85;
  const grid = new Uint8Array(size * size * HEIGHT);
  grid.fill(byte, 62 * size * size, 66 * size * size);
  // x runs from 7/3 to 23/3 at z = 5.5. Vertical shadows stay inside.
  const vertical = (byte * RANGE / 255) * (4 / RATE);
  const tau = vertical / c, transmission = Math.exp(-tau);
  for (const sign of [1, -1]) {
    const sample = solver({ grid, size, eye: [0, 60.25, 5.5], light: [0, sign, 0],
      pitch: Math.asin(c), tan: 0 });
    const [one, , , , hit] = sample(0, 0, 1, 1, slabPaths);
    const mu = sign * c;
    const phase = (1 - g * g) / (4 * Math.PI * ((1 - g) ** 2 + 2 * g * (1 - mu)) ** 1.5);
    // Integrate exp(-t) times Beer transmission to the sun for 0 <= t <= tau.
    // Shadow depth is c * (tau - t) above and c * t below.
    const single = sign > 0 ? (Math.exp(-vertical) - transmission) / (1 - c)
      : (1 - Math.exp(-tau - vertical)) / (1 + c);
    // Both observables are Bernoulli means. Allow five standard errors.
    for (const [label, actual, p] of [['T', 1 - hit, transmission], ['one / phase', one / phase, single]]) {
      const tolerance = 5 * Math.sqrt(p * (1 - p) / slabPaths);
      assert.ok(Math.abs(actual - p) < tolerance, `${label} at mu=${mu}: ${actual}, expected ${p} ± ${tolerance}`);
    }
  }
});

// Output of the solver before explicit seeds were added.
const frozen = [0.0013896266830864222, 0.0010156170370911911, 0.359375, 0.2578125, 0.6171875,
  0.0008240888145019165, 0.00019152822258927449];

function seedGrid() {
  const grid = new Uint8Array(size * size * HEIGHT);
  grid.set([17, 17], 64 * size * size);
  return grid;
}

function checkFrozen(values) {
  assert.equal(values.length, frozen.length);
  values.forEach((v, i) => assert.ok(Math.abs(v - frozen[i]) < 1e-12, `value ${i}: ${v}, expected ${frozen[i]}`));
}

test('explicit seeds reproduce the default stream or override it', () => {
  const sample = solver({ ...scene, grid: seedGrid() });
  const args = [80, 39, 160, 90, 128, true];
  const legacy = sample(...args);
  checkFrozen(legacy);
  assert.deepEqual(sample(...args, 1 + 39 * 160 + 80), legacy);
  const other = sample(...args, 1);
  assert.deepEqual(sample(...args, 1), other);
  assert.notDeepEqual(other, legacy);
  assert.equal(sample(...args, 4294967295).length, 7);
  for (const seed of [0, -1, 1.5, 4294967296, NaN, Infinity, '1', null])
    assert.throws(() => sample(...args, seed), /invalid seed/);
});

test('the probe accepts a trailing seed and keeps its default output and usage error', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-seed-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'camera.json'), JSON.stringify(scene));
  fs.writeFileSync(path.join(dir, 'grid.bin'), seedGrid());
  const script = fileURLToPath(new URL('../ref/cloud.mjs', import.meta.url));
  const run = (...extra) => spawnSync(process.execPath,
    [script, dir, '128', '--probe', '80', '39', ...extra], { encoding: 'utf8' });

  const legacy = run();
  assert.equal(legacy.status, 0, legacy.stderr);
  const { values } = JSON.parse(legacy.stdout);
  checkFrozen(values);
  assert.equal(legacy.stdout, JSON.stringify({ x: 80, y: 39, paths: 128, values }) + '\n');
  assert.equal(run('--seed', '6321').stdout, legacy.stdout);

  for (const seed of ['1', '4294967295']) {
    const result = run('--seed', seed);
    assert.equal(result.status, 0, result.stderr);
    assert.notEqual(result.stdout, legacy.stdout);
    assert.equal(run('--seed', seed).stdout, result.stdout);
  }

  for (const extra of [['--seed'], ['--seed', '0'], ['--seed', '4294967296'], ['--seed', '1.5'],
    ['--seed', '1e3'], ['--other', '1'], ['--seed', '1', 'extra']]) {
    const result = run(...extra);
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /Error: usage: node tools\/ref\/cloud\.mjs DIR PATHS --probe X Y\r?\n/);
  }
});
