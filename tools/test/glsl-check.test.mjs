// Unit tests of the glslang check's parts (tools/lib/glsl.mjs; `node tools/sky.mjs glsl` runs it on the page), and the
// house rule on blending that glslang does not know. No browser, no glslang. node --test tools/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { findings, judge, asked, collect, coverage, GLSL_STATES, GLSL_KNOWN } from '../lib/glsl.mjs';
import { classicScripts } from '../lib/modules.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const { nameLog } = await import('../../js/glsl.js');
const { SHADERS, SHADER_FILES } = await import('../../js/shaders.js');
const { LEVELS } = await import('../../js/constants.js');
const FILES = new Map(SHADER_FILES.map((f) => [f, fs.readFileSync(path.join(ROOT, 'glsl', f), 'utf8')]));

test("findings: glslang's ERROR and WARNING lines, each place named as the page names it; nothing else", () => {
  const out = "/tmp/x/012.frag\nERROR: 2:43: 'u' : undeclared identifier \nWARNING: 0:7: 'x' : y\nERROR: 2 compilation errors.  No code generated.\n\n";
  assert.deepEqual(findings(out, ['scene.glsl', 'scene/head.glsl', 'scene/sea.glsl'], nameLog),
    ["ERROR: scene/sea.glsl:43: 'u' : undeclared identifier", "WARNING: scene.glsl:7: 'x' : y", 'ERROR: 2 compilation errors.  No code generated.']);
  assert.deepEqual(findings('/tmp/x/001.frag\n', ['noise.glsl'], nameLog), []);
});

test('judge: a known line passes, a new one fails, a known line that no longer comes fails', () => {
  const known = [{ message: 'WARNING: a.glsl:1: x', reason: 'r' }];
  assert.deepEqual(judge(['WARNING: a.glsl:1: x'], known), { fresh: [], stale: [] });
  assert.deepEqual(judge(['WARNING: a.glsl:1: x', 'WARNING: a.glsl:2: x', 'WARNING: a.glsl:2: x'], known), { fresh: ['WARNING: a.glsl:2: x'], stale: [] });
  assert.deepEqual(judge([], known), { fresh: [], stale: ['WARNING: a.glsl:1: x'] });
  // Each known finding says why it is kept.
  for (const k of GLSL_KNOWN) assert.ok(k.message && k.reason, JSON.stringify(k));
});

test('asked: the names each root asks about, from the files on disk', () => {
  const a = asked(SHADERS, FILES);
  assert.deepEqual(Object.keys(a).sort(), Object.keys(SHADERS).sort());
  for (const n of ['CIRRUS_PASS', 'CLOUD_PASS', 'SHADOW_MAP', 'TOPS_MAP', 'SKY_LIGHT', 'AIR_LUT', 'MID_PASS', 'MID_MAP']) assert.ok(a.fs.includes(n), n);
  assert.deepEqual(a.mean, ['KEYS', 'UPSCALE']);
  assert.deepEqual(asked({ x: 'x.glsl' }, new Map([['x.glsl', '#ifdef A\n#elif defined(B) || defined( C )\n#endif\n#if Q_X > 1\n#endif\n  #  ifndef D\n#endif\n']])), { x: ['A', 'B', 'C', 'D'] });
});

test('coverage: both cloud programs at every level, outside the view from orbit', () => {
  const cloud = (level, defs) => ({ id: 'fs', name: 'fs', level, text: '#define CLOUD_PASS\n' + defs });
  const check = (programs) => coverage(programs, { SHADERS: { fs: 'scene.glsl' }, LEVELS: ['low', 'mid'], asks: { fs: ['CLOUD_PASS'] } });
  const pages = [{ id: 'fs', name: 'fs with middle clouds', level: 'low', text: '' },
    cloud('low', '#define CLOUD_STAGE 0.0'), cloud('low', '#define CLOUD_STAGE 1.0'),
    cloud('mid', '#define CELLS\n#define CLOUD_STAGE 1.0'), cloud('mid', '')];
  assert.deepEqual(check(pages), ['mid: cloud stage 0.0 never linked', 'mid: cloud stage 1.0 never linked']);
  pages.push(cloud('mid', '#define CLOUD_STAGE 1.0'));
  assert.deepEqual(check(pages), ['mid: cloud stage 0.0 never linked']);
  pages.push(cloud('mid', '#define CLOUD_STAGE 0.0'));
  assert.deepEqual(check(pages), []);
});

