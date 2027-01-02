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
const { assemble, withDefines, nameLog, LINE_DIRECTIVE } = await import('../../js/glsl.js');
const { SHADERS, SHADER_PARTS, SHADER_FILES } = await import('../../js/shaders.js');
const { midLines } = await import('../../js/gl.js');

// ---- The joiner on small texts ----

test('joins each include in its place, one newline at the end of each file, the files in include order', () => {
  const r = assemble('r.glsl', {
    'r.glsl': '#version 300 es\n#include "a/x.glsl"\n\n#ifdef Y\n#include "b.glsl"\n#endif\n',
    'a/x.glsl': 'x1\nx2', 'b.glsl': 'b1\n\n\n',
  });
  // (#line L S: the next line is line L of source S, a file's place in `files`.)
  assert.equal(r.text, '#version 300 es\n#line 1 1\nx1\nx2\n#line 3 0\n\n#ifdef Y\n#line 1 2\nb1\n#line 6 0\n#endif\n');
  assert.deepEqual(r.files, ['r.glsl', 'a/x.glsl', 'b.glsl']);
  // Nested: a part may include another; names stay relative to glsl/. (A directive right before another is left out:
  // here #line 1 1 before #line 1 2. None after a file's last line: the file around it says where it goes on.)
  const n = assemble('r.glsl', new Map([['r.glsl', 'r\n#include "s/a.glsl"\n'], ['s/a.glsl', '#include "s/t/b.glsl"\na\n'], ['s/t/b.glsl', 'b\n']]));
  assert.equal(n.text, 'r\n#line 1 2\nb\n#line 2 1\na\n');
  assert.deepEqual(n.files, ['r.glsl', 's/a.glsl', 's/t/b.glsl']);
});

test('#line after each #elif, #else and #endif of a file that includes others, also indented; none in other files', () => {
  const r = assemble('r.glsl', {
    'r.glsl': '#version 300 es\n#ifdef A\n#include "a.glsl"\n#elif defined(B)\nb\n  # else\n#include "c.glsl"\n#endif\nz\n',
    'a.glsl': '#if X\na\n#else\na2\n#endif\n', 'c.glsl': 'c\n',
  });
  assert.equal(r.text, '#version 300 es\n#ifdef A\n#line 1 1\n#if X\na\n#else\na2\n#endif\n#line 4 0\n#elif defined(B)\n#line 5 0\nb\n  # else\n'
    + '#line 1 2\nc\n#line 8 0\n#endif\n#line 9 0\nz\n');
  // A file without includes is given as it is, frames and all.
  const one = '#version 300 es\n#ifdef A\na\n#else\nb\n#endif\n';
  assert.equal(assemble('m.glsl', { 'm.glsl': one }).text, one);
});

test('a root without includes gives its text, ending in one newline; nothing else is touched', () => {
  const text = '#version 300 es\n\n  // ² comment  \nvoid main() {}\t\n';
  assert.equal(assemble('m.glsl', { 'm.glsl': text }).text, text);
  assert.equal(assemble('m.glsl', { 'm.glsl': text + '\n\n' }).text, text);
  assert.equal(assemble('m.glsl', { 'm.glsl': text.slice(0, -1) }).text, text);
  assert.deepEqual(assemble('m.glsl', { 'm.glsl': text }).files, ['m.glsl']);
});

test('withDefines puts the defines after the #version line, then #line 2 0; no defines, no change', () => {
  const text = '#version 300 es\nprecision highp float;\nvoid main() {}\n';
  assert.equal(withDefines(text, '#define A 1\n#define B'), '#version 300 es\n#define A 1\n#define B\n#line 2 0\nprecision highp float;\nvoid main() {}\n');
  assert.equal(withDefines(text, '#define A 1\n'), '#version 300 es\n#define A 1\n#line 2 0\nprecision highp float;\nvoid main() {}\n');
  assert.equal(withDefines(text, ''), text);
  assert.equal(withDefines(text, undefined), text);
});

