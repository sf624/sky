// Unit tests of the page's modules as files (js/*.js, issue #4): the import graph, and names that would fail
// silently. No dependency: the JS is read with a small tokenizer of its own (comments, strings, template text and
// regular expressions skipped), not a parser. node --test tools/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const JS = path.join(ROOT, 'js');
const FILES = fs.readdirSync(JS).filter((f) => f.endsWith('.js')).sort();
const read = (f) => fs.readFileSync(path.join(JS, f), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

// The import lines of a module, as the split writes them: `import { a, b } from './x.js';` or `import './x.js';`.
const IMPORT = /^import (?:\{([^}]*)\} from )?'\.\/([\w-]+\.js)';$/gm, EXPORT = /^export \{([^}]*)\};$/gm;
const list = (s) => (s || '').split(',').map((x) => x.trim()).filter(Boolean);
const importsOf = (src) => [...src.matchAll(IMPORT)].map((m) => ({ file: m[2], names: list(m[1]).map((x) => x.split(/\s+as\s+/).at(-1)) }));
const exportsOf = (src) => [...src.matchAll(EXPORT)].flatMap((m) => list(m[1]).map((x) => x.split(/\s+as\s+/).at(-1)));

// --- A small tokenizer: identifiers and punctuators, with the bracket depth before each token. Strings, comments,
// template text (not its ${…}), regular expressions and numbers are skipped (kept as one token of their kind).
const BEFORE_EXPR = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);
export function tokenize(src) {
  const out = [], tpl = [];
  let i = 0, depth = 0;
  const push = (t, v) => out.push({ t, v, depth });
  const regexHere = () => {
    const p = out.at(-1);
    if (!p) return true;
    if (p.t === 'id') return BEFORE_EXPR.has(p.v);
    if (p.t !== 'p') return false;
    return !(p.v === ')' || p.v === ']' || p.v === '}');
  };
  const template = (j) => { // from inside a template's text to its end or to its next ${
    for (;;) {
      const d = src[j];
      if (d === undefined) throw new Error('unterminated template');
      if (d === '\\') { j += 2; continue; }
      if (d === '`') { push('tpl'); return j + 1; }
      if (d === '$' && src[j + 1] === '{') { push('tpl'); depth++; tpl.push(depth); return j + 2; }
      j++;
    }
  };
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { const e = src.indexOf('\n', i); i = e < 0 ? src.length : e; continue; }
    if (c === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i + 2) + 2; continue; }
    if (c === '"' || c === "'") { let j = i + 1; while (src[j] !== c) j += src[j] === '\\' ? 2 : 1; push('str'); i = j + 1; continue; }
    if (c === '`') { i = template(i + 1); continue; }
    if (c === '}' && tpl.length && tpl.at(-1) === depth) { tpl.pop(); depth--; i = template(i + 1); continue; }
    if (/[A-Za-z_$]/.test(c)) { let j = i; while (j < src.length && /[\w$]/.test(src[j])) j++; push('id', src.slice(i, j)); i = j; continue; }
    if (/\d/.test(c) || (c === '.' && /\d/.test(src[i + 1]))) {
      let j = i + 1;
      while (j < src.length && (/[\w.]/.test(src[j]) || (/[+-]/.test(src[j]) && /[eE]/.test(src[j - 1]) && !/^0x/i.test(src.slice(i, i + 2))))) j++;
      push('num'); i = j; continue;
    }
    if (c === '/' && regexHere()) {
      let j = i + 1, cls = false;
      for (;;) { const d = src[j]; if (d === '\\') { j += 2; continue; } if (d === '[') cls = true; else if (d === ']') cls = false; else if (d === '/' && !cls) break; else if (d === '\n' || d === undefined) throw new Error('unterminated regular expression'); j++; }
      j++; while (/[a-z]/.test(src[j] || '')) j++;
      push('re'); i = j; continue;
    }
    const three = src.slice(i, i + 3), two = src.slice(i, i + 2);
    if (three === '...') { push('p', '...'); i += 3; continue; }
    if (two === '=>' || (two === '?.' && !/\d/.test(src[i + 2]))) { push('p', two); i += 2; continue; }
    if (c === '}' || c === ')' || c === ']') depth--;
    push('p', c);
    if (c === '{' || c === '(' || c === '[') depth++;
    i++;
  }
  return out;
}

const KEYWORDS = new Set(['break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do', 'else',
  'export', 'extends', 'finally', 'for', 'function', 'if', 'import', 'in', 'instanceof', 'let', 'new', 'return', 'super', 'switch',
  'this', 'throw', 'try', 'typeof', 'var', 'void', 'while', 'with', 'yield', 'await', 'async', 'of', 'get', 'set', 'static',
  'null', 'true', 'false', 'undefined']);
const CONTROL = new Set(['if', 'for', 'while', 'switch', 'catch', 'function', 'with']);

// The matching bracket of the token at k (forwards from an opening one, backwards from a closing one): both stand
// at the same depth.
const PAIR = { '(': ')', '[': ']', '{': '}', ')': '(', ']': '[', '}': '{' };
const match = (T, k) => {
  const step = '([{'.includes(T[k].v) ? 1 : -1;
  for (let j = k + step; j >= 0 && j < T.length; j += step) if (T[j].t === 'p' && T[j].v === PAIR[T[k].v] && T[j].depth === T[k].depth) return j;
  return -1;
};

