import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { blankness, problemsOf, moduleLoad, fetchedFile } from '../lib/smoke.mjs';

test('a picture of one colour is blank', () => {
  const rgb = new Uint8Array(30 * 3).fill(120);
  assert.equal(blankness(rgb).blank, true);
});
test('a difference within the tolerance is still blank', () => {
  const rgb = new Uint8Array(30 * 3).fill(120);
  rgb[10] = 122;
  assert.equal(blankness(rgb).blank, true);
});
test('a picture with a gradient is not blank, and its range is measured', () => {
  const rgb = new Uint8Array(4 * 3);
  for (let i = 0; i < 4; i++) rgb.set([i * 50, 10, 10], i * 3);
  const b = blankness(rgb);
  assert.equal(b.blank, false);
  assert.deepEqual(b.range, [150, 0, 0]);
  assert.equal(b.differing, 0.75);
});
test('console errors become problems, one line each', () => {
  assert.deepEqual(problemsOf(['Error: a\n  at x', 'Failed to load resource: 404 http://h/sky.css']),
    ['console error or exception: Error: a', 'console error or exception: Failed to load resource: 404 http://h/sky.css']);
});

test("from a file, the failed loads accepted are those of the page's modules, shaders' files and data files, and no other", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-'));
  try {
    fs.mkdirSync(path.join(dir, 'js'));
    fs.mkdirSync(path.join(dir, 'glsl', 'scene'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'js', 'main.js'), '');
    fs.writeFileSync(path.join(dir, 'glsl', 'scene', 'sea.glsl'), '');
    fs.mkdirSync(path.join(dir, 'data'));
    fs.writeFileSync(path.join(dir, 'data', 'stars.bin'), '');
    fs.writeFileSync(path.join(dir, 'data', 'stars.md'), '');
    const isLoad = moduleLoad(dir);
    assert.ok(isLoad('Failed to load resource: net::ERR_FAILED file:///x/js/main.js'));
    assert.ok(isLoad("Access to link element resource at 'file:///x/glsl/scene/sea.glsl' from origin 'null' has been blocked by CORS policy"));
    assert.ok(!isLoad('Failed to load resource: net::ERR_FAILED file:///x/glsl/scene/land.glsl'));
    assert.ok(isLoad("Access to link element resource at 'file:///x/data/stars.bin' from origin 'null' has been blocked by CORS policy"));
    assert.ok(!isLoad('Failed to load resource: net::ERR_FAILED file:///x/data/stars.md'));
    assert.ok(!isLoad('Failed to load resource: net::ERR_FAILED file:///x/data/moon.bin'));
    assert.ok(!isLoad('Uncaught TypeError: x is not a function'));
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

test("the files answered late are those the page's loader fetches: the shaders' files and the data files", () => {
  for (const p of ['/glsl/scene.glsl', '/glsl/scene/sea.glsl', '/0/glsl/meter.glsl', '/data/stars.bin', '/0/data/stars.bin']) assert.ok(fetchedFile(p), p);
  for (const p of ['/index.html', '/js/shaders.js', '/sky.css', '/land/tiles.json', '/glsl.js']) assert.ok(!fetchedFile(p), p);
});
