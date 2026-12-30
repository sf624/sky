// The names of the page's modules (js/*.js, issue #4), read with a small tokenizer of its own (comments, strings,
// template text and regular expressions skipped), not a parser: the import graph, what each module declares and uses,
// and the names that would fail silently. No dependency. Used by tools/test/modules.test.mjs and by eslint.config.js
// (which takes the silent names out of the browser's globals).
import fs from 'node:fs';
import path from 'node:path';

// The import lines of a module, as the split writes them: `import { a, b } from './x.js';` or `import './x.js';`.
export const IMPORT = /^import (?:\{([^}]*)\} from )?'\.\/([\w-]+\.js)';$/gm, EXPORT = /^export \{([^}]*)\};$/gm;
const list = (s) => (s || '').split(',').map((x) => x.trim()).filter(Boolean);
export const importsOf = (src) => [...src.matchAll(IMPORT)].map((m) => ({ file: m[2], names: list(m[1]).map((x) => x.split(/\s+as\s+/).at(-1)) }));
export const exportsOf = (src) => [...src.matchAll(EXPORT)].flatMap((m) => list(m[1]).map((x) => x.split(/\s+as\s+/).at(-1)));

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

// A method or a property accessor can start here. Both bind their own
// parameters. Neither spelling is a free reference to the method's name.
const methodPrefix = t => t && ['{', ',', '}', 'get', 'set'].includes(t.v);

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
      && methodPrefix(T[k - 2])) ids(k + 1, match(T, k) - 1); // a method's parameters
  }
  for (let k = 0; k < T.length; k++) {
    const t = T[k], prev = T[k - 1], next = T[k + 1];
    if (t.t !== 'id' || KEYWORDS.has(t.v)) continue;
    if (prev && (prev.v === '.' || prev.v === '?.')) continue;
    if (prev && (prev.v === '{' || prev.v === ',') && next && next.v === ':') continue; // an object's key
    if (methodPrefix(prev) && next && next.v === '(' && !CONTROL.has(t.v)) {
      const e = match(T, k + 1);
      if (T[e + 1] && T[e + 1].v === '{') continue; // a method's name
    }
    used.add(t.v);
  }
  return { imported, declared, top, used };
}

// Top-level names of the script that are also element ids of index.html (a forgotten import gives the element: the
// browser names elements by id on window), and `closed`, a property of window. 31 + 1 when step 3b was made; 29 + 1
// since step 9, which removed two that were never read (cloud and cirrus, in labels.js).
export const KNOWN = ['time', 'moon', 'date', 'dateOut', 'haze', 'play', 'timeOut', 'moonOut', 'hazeOut', 'alt', 'altOut', 'cloudOut',
  'wind', 'windOut', 'speed', 'speedOut', 'cirrusOut', 'midOut', 'lat', 'latOut', 'lon', 'lonOut', 'weatherOut', 'pixels', 'rate',
  'clock', 'sound', 'quality', 'level', 'closed'];

// The classic scripts of a page's HTML (a tag `<script>` without attributes, its text inline): { line, text }, line the
// line of the HTML where the text starts (that of the tag).
export const classicScripts = (html) => [...html.matchAll(/<script>([^]*?)<\/script>/g)]
  .map((m) => ({ line: html.slice(0, m.index).split('\n').length, text: m[1] }));

// The page's modules in the folder root: FILES (js/*.js, sorted), NAMES (namesOf each), TOP (each top-level name: the
// files that declare it), IDS (the element ids of index.html), SILENT (the names that would fail silently: KNOWN, and
// every top-level name that is also an element id), GLOBALS (the top-level names of the classic scripts of index.html:
// globals of the page, that the modules read without an import).
export function pageNames(root) {
  const JS = path.join(root, 'js');
  const FILES = fs.readdirSync(JS).filter((f) => f.endsWith('.js')).sort();
  const read = (f) => fs.readFileSync(path.join(JS, f), 'utf8');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const NAMES = Object.fromEntries(FILES.map((f) => [f, namesOf(read(f))]));
  const TOP = new Map();
  for (const f of FILES) for (const n of NAMES[f].top) TOP.set(n, [...(TOP.get(n) || []), f]);
  const IDS = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  const SILENT = [...new Set([...KNOWN, ...[...TOP.keys()].filter((n) => IDS.has(n))])];
  const GLOBALS = [...new Set(classicScripts(html).flatMap((s) => [...namesOf(s.text).top]))].sort();
  return { FILES, NAMES, TOP, IDS, SILENT, GLOBALS };
}