test('coverage: a shader never linked, a level without programs, a name always or never defined, the middle clouds', () => {
  const p = (id, name, level, text) => ({ id, name, level, text });
  const S = { fs: 'scene.glsl', show: 'show.glsl' };
  const all = [p('fs', 'fs', 'low', '#define A\n'), p('fs', 'fs (B) with middle clouds', 'low', '#define B\n#define A\n'), p('show', 'show', 'max', '')];
  assert.deepEqual(coverage(all, { SHADERS: S, LEVELS: ['low', 'max'], asks: { fs: ['B'], show: [] } }), []);
  assert.deepEqual(coverage(all.slice(0, 2), { SHADERS: S, LEVELS: ['low', 'max'], asks: { fs: ['A', 'B', 'C'] } }),
    ['shader show: never linked', 'level max: no program', 'fs: A always defined', 'fs: C never defined']);
  assert.deepEqual(coverage([all[0], all[2]], { SHADERS: S, LEVELS: ['low', 'max'], asks: {} }), ['fs: never with the middle clouds']);
  // (A #define in the text, not a word of a comment or of another name.)
  assert.deepEqual(coverage([p('fs', 'fs', 'low', '// #define B\n#define BB\n'), all[1], all[2]], { SHADERS: S, LEVELS: ['low', 'max'], asks: { fs: ['B'] } }), []);
});

test('coverage: the four-layer shadow program at high and max alone', () => {
  const p = (level, text, name = 'fs') => ({ id: 'fs', name, level, text });
  const four = '#define SHADOW_MAP\n#define SHADOW_FOUR\n';
  const check = (programs) => coverage(programs, { SHADERS: { fs: 'scene.glsl' }, LEVELS: ['mid', 'high', 'max'], asks: { fs: ['SHADOW_MAP'] } });
  const programs = [p('mid', '', 'fs with middle clouds'), p('high', four), p('max', '#define SHADOW_MAP\n')];
  assert.deepEqual(check(programs), ['max: SHADOW_FOUR never collected']);
  programs.push(p('max', four), p('mid', four));
  assert.deepEqual(check(programs), ['mid: SHADOW_FOUR unexpectedly collected']);
});

test('the land switch reuses the same startup programs, including the scene', () => {
  const cruise = { id: 'fs', name: 'fs', text: 'void main() {}', level: 'high', state: 'cruise' };
  const all = { ...cruise, name: 'fs with middle clouds', state: 'all' };
  const programs = [cruise, all, ...[cruise, all].map(p => ({ ...p, state: 'land-' + p.state }))];
  const check = () => coverage(programs, { SHADERS: { fs: 'scene.glsl' }, LEVELS: ['high'], asks: {} });
  assert.deepEqual(check(), []);
  programs[2].text = '#define LAND 1\n' + cruise.text;
  assert.deepEqual(check(), ['high cruise: land=1 changes fs']);
  programs.pop();
  assert.deepEqual(check(), ['high cruise: land=1 changes fs', 'high all: land=1 changes fs with middle clouds']);
});

test('collect waits for the deferred surface link on land, with a bound if it never starts', async () => {
  let frame;
  const run = async (onLand, linkAt) => {
    frame = 0;
    const page = {
      errors: [],
      step(n) { frame += n; },
      eval(script) {
        const programs = frame >= linkAt ? [{ name: 'fs (LAND_PASS)', source: '#define LAND_PASS' }] : [];
        return runInNewContext(script, { window: { __programs: () => programs, __vertexTexts: () => [] } });
      },
      close() {},
    };
    const states = GLSL_STATES.filter(s => s.name === (onLand ? 'land-cruise' : 'cruise'));
    return collect({ open: () => page }, '', { size: { w: 160, h: 90 }, levels: ['low'], states });
  };
  assert.equal((await run(true, 5)).programs[0]?.name, 'fs (LAND_PASS)');
  assert.equal(frame, 5);
  assert.equal((await run(false, Infinity)).programs.length, 0);
  assert.equal(frame, 2);
  await assert.rejects(run(true, Infinity), /low land-cruise.*LAND_PASS/);
});

test('only the land view adds the surface program, and it must set LAND_PASS', () => {
  const states = GLSL_STATES.filter(s => s.name.startsWith('land-'));
  const shade = { id: 'fs', level: 'high', name: 'fs (LAND_PASS)', text: '#define LAND_PASS\n' };
  const common = { ...shade, name: 'fs with middle clouds', text: '' };
  const programs = [...GLSL_STATES.map(s => ({ ...common, state: s.name })), ...states.map(s => ({ ...shade, state: s.name }))];
  const check = () => coverage(programs, { SHADERS: { fs: 'scene.glsl' }, LEVELS: ['high'], asks: { fs: ['LAND_PASS'] } });
  assert.deepEqual(check(), []);
  programs.at(-1).text = '#define LAND_PASS_OTHER';
  assert.deepEqual(check(), ['high all: expected the surface pass on land alone']);
  programs.at(-1).text = shade.text;
  programs.push({ ...shade, state: 'all' });
  assert.ok(check().includes('high all: expected the surface pass on land alone'));
});