test("nameLog names the file of each ERROR or WARNING place; other lines, other sources and other forms pass as they are", () => {
  const files = ['scene.glsl', 'scene/head.glsl', 'scene/sea.glsl'];
  assert.equal(nameLog("ERROR: 2:45: 'x' : undeclared identifier\nWARNING: 0:3: 'y' : z\nERROR: 2 compilation errors.  No code generated.\n", files),
    "ERROR: scene/sea.glsl:45: 'x' : undeclared identifier\nWARNING: scene.glsl:3: 'y' : z\nERROR: 2 compilation errors.  No code generated.\n");
  // A source outside the list, another form (another driver's, a link log), an empty log: as they are.
  for (const log of ["ERROR: 3:45: 'x'", "ERROR: 300:1: 'x'", "0:45(12): error: 'x'", "ERROR:2:45: 'x'", " ERROR: 2:45: 'x'",
    'Fragment shader is not compiled.', "ERROR: 2:x: 'x'", '']) assert.equal(nameLog(log, files), log, log);
  // A place in the text of a line, not at its start, is not one of the compiler's.
  assert.equal(nameLog("ERROR: 0:1: 'ERROR: 2:4:'", files), "ERROR: scene.glsl:1: 'ERROR: 2:4:'");
  assert.equal(nameLog(null, files), null);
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
  // A part in a shader's folder belongs to that shader; the shared parts stand directly in glsl/.
  const all = Object.values(joined).flatMap((r) => r.files);
  assert.deepEqual([...new Set(all.filter((f, i) => all.indexOf(f) !== i))].sort(), ['hash.glsl', 'ihash.glsl', 'tone.glsl', 'window.glsl']);
  assert.deepEqual(Object.keys(joined).filter(f => joined[f].files.includes('ihash.glsl')).sort(),
    ['far.glsl', 'ice.glsl', 'noise.glsl', 'rolls.glsl', 'scene.glsl', 'waves.glsl']);
  assert.deepEqual(Object.keys(joined).filter(f => joined[f].files.includes('hash.glsl')).sort(),
    ['enlarge.glsl', 'mean.glsl', 'scene.glsl', 'show.glsl']);
  assert.deepEqual(Object.keys(joined).filter(f => joined[f].files.includes('window.glsl')), ['dazzle.glsl', 'pane.glsl']);
});

