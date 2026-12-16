// Unit tests of the shaders' joiner (js/glsl.js, step 5 of #4) and of the shader files it joins: the joiner's
// behaviour and errors on small texts; then the files on disk: every include resolves, none twice, every file
// under a root's folder is included, the loader's list of parts equals the root's includes, each file's #if
// frames and middle clouds' markers open and close inside it, and midLines gives the same text on the parts as on
// the joined text. node --test tools/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { shaderFilesOnDisk } from '../stamp.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const { assemble } = await import('../../js/glsl.js');
const { SHADERS, SHADER_PARTS, SHADER_FILES } = await import('../../js/shaders.js');
const { midLines } = await import('../../js/gl.js');

// ---- The joiner on small texts ----

test('joins each include in its place, one newline at the end of each file, the files in include order', () => {
  const r = assemble('r.glsl', {
    'r.glsl': '#version 300 es\n#include "a/x.glsl"\n\n#ifdef Y\n#include "b.glsl"\n#endif\n',
    'a/x.glsl': 'x1\nx2', 'b.glsl': 'b1\n\n\n',
  });
  assert.equal(r.text, '#version 300 es\nx1\nx2\n\n#ifdef Y\nb1\n#endif\n');
  assert.deepEqual(r.files, ['r.glsl', 'a/x.glsl', 'b.glsl']);
  // Nested: a part may include another; names stay relative to glsl/.
  const n = assemble('r.glsl', new Map([['r.glsl', 'r\n#include "s/a.glsl"\n'], ['s/a.glsl', '#include "s/t/b.glsl"\na\n'], ['s/t/b.glsl', 'b\n']]));
  assert.equal(n.text, 'r\nb\na\n');
  assert.deepEqual(n.files, ['r.glsl', 's/a.glsl', 's/t/b.glsl']);
});

test('a root without includes gives its text, ending in one newline; nothing else is touched', () => {
  const text = '#version 300 es\n\n  // ² comment  \nvoid main() {}\t\n';
  assert.equal(assemble('m.glsl', { 'm.glsl': text }).text, text);
  assert.equal(assemble('m.glsl', { 'm.glsl': text + '\n\n' }).text, text);
  assert.equal(assemble('m.glsl', { 'm.glsl': text.slice(0, -1) }).text, text);
  assert.deepEqual(assemble('m.glsl', { 'm.glsl': text }).files, ['m.glsl']);
});

test('a missing file, a file included twice, a cycle: each throws, with the names and where', () => {
  assert.throws(() => assemble('r.glsl', {}), /shader file r\.glsl is missing$/);
  assert.throws(() => assemble('r.glsl', { 'r.glsl': 'a\n#include "n.glsl"\n' }), /shader file n\.glsl is missing \(included by r\.glsl:2\)/);
  assert.throws(() => assemble('r.glsl', { 'r.glsl': '#include "a.glsl"\n#include "a.glsl"\n', 'a.glsl': 'a\n' }), /a\.glsl included twice \(again by r\.glsl:2\)/);
  assert.throws(() => assemble('r.glsl', { 'r.glsl': '#include "a.glsl"\n#include "b.glsl"\n', 'a.glsl': 'a\n', 'b.glsl': '#include "a.glsl"\n' }),
    /a\.glsl included twice \(again by b\.glsl:1\)/);
  assert.throws(() => assemble('r.glsl', { 'r.glsl': '#include "a.glsl"\n', 'a.glsl': '#include "r.glsl"\n' }), /cycle: r\.glsl -> a\.glsl -> r\.glsl/);
  assert.throws(() => assemble('r.glsl', { 'r.glsl': '#include "r.glsl"\n' }), /cycle: r\.glsl -> r\.glsl/);
  // Only own keys of a plain object are files.
  assert.throws(() => assemble('r.glsl', { 'r.glsl': '#include "constructor.glsl"\n' }), /constructor\.glsl is missing/);
});

test('a malformed include line throws with its file and line; a commented-out one is text', () => {
  const bad = ['#include <a.glsl>', '#include "a.glsl" // a', '  #include "a.glsl"', '\t#include "a.glsl"', '# include "a.glsl"',
    '#include  "a.glsl"', '#include "A.glsl"', '#include "a.vert"', '#include "./a.glsl"', "#include 'a.glsl'", '#include "a.glsl" '];
  for (const line of bad) {
    assert.throws(() => assemble('r.glsl', { 'r.glsl': `x\n${line}\n`, 'a.glsl': 'a\n', 'A.glsl': 'a\n' }), /^Error: r\.glsl:2: not an include line/, line);
  }
  for (const line of ['// #include "a.glsl"', '  // #include "a.glsl"', '#included "a.glsl"', '#define X 1 // #include "a.glsl"']) {
    assert.equal(assemble('r.glsl', { 'r.glsl': `${line}\n` }).text, `${line}\n`, line);
  }
});

// ---- The shaders on disk ----

const read = (f) => fs.readFileSync(path.join(ROOT, 'glsl', f), 'utf8');
const ON_DISK = shaderFilesOnDisk(ROOT);
const TEXTS = new Map(ON_DISK.map((f) => [f, read(f)]));
const joined = Object.fromEntries(Object.values(SHADERS).map((f) => [f, assemble(f, TEXTS)]));