test('the states: each a query of the page, none names a level (every level of QUALITY is crossed with each)', () => {
  assert.ok(LEVELS.length >= 4);
  assert.equal(new Set(GLSL_STATES.map((s) => s.name)).size, GLSL_STATES.length);
  for (const s of GLSL_STATES) assert.ok(!/(^|&)quality=/.test(s.q), s.name);
});

// The house rule that glslang does not know (docs/development.md, "GLSL rules"): no constant-alpha blending. Some
// drivers ignore the alpha of blendColor. The page's code is js/ and the classic scripts of index.html.
const CONSTANT_ALPHA = /\b(?:ONE_MINUS_)?CONSTANT_ALPHA\b|\b0x800[34]\b|\b3277[12]\b/;
test('no blend factor CONSTANT_ALPHA or ONE_MINUS_CONSTANT_ALPHA in the page (by name or by number)', () => {
  const code = (t) => t.replace(/\/\*[^]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const texts = [...fs.readdirSync(path.join(ROOT, 'js')).filter((f) => f.endsWith('.js')).map((f) => [`js/${f}`, fs.readFileSync(path.join(ROOT, 'js', f), 'utf8')]),
    ...classicScripts(html).map((s) => [`index.html:${s.line}`, s.text])];
  assert.ok(texts.length > 20);
  for (const [name, t] of texts) assert.doesNotMatch(code(t), CONSTANT_ALPHA, name);
  // The rule sees a use, by name or by number, and not a comment.
  assert.match(code('gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE);'), CONSTANT_ALPHA);
  assert.match(code('gl.blendFuncSeparate(1, 0x8004, 1, 0);'), CONSTANT_ALPHA);
  assert.doesNotMatch(code('// not gl.CONSTANT_ALPHA\ngl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);'), CONSTANT_ALPHA);
});

import { validationTexts } from '../lib/glsl.mjs';

const AIR_LUT_FILES = ['scene.glsl', 'scene/pass/air-table.glsl'];
const MRT_SHADERS = new Map([['fs', { files: AIR_LUT_FILES }], ['show', { files: ['show.glsl'] }]]);
const airLutProgram = (mrt) => ({
  id: 'fs', name: 'fs (AIR_LUT)', level: 'high', state: 'cruise',
  text: `#version 300 es\n#define Q_LUT_MRT ${mrt}\n#define AIR_LUT\n#line 2 0\nvoid main() {}\n`,
});

test('validation texts append distinct four-target air table variants with source locations and provenance', () => {
  const seven = Object.freeze(airLutProgram(7));
  const same = Object.freeze({ ...seven, state: 'land-cruise' });
  const withMid = Object.freeze({ ...seven, name: 'fs (AIR_LUT) with middle clouds', state: 'all', text: seven.text + '// Middle clouds\n' });
  const four = airLutProgram(4).text;
  const vertex = '#version 300 es\nvoid main() { gl_Position = vec4(0.0); }';
  const texts = validationTexts({ programs: Object.freeze([seven, same, withMid]), vertex: [vertex] }, MRT_SHADERS);

  assert.deepEqual([...texts.keys()], [vertex, seven.text, withMid.text, four, four + '// Middle clouds\n']);
  assert.deepEqual(texts.get(seven.text).programs, ['fs (AIR_LUT) at high (cruise)', 'fs (AIR_LUT) at high (land-cruise)']);
  assert.deepEqual(texts.get(four), { kind: 'frag', files: AIR_LUT_FILES, programs: [
    'validation-only Q_LUT_MRT 4 from fs (AIR_LUT) at high (cruise)',
    'validation-only Q_LUT_MRT 4 from fs (AIR_LUT) at high (land-cruise)',
  ] });
});

test('validation texts reuse a collected four-target air table variant', () => {
  const seven = airLutProgram(7), four = { ...airLutProgram(4), state: 'all' };
  const texts = validationTexts({ programs: [seven, four], vertex: [] }, MRT_SHADERS);
  assert.deepEqual([...texts.keys()], [seven.text, four.text]);
  assert.deepEqual(texts.get(four.text).programs, ['fs (AIR_LUT) at high (all)']);
});

test('validation texts leave missing MRT defines and unrelated shaders alone', () => {
  const air = airLutProgram(7);
  const missing = { ...air, text: air.text.replace('#define Q_LUT_MRT 7\n', '// #define Q_LUT_MRT 7\n') };
  const scene = { ...air, name: 'fs', text: air.text.replace('#define AIR_LUT\n', '#define AIR_LUT_OTHER\n') };
  const show = { ...air, id: 'show', name: 'show' };
  const programs = [missing, scene, show];
  assert.deepEqual([...validationTexts({ programs, vertex: [] }, MRT_SHADERS).keys()], programs.map(p => p.text));
});