test("the loader's list of parts is each root's includes, in order; every file of a root's folder is included", () => {
  for (const [file, r] of Object.entries(joined)) {
    assert.deepEqual(SHADER_PARTS[file] || [], r.files.slice(1), file);
    // glsl/scene.glsl's parts are the files under glsl/scene/, subfolders walked.
    const folder = file.replace(/\.glsl$/, '/');
    assert.deepEqual(ON_DISK.filter((f) => f.startsWith(folder)), r.files.slice(1).filter((f) => f.includes('/')).sort(), folder);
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

test('midLines on each file and then the join gives the lines of the joined text through midLines, with and without the middle clouds', () => {
  // (The same lines once the empty lines and the #line lines are left out: midLines leaves an empty line for each line
  // it takes out, and on the root's text it takes out an include line where on the joined text it empties a part.)
  const bare = (t) => t.split('\n').filter((l) => l && !LINE_DIRECTIVE.test(l)).join('\n');
  for (const [file, r] of Object.entries(joined)) for (const on of [true, false]) {
    const each = new Map([...TEXTS].map(([f, t]) => [f, midLines(t.replace(/\n*$/, '\n'), on)]));
    assert.equal(bare(assemble(file, each).text), bare(midLines(r.text, on)), `${file}, mid ${on}`);
  }
  // The scene's markers are kept by the join: as many in the joined text as in its files.
  const count = (t) => t.split('\n').filter((l) => l in MARK).length;
  const fs_ = joined[SHADERS.fs];
  assert.equal(count(fs_.text), fs_.files.reduce((n, f) => n + count(TEXTS.get(f)), 0));
  assert.ok(count(fs_.text) >= 3);
});

// ---- Each line's place in the compiler's messages ----

// The conditions of #if and #elif that places() evaluates: defined(X), !defined(X), defined(X) || defined(Y) || …
const CONDITION = /^(?:!\s*defined\s*\(\s*\w+\s*\)|defined\s*\(\s*\w+\s*\)(?:\s*\|\|\s*defined\s*\(\s*\w+\s*\))*)$/;
const definedIn = (e) => (CONDITION.test(e) ? [...e.matchAll(/defined\s*\(\s*(\w+)\s*\)/g)].map((m) => m[1]) : null);

// The names that a text's frames ask for, in #ifdef, #ifndef and the conditions above.
function askedNames(text) {
  return [...new Set([...text.matchAll(/^\s*#\s*(ifdef|ifndef|if|elif)\b(.*)$/gm)].flatMap(([, kind, rest]) =>
    (kind === 'ifdef' || kind === 'ifndef' ? rest.trim().match(/^\w+/) : definedIn(rest.trim())) ?? []))];
}

// Where the compiler takes each line of a text to be, as a GLSL ES 3.00 preprocessor counts: `#line L S` makes the
// next line line L of source S, and every line after it, taken or skipped, counts one more. A #line in a branch that
// is skipped does nothing. Branches are taken or skipped by the frames that ask whether a name is defined (#ifdef,
// #ifndef, #if and #elif of a CONDITION, #else, #endif), with the names of `defined` (a Set) and of the #define
// lines taken on the way. A frame that asks anything else (#if Q_GOLD), or about a name not in `asks` (a Set; all
// names if null), is "open": each of its branches is read as taken (from an #elif that asks anything else on, too),
// and it must hold no #line there. (A frame without #line does not change the count: its lines are checked in
// every branch.) Returns for each line { at: [S, L], taken, lost }: taken, the compiler reads the
// line (a frame's #elif, #else and #endif lines when the frame itself is read); lost, a line read after a #line that
// was skipped, before the next one that is not (its place is not its own).
function places(text, defined, asks = null) {
  const names = new Set(defined), frames = [], out = [];
  let source = 0, line = 1, skippedLine = false;
  const taking = (fs = frames) => fs.every((f) => f.now);
  const known = (n) => !asks || asks.has(n);
  const test = (e) => { const n = definedIn(e); return n && n.every(known) ? n.some((x) => names.has(x)) !== e.startsWith('!') : null; };
  for (const l of text.replace(/\n$/, '').split('\n')) {
    const d = /^\s*#\s*(\w+)\s*(.*)$/.exec(l), [kind, rest] = d ? [d[1], d[2].trim()] : [];
    let taken = taking();
    if (kind === 'ifdef' || kind === 'ifndef' || kind === 'if') {
      const v = kind === 'if' ? test(rest) : known(rest) ? names.has(rest) === (kind === 'ifdef') : null;
      frames.push(v === null ? { open: true, now: true, done: true } : { open: false, now: v, done: v });
    } else if (kind === 'elif' || kind === 'else' || kind === 'endif') {
      const f = frames.at(-1);
      taken = taking(frames.slice(0, -1));
      if (kind === 'endif') frames.pop();
      else if (!f.open) {
        const v = kind === 'else' ? true : test(rest);
        // (An #elif that asks more opens the frame from there on.)
        if (v === null) Object.assign(f, { open: true, now: true });
        else { f.now = !f.done && v; f.done ||= f.now; }
      }
    }
    out.push({ at: [source, line], taken, lost: taken && skippedLine });
    line++;
    if (kind === 'line') {
      assert.ok(!frames.some((f) => f.open), `a #line in a frame of another test: ${l}`);
      if (taking()) { [line, source] = rest.split(' ').map(Number); skippedLine = false; } else skippedLine = true;
    } else if (kind === 'define' && taking()) names.add(rest.split(/[\s(]/)[0]);
    else if (kind === 'undef' && taking()) names.delete(rest);
  }
  return out;
}

test('places: the counting of a preprocessor, on small texts', () => {
  const at = (t, d = []) => places(t, new Set(d)).map((p) => (p.taken ? p.at.join(':') + (p.lost ? '!' : '') : '-')).join(' ');
  assert.equal(at('a\n#line 5 2\nb\nc'), '0:1 0:2 2:5 2:6');
  assert.equal(at('a\n#ifdef X\n#line 9 1\nb\n#endif\nc'), '0:1 0:2 - - 0:5! 0:6!');
  assert.equal(at('a\n#ifdef X\n#line 9 1\nb\n#endif\nc', ['X']), '0:1 0:2 0:3 1:9 1:10 1:11');
  assert.equal(at('#ifdef X\na\n#elif defined(Y)\n#line 7 0\nb\n#else\nc\n#endif', ['Y']), '0:1 - 0:3 0:4 0:7 0:8 - 0:10');
  assert.equal(at('#if Q > 1\na\n#else\nb\n#endif\n#define Z\n#ifndef Z\nc\n#endif'), '0:1 0:2 0:3 0:4 0:5 0:6 0:7 - 0:9');
  assert.throws(() => places('#if Q\n#line 1 1\n#endif', new Set()), /#line in a frame of another test/);
});

test('places and askedNames: an OR of defined calls in every combination; other expressions stay strict', () => {
  const text = '#if defined(Z)\nz\n#elif defined(A) || defined ( B )\n#line 10 1\na\n#else\n#line 20 2\nb\n#endif';
  const asked = askedNames(text);
  assert.deepEqual(asked, ['Z', 'A', 'B']);
  for (const [set, want] of [[[], '2:20'], [['A'], '1:10'], [['B'], '1:10'], [['A', 'B'], '1:10']]) {
    const got = places(text, new Set(set), new Set(asked)).filter((p, i) => p.taken && ['a', 'b'].includes(text.split('\n')[i]));
    assert.deepEqual(got.map((p) => p.at.join(':')), [want], set.join(' '));
  }
  for (const e of ['defined(A) || Q', 'defined(A) && defined(B)', 'defined(A) || !defined(B)', 'defined(A) || defined(B) && Q', 'defined(A) ||']) {
    assert.deepEqual(askedNames(`#if ${e}`), [], e);
    assert.throws(() => places(`#if ${e}\n#line 1 1\n#endif`, new Set(['A'])), /#line in a frame of another test/, e);
  }
  // A name that is not asked for leaves the whole OR open, even if another name in it is defined.
  assert.throws(() => places('#if defined(A) || defined(B)\n#line 1 1\n#endif', new Set(['A']), new Set(['A'])), /#line in a frame of another test/);
});

// The place of each line of a file in the joined text, from the files themselves: [source, line] for each line that
// is not an include, in the order of the text (an include gives its file's lines in its place).
function origins(file, files) {
  return TEXTS.get(file).replace(/\n+$/, '').split('\n').flatMap((l, i) => {
    const m = /^#include "(.+)"$/.exec(l);
    return m ? origins(m[1], files) : [[files.indexOf(file), i + 1, l]];
  });
}

test("every line of every program's text keeps its file's place: every set of the names the root asks for, with and without the middle clouds", () => {
  // No file holds a #line of its own, and no part defines a name that the root asks for.
  for (const [f, t] of TEXTS) assert.ok(!/^\s*#\s*line\b/m.test(t), `${f} holds a #line`);
  for (const [file, r] of Object.entries(joined)) {
    const asked = askedNames(TEXTS.get(file));
    for (const f of r.files.slice(1)) for (const n of asked) assert.ok(!new RegExp(`^\\s*#\\s*(define|undef)\\s+${n}\\b`, 'm').test(TEXTS.get(f)), `${f} defines ${n}`);
    const want = origins(file, r.files);
    // Every set of the names the root asks for (fragment() in renderer.js gives each program one of them), with
    // other defines as fragment() puts them; with and without the middle clouds' lines (midLines, fs only).
    const sets = asked.reduce((all, n) => [...all, ...all.map((s) => [...s, n])], [[]]);
    let lost = 0;
    const seen = new Set();
    for (const on of file === SHADERS.fs ? [true, false] : [null]) {
      const body = on === null ? r.text.trim() + '\n' : midLines(r.text.trim() + '\n', on);
      for (const set of sets) {
        const defs = ['#define Q_PASS 2.0', '#define SKY_UNIT 1.5', ...set.map((n) => `#define ${n}`)].join('\n');
        const text = withDefines(body, defs), lines = text.replace(/\n$/, '').split('\n');
        const got = places(text, new Set(), new Set(asked));
        // The lines of the files, in order: the text less the defines, #line 2 0 and the joiner's #line lines.
        const own = lines.map((l, i) => i).filter((i) => !(i >= 1 && i <= set.length + 3) && !LINE_DIRECTIVE.test(lines[i]));
        assert.equal(own.length, want.length, `${file} ${set} ${on}: as many lines as the files have`);
        own.forEach((i, k) => {
          const [s, n, orig] = want[k], p = got[i];
          // The text: the file's line, or an empty line where midLines took it out.
          if (lines[i] !== orig) assert.ok(on !== null && lines[i] === '', `${file} ${set} ${on}: line ${i + 1} is not ${r.files[s]}:${n}`);
          if (!p.taken) return;
          // A root with includes resets its line number after #else, even for a branch without an include
          // (WEAK_LOOK in meter.glsl). Only the closing directive can be misplaced if that reset is skipped.
          if (p.lost) {
            lost++;
            assert.ok(s === 0 && /^\s*#\s*(elif|else|endif)\b/.test(orig), `${r.files[s]}:${n} after a skipped #line`);
            return;
          }
          seen.add(k);
          assert.deepEqual(p.at, [s, n], `${file} (${set.join(' ') || 'no name'}${on === null ? '' : on ? ', middle clouds' : ', no middle clouds'}): `
            + `line ${i + 1} of the text, ${r.files[s]}:${n}, is taken for ${r.files[p.at[0]] ?? p.at[0]}:${p.at[1]}`);
        });
      }
    }
    // Every line of the files is read by the compiler in some program, and checked there.
    assert.deepEqual(want.map((w, k) => k).filter((k) => !seen.has(k)).map((k) => `${r.files[want[k][0]]}:${want[k][1]}`), [], file);
    if (r.files.length === 1) assert.equal(lost, 0, file);
  }
});

const STAR_UNIFORMS = { uStars: 'sampler2D', uStarRows: 'float', uStarMoon: 'float', uStarGap: 'vec2' };
const STAR_NAMES = new RegExp(`\\b(?:${Object.keys(STAR_UNIFORMS).join('|')})\\b`);
const withoutShaderComments = (text) => text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,
  (comment) => comment.replace(/[^\n]+/g, ' '));

function assertStarDeclarationsBeforeUse(text, label) {
  const uniforms = [...text.matchAll(/\buniform\b[^;{}]*;/g)];
  for (const [name, type] of Object.entries(STAR_UNIFORMS)) {
    const identifier = new RegExp(`\\b${name}\\b`);
    const declarations = uniforms.filter(([line]) => identifier.test(line));
    assert.equal(declarations.length, 1, `${label}: one declaration of ${name}`);
    const [declaration] = declarations;
    assert.equal(declaration[0].replace(/\s+/g, ' '), `uniform ${type} ${name};`, label);
    assert.equal(text.search(identifier), declaration.index + declaration[0].search(identifier), `${label}: ${name} occurs first in its declaration`);
    assert.match(text.slice(declaration.index + declaration[0].length), identifier, `${label}: ${name} is used after its declaration`);
  }
}

test('star uniforms belong to the scene main part and are declared before use in joined text', () => {
  const main = withoutShaderComments(TEXTS.get('scene/main.glsl')).trim().replace(/\s+/g, ' ');
  const header = Object.entries(STAR_UNIFORMS).map(([name, type]) => `uniform ${type} ${name};`).join(' ');
  assert.ok(main.startsWith(header), 'star declarations start the scene main part');
  for (const [file, text] of TEXTS) {
    if (file !== 'scene/main.glsl') assert.doesNotMatch(withoutShaderComments(text), STAR_NAMES, file);
  }
  assertStarDeclarationsBeforeUse(withoutShaderComments(joined[SHADERS.fs].text), 'joined scene');
});

test('simulated pass selection keeps the star uniforms in scene main with or without middle clouds', async () => {
  const { sceneSource } = await import('../../js/gl.js');
  const passes = ['CIRRUS_PASS', 'SHADOW_MAP', 'TOPS_MAP', 'AIR_LUT', 'SKY_LIGHT', 'CLOUD_PASS', 'MID_MAP', 'MID_PASS', 'LAND_PASS'];
  const asked = new Set(passes);
  for (const mid of [false, true]) {
    const body = sceneSource(joined[SHADERS.fs].text.trim() + '\n', mid);
    for (const pass of ['', ...passes]) {
      if (!mid && (pass === 'MID_MAP' || pass === 'MID_PASS')) continue;
      const text = withoutShaderComments(withDefines(body, pass ? `#define ${pass}` : ''));
      // places simulates the pass guards and leaves unrelated conditions open.
      const selection = places(text, new Set(), asked);
      const selected = text.split('\n').filter((_, i) => selection[i]?.taken).join('\n');
      const label = `${pass || 'scene main'}, middle clouds ${mid}`;
      if (pass) assert.doesNotMatch(selected, STAR_NAMES, label);
      else assertStarDeclarationsBeforeUse(selected, label);
    }
  }
});
