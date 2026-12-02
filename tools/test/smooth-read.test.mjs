// Unit tests of the low clouds' smoothed read of the noise near the eye (smoothRead), read out of index.html:
// node --test tools/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGE } from '../ref/air.mjs';

// The GLSL of tentUpTo and of smoothRead's weights, run in JS one axis at a time (every step is per component).
function load() {
  const text = fs.readFileSync(PAGE, 'utf8');
  const a = text.indexOf('vec3 tentUpTo(vec3 y) {'), b = text.indexOf('vec4 smoothRead(sampler3D tex'), c = text.indexOf('  vec4 sum = vec4(0.0);', b);
  assert.ok(a >= 0 && b > a && c > b, 'tentUpTo and smoothRead not found');
  const tent = text.slice(a, b).replace('vec3 tentUpTo(vec3 y) {', 'function tentUpTo(y) {');
  const body = text.slice(text.indexOf('\n', b) + 1, c)
    .split('\n').filter((l) => !l.includes('textureLod')).join('\n')
    .replace(/\b(vec3|float) /g, 'let ');
  const src = `const clamp = (x, lo, hi) => Math.min(Math.max(x, lo), hi), mix = (x, y, t) => x + (y - x) * t;
    const step = (e, x) => (x < e ? 0 : 1), floor = Math.floor, float = (x) => x, textureSize = () => ({ x: N }), tex = 0;
    ${tent}
    return (q, s) => { ${body}; return { a, b, g0, g1, p0, p1, c }; };`;
  return (N) => new Function('N', src)(N);
}
// The GPU's read along one axis of a texture of n texels, repeating: the tent between the two texels about x.
const tentRead = (v, n, q) => {
  const x = q * n - 0.5, i = Math.floor(x), f = x - i, at = (k) => v[((k % n) + n) % n];
  return at(i) * (1 - f) + at(i + 1) * f;
};

test('smoothRead: its two reads per axis give the mean of the GPU\'s read over a box of s texels', () => {
  const n = 16, v = Array.from({ length: n }, (_, k) => Math.sin(1.7 * k) + 0.3 * Math.cos(5.1 * k));
  const weights = load()(n);
  for (const s of [0.05, 0.3, 0.7, 1]) {
    for (let j = 0; j < 40; j++) {
      const q = (3 + j * 0.2371) / n;
      const w = weights(q, s);
      assert.ok(w.a > -1e-12 && w.b > 0 && w.g1 > -1e-12 && Math.abs(w.g0 + w.g1 - 1) < 1e-12, `weights at s ${s}: ${w.a}, ${w.b}, ${w.g1}`);
      // The nearer two texels in one read: its place lies between them.
      assert.ok(w.p0 * n >= w.c - 0.5 - 1e-9 && w.p0 * n <= w.c + 0.5 + 1e-9, 'the first read between texels c - 1 and c');
      const read = w.g0 * tentRead(v, n, w.p0) + w.g1 * tentRead(v, n, w.p1);
      let mean = 0;
      const m = 4000;
      for (let k = 0; k < m; k++) mean += tentRead(v, n, q + (s * ((k + 0.5) / m - 0.5)) / n) / m;
      assert.ok(Math.abs(read - mean) < 1e-4, `s ${s}, q ${q}: ${read} against the mean ${mean}`);
    }
  }
});

test('smoothRead: at s = 1 the weights are a quadratic B-spline\'s', () => {
  const weights = load()(128);
  for (const f of [-0.5, -0.2, 0, 0.3, 0.49]) {
    const w = weights((f + 40.5) / 128, 1);
    assert.ok(Math.abs(w.a - 0.5 * (0.5 - f) ** 2) < 1e-12, `texel c - 1 at f ${f}`);
    assert.ok(Math.abs(w.b - (0.75 - f * f)) < 1e-12, `texel c at f ${f}`);
    assert.ok(Math.abs(w.g1 - 0.5 * (0.5 + f) ** 2) < 1e-12, `texel c + 1 at f ${f}`);
  }
});
