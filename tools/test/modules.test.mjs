// Unit tests of the page's modules as files (js/*.js, issue #4): the import graph, and names that would fail
// silently. No dependency: the JS is read with the small tokenizer of tools/lib/modules.mjs, not a parser.
// node --test tools/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { IMPORT, EXPORT, importsOf, exportsOf, namesOf, KNOWN, pageNames } from '../lib/modules.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const JS = path.join(ROOT, 'js');
const read = (f) => fs.readFileSync(path.join(JS, f), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const { FILES, NAMES, TOP, IDS, SILENT } = pageNames(ROOT);

// The problems of one module: each name that would fail silently, or that another module declares at the top, used
// but neither declared nor imported in it.
export function freeNames(names, silent, top) {
  const out = [];
  for (const n of names.used) {
    if (names.declared.has(n) || names.imported.has(n)) continue;
    if (silent.includes(n)) out.push(`${n} (an element id or a window property)`);
    else if (top.has(n)) out.push(`${n} (declared in ${top.get(n).join(', ')})`);
  }
  return out;
}

test('the names that would fail silently: 29 element ids and closed, every one a top-level name of js/', () => {
  for (const n of KNOWN.slice(0, -1)) assert.ok(IDS.has(n), `#${n}`);
  for (const n of KNOWN) assert.ok(TOP.has(n), n);
  assert.deepEqual(SILENT.sort(), [...KNOWN].sort());
});

test('every module declares or imports each of those names it uses, and every top-level name of another module', () => {
  const problems = FILES.flatMap((f) => freeNames(NAMES[f], SILENT, TOP).map((p) => `js/${f}: ${p}`));
  assert.deepEqual(problems, []);
});

test('the check sees a deleted import, a forgotten closed, and not keys, properties, strings or comments', () => {
  const top = new Map([['level', ['quality.js']], ['state', ['state.js']], ['closed', ['main.js']]]);
  const free = (src) => freeNames(namesOf(src), ['level', 'closed'], top);
  assert.deepEqual(free('const o = { get level() { return 0; }, set level(closed) { f(closed); } };'), []);
  assert.deepEqual(free('const o = { get level() { return closed; } };'), ['closed (an element id or a window property)']);
  assert.deepEqual(free("import { level } from './quality.js';\n  const a = level + 1;\n"), []);
  assert.deepEqual(free('  const a = level + 1;\n'), ['level (an element id or a window property)']);
  assert.deepEqual(free('  if (closed) a();\n'), ['closed (an element id or a window property)']);
  assert.deepEqual(free('  const x = state.level;\n'), ['state (declared in state.js)']);
  assert.deepEqual(free("  const o = { level: 1, closed() {} }, s = 'level', t = `closed ${o.level}`; // level\n  /* closed */ f(o?.level, /level/);\n"), []);
  assert.deepEqual(free('  const g = (level) => level * 2, h = function (closed) { return closed; };\n'), []);
  assert.deepEqual(free('  const t = `${level}`;\n'), ['level (an element id or a window property)']);
  // the real modules: delete one import line of a module that has some, and its names are found
  const f = FILES.find((x) => importsOf(read(x)).some((i) => i.names.length));
  if (f) {
    const src = read(f), line = src.match(IMPORT)[0];
    const lost = importsOf(line)[0].names.filter((n) => namesOf(src).used.has(n));
    assert.ok(lost.length, `${f}: ${line}`);
    const found = freeNames(namesOf(src.replace(line + '\n', '')), SILENT, TOP);
    for (const n of lost) assert.ok(found.some((p) => p.startsWith(`${n} (`)), `${f} without ${line}: ${n}`);
  }
});

test('the import graph: no cycle, every file of js/ reached from main.js, every imported name exported', () => {
  const deps = Object.fromEntries(FILES.map((f) => [f, importsOf(read(f))]));
  const seen = new Map(), cycles = [];
  const dfs = (f, stack) => {
    if (seen.get(f) === 2) return;
    if (seen.get(f) === 1) { cycles.push([...stack, f].join(' > ')); return; }
    seen.set(f, 1);
    for (const d of deps[f] || []) { assert.ok(FILES.includes(d.file), `${f} imports ${d.file}, not a file of js/`); dfs(d.file, [...stack, f]); }
    seen.set(f, 2);
  };
  dfs('main.js', []);
  assert.deepEqual(cycles, []);
  assert.deepEqual(FILES.filter((f) => !seen.has(f)), []);
  for (const f of FILES) for (const d of deps[f]) {
    const ex = exportsOf(read(d.file));
    for (const n of d.names) assert.ok(ex.includes(n), `${f} imports ${n}, which ${d.file} does not export`);
  }
  // one export list at the end of a module, if any
  for (const f of FILES) { const src = read(f); assert.ok([...src.matchAll(EXPORT)].length <= 1, f); if (exportsOf(src).length) assert.match(src, /\nexport \{[^}]*\};\n$/, f); }
});

test("index.html: one modulepreload link for each file of js/, and the module tag js/main.js", () => {
  const links = [...html.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map((m) => m[1]);
  assert.deepEqual([...links].sort(), FILES.map((f) => `js/${f}`));
  assert.equal(new Set(links).size, links.length);
  assert.deepEqual([...html.matchAll(/<script type="module" src="([^"]+)"><\/script>/g)].map((m) => m[1]), ['js/main.js']);
});