// What a module's text binds and uses. `declared`: every name bound anywhere in it (declarations, parameters,
// destructuring; a default value's names too, which can only hide a use, never invent one); `top`: the names its
// top-level statements declare; `imported`; `used`: identifiers read as variables (not after "." or "?.", not an
// object's key or method name).
export function namesOf(src) {
  const imported = new Set(importsOf(src).flatMap((i) => i.names));
  const T = tokenize(src.replace(IMPORT, '').replace(EXPORT, ''));
  const declared = new Set(), top = new Set(), used = new Set();
  // the names bound in tokens a..b (a pattern or a parameter list): identifiers, less keys ("a" of "{ a: b }")
  const ids = (a, b) => {
    const got = [];
    for (let j = a; j <= b; j++) {
      const x = T[j], p = T[j - 1], nx = T[j + 1];
      if (x.t !== 'id' || KEYWORDS.has(x.v) || (p && (p.v === '.' || p.v === '?.'))) continue;
      if (p && (p.v === '{' || p.v === ',') && nx && nx.v === ':') continue;
      declared.add(x.v);
      got.push(x.v);
    }
    return got;
  };
  for (let k = 0; k < T.length; k++) {
    const t = T[k], prev = T[k - 1], next = T[k + 1];
    if (t.t === 'id' && (t.v === 'const' || t.v === 'let' || t.v === 'var')) {
      // the declarators: a name or a pattern, then an initializer up to "," or ";" (or a statement's keyword) at this depth
      let j = k + 1;
      for (;;) {
        if (!T[j]) break;
        if (T[j].t === 'id') { declared.add(T[j].v); if (t.depth === 0) top.add(T[j].v); j++; }
        else if (T[j].v === '{' || T[j].v === '[') { const e = match(T, j); for (const n of ids(j + 1, e - 1)) if (t.depth === 0) top.add(n); j = e + 1; }
        else break;
        if (T[j] && T[j].v === '=') {
          j++;
          while (T[j] && !(T[j].depth === t.depth && T[j].t === 'p' && (T[j].v === ',' || T[j].v === ';')) && !(T[j].depth === t.depth && T[j].t === 'id' && ['const', 'let', 'var', 'function', 'if', 'for', 'return', 'class', 'while', 'try', 'switch', 'async'].includes(T[j].v)) && T[j].depth >= t.depth) j++;
        }
        if (T[j] && T[j].v === ',' && T[j].depth === t.depth) { j++; continue; }
        break;
      }
    } else if (t.t === 'id' && (t.v === 'function' || t.v === 'class')) {
      let j = k + 1;
      if (T[j] && T[j].v === '*') j++;
      if (T[j] && T[j].t === 'id' && !KEYWORDS.has(T[j].v)) { declared.add(T[j].v); if (t.depth === 0) top.add(T[j].v); j++; }
      if (t.v === 'function' && T[j] && T[j].v === '(') ids(j + 1, match(T, j) - 1);
    } else if (t.t === 'p' && t.v === '=>') {
      if (prev.t === 'id') declared.add(prev.v);
      else if (prev.v === ')') ids(match(T, k - 1) + 1, k - 2);
    } else if (t.t === 'id' && t.v === 'catch' && next && next.v === '(') ids(k + 2, match(T, k + 1) - 1);
    else if (t.t === 'p' && t.v === '(' && prev && prev.t === 'id' && !KEYWORDS.has(prev.v) && T[match(T, k) + 1] && T[match(T, k) + 1].v === '{'
      && T[k - 2] && (T[k - 2].v === '{' || T[k - 2].v === ',' || T[k - 2].v === '}')) ids(k + 1, match(T, k) - 1); // a method's parameters
  }
  for (let k = 0; k < T.length; k++) {
    const t = T[k], prev = T[k - 1], next = T[k + 1];
    if (t.t !== 'id' || KEYWORDS.has(t.v)) continue;
    if (prev && (prev.v === '.' || prev.v === '?.')) continue;
    if (prev && (prev.v === '{' || prev.v === ',') && next && next.v === ':') continue; // an object's key
    if (prev && (prev.v === '{' || prev.v === ',' || prev.v === '}') && next && next.v === '(' && !CONTROL.has(t.v)) {
      const e = match(T, k + 1);
      if (T[e + 1] && T[e + 1].v === '{') continue; // a method's name
    }
    used.add(t.v);
  }
  return { imported, declared, top, used };
}

const NAMES = Object.fromEntries(FILES.map((f) => [f, namesOf(read(f))]));
const TOP = new Map();
for (const f of FILES) for (const n of NAMES[f].top) TOP.set(n, [...(TOP.get(n) || []), f]);

// Top-level names of the script that are also element ids of index.html (a forgotten import gives the element: the
// browser names elements by id on window), and `closed`, a property of window. 31 + 1 when step 3b was made.
const KNOWN = ['time', 'moon', 'date', 'dateOut', 'haze', 'play', 'timeOut', 'moonOut', 'hazeOut', 'alt', 'altOut', 'cloud', 'cloudOut',
  'wind', 'windOut', 'speed', 'speedOut', 'cirrus', 'cirrusOut', 'midOut', 'lat', 'latOut', 'lon', 'lonOut', 'weatherOut', 'pixels', 'rate',
  'clock', 'sound', 'quality', 'level', 'closed'];
const IDS = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
const SILENT = [...new Set([...KNOWN, ...[...TOP.keys()].filter((n) => IDS.has(n))])];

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

test('the names that would fail silently: 31 element ids and closed, every one a top-level name of js/', () => {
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