test("every shader joins from the files on disk: every include resolves, none twice, none left in the text", () => {
  for (const [file, r] of Object.entries(joined)) {
    assert.equal(r.files[0], file);
    assert.equal(new Set(r.files).size, r.files.length, file);
    assert.ok(!/^\s*#\s*include\b/m.test(r.text), `${file}: an include is left in the joined text`);
  }
  // A part belongs to one shader: no file is joined into two.
  const all = Object.values(joined).flatMap((r) => r.files);
  assert.equal(new Set(all).size, all.length);
});

test("the loader's list of parts is each root's includes, in order; every file of a root's folder is included", () => {
  for (const [file, r] of Object.entries(joined)) {
    assert.deepEqual(SHADER_PARTS[file] || [], r.files.slice(1), file);
    // glsl/scene.glsl's parts are the files under glsl/scene/, subfolders walked.
    const folder = file.replace(/\.glsl$/, '/');
    assert.deepEqual(ON_DISK.filter((f) => f.startsWith(folder)), [...r.files.slice(1)].sort(), folder);
  }
  for (const root of Object.keys(SHADER_PARTS)) assert.ok(Object.values(SHADERS).includes(root), `parts listed for ${root}, not a shader's file`);
  // Every file the loader fetches is a shader's file or one it includes, and every such file is fetched.
  assert.deepEqual([...SHADER_FILES].sort(), [...new Set(Object.values(joined).flatMap((r) => r.files))].sort());
});

// The #if frames and the middle clouds' markers of a text: the problems found ([] when each opens and closes in it).
const IF = /^\s*#\s*(if|ifdef|ifndef|elif|else|endif)\b/;
const MARK = { '//[ middle clouds': 'open', '//| without': 'else', '//]': 'close' };
function frameProblems(text) {
  const problems = [], frames = [];
  let mark = null;
  text.split('\n').forEach((line, i) => {
    const d = IF.exec(line)?.[1];
    if (d === 'if' || d === 'ifdef' || d === 'ifndef') frames.push(i + 1);
    else if (d && !frames.length) problems.push(`line ${i + 1}: #${d} outside any #if`);
    else if (d === 'endif') frames.pop();
    const m = MARK[line];
    if (m === 'open') { if (mark) problems.push(`line ${i + 1}: markers inside markers (opened at ${mark.at})`); mark = { at: i + 1, without: false }; }
    else if (m === 'else') { if (!mark || mark.without) problems.push(`line ${i + 1}: //| without outside markers or twice`); else mark.without = true; }
    else if (m === 'close') { if (!mark) problems.push(`line ${i + 1}: //] without //[`); mark = null; }
  });
  for (const at of frames) problems.push(`#if of line ${at} not closed`);
  if (mark) problems.push(`markers of line ${mark.at} not closed`);
  return problems;
}

test('frameProblems sees a frame or markers that open in one file and close in another', () => {
  assert.deepEqual(frameProblems('#ifdef A\n#if B\n#elif C\n#else\n#endif\n#endif\n//[ middle clouds\na\n//| without\nb\n//]\n'), []);
  assert.deepEqual(frameProblems('#ifdef A\nx\n'), ['#if of line 1 not closed']);
  assert.deepEqual(frameProblems('x\n#else\n#endif\n'), ['line 2: #else outside any #if', 'line 3: #endif outside any #if']);
  assert.deepEqual(frameProblems('//[ middle clouds\nx\n'), ['markers of line 1 not closed']);
  assert.deepEqual(frameProblems('x\n//]\n'), ['line 2: //] without //[']);
  assert.deepEqual(frameProblems('//[ middle clouds\n//[ middle clouds\n//]\n'), ['line 2: markers inside markers (opened at 1)']);
});

test("each shader file's #if frames and middle clouds' markers open and close inside it", () => {
  for (const [f, text] of TEXTS) assert.deepEqual(frameProblems(text), [], f);
});

test('no file that a root includes starts or ends with a blank line, and each ends in one newline', () => {
  for (const r of Object.values(joined)) for (const f of r.files.slice(1)) {
    const text = TEXTS.get(f);
    assert.ok(text.endsWith('\n') && !text.endsWith('\n\n'), `${f}: not one newline at its end`);
    assert.ok(text.split('\n')[0].trim() && text.slice(0, -1).split('\n').at(-1).trim(), `${f}: starts or ends with a blank line`);
  }
});

test('midLines on each file and then the join gives the joined text through midLines, with and without the middle clouds', () => {
  for (const [file, r] of Object.entries(joined)) for (const on of [true, false]) {
    const each = new Map([...TEXTS].map(([f, t]) => [f, midLines(t.replace(/\n*$/, '\n'), on)]));
    assert.equal(assemble(file, each).text, midLines(r.text, on), `${file}, mid ${on}`);
  }
  // The scene's markers are kept by the join: as many in the joined text as in its files.
  const count = (t) => t.split('\n').filter((l) => l in MARK).length;
  const fs_ = joined[SHADERS.fs];
  assert.equal(count(fs_.text), fs_.files.reduce((n, f) => n + count(TEXTS.get(f)), 0));
  assert.ok(count(fs_.text) >= 3);
});
