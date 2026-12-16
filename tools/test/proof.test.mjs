// The views of the refactor proof exist in views.json, repeat none, and reach the main paths of the page; the trace
// class `line` (for a change that only adds #line directives) leaves out those lines alone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROOF_VIEWS, viewNames, view } from '../lib/run.mjs';

test('every view of the proof is in views.json, once', () => {
  const names = PROOF_VIEWS.split(',');
  assert.equal(new Set(names).size, names.length);
  for (const n of names) assert.ok(viewNames().includes(n), n);
});

test('the proof covers day, dusk, night, thin clouds, cruising height and orbit', () => {
  const q = (n) => new URLSearchParams(view(n).q);
  const names = PROOF_VIEWS.split(',');
  const alts = names.map((n) => +(q(n).get('alt') || 0));
  assert.ok(names.includes('dusk') && names.includes('night-dark') && names.includes('cirrus1'));
  assert.ok(alts.some((a) => a >= 11) && alts.some((a) => a >= 40));
});

test("trace class line: only the lines '#line L S' and empty lines of shader texts are left out", async () => {
  const { compareTraces } = await import('../lib/trace.mjs');
  const { createHash } = await import('node:crypto');
  // (A trace names a text by its hash.)
  const trace = (src) => {
    const h = createHash('sha256').update(src).digest('hex').slice(0, 16);
    return `sky-trace 1\ncanvas c\nframe 0\nshaderSource(src:${h})\nsource ${h} 3 lines\n${src.split('\n').map((l) => '| ' + l).join('\n')}\n`;
  };
  const base = '#version 300 es\n#define A 1\nvoid main() {}\nint a;';
  const ignore = new Set(['line']);
  assert.ok(compareTraces(trace(base), trace('#version 300 es\n#define A 1\n#line 2 0\n\nvoid main() {}\n#line 1 3\n\nint a;'), { ignore }).same);
  assert.ok(!compareTraces(trace(base), trace('#version 300 es\n#define A 1\n#line 2 0\nvoid main() {}\n#line 1 3\nint a;')).same);
  for (const other of ['#line 2', '# line 2 0', ' #line 2 0', '#line 2 0 // x', '   ', '//', '#line x 0'])
    assert.ok(!compareTraces(trace(base), trace(`${base}\n${other}`), { ignore }).same, other);
});
