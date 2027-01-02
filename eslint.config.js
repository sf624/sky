// ESLint over the page's modules (js/), the classic scripts of index.html, and the tools (tools/, and this file): a
// name used but not defined, a name defined but not used, and a few rules that catch real defects. No rule of style or
// formatting. Run it with `npm ci --ignore-scripts` once, then `npx eslint` (see "Checking the code" in
// docs/development.md).
import globals from 'globals';
import { pageNames, classicScripts } from './tools/lib/modules.mjs';
import { embeddedScripts } from './tools/lib/embedded.mjs';

// The names that would fail silently (tools/lib/modules.mjs): element ids of index.html and window properties that
// are also top-level names of js/. The browser defines them on window, so a module that forgets to import one gets the
// element or the property, and no error. They are taken out of the browser's globals: a forgotten import of one is an
// undefined name here. (Element ids are not in the browser's globals; `closed`, a property of window, is.)
// The classic scripts' top-level names (TEXT, LANG, WEATHERS, applyLanguage, SkySound) are globals of the page,
// read by the modules without an import.
const { SILENT, GLOBALS } = pageNames(import.meta.dirname);
const browser = Object.fromEntries(Object.entries(globals.browser).filter(([name]) => !SILENT.includes(name)));
const page = Object.fromEntries(GLOBALS.map((name) => [name, 'readonly']));

// The classic scripts of index.html, each as a block of its own, its lines at their lines of the HTML (blank lines
// before it), so that a message names index.html and its line. (No plugin: a processor of a few lines.)
const html = {
  preprocess: (text) => classicScripts(text).map((s, i) => ({ text: '\n'.repeat(s.line - 1) + s.text, filename: `${i}.js` })),
  postprocess: (messages) => messages.flat(),
  supportsAutofix: false,
};

// tools/lib/d3d.mjs: the module itself, then each browser script of its templates as a block of its own.
const d3d = {
  preprocess: (text) => [{ text, filename: 'module.mjs' },
    ...embeddedScripts(text).map((script, i) => ({ text: script, filename: `${i}.js` }))],
  postprocess: (messages) => messages.flat(),
  supportsAutofix: false,
};

const rules = {
  'no-undef': 'error',
  // (A caught error that is not read, and a parameter before one that is read, are kept: they say what is passed. A
  // binding named _ is not read on purpose: a generator run to its end, for (const _ of gen());.)
  'no-unused-vars': ['error', { args: 'after-used', caughtErrors: 'none', varsIgnorePattern: '^_$' }],
  // The defects that a name rule does not see, each one a mistake whatever the style:
  'no-dupe-keys': 'error',              // the same key twice in an object literal: the first value is lost
  'no-dupe-class-members': 'error',     // the same method twice in a class: the first is lost
  'no-dupe-else-if': 'error',           // a condition repeated in an else-if chain: the second branch never runs
  'no-duplicate-case': 'error',         // the same case twice in a switch: the second never runs
  'no-self-assign': 'error',            // x = x: a mistyped assignment
  'no-self-compare': 'error',           // x === x: a mistyped comparison (NaN is tested with Number.isNaN)
  'no-compare-neg-zero': 'error',       // x === -0 is true for 0 too
  'use-isnan': 'error',                 // x === NaN is always false
  'valid-typeof': 'error',              // typeof x === 'strng' is always false
  'no-constant-binary-expression': 'error', // a ?? b || c, !a === b, x === [] and the like: always one value
  'no-unsafe-negation': 'error',        // !key in object, !a instanceof B: the ! binds first
  'no-unsafe-optional-chaining': 'error', // (a?.b)() or [...a?.b]: throws where the chain gives undefined
  'no-unsafe-finally': 'error',         // a return in finally that hides a throw or a return
  'no-unreachable': 'error',            // code after return, throw, break or continue
  'no-const-assign': 'error',           // throws when it runs
  'no-import-assign': 'error',          // throws when it runs
  'no-func-assign': 'error',            // a function declaration overwritten
  'no-redeclare': 'error',              // a var or function declared twice in one scope
  'no-shadow-restricted-names': 'error', // a binding named undefined, NaN or Infinity
  'no-sparse-arrays': 'error',          // [a,, b]: a hole where a value was meant
  'no-loss-of-precision': 'error',      // a number literal that a double cannot hold as written
  'no-obj-calls': 'error',              // Math(), JSON(): throws
  'getter-return': 'error',             // a getter that returns nothing
  'no-setter-return': 'error',          // a value returned from a setter is lost
  'no-async-promise-executor': 'error', // an error thrown in an async executor is lost
};

export default [
  // tools/out: the runs' output; land/ and tools/land: the land's tiles (data).
  { ignores: ['tools/out/', 'node_modules/', 'land/', 'tools/land/'] },
  {
    files: ['js/**/*.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...browser, ...page } },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules,
  },
  { files: ['index.html'], processor: html },
  {
    // The classic scripts share the page's global scope: their top-level names are the page's globals, used by the
    // other scripts and the modules (no-unused-vars looks at local names only; no-redeclare not at the globals).
    files: ['index.html/*.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'script', globals: { ...browser, ...page } },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: { ...rules, 'no-unused-vars': ['error', { ...rules['no-unused-vars'][1], vars: 'local' }], 'no-redeclare': ['error', { builtinGlobals: false }] },
  },
  {
    files: ['tools/**/*.mjs', 'eslint.config.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: globals.node },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules,
  },
  { files: ['tools/lib/d3d.mjs'], processor: d3d },
  {
    // Its scripts run in the browser: no Node globals, and none of the module's names.
    files: ['tools/lib/d3d.mjs/*.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'script', globals: browser },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules,
  },
  // install() of inpage.mjs runs in the page (it is sent as its text): the browser's globals too.
  { files: ['tools/lib/inpage.mjs'], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
];
